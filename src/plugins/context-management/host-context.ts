// FILE: src/plugins/context-management/host-context.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Read a session's selected model, catalog row and text-free context evidence from OpenCode.
//   SCOPE: Resolve explicit, named-agent and default-agent selections. Only idle uses the optional location default. Never cache observations or decide whether to compact. Keep estimates, measurements and cache reads distinct.
//   DEPENDS: [@opencode/plugin, src/runtime/context.ts, src/runtime/types.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   acquireClient - Acquire lazily without failing the host hook.
//   NativeClient - Authenticated runtime client.
//   ContextUsage - Selected fields of a host usage response, never transcript text.
//   readSession - Resolve the current model and root and idle signals.
//   readModels - Read the location catalog without caching it.
//   findModel - Match provider and model ID, independently of request variants.
//   readUsage - Read measured and estimated tokens separately, without content.
//   readModel - Normalize native and compatibility model references.
//   sameModel - Compare explicit selections including variant.
//   sameModelIdentity - Compare provider and model only.
//   isControlAgent - Recognize internal work rather than a primary turn.
//   isRecord - Narrow a host object.
//   readString - Require a nonempty string.
//   finitePositive - Require a finite positive value.
//   finiteNonNegative - Preserve measured zero.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-CONTEXT-READINGS T-001 - Share observations, never policy or persistent state.]
// END_CHANGE_SUMMARY

import type { Plugin } from "@opencode/plugin";
import type { NativeSnapshotRuntime } from "../../runtime/context.js";
import type { ModelSelection } from "../../runtime/types.js";

export type NativeClient = Awaited<ReturnType<NativeSnapshotRuntime["client"]>>;
export interface ContextUsage {
  readonly estimatedTotal?: number;
  readonly cacheRead?: number;
  readonly window?: {
    readonly measured?: number;
    readonly limit?: number;
    readonly compactionTrigger?: number;
    readonly reserve?: number;
    readonly model?: ModelSelection;
  };
}

export function readModel(raw: unknown): ModelSelection | undefined {
  if (!isRecord(raw)) return;
  const providerID = readString(raw.providerID);
  const modelID = readString(raw.id) ?? readString(raw.modelID);
  const variant = readString(raw.variant);
  if (providerID && modelID) return { providerID, modelID, ...(variant && { variant }) };
}

export function sameModelIdentity(a: ModelSelection, b: ModelSelection) {
  return a.providerID === b.providerID && a.modelID === b.modelID;
}

export function sameModel(a: ModelSelection, b: ModelSelection) {
  return sameModelIdentity(a, b) && (a.variant ?? "") === (b.variant ?? "");
}

export async function acquireClient(
  runtime: NativeSnapshotRuntime,
): Promise<NativeClient | undefined> {
  try {
    return await runtime.client();
  } catch {
    return undefined;
  }
}

export async function readSession(
  ctx: Plugin.Context,
  sessionID: string,
  fallback: "location" | "usage",
) {
  try {
    const info = await ctx.session.get({ sessionID });
    const location = { directory: ctx.location.directory };
    let selected = info.model;
    if (!selected) {
      if (info.agent) {
        selected = (await ctx.agent.get({ agentID: info.agent, location })).data.model;
      } else {
        // Agent.list puts the host-selected default first, not necessarily "build".
        const [agent] = (await ctx.agent.list({ location })).data;
        if (agent && !agent.hidden && agent.mode !== "subagent") selected = agent.model;
      }
    }
    // Pressure can use the last reported step. A location default may reflect
    // another session. Idle retains its independent selection and cache checks.
    if (!selected && fallback === "location")
      selected = (await ctx.model.default({ location })).data ?? undefined;
    return {
      model: readModel(selected),
      explicit: !!info.model,
      root: !readString(info.parentID) && !readString(info.fork?.sessionID),
      idleAt: finiteNonNegative(info.time?.idle),
    };
  } catch {
    return undefined;
  }
}

export async function readModels(
  client: NativeClient,
  ctx: Plugin.Context,
): Promise<readonly unknown[]> {
  try {
    const directory = ctx.location?.directory;
    const { data } = await client.model.list(
      typeof directory === "string" ? { location: { directory } } : undefined,
    );
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function findModel(rows: readonly unknown[], model: ModelSelection) {
  for (const row of rows) {
    const ref = readModel(row);
    if (ref && sameModelIdentity(ref, model) && isRecord(row)) return row;
  }
}

export async function readUsage(
  client: NativeClient,
  sessionID: string,
): Promise<ContextUsage | undefined> {
  try {
    const raw: unknown = await client.experimental.session.contextUsage({
      sessionID,
      topItems: 1,
      includeText: false,
    });
    const usage = isRecord(raw) && isRecord(raw.data) ? raw.data : raw;
    if (!isRecord(usage)) return;
    const window = isRecord(usage.window) ? usage.window : undefined;
    const last = isRecord(usage.cache) && isRecord(usage.cache.last) ? usage.cache.last : undefined;
    return {
      estimatedTotal: finiteNonNegative(usage.estimatedTotal),
      cacheRead: finiteNonNegative(last?.cacheRead),
      window: window && {
        measured: finiteNonNegative(window.measured),
        limit: finitePositive(window.limit),
        compactionTrigger: finitePositive(window.compactionTrigger),
        reserve: finitePositive(window.reserve),
        model: readModel(window.model),
      },
    };
  } catch {
    return undefined;
  }
}

const controls = new Set(["compaction", "summary", "title", "generate"]);
export function isControlAgent(agent: string | undefined) {
  return agent !== undefined && controls.has(agent);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function readString(value: unknown) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
export function finiteNonNegative(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}
export function finitePositive(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}
