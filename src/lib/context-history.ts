// FILE: src/lib/context-history.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Count hosted results in the assistant role only at the native adjacent result wire position.
//   PURPOSE: Rank estimated active tool history for a single session.
//   SCOPE: Join native metadata by message and part, rank tool, call and heuristic shell-family estimates, expose only fixed labels, ordinals and counts. No prompt, provider dispatch, writes or raw failures.
//   DEPENDS: [@opencode/client]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   readContextHistory - Read and project matching active tool metadata.
//   formatContextHistory - Render standalone estimates and coverage.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-SESSION-DIAGNOSTICS T-001 - Profile active tool calls and results.]
// END_CHANGE_SUMMARY

import type { OpenCodeClient, SessionContextUsageRawPart } from "@opencode/client";

const tools = new Set([
  "read",
  "edit",
  "write",
  "grep",
  "glob",
  "ls",
  "list",
  "patch",
  "apply_patch",
  "hashline_edit",
  "str_replace_editor",
  "shell",
  "bash",
  "execute",
  "skill",
  "subagent",
  "task",
  "question",
  "web_search",
  "web_fetch",
  "context_management",
]);
const prefixes = [
  "git diff",
  "git status",
  "git log",
  "git show",
  "git grep",
  "rg",
  "grep",
  "bun test",
  "bun run",
  "cat",
  "sed",
  "ls",
  "find",
  "head",
  "tail",
  "wc",
];

function commandFamily(title: string) {
  if (typeof title !== "string") return "other";
  return prefixes.find((p) => title === p || title.startsWith(`${p} `)) ?? "other";
}

function counts() {
  return {
    calls: 0,
    resultParts: 0,
    callChars: 0,
    resultChars: 0,
    estimatedCallTokens: 0,
    estimatedResultTokens: 0,
    estimatedTokens: 0,
  };
}
type Counts = ReturnType<typeof counts>;
type Call = Counts & { tool: string; ordinal: number; family?: string };

