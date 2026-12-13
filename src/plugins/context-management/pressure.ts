// FILE: src/plugins/context-management/pressure.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Observe primary drafts only after local projections for an enabled, owned session.
//   PURPOSE: Implement provider-neutral context-pressure inspection and agent-directed checkpoint admission: measured-versus-estimated-versus-unknown usage, destination-model window recalculation, one stable context_management tool gated by captured enablement, normal permission checks, host-admitted checkpoints with duplicate/recursion protection, and bounded one-shot transition notices that never rewrite earlier messages or start a model turn.
//   SCOPE: Drain all owned registrations even after failure. Steer permission-gated tool checkpoints between steps. Optionally compact initial skill guidance on request copies. Replay pressure notices without rewriting user text or starting a new turn.
//   DEPENDS: [@opencode/plugin, @opencode/plugin/promise/tool, zod, src/lib/agent-tool-contract.ts, src/runtime/context.ts, src/runtime/permissions.ts, ./pressure-contract.ts, ./skill-discovery.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, M-AGENT-TOOL-CONTRACT, DF-CONTEXT-INSPECTION, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   applyContextManagementVisibility - Remove the control surface only for disabled requests owned by this location.
//   PRESSURE_ELEVATED_RATIO - Measured/estimated window ratio that starts the elevated band.
//   PRESSURE_CRITICAL_RATIO - Window ratio that starts the critical band.
//   PRESSURE_NOTICE_MARKER - Stable replay marker.
//   PressureBand - Unknown/normal/elevated/critical pressure band.
//   PressureSource - Measured/estimated/unknown basis for the reported band.
//   PressureModelRef - Provider/model/variant identity used for window recalculation.
//   PressureUsageWindow - Structural host context-usage window.
//   PressureUsage - Structural host context-usage payload.
//   ContextPressureSnapshot - Bounded pressure observation with explicit source and unknowns.
//   PressureProjectionInput - Pure projection inputs.
//   projectPressure - Project a pressure snapshot from reported usage and a destination limit.
//   samePressureModel - Identity comparison for model-switch detection.
//   ContextManagementCheckpointState - Observed checkpoint state for inspection.
//   registerPressure - Register the context_management tool, visibility/notice hook and compaction lifecycle watch; returns the disposer.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-003 - Retain only active runtime contracts and drain owned resources.]
//   PREVIOUS: [C-STEER T-001 - Keep agent checkpoints inside the working turn.]
// END_CHANGE_SUMMARY

import type { Plugin } from "@opencode/plugin";
import type { ToolContext as NativeToolContext } from "@opencode/plugin/promise/tool";
import { ContractInputError, ownedToolResult } from "../../lib/agent-tool-contract.js";
import { disposeAll } from "../../runtime/dispose.js";
import type { NativeSnapshotRuntime } from "../../runtime/context.js";
import { PermissionAbortedError, PermissionDeniedError } from "../../runtime/permissions.js";
import {
  CONTEXT_MANAGEMENT_TOOL_ID,
  contextManagementContract,
  contextManagementResultSchema,
  validateContextManagementToolInput,
} from "./pressure-contract.js";
import { compactSkillDiscovery } from "./skill-discovery.js";

/** Measured/estimated window ratio that starts the elevated band. */
export const PRESSURE_ELEVATED_RATIO = 0.7;
/** Window ratio that starts the critical band. */
export const PRESSURE_CRITICAL_RATIO = 0.9;
/** Stable marker used to avoid duplicate transient notices. */
export const PRESSURE_NOTICE_MARKER = "[vvoc context pressure]";

const CONTROL_AGENT_IDS = new Set(["compaction", "summary", "title", "generate"]);
const MAX_WARNING_CHARS = 240;
const CHECKPOINT_PERMISSION_ACTION = "context_management";

