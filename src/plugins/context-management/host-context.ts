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
