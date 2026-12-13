// FILE: src/lib/context-diff.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Compare the two latest reported prompts and estimate intervening indexed history.
//   SCOPE: Matching session, sequence and prompt only. No raw fields, persistence, dispatch or attribution of cache causes.
//   DEPENDS: [@opencode/client, ./context-inspect.ts]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   readContextDiff - Compare reported steps and independently bounded metadata evidence.
//   formatContextDiff - Render the three distinct evidence sources.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-INSPECT-DIFF T-001 - Add active context comparison.]
// END_CHANGE_SUMMARY

import type {
  OpenCodeClient,
  SessionContextUsageRawInfo,
  SessionContextUsageStep,
} from "@opencode/client";
import { contextCategory } from "./context-inspect.js";

type Changes = { model: boolean; system: boolean; tools: boolean };
const count = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

function step(s: SessionContextUsageStep | undefined) {
  if (!s || !count(s.seq) || !count(s.prompt) || !s.prompt) return null;
  return {
    seq: s.seq,
    prompt: s.prompt,
    cacheRead: count(s.cacheRead) ? s.cacheRead : null,
    cacheWrite: count(s.cacheWrite) ? s.cacheWrite : null,
  };
}

// Host step markers precede their assistant output. That output and its
// results contribute to the NEXT prompt; the newest answer does not.
function interval(raw: SessionContextUsageRawInfo, from: string, to: string) {
  if (
    typeof from !== "string" ||
    !from ||
    typeof to !== "string" ||
    !to ||
    from === to ||
    !Array.isArray(raw.parts)
  )
    return null;
  let start = -1,
    end = -1;
  for (const [i, p] of raw.parts.entries()) {
    if (!p || p.index !== i) return null;
    const id = p.ref?.messageID;
    if (id !== from && id !== to) continue;
    if (p.slot !== "messages" || (p.role !== "assistant" && p.role !== "tool")) return null;
    // Every native message is projected as one contiguous block.
    if ((id === from ? start : end) !== -1 && raw.parts[i - 1]?.ref?.messageID !== id) return null;
    if (id === from) {
      if (end !== -1) return null;
      if (start === -1) {
        if (p.role !== "assistant") return null;
        start = i;
      }
    } else if (end === -1) {
      if (start === -1 || p.role !== "assistant") return null;
      end = i;
    }
  }
  if (start < 0 || end <= start) return null;
  const buckets = new Map<string, number>();
  let estimatedTokens = 0;
  for (const p of raw.parts.slice(start, end)) {
    if (p.slot !== "messages" || !count(p.tokens) || !count(estimatedTokens + p.tokens))
      return null;
    estimatedTokens += p.tokens;
    const category = contextCategory(p.category);
    buckets.set(category, (buckets.get(category) ?? 0) + p.tokens);
  }
  return {
    estimatedTokens,
    categories: Array.from(buckets, ([category, tokens]) => ({ category, tokens })).sort(
      (a, b) => b.tokens - a.tokens,
    ),
  };
}

// START_BLOCK_COMPARE
export async function readContextDiff(
  client: OpenCodeClient,
  sessionID: string,
  changes?: Changes,
) {
  const opts = { signal: AbortSignal.timeout(15000) };
  const usage = await client.experimental.session.contextUsage(
    { sessionID, topItems: 1, includeText: false },
    opts,
  );
  if (usage.sessionID !== sessionID || !Array.isArray(usage.steps) || !count(usage.throughSeq))
    return;
  const a = usage.steps.at(-2),
    b = usage.steps.at(-1);
  const latest = step(b);
  const earlier = step(a);
  if (latest && latest.seq > usage.throughSeq) return;
  const previous = latest && earlier && earlier.seq < latest.seq ? earlier : null;
  const delta =
    previous && latest
      ? {
          prompt: latest.prompt - previous.prompt,
          cacheRead:
            latest.cacheRead !== null && previous.cacheRead !== null
              ? latest.cacheRead - previous.cacheRead
              : null,
          cacheWrite:
            latest.cacheWrite !== null && previous.cacheWrite !== null
              ? latest.cacheWrite - previous.cacheWrite
              : null,
        }
      : null;
  let history: ReturnType<typeof interval> = null;
  if (delta && a && b) {
    try {
      const raw = await client.experimental.session.contextRaw(
        { sessionID, includePrompt: false },
        opts,
      );
      if (
        raw.sessionID === sessionID &&
        raw.throughSeq === usage.throughSeq &&
        raw.measuredPrompt === latest?.prompt &&
        usage.window?.measured === latest?.prompt
      )
        history = interval(raw, a.messageID, b.messageID);
    } catch {
      /* The reported pair is usable without a matching index. */
    }
  }
  const measured = usage.window?.measured;
  const estimated = usage.estimatedTotal;
  if (!latest && !count(estimated) && (!count(measured) || !measured)) return;
  return {
    previous,
    latest,
    delta,
    history,
    window: {
      measured: count(measured) && measured ? measured : null,
      estimated: count(estimated) ? estimated : null,
    },
    hookChanges: changes
      ? { model: changes.model, system: changes.system, tools: changes.tools }
      : null,
  };
}
// END_BLOCK_COMPARE

export function formatContextDiff(
  report: NonNullable<Awaited<ReturnType<typeof readContextDiff>>>,
) {
  const { previous, latest, delta, history, window, hookChanges } = report;
  const missing = "unavailable";
  const signed = (n: number | null) => (n === null ? missing : n > 0 ? `+${n}` : String(n));
  return [
    "Reported steps · active window",
    ...(previous && latest && delta
      ? [
          `  Sequence  ${previous.seq} → ${latest.seq}`,
          ...(["prompt", "cacheRead", "cacheWrite"] as const).map(
            (k) =>
              `  ${k}  ${previous[k] ?? missing} → ${latest[k] ?? missing} (${signed(delta[k])})`,
          ),
        ]
      : [
          `  Comparison unavailable · need two reported steps. Latest prompt ${latest?.prompt ?? missing}`,
        ]),
    `Current window · measured ${window.measured ?? missing} · estimated ${window.estimated ?? missing}`,
    "Intervening history · estimated tokens, not a breakdown of the measured delta",
    ...(history ? history.categories.map((c) => `  ${c.category}  ${c.tokens}`) : [`  ${missing}`]),
    "Last two VVOC hooks · not necessarily the reported steps",
    ...(hookChanges
      ? (["model", "system", "tools"] as const).map(
          (k) => `  ${k}  ${hookChanges[k] ? "changed" : "unchanged"}`,
        )
      : [`  ${missing}`]),
  ].join("\n");
}