/** Unknown/normal/elevated/critical pressure band. */
export type PressureBand = "unknown" | "normal" | "elevated" | "critical";
/** Measured/estimated/unknown basis for the reported band. */
export type PressureSource = "measured" | "estimated" | "unknown";

/** Provider/model/variant identity used for window recalculation. */
export interface PressureModelRef {
  readonly providerID: string;
  readonly modelID: string;
  readonly variant?: string;
}

/** Structural host context-usage window. */
export interface PressureUsageWindow {
  readonly measured?: number;
  readonly limit?: number;
  readonly compactionTrigger?: number;
  readonly reserve?: number;
  readonly model?: PressureModelRef;
}

/** Structural host context-usage payload. */
export interface PressureUsage {
  readonly estimatedTotal?: number;
  readonly window?: PressureUsageWindow;
}

/** Bounded pressure observation with explicit source and unknowns. */
export interface ContextPressureSnapshot {
  readonly sessionID: string;
  readonly model?: PressureModelRef;
  readonly source: PressureSource;
  readonly band: PressureBand;
  readonly measuredTokens?: number;
  readonly estimatedTokens?: number;
  readonly limitTokens?: number;
  readonly compactionTriggerTokens?: number;
  readonly reserveTokens?: number;
  readonly remainingTokens?: number;
  /** 0..n percentage of the model window; values above 100 are preserved, never clamped away. */
  readonly percentUsed?: number;
  readonly transition: { readonly from: PressureBand; readonly to: PressureBand } | undefined;
  readonly warnings: readonly string[];
}

/** Pure projection inputs. */
export interface PressureProjectionInput {
  readonly sessionID: string;
  readonly model?: PressureModelRef | undefined;
  readonly usage?: PressureUsage | undefined;
  /** Destination-model window resolved independently of a reported old-model window. */
  readonly resolvedLimit?: number | undefined;
  readonly previousBand?: PressureBand | undefined;
}

// START_BLOCK_PRESSURE_PROJECTION
/**
 * Project pressure from host-reported usage without conflating measured and
 * estimated values. A measured value with no positive window for the current
 * destination model stays unknown; a smaller destination window always wins
 * over a window reported for the previous model.
 */
export function projectPressure(input: PressureProjectionInput): ContextPressureSnapshot {
  const warnings: string[] = [];
  const window = input.usage?.window;
  const measured = finiteNonNegative(window?.measured);
  const estimated = finiteNonNegative(input.usage?.estimatedTotal);
  const usageLimit = finitePositive(window?.limit);
  const usageModel = window?.model;
  const model = input.model ?? usageModel;
  const modelSwitch =
    usageModel !== undefined && model !== undefined && !samePressureModel(usageModel, model);
  if (modelSwitch) {
    warnings.push(
      "usage_model_mismatch: host usage was reported for another model; pressure uses the destination model window",
    );
  }

  const resolvedLimit = finitePositive(input.resolvedLimit);
  const limit = resolvedLimit ?? (modelSwitch ? undefined : usageLimit);
  if (limit === undefined) {
    warnings.push(
      measured === undefined
        ? "context_limit_missing: no positive model window is available"
        : "context_limit_missing: host-reported usage has no positive destination-model window",
    );
  }
  if (measured === undefined && estimated === undefined) {
    warnings.push("usage_unavailable: no measured or estimated context usage is available");
  }

  const used = measured ?? estimated;
  const source: PressureSource =
    used === undefined || limit === undefined
      ? "unknown"
      : measured !== undefined
        ? "measured"
        : "estimated";
  const band = pressureBand(
    source,
    measured,
    used,
    limit,
    modelSwitch ? undefined : finitePositive(window?.compactionTrigger),
  );
  const percentUsed = used === undefined || limit === undefined ? undefined : (used / limit) * 100;
  const remainingTokens =
    used === undefined || limit === undefined ? undefined : Math.max(0, limit - used);
  const previousBand = input.previousBand;

  return {
    sessionID: input.sessionID,
    ...(model === undefined ? {} : { model }),
    source,
    band,
    ...(measured === undefined ? {} : { measuredTokens: measured }),
    ...(estimated === undefined ? {} : { estimatedTokens: estimated }),
    ...(limit === undefined ? {} : { limitTokens: limit }),
    ...(modelSwitch || finitePositive(window?.compactionTrigger) === undefined
      ? {}
      : { compactionTriggerTokens: finitePositive(window?.compactionTrigger) }),
    ...(modelSwitch || finitePositive(window?.reserve) === undefined
      ? {}
      : { reserveTokens: finitePositive(window?.reserve) }),
    ...(remainingTokens === undefined ? {} : { remainingTokens }),
    ...(percentUsed === undefined ? {} : { percentUsed }),
    transition:
      previousBand === undefined || previousBand === "unknown" || band === "unknown"
        ? undefined
        : { from: previousBand, to: band },
    warnings: warnings.map((warning) => truncate(warning, MAX_WARNING_CHARS)),
  };
}

