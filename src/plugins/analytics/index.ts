// FILE: src/plugins/analytics/index.ts
// VERSION: 2.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Collect native usage serially with bounded title and pending step caches, terminal, move and deletion cleanup, host version attribution and live family gating.
//   SCOPE: Native Plugin.define entry, one native event subscription with per-event fail-soft handling, native session/step/renamed decoding, assistant-message attribution from session.step.started, usage records from session.step.ended/session.step.failed and session.compaction.ended/session.compaction.failed, buffered session records emitted once a session's family is bound, and lifecycle cleanup. No V1 event.properties.* shapes, no startup-global toggle, no fabricated zero tokens for unreported usage, and no double counting of internal session.usage.recorded or aggregate session.usage.updated. Native cumulative totals can include session.generate usage outside these step records.
//   DEPENDS: [@opencode/plugin, src/lib/plugin-toggle-config.ts, src/lib/package.ts, src/runtime/context.ts, src/runtime/types.ts, src/lib/analytics/store.ts, src/lib/analytics/types.ts]
//   LINKS: [M-PLUGIN-ANALYTICS, M-ANALYTICS-STORE, M-ANALYTICS-TYPES, M-NATIVE-RUNTIME, V-M-PLUGIN-ANALYTICS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   AnalyticsPluginDependencies - Injectable append, clock, runtime acquisition and diagnostic sink for focused tests.
//   createAnalyticsPlugin - Builds a native OpenCode analytics plugin with injectable dependencies.
//   AnalyticsPlugin - Default production native analytics plugin.
//   default - Default export alias of AnalyticsPlugin.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-OWNERSHIP-CACHE T-002 - Bound transient state and consume attribution on terminal events.]
// END_CHANGE_SUMMARY

import { Plugin } from "@opencode/plugin";
import { isVvocPluginEnabled } from "../../lib/plugin-toggle-config.js";
import { getPackageVersionSync } from "../../lib/package.js";
import {
  acquireNativeSnapshotRuntime,
  type NativeSnapshotContext,
  type NativeSnapshotRuntime,
} from "../../runtime/context.js";
import type { FamilySettingsView } from "../../runtime/session-settings.js";
import { appendAnalyticsRecord } from "../../lib/analytics/store.js";
import type { AnalyticsRecord, UsageRecord, UsageTokens } from "../../lib/analytics/types.js";

type MessageAttribution = {
  sessionID: string;
  providerID: string;
  modelID: string;
  agent: string;
};

type SessionMetadata = {
  title: string | undefined;
  emittedTitle: string | undefined;
  attempts: number;
};

// Missing terminals and long-lived streams must not grow either cache forever.
// Eviction loses only optional attribution or a lazy title lookup, never usage.
const MAX_CACHE_ENTRIES = 256;
function remember<T>(cache: Map<string, T>, key: string, value: T): void {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
}

export type AnalyticsPluginDependencies = {
  /** Append a persisted analytics record; failures are contained per event. */
  append: (record: AnalyticsRecord) => Promise<void>;
  /** Clock used for record timestamps (tests). Defaults to the wall clock. */
  now: () => Date;
  /** Test-only injectable runtime acquisition. Default acquires the real shared runtime. */
  acquireRuntime?: (ctx: NativeSnapshotContext) => Promise<NativeSnapshotRuntime>;
  /** Bounded credential-safe diagnostic sink. Defaults to the console. */
  log?: (level: "warn", message: string) => void;
};

const DEFAULT_DEPENDENCIES = {
  append: (record: AnalyticsRecord) => appendAnalyticsRecord(record),
  now: () => new Date(),
} as const;

// START_BLOCK_DECODERS
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** Native step usage tokens; every reported counter must be a finite number. */
function readTokens(value: unknown): UsageTokens | undefined {
  const record = asRecord(value);
  if (record === undefined) return undefined;
  const cache = asRecord(record.cache);
  if (cache === undefined) return undefined;
  const input = record.input;
  const output = record.output;
  const reasoning = record.reasoning;
  const cacheRead = cache.read;
  const cacheWrite = cache.write;
  for (const counter of [input, output, reasoning, cacheRead, cacheWrite]) {
    if (typeof counter !== "number" || !Number.isFinite(counter)) return undefined;
  }
  return {
    input: input as number,
    output: output as number,
    reasoning: reasoning as number,
    cacheRead: cacheRead as number,
    cacheWrite: cacheWrite as number,
  };
}
// END_BLOCK_DECODERS

// START_BLOCK_CREATE_ANALYTICS_PLUGIN
/**
 * Builds the native analytics plugin.
 * One event subscription records one usage record per native `session.step.ended`
 * and session records for `session.created`/`session.renamed`. The native event
 * envelope id is the stable usage dedupe identity (`partID`), replacing the V1
 * step-finish part id; `messageID` is the native assistantMessageID. Agent/
 * provider/model attribution comes from `session.step.started` keyed by
 * assistantMessageID. All handler errors are contained per event so one
 * transient append or decode failure never ends later collection.
 */