function present(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

// START_BLOCK_ACTIVE_HISTORY
function profile(parts: SessionContextUsageRawPart[], top: number) {
  const totals = counts();
  const groups = new Map<string, Counts>();
  const calls = new Map<string, { name: string; call: Call; hostedResult?: string }>();
  const families = new Map<string, Counts>();
  let skippedParts = 0;

  // Native wire order places the assistant call before its zero or more tool parts.
  for (const part of parts) {
    if (!part || typeof part !== "object") {
      skippedParts++;
      continue;
    }
    const { slot, role, ref, tokens, chars } = part;
    if (slot === "tools" || slot === "system") continue;
    if (role !== "tool" && ref?.toolName === undefined && ref?.partID === undefined) {
      if (
        role === "assistant" &&
        ["files", "shell", "agents", "codemode", "skills", "mcp", "media"].includes(part.category)
      )
        skippedParts++;
      continue;
    }
    if (
      slot !== "messages" ||
      (role !== "assistant" && role !== "tool") ||
      ref?.kind !== "part" ||
      !present(ref.messageID) ||
      !present(ref.partID) ||
      !present(ref.toolName) ||
      !Number.isSafeInteger(tokens) ||
      tokens < 0 ||
      !Number.isSafeInteger(chars) ||
      chars < 0 ||
      !Number.isSafeInteger(totals.estimatedTokens + tokens)
    ) {
      skippedParts++;
      continue;
    }
    const key = JSON.stringify([ref.messageID, ref.partID]);
    const name = ref.toolName;
    const tool = tools.has(name) ? name : "other";
    let entry = calls.get(key);
    const isCall = role === "assistant" && !entry;
    if (!Number.isSafeInteger((isCall ? totals.callChars : totals.resultChars) + chars)) {
      skippedParts++;
      continue;
    }
    if (isCall) {
      entry = { name, call: { ...counts(), tool, ordinal: calls.size + 1 } };
      // OpenCode 2.5.1 serializes provider-executed call/result pairs inside
      // one assistant message. Media and text may share the result wire.
      const position = /^(messages\[\d+\]\.content)\[(\d+)\]$/.exec(part.wire);
      if (position) entry.hostedResult = `${position[1]}[${Number(position[2]) + 1}]`;
      calls.set(key, entry);
      if (tool === "shell" || tool === "bash") {
        entry.call.family = commandFamily(part.title);
      }
    } else if (
      !entry ||
      entry.name !== name ||
      (role !== "tool" && (!entry.hostedResult || part.wire !== entry.hostedResult))
    ) {
      skippedParts++;
      continue;
    }
    const group = groups.get(tool) ?? counts();
    groups.set(tool, group);
    const rows = [totals, group, entry.call];
    if (entry.call.family) {
      const family = families.get(entry.call.family) ?? counts();
      families.set(entry.call.family, family);
      rows.push(family);
    }
    for (const row of rows) {
      row.estimatedTokens += tokens;
      if (isCall) {
        row.calls++;
        row.callChars += chars;
        row.estimatedCallTokens += tokens;
      } else {
        row.resultParts++;
        row.resultChars += chars;
        row.estimatedResultTokens += tokens;
      }
    }
  }

  // Stable ties retain first occurrence. Shares include rows outside the ranking.
  function rank<T extends Counts>(rows: T[]) {
    return rows
      .sort((a, b) => b.estimatedTokens - a.estimatedTokens)
      .slice(0, top)
      .map((row) => ({
        ...row,
        toolTokenShare: totals.estimatedTokens
          ? row.estimatedTokens / totals.estimatedTokens
          : null,
      }));
  }
  const topTools = rank(Array.from(groups, ([tool, row]) => ({ tool, ...row })));
  const topCalls = rank(Array.from(calls.values(), ({ call }) => call));
  const shellFamilies = rank(Array.from(families, ([family, row]) => ({ family, ...row })));
  return {
    totals,
    topTools,
    topCalls,
    shellFamilies,
    partial: skippedParts > 0,
    skippedParts,
    omitted: {
      tools: groups.size - topTools.length,
      calls: calls.size - topCalls.length,
      shellFamilies: families.size - shellFamilies.length,
    },
    scope:
      "Active tool estimates only. Shares use all attributed tool tokens. Unlisted tools are grouped as other.",
    shellMethod:
      "Whole shell calls grouped by leading command (heuristic). Code Mode counts as execute, not nested calls.",
  };
}
// END_BLOCK_ACTIVE_HISTORY

export async function readContextHistory(client: OpenCodeClient, sessionID: string, top: number) {
  try {
    const raw = await client.experimental.session.contextRaw(
      { sessionID, includePrompt: false },
      { signal: AbortSignal.timeout(15_000) },
    );
    if (raw.sessionID === sessionID && Array.isArray(raw.parts)) return profile(raw.parts, top);
  } catch {
    // Transport errors may contain private host data.
  }
  return undefined;
}

export function formatContextHistory(report: ReturnType<typeof profile>) {
  const { totals, topTools, topCalls, shellFamilies, omitted } = report;
  function sizes(row: Counts) {
    return `${row.estimatedTokens} est. tokens: ${row.calls} calls (${row.estimatedCallTokens} tokens, ${row.callChars} chars), ${row.resultParts} result parts (${row.estimatedResultTokens} tokens, ${row.resultChars} chars)`;
  }
  function line(row: (typeof topTools)[number]) {
    const share = row.toolTokenShare === null ? "n/a" : `${(100 * row.toolTokenShare).toFixed(1)}%`;
    return `${row.tool} ${share} · ${sizes(row)}`;
  }
  return [
    `Active tool history${report.partial ? ` (partial: ${report.skippedParts} parts skipped)` : ""}`,
    report.scope,
    sizes(totals),
    `Top tools (${omitted.tools} omitted)`,
    ...topTools.map(line),
    `Heaviest calls (${omitted.calls} omitted)`,
    ...topCalls.map((row) => `#${row.ordinal} ${line(row)}${row.family ? ` · ${row.family}` : ""}`),
    `Shell families (${omitted.shellFamilies} omitted)`,
    report.shellMethod,
    ...shellFamilies.map((row) => line({ ...row, tool: row.family })),
  ].join("\n");
}