/** Identity comparison for model-switch detection. */
export function samePressureModel(
  left: PressureModelRef | undefined,
  right: PressureModelRef | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right;
  return (
    left.providerID === right.providerID &&
    left.modelID === right.modelID &&
    normalizeVariant(left.variant) === normalizeVariant(right.variant)
  );
}

function pressureBand(
  source: PressureSource,
  measured: number | undefined,
  used: number | undefined,
  limit: number | undefined,
  compactionTrigger: number | undefined,
): PressureBand {
  if (source === "unknown" || used === undefined || limit === undefined) return "unknown";
  if (
    source === "measured" &&
    measured !== undefined &&
    compactionTrigger !== undefined &&
    measured >= compactionTrigger
  ) {
    return "critical";
  }
  const ratio = used / limit;
  if (ratio >= PRESSURE_CRITICAL_RATIO) return "critical";
  if (ratio >= PRESSURE_ELEVATED_RATIO) return "elevated";
  return "normal";
}
// END_BLOCK_PRESSURE_PROJECTION

// START_BLOCK_REGISTRATION_TYPES
type PressureEvent = {
  readonly type: string;
  readonly data?: unknown;
};

type HookRegistration = { dispose(): Promise<void> | void };

type PendingCheckpoint =
  | { readonly phase: "requesting" }
  | { readonly phase: "admitted"; readonly inboxID?: string | undefined };

/** Observed checkpoint state exposed by inspection, never a completion claim. */
export interface ContextManagementCheckpointState {
  readonly state: "idle" | "requesting" | "admitted" | "compacting";
  readonly inboxID?: string;
}

interface PressureRuntimeState {
  readonly bands: Map<string, PressureBand>;
  readonly pending: Map<string, PendingCheckpoint>;
  readonly compacting: Set<string>;
}
// END_BLOCK_REGISTRATION_TYPES

// START_BLOCK_REGISTRATION
/**
 * Register one stable control tool plus its per-session visibility and notice
 * hook, and watch host compaction lifecycle events so admitted checkpoints are
 * not re-requested while active. The returned disposer stops only what this
 * registration created; the caller keeps ownership of the shared runtime lease.
 */
