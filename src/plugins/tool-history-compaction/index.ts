import { Plugin } from "@opencode/plugin";
import { isVvocPluginEnabled } from "../../lib/plugin-toggle-config.js";
import {
  acquireNativeSnapshotRuntime,
  type NativeSnapshotContext,
  type NativeSnapshotRuntime,
} from "../../runtime/context.js";
import { withRegistrations } from "../../runtime/dispose.js";
import type { FamilySettingsView } from "../../runtime/session-settings.js";
import {
  parseToolHistoryCompactionEntry,
  type ResolvedToolHistoryCompactionEntry,
} from "./config.js";
import { compactMessages } from "./transform.js";

const MAX_LOG_CHARS = 500;

/** Resolved per-family compaction policy. */
export type ToolHistoryCompactionPolicy =
  | { readonly enabled: false }
  | { readonly enabled: true; readonly config: ResolvedToolHistoryCompactionEntry["config"] };

/** Bounded credential-safe diagnostic event. */
export interface ToolHistoryCompactionDiagnostic {
  readonly level: "warn" | "info";
  readonly message: string;
  readonly extra?: Readonly<Record<string, unknown>>;
}

export interface ToolHistoryCompactionPluginOptions {
  /** Test-only injectable runtime acquisition. Default acquires the real shared runtime. */
  acquireRuntime?: (ctx: NativeSnapshotContext) => Promise<NativeSnapshotRuntime>;
  /** Test-only diagnostic sink override; defaults to the console sink. */
  log?: (event: ToolHistoryCompactionDiagnostic) => void;
  /** Only the aggregate also installs the cache-stable context manager. */
  aggregate?: boolean;
}

/** Bounded credential-safe console diagnostic. */
function createConsoleLog(): (event: ToolHistoryCompactionDiagnostic) => void {
  return (event) => {
    const line = `[tool-history-compaction][${event.level}] ${event.message}`;
    console.error(line.length > MAX_LOG_CHARS ? `${line.slice(0, MAX_LOG_CHARS)}…` : line);
  };
}

/**
 * Resolve the family-settings compaction policy for one session: plugin
 * toggle and entry detail resolve from the projected family configuration.
 * Unresolvable settings compact nothing.
 */
async function resolvePolicy(
  runtime: NativeSnapshotRuntime,
  sessionID: string,
  log: (event: ToolHistoryCompactionDiagnostic) => void,
  aggregate = false,
): Promise<ToolHistoryCompactionPolicy | undefined> {
  let view: FamilySettingsView | undefined;
  try {
    view = await runtime.settings.configFor(sessionID);
  } catch {
    return undefined;
  }
  if (view === undefined) return undefined;
  if (aggregate && isVvocPluginEnabled(view.vvoc, "context-management")) return { enabled: false };
  if (!isVvocPluginEnabled(view.vvoc, "tool-history-compaction")) return { enabled: false };
  try {
    const entry = parseToolHistoryCompactionEntry(view.vvoc.plugins?.["tool-history-compaction"]);
    return { enabled: entry.enabled, config: entry.config };
  } catch {
    // A corrupt entry is unknown policy, never a silent rewrite with defaults.
    log({ level: "warn", message: "family compaction config could not be resolved; skipping" });
    return undefined;
  }
}

/**
 * Read an epoch-millisecond time from a native session message timestamp. The
 * host's generated client type declares `time.created` as a number, while the
 * decoded Effect `DateTime.Utc` value also exposes epoch milliseconds; accept
 * both so correlation survives either representation.
 */
function readTimeValue(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object" && value !== null) {
    const record = value as { epochMilliseconds?: unknown; epochMillis?: unknown };
    if (typeof record.epochMilliseconds === "number" && Number.isFinite(record.epochMilliseconds)) {
      return record.epochMilliseconds;
    }
    if (typeof record.epochMillis === "number" && Number.isFinite(record.epochMillis)) {
      return record.epochMillis;
    }
  }
  return undefined;
}

function readRecencyTime(message: unknown): number | undefined {
  if (typeof message !== "object" || message === null) return undefined;
  const time = (message as { time?: unknown }).time;
  if (typeof time !== "object" || time === null) return undefined;
  const record = time as { completed?: unknown; created?: unknown; streamed?: unknown };
  for (const value of [record.completed, record.created, record.streamed]) {
    const parsed = readTimeValue(value);
    if (parsed !== undefined) return parsed;
  }
  return undefined;
}

/**
 * Correlate native stored-message recency by message id. The dispatched AI
 * context carries no time, so the authenticated client's `session.context`
 * (the same post-compaction history the request was built from) supplies the
 * trustworthy id-to-time mapping. The read is fresh on every request because a
 * running turn's stored timestamps can still change. Failures degrade to no
 * correlation, which falls back to deterministic array-position ordering.
 */
async function fetchMessageTimes(
  runtime: NativeSnapshotRuntime,
  sessionID: string,
): Promise<Map<string, number>> {
  const times = new Map<string, number>();
  try {
    const client = await runtime.client();
    const messages = await client.session.context({ sessionID });
    for (const message of messages) {
      if (typeof message !== "object" || message === null) continue;
      const id = (message as { id?: unknown }).id;
      if (typeof id !== "string") continue;
      const time = readRecencyTime(message);
      if (time !== undefined) times.set(id, time);
    }
  } catch {
    // Unavailable correlation degrades to no times; callers use array order.
  }
  return times;
}

/** Native plugin factory; the default export acquires the real shared runtime. */
export function createToolHistoryCompactionPlugin(
  options: ToolHistoryCompactionPluginOptions = {},
): Plugin.Plugin {
  return Plugin.define({
    id: "vvoc.tool-history-compaction",
    setup: async (ctx) => {
      const runtime = await (options.acquireRuntime ?? acquireNativeSnapshotRuntime)(ctx);
      return withRegistrations(runtime, async (own) => {
        const log = options.log ?? createConsoleLog();

        const registration = await ctx.session.hook("context", async (event) => {
          try {
            const sessionID = String(event.sessionID);
            const policy = await resolvePolicy(runtime, sessionID, log, options.aggregate);
            if (policy === undefined || !policy.enabled) return;
            const messages = event.messages;
            if (!Array.isArray(messages)) return;
            // Each row contributes at most one logical message; unknown rows are protected.
            if (messages.length <= Math.max(1, policy.config.protectRecentMessages)) return;
            const times = await fetchMessageTimes(runtime, sessionID);
            compactMessages(messages, policy.config, times);
          } catch (error) {
            // Compaction must never fail a request; report a bounded diagnostic only.
            log({
              level: "warn",
              message: "compaction pass failed",
              extra: { error: error instanceof Error ? error.name : typeof error },
            });
          }
        });

        own(registration);
      });
    },
  });
}

export const ToolHistoryCompactionPlugin: Plugin.Plugin = createToolHistoryCompactionPlugin();
export default ToolHistoryCompactionPlugin;