export function createAnalyticsPlugin(
  dependencies: Partial<AnalyticsPluginDependencies> = {},
): Plugin.Plugin {
  const deps: AnalyticsPluginDependencies = {
    ...DEFAULT_DEPENDENCIES,
    ...dependencies,
  };
  return Plugin.define({
    id: "vvoc.analytics",
    setup: async (ctx) => {
      const acquire =
        deps.acquireRuntime ?? ((c: NativeSnapshotContext) => acquireNativeSnapshotRuntime(c));
      const runtime = await acquire(ctx as unknown as NativeSnapshotContext);
      const log =
        deps.log ??
        ((level: "warn", message: string) =>
          console.error(`[vvoc analytics][${level}] ${message}`));
      const vvocVersion = getPackageVersionSync();
      // The native app identifies the host version on every supported host; the
      // 2.2.x session stream no longer carries it on session.created.
      const hostVersion =
        readString((ctx as { app?: { version?: unknown } }).app?.version) ?? "unknown";
      const projectID = ctx.location.project.id;
      const projectDirectory = ctx.location.directory;

      const messageAttribution = new Map<string, MessageAttribution>();
      const sessionMetadata = new Map<string, SessionMetadata>();
      const forgetSteps = (sessionID: string) => {
        for (const [id, step] of messageAttribution) {
          if (step.sessionID === sessionID) messageAttribution.delete(id);
        }
      };

      // Events fan out across projects. An enabled family can move between
      // events, so the runtime must also confirm ownership each time.
      const resolveEnabled = async (sessionID: string): Promise<boolean | undefined> => {
        let view: FamilySettingsView | undefined;
        try {
          view = await runtime.settings.configFor(sessionID);
        } catch {
          return undefined;
        }
        if (view === undefined) return undefined;
        return isVvocPluginEnabled(view.vvoc, "analytics");
      };

      // The event pump awaits each handler. Retry late native titles on up to
      // three activities, without making usage depend on a successful read.
      const ensureSessionMetadata = async (sessionID: string): Promise<void> => {
        const meta = sessionMetadata.get(sessionID) ?? {
          title: undefined,
          emittedTitle: undefined,
          attempts: 0,
        };
        remember(sessionMetadata, sessionID, meta);
        if (meta.title || meta.attempts >= 3) return;
        meta.attempts++;
        try {
          const info = asRecord(await ctx.session.get({ sessionID }));
          if (info === undefined) return;
          meta.title = readString(info.title) ?? "";
          await emitSessionRecord(sessionID);
        } catch {
          // A missing/denied session read keeps the title unavailable only.
        }
      };

      const emitSessionRecord = async (sessionID: string): Promise<void> => {
        const meta = sessionMetadata.get(sessionID);
        if (meta?.title === undefined || meta.emittedTitle === meta.title) return;
        const enabled = await resolveEnabled(sessionID);
        if (enabled !== true) return;
        const record = {
          kind: "session",
          ts: deps.now().toISOString(),
          sessionID,
          projectID,
          title: meta.title,
        } satisfies AnalyticsRecord;
        await deps.append(record);
        meta.emittedTitle = meta.title;
      };

      const handleEvent = async (event: {
        type?: unknown;
        id?: unknown;
        data?: unknown;
      }): Promise<void> => {
        const type = readString(event.type);
        const data = asRecord(event.data);
        if (type === undefined || data === undefined) return;
        const sessionID = readString(data.sessionID);
        if (sessionID === undefined) return;
        if (type === "session.deleted" || type === "session.moved") {
          forgetSteps(sessionID);
          sessionMetadata.delete(sessionID);
          return;
        }
        if (type === "session.created" || type === "session.renamed") {
          const meta = type === "session.renamed" ? sessionMetadata.get(sessionID) : undefined;
          remember(sessionMetadata, sessionID, {
            title: readString(data.title) ?? meta?.title ?? "",
            emittedTitle: meta?.emittedTitle,
            attempts: meta?.attempts ?? 0,
          });
          await emitSessionRecord(sessionID);
          return;
        }
        if (type === "session.step.started") {
          const assistantMessageID = readString(data.assistantMessageID);
          if (assistantMessageID === undefined) return;
          const model = asRecord(data.model);
          remember(messageAttribution, assistantMessageID, {
            sessionID,
            providerID: readString(model?.providerID) ?? "",
            modelID: readString(model?.id) ?? "",
            agent: readString(data.agent) ?? "",
          });
          return;
        }
        if (type === "session.step.ended" || type === "session.step.failed") {
          await handleStepUsage(event, data);
          return;
        }
        if (type === "session.compaction.ended" || type === "session.compaction.failed") {
          await handleCompactionUsage(event, data);
          return;
        }
        if (type === "session.execution.interrupted") {
          forgetSteps(sessionID);
          return;
        }
        if (type === "session.execution.succeeded" || type === "session.execution.failed") {
          forgetSteps(sessionID);
          // The host titles a session asynchronously; the terminal execution boundary
          // is the last cheap opportunity to pick a title that appeared late.
          if (await resolveEnabled(sessionID)) await ensureSessionMetadata(sessionID);
        }
      };

      const appendUsage = async (input: {
        readonly eventId: string | undefined;
        readonly sessionID: string;
        readonly messageID: string;
        readonly providerID: string;
        readonly modelID: string;
        readonly agent: string;
        readonly tokens: UsageTokens;
        readonly cost: unknown;
      }): Promise<void> => {
        await ensureSessionMetadata(input.sessionID);
        const record: UsageRecord = {
          kind: "usage",
          ts: deps.now().toISOString(),
          projectID,
          projectDirectory,
          sessionID: input.sessionID,
          messageID: input.messageID,
          // Stable native observation identity: the durable event envelope id.
          partID: input.eventId ?? input.messageID,
          providerID: input.providerID,
          modelID: input.modelID,
          agent: input.agent,
          tokens: input.tokens,
          cost: typeof input.cost === "number" && Number.isFinite(input.cost) ? input.cost : 0,
          vvocVersion,
          opencodeVersion: hostVersion,
        };
        await deps.append(record);
      };

      /**
       * Record one completed or failed native model step. Both boundaries carry
       * provider-reported usage; unreported or malformed usage produces no record
       * rather than a fabricated zero. Attribution comes from the matching
       * `session.step.started` message id.
       */
      const handleStepUsage = async (
        event: { id?: unknown },
        data: Record<string, unknown>,
      ): Promise<void> => {
        const sessionID = readString(data.sessionID);
        const assistantMessageID = readString(data.assistantMessageID);
        if (sessionID === undefined || assistantMessageID === undefined) return;
        // Consume before decoding, policy checks or I/O: even a skipped or
        // failed terminal delivered to a non-owning location closes its start.
        const pending = messageAttribution.get(assistantMessageID);
        const attribution = pending?.sessionID === sessionID ? pending : undefined;
        if (attribution) messageAttribution.delete(assistantMessageID);
        const tokens = readTokens(data.tokens);
        if (tokens === undefined) return;
        const enabled = await resolveEnabled(sessionID);
        if (enabled !== true) return;
        await emitSessionRecord(sessionID);

        await appendUsage({
          eventId: readString(event.id),
          sessionID,
          messageID: assistantMessageID,
          providerID: attribution?.providerID ?? "",
          modelID: attribution?.modelID ?? "",
          agent: attribution?.agent ?? "",
          tokens,
          cost: data.cost,
        });
      };

      /**
       * Record one completed or failed native compaction request. The event
       * carries its own reported usage and, on success, the compaction model; the
       * session-message identity is derived the same way the native projector
       * does (`SessionMessage.ID.fromEvent`, core/session/message-updater.ts).
       * Agent is unknown at this boundary and is reported as empty.
       */
      const handleCompactionUsage = async (
        event: { id?: unknown },
        data: Record<string, unknown>,
      ): Promise<void> => {
        const sessionID = readString(data.sessionID);
        if (sessionID === undefined) return;
        const tokens = readTokens(data.tokens);
        if (tokens === undefined) return;
        const enabled = await resolveEnabled(sessionID);
        if (enabled !== true) return;
        await emitSessionRecord(sessionID);

        const eventId = readString(event.id);
        const messageID = eventId === undefined ? "" : eventId.replace(/^evt_/, "msg_");
        const model = asRecord(data.model);
        await appendUsage({
          eventId,
          sessionID,
          messageID,
          providerID: readString(model?.providerID) ?? "",
          modelID: readString(model?.id) ?? "",
          agent: "",
          tokens,
          cost: data.cost,
        });
      };

      const abort = new AbortController();
      const iterator = ctx.event.subscribe({ signal: abort.signal })[Symbol.asyncIterator]();
      let inFlight: Promise<void> | undefined;
      const pump = (async () => {
        try {
          while (!abort.signal.aborted) {
            const next = await iterator.next();
            if (next.done || abort.signal.aborted) break;
            try {
              inFlight = handleEvent(
                next.value as { type?: unknown; id?: unknown; data?: unknown },
              );
              await inFlight;
            } catch (error) {
              // Contain one event's failure; later events are still observed.
              log(
                "warn",
                `collection error: ${error instanceof Error ? error.name : typeof error}`,
              );
            } finally {
              inFlight = undefined;
            }
          }
        } catch {
          // A closed or overflowed native stream ends collection; cleanup aborts it.
        } finally {
          messageAttribution.clear();
          sessionMetadata.clear();
        }
      })();
      void pump;

      return async () => {
        abort.abort();
        try {
          // Drain only the current handler, not a possibly pending iterator.next().
          // The pump already contains and logs handler failures.
          await inFlight?.catch(() => undefined);
          await iterator.return?.();
        } finally {
          messageAttribution.clear();
          sessionMetadata.clear();
          await runtime.release();
        }
      };
    },
  });
}

export const AnalyticsPlugin: Plugin.Plugin = createAnalyticsPlugin();
export default AnalyticsPlugin;
// END_BLOCK_CREATE_ANALYTICS_PLUGIN