export async function registerPressure(
  ctx: Plugin.Context,
  policyFor: (
    sessionID: string,
    readOnly?: boolean,
  ) => Promise<{ enabled: boolean; compactSkillDiscovery: boolean; inspect?: boolean }>,
  runtime: NativeSnapshotRuntime,
): Promise<() => Promise<void>> {
  const state: PressureRuntimeState = {
    bands: new Map(),
    pending: new Map(),
    compacting: new Set(),
  };
  const isEnabled = async (sessionID: string, readOnly = false): Promise<boolean> => {
    try {
      return (await policyFor(sessionID, readOnly)).enabled === true;
    } catch {
      return false;
    }
  };

  const inspect = (sessionID: string, model?: PressureModelRef): Promise<ContextPressureSnapshot> =>
    readPressure(ctx, runtime, sessionID, model);

  const tools: PressureToolRuntime = {
    enabled: isEnabled,
    inspect,
    checkpoint: async (context) => {
      const sessionID = context.sessionID;
      if (state.compacting.has(sessionID)) {
        return {
          status: "busy",
          reason: "compaction_in_progress",
        } satisfies CheckpointOutcome;
      }
      const pending = state.pending.get(sessionID);
      if (pending !== undefined) {
        return {
          status: "duplicate",
          reason:
            pending.phase === "requesting"
              ? "checkpoint_request_in_flight"
              : "checkpoint_already_admitted",
          ...(pending.phase === "admitted" && pending.inboxID !== undefined
            ? { inboxID: pending.inboxID }
            : {}),
        } satisfies CheckpointOutcome;
      }

      state.pending.set(sessionID, { phase: "requesting" });
      let inboxID: string | undefined;
      try {
        await runtime.permissions.guard(
          {
            sessionID,
            action: CHECKPOINT_PERMISSION_ACTION,
            resources: [sessionID],
            metadata: { tool: CONTEXT_MANAGEMENT_TOOL_ID, operation: "checkpoint" },
            ...(context.agent === undefined ? {} : { agent: context.agent }),
          },
          async () => {
            if (
              !(await isEnabled(sessionID)) ||
              context.signal.aborted ||
              controller.signal.aborted
            )
              throw new Error("checkpoint cancelled");
            const result = await ctx.session.compact({
              sessionID,
              // Queue waits for the turn to finish, leaving no step to resume.
              delivery: "steer",
            });
            inboxID = readInboxID(result);
          },
          { signal: context.signal },
        );
      } catch (error) {
        state.pending.delete(sessionID);
        if (error instanceof PermissionDeniedError) {
          return {
            status: "denied",
            reason: "permission_denied",
          } satisfies CheckpointOutcome;
        }
        if (error instanceof PermissionAbortedError) {
          return {
            status: "denied",
            reason: "permission_aborted",
          } satisfies CheckpointOutcome;
        }
        return {
          status: "failed",
          reason: "host_admission_failed",
        } satisfies CheckpointOutcome;
      }
      if (state.pending.has(sessionID))
        state.pending.set(sessionID, {
          phase: "admitted",
          ...(inboxID === undefined ? {} : { inboxID }),
        });
      return {
        status: "admitted",
        completion: "pending",
        ...(inboxID === undefined ? {} : { inboxID }),
      } satisfies CheckpointOutcome;
    },
    checkpointState: (sessionID) => {
      if (state.compacting.has(sessionID)) return { state: "compacting" };
      const pending = state.pending.get(sessionID);
      if (pending?.phase === "requesting") return { state: "requesting" };
      if (pending?.phase === "admitted") {
        return {
          state: "admitted",
          ...(pending.inboxID === undefined ? {} : { inboxID: pending.inboxID }),
        };
      }
      return { state: "idle" };
    },
  };

  let toolRegistration: HookRegistration | undefined;
  const registrations: HookRegistration[] = [];
  let eventLoop: Promise<void> | undefined;
  const controller = new AbortController();

  try {
    if (ctx.tool !== undefined) {
      toolRegistration = await ctx.tool.transform((editor) => {
        editor.add(createContextManagementTool(tools));
      });
    }
    registrations.push(
      await ctx.session.hook("prompt", async (event) => {
        try {
          const id = event.sessionID;
          if (!(await isEnabled(id))) return;
          const { band } = await inspect(id);
          if (band === "unknown") return;
          const previous = state.bands.get(id) ?? "normal";
          state.bands.set(id, band);
          if (pressureRank(band) > pressureRank(previous)) {
            event.metadata = { ...event.metadata, vvocPressure: band };
          }
        } catch {
          // A missing meter never prevents admission.
        }
      }),
    );
    for (const kind of ["context", "generate", "compaction"] as const) {
      registrations.push(
        await ctx.session.hook(kind, async (event) => {
          // A location without the family cannot decide tool visibility. A
          // missing policy still fails closed at execution via isEnabled.
          const policy = await policyFor(event.sessionID).catch(() => undefined);
          if (
            kind === "context" &&
            (!policy?.enabled || policy.inspect === false || isControlAgent(event.agent))
          ) {
            runtime.observations.delete(event.sessionID);
          }
          if (policy === undefined) return;
          if (policy.enabled && policy.compactSkillDiscovery) {
            try {
              compactSkillDiscovery(event.system);
            } catch {
              // Unexpected host shapes must not affect visibility or dispatch.
            }
          }
          const active = !isControlAgent(event.agent) && policy.enabled;
          applyContextManagementVisibility(event.tools, active);
          if (!active) return;
          for (const message of event.messages) {
            const band = message.metadata?.vvocPressure;
            if (message.role !== "user" || (band !== "elevated" && band !== "critical")) continue;
            const text = `${PRESSURE_NOTICE_MARKER} At the start of this turn context pressure was ${band}. At a safe boundary, consider updating state.md and requesting a checkpoint with context_management.`;
            if (Array.isArray(message.content) && !message.content.some((p) => p.text === text)) {
              message.content.push({ type: "text", text });
            }
          }
          if (kind === "context" && policy.inspect !== false) runtime.observations.observe(event);
        }),
      );
    }
    eventLoop = consumePressureEvents(ctx, state, controller.signal);
  } catch (error) {
    await dispose().catch(() => {});
    throw error;
  }
  return dispose;
  async function dispose() {
    if (controller.signal.aborted) return;
    controller.abort();
    await eventLoop?.catch(() => undefined);
    state.bands.clear();
    state.pending.clear();
    state.compacting.clear();
    await disposeAll([
      () => toolRegistration?.dispose(),
      ...registrations.map((r) => () => r.dispose()),
    ]);
  }
}
// END_BLOCK_REGISTRATION

