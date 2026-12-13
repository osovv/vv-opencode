// FILE: src/lib/context-inspect.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Share only recognized native category names with active-step comparison.
//   PURPOSE: Share metadata-only context usage analysis between the TUI and CLI.
//   SCOPE: Bound and allowlist source labels, estimates and recent counters for a matching session. No message bodies, arbitrary item labels, client errors or host lifecycle.
//   DEPENDS: [none]
//   LINKS: [M-CLI-COMMANDS, M-PLUGIN-CONTEXT-TUI, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS, V-M-PLUGIN-CONTEXT-TUI]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   contextCategory - Check a native category without exposing the mutable allowlist.
//   ContextComposition - Host reconstruction and recent step evidence.
//   readInspectUsage - Project session usage and window independently of the plugin RPC.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-INSPECT-DIFF T-001 - Share category projection with diff.]
// END_CHANGE_SUMMARY

/** Metadata-only projection, kept separate from measured occupancy. */
export type ContextComposition = {
  source: "live" | "estimated" | undefined;
  system: readonly { label: string; tokens: number | undefined }[];
  omitted: number;
  toolTokens: number | undefined;
  buckets: readonly { label: string; tokens: number | undefined }[];
  steps: readonly {
    prompt: number | undefined;
    cacheRead: number | undefined;
    cacheWrite: number | undefined;
    delta: number | undefined;
  }[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// START_BLOCK_HOST_COMPOSITION
const BUCKETS = new Set([
  "codemode",
  "files",
  "shell",
  "agents",
  "media",
  "compaction",
  "notices",
  "skills",
  "agents_global",
  "agents_local",
  "mcp",
  "cm_catalog",
  "baseline",
  "reasoning",
  "chat",
]);

export function contextCategory(value: unknown): string {
  return typeof value === "string" && BUCKETS.has(value) ? value : "other";
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

function sourceLabel(part: Record<string, unknown>): string {
  const source = part.source;
  if (source === "core/instructions" || source === "core/cwd-instructions") {
    const file = typeof part.label === "string" ? part.label.slice(-256).split(/[\\/]/).pop() : "";
    return file && /^[\w.-]{1,60}\.[\w-]{1,10}$/.test(file) ? `${source}: ${file}` : source;
  }
  return typeof source === "string" && /^(core|agent|plugin|api)\/[\w.-]{1,64}$/.test(source)
    ? source
    : "other";
}

function definitionTokens(tools: unknown, live: boolean): number | undefined {
  // The host fallback emits [] even when tool selection was unavailable.
  if (!Array.isArray(tools) || (!live && !tools.length) || tools.length > 4096) return undefined;
  let total = 0;
  for (const tool of tools) {
    const tokens = isRecord(tool) ? count(tool.tokens) : undefined;
    if (tokens === undefined) return undefined;
    total += tokens;
  }
  return count(total);
}

export async function readInspectUsage(sessionID: string, read: () => Promise<unknown>) {
  try {
    const usage = await read();
    if (!isRecord(usage) || usage.sessionID !== sessionID) return undefined;
    const prompt = isRecord(usage.prompt) ? usage.prompt : undefined;
    const source =
      prompt?.source === "live" || prompt?.source === "estimated" ? prompt.source : undefined;
    const parts = Array.isArray(prompt?.system) ? prompt.system : [];
    const system = parts
      .slice(0, 16)
      .filter(isRecord)
      .map((part) => ({
        label: sourceLabel(part),
        tokens: count(part.tokens),
      }));
    const toolTokens = definitionTokens(prompt?.tools, source === "live");
    const buckets: ContextComposition["buckets"][number][] = [];
    if (Array.isArray(usage.buckets)) {
      for (const row of usage.buckets.slice(0, BUCKETS.size)) {
        if (isRecord(row) && typeof row.id === "string" && BUCKETS.has(row.id)) {
          buckets.push({ label: row.id, tokens: count(row.tokens) });
        }
      }
    }
    const recent = Array.isArray(usage.steps)
      ? usage.steps.slice(-2).map((step) => {
          const row = isRecord(step) ? step : {};
          return {
            prompt: count(row.prompt),
            cacheRead: count(row.cacheRead),
            cacheWrite: count(row.cacheWrite),
            delta:
              typeof row.delta === "number" && Number.isSafeInteger(row.delta)
                ? row.delta
                : undefined,
          };
        })
      : [];
    // Never relabel a previous step as the latest when the latter is malformed.
    const steps: ContextComposition["steps"][number][] = [];
    for (const step of recent) {
      if (
        step.prompt === undefined &&
        step.cacheRead === undefined &&
        step.cacheWrite === undefined
      )
        steps.length = 0;
      else steps.push(step);
    }
    const window = isRecord(usage.window) ? usage.window : {};
    const estimated = count(usage.estimatedTotal);
    const measured = count(window.measured) || undefined;
    const limit = count(window.limit) || undefined;
    const trigger = count(window.compactionTrigger) || undefined;
    const composition: ContextComposition | undefined =
      system.some((row) => row.tokens !== undefined || row.label !== "other") ||
      buckets.length ||
      steps.length ||
      toolTokens !== undefined
        ? { source, system, omitted: parts.length - system.length, toolTokens, buckets, steps }
        : undefined;
    if (!composition && estimated === undefined && !measured && !limit && !trigger)
      return undefined;
    const ref = isRecord(window.model) ? window.model : undefined;
    const model =
      ref && typeof ref.providerID === "string" && typeof ref.id === "string"
        ? {
            providerID: ref.providerID,
            id: ref.id,
            ...(typeof ref.variant === "string" ? { variant: ref.variant } : {}),
          }
        : undefined;
    return { composition, estimated, measured, limit, trigger, model };
  } catch {
    return undefined;
  }
}
// END_BLOCK_HOST_COMPOSITION