// START_BLOCK_CONTEXT_NOTICES

/**
 * Keep the stable tool definition model-visible only for enabled sessions.
 * Disabled sessions have the tool removed from this request's copy; the one
 * registered definition itself is never torn down for another family.
 */
export function applyContextManagementVisibility(
  tools: Record<string, unknown> | undefined,
  enabled: boolean,
): void {
  if (tools === undefined) return;
  if (!enabled) {
    delete tools[CONTEXT_MANAGEMENT_TOOL_ID];
    return;
  }
}

function isControlAgent(agent: string | undefined): boolean {
  return agent !== undefined && CONTROL_AGENT_IDS.has(agent);
}

function pressureRank(band: PressureBand): number {
  switch (band) {
    case "normal":
      return 1;
    case "elevated":
      return 2;
    case "critical":
      return 3;
    default:
      return 0;
  }
}

// END_BLOCK_CONTEXT_NOTICES

// START_BLOCK_TOOL
interface PressureToolRuntime {
  readonly enabled: (sessionID: string, readOnly: boolean) => Promise<boolean>;
  readonly inspect: (
    sessionID: string,
    model?: PressureModelRef,
  ) => Promise<ContextPressureSnapshot>;
  readonly checkpoint: (context: NativeToolContext) => Promise<CheckpointOutcome>;
  readonly checkpointState: (sessionID: string) => ContextManagementCheckpointState;
}

type CheckpointOutcome =
  | {
      readonly status: "admitted";
      readonly completion: "pending";
      readonly inboxID?: string;
    }
  | {
      readonly status: "duplicate";
      readonly reason: string;
      readonly inboxID?: string;
    }
  | { readonly status: "busy"; readonly reason: string }
  | { readonly status: "denied"; readonly reason: string }
  | { readonly status: "failed"; readonly reason: string };

function createContextManagementTool(tools: PressureToolRuntime) {
  return {
    name: CONTEXT_MANAGEMENT_TOOL_ID,
    description: contextManagementContract.description,
    input: contextManagementContract.runtimeSchema,
    output: contextManagementResultSchema,
    options: { codemode: false },
    async execute(rawArgs: unknown, context: NativeToolContext) {
      const validation = validateContextManagementToolInput(rawArgs);
      if (!validation.ok) {
        throw new ContractInputError(CONTEXT_MANAGEMENT_TOOL_ID, validation.issues ?? []);
      }
      if (!(await tools.enabled(context.sessionID, validation.data?.action === "inspect"))) {
        throw new Error(
          "context_management is disabled by the captured policy bound to this session.",
        );
      }
      const parsed = validation.data;
      if (parsed === undefined) {
        throw new ContractInputError(CONTEXT_MANAGEMENT_TOOL_ID, validation.issues ?? []);
      }
      const action = parsed.action;
      const payload =
        action === "inspect"
          ? {
              tool: CONTEXT_MANAGEMENT_TOOL_ID,
              action,
              status: "ok",
              pressure: await tools.inspect(context.sessionID),
              checkpoint: tools.checkpointState(context.sessionID),
            }
          : {
              tool: CONTEXT_MANAGEMENT_TOOL_ID,
              action,
              ...(await tools.checkpoint(context)),
            };
      return ownedToolResult(JSON.stringify(payload), {
        title: `context_management: ${action}`,
      });
    },
  };
}
// END_BLOCK_TOOL

// START_BLOCK_PRESSURE_READ
async function readPressure(
  ctx: Plugin.Context,
  runtime: NativeSnapshotRuntime,
  sessionID: string,
  modelHint?: PressureModelRef,
): Promise<ContextPressureSnapshot> {
  let model = modelHint;
  if (model === undefined) {
    try {
      model = readPressureModel((await ctx.session.get({ sessionID }))?.model);
    } catch {
      // Unknown session identity is surfaced through the pressure warnings below.
    }
  }

  let client: Awaited<ReturnType<NativeSnapshotRuntime["client"]>> | undefined;
  try {
    client = await runtime.client();
  } catch {
    client = undefined;
  }

  let usage: PressureUsage | undefined;
  if (client !== undefined) {
    try {
      usage = readPressureUsage(
        await client.experimental.session.contextUsage({
          sessionID,
          topItems: 1,
          includeText: false,
        }),
      );
    } catch {
      usage = undefined;
    }
  }

  let resolvedLimit: number | undefined;
  if (
    client !== undefined &&
    model !== undefined &&
    usage?.window?.model !== undefined &&
    !samePressureModel(usage.window.model, model)
  ) {
    // A model switch must not reuse the previous model's reported window.
    resolvedLimit = await resolveModelLimit(ctx, client, model);
  }

  return projectPressure({
    sessionID,
    ...(model === undefined ? {} : { model }),
    ...(usage === undefined ? {} : { usage }),
    ...(resolvedLimit === undefined ? {} : { resolvedLimit }),
  });
}

function readPressureUsage(raw: unknown): PressureUsage | undefined {
  const record = isRecord(raw) && isRecord(raw.data) ? raw.data : raw;
  if (!isRecord(record)) return undefined;
  const window = isRecord(record.window) ? record.window : undefined;
  const parsedWindow =
    window === undefined
      ? undefined
      : {
          ...(finiteNonNegative(window.measured) === undefined
            ? {}
            : { measured: finiteNonNegative(window.measured) }),
          ...(finitePositive(window.limit) === undefined
            ? {}
            : { limit: finitePositive(window.limit) }),
          ...(finitePositive(window.compactionTrigger) === undefined
            ? {}
            : { compactionTrigger: finitePositive(window.compactionTrigger) }),
          ...(finitePositive(window.reserve) === undefined
            ? {}
            : { reserve: finitePositive(window.reserve) }),
          ...(readPressureModel(window.model) === undefined
            ? {}
            : { model: readPressureModel(window.model) }),
        };
  return {
    ...(finiteNonNegative(record.estimatedTotal) === undefined
      ? {}
      : { estimatedTotal: finiteNonNegative(record.estimatedTotal) }),
    ...(parsedWindow === undefined ? {} : { window: parsedWindow }),
  };
}

async function resolveModelLimit(
  ctx: Plugin.Context,
  client: Awaited<ReturnType<NativeSnapshotRuntime["client"]>>,
  model: PressureModelRef,
): Promise<number | undefined> {
  let rows: readonly unknown[];
  try {
    const locationDirectory = ctx.location?.directory;
    const result = await client.model.list(
      typeof locationDirectory === "string"
        ? { location: { directory: locationDirectory } }
        : undefined,
    );
    rows = Array.isArray(result.data) ? result.data : [];
  } catch {
    return undefined;
  }
  for (const row of rows) {
    if (!isRecord(row)) continue;
    const providerID = readString(row.providerID);
    const modelID = readString(row.id) ?? readString(row.modelID);
    if (providerID !== model.providerID || modelID !== model.modelID) continue;
    if (!isRecord(row.limit)) return undefined;
    const context = finitePositive(row.limit.context);
    const input = finitePositive(row.limit.input);
    return context && input ? Math.min(context, input) : (context ?? input);
  }
  return undefined;
}

function readPressureModel(value: unknown): PressureModelRef | undefined {
  if (!isRecord(value)) return undefined;
  const providerID = readString(value.providerID);
  const modelID = readString(value.id) ?? readString(value.modelID);
  if (providerID === undefined || modelID === undefined) return undefined;
  const variant = readString(value.variant);
  return { providerID, modelID, ...(variant === undefined ? {} : { variant }) };
}

function readInboxID(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  return readString(value.id);
}
// END_BLOCK_PRESSURE_READ

// START_BLOCK_EVENTS
function consumePressureEvents(
  ctx: Plugin.Context,
  state: PressureRuntimeState,
  signal: AbortSignal,
): Promise<void> {
  return (async () => {
    try {
      for await (const rawEvent of ctx.event.subscribe({ signal })) {
        if (signal.aborted) return;
        observePressureEvent(rawEvent as PressureEvent, state);
      }
    } catch {
      // An unsupported or closed event stream degrades duplicate protection only.
    }
  })();
}

function observePressureEvent(event: PressureEvent, state: PressureRuntimeState): void {
  const data = isRecord(event.data) ? event.data : undefined;
  const sessionID = data === undefined ? undefined : readString(data.sessionID);
  if (sessionID === undefined) return;
  switch (event.type) {
    case "session.inbox.cancelled": {
      const current = state.pending.get(sessionID);
      if (current?.phase === "admitted" && current.inboxID && current.inboxID === data?.inboxID) {
        state.pending.delete(sessionID);
      }
      return;
    }
    case "session.compaction.started": {
      state.compacting.add(sessionID);
      if (state.pending.has(sessionID)) {
        state.pending.set(sessionID, { phase: "admitted" });
      }
      return;
    }
    case "session.compaction.ended":
    case "session.deleted":
      state.bands.delete(sessionID);
      state.compacting.delete(sessionID);
      state.pending.delete(sessionID);
      return;
    case "session.compaction.failed": {
      state.compacting.delete(sessionID);
      state.pending.delete(sessionID);
      return;
    }
    default:
      return;
  }
}
// END_BLOCK_EVENTS

function finiteNonNegative(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function finitePositive(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function normalizeVariant(value: string | undefined): string {
  return value === undefined || value.length === 0 ? "" : value;
}

function truncate(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
