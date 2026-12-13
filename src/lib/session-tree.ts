// FILE: src/lib/session-tree.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Report OpenCode session counters and cache read ratios for a selected session and its delegated subtree.
//   SCOPE: Bound parent-filtered reads including archived children. Exclude fork edges, histories and free-form fields. Withhold unsupported totals and distinguish reported USD from billing.
//   DEPENDS: [@opencode/client, ./diagnostic-identifier.ts]
//   LINKS: [M-CLI-COMMANDS, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   readSessionTree - Collect allowlisted rows and supported totals or return undefined without a verified root.
//   formatSessionTree - Render standalone text with explicit gaps.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-SESSION-DIAGNOSTICS T-003 - Report bounded subtree economics.]
// END_CHANGE_SUMMARY

import type { OpenCodeClient, SessionInfo } from "@opencode/client";
import {
  diagnosticIdentifier,
  diagnosticModelID,
  diagnosticSessionID,
} from "./diagnostic-identifier.js";

const pageSize = 50;
const maxSessions = 128;
const maxPages = 256;

function count(value: number | undefined) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function ratio(input: number | null, read: number | null, write: number | null) {
  if (input === null || read === null || write === null) return null;
  const prompt = count(input + read + write);
  return prompt ? read / prompt : null;
}

function project(session: SessionInfo) {
  const provider = session.model?.providerID;
  const model = session.model?.id;
  const tokens = session.tokens;
  const input = count(tokens?.input);
  const cacheRead = count(tokens?.cache?.read);
  const cacheWrite = count(tokens?.cache?.write);
  return {
    sessionID: session.id,
    parentID: session.parentID ?? null,
    agent: diagnosticIdentifier(session.agent) ? session.agent : null,
    model:
      diagnosticIdentifier(provider) && diagnosticModelID(model) ? `${provider}/${model}` : null,
    input,
    output: count(tokens?.output),
    reasoning: count(tokens?.reasoning),
    cacheRead,
    cacheWrite,
    cacheReadRatio: ratio(input, cacheRead, cacheWrite),
    reportedUSD: Number.isFinite(session.cost) && session.cost >= 0 ? session.cost : null,
  };
}

type Row = ReturnType<typeof project>;
const counters = [
  "input",
  "output",
  "reasoning",
  "cacheRead",
  "cacheWrite",
  "reportedUSD",
] as const;
type Metrics = Pick<Row, (typeof counters)[number]>;

function summarize(sessions: Row[], traversalComplete: boolean) {
  function sum(key: keyof Metrics) {
    if (!traversalComplete) return null;
    let total = 0;
    for (const row of sessions) {
      const value = row[key];
      if (value === null) return null;
      total += value;
    }
    return key === "reportedUSD" && Number.isFinite(total) ? total : count(total);
  }
  const totals = {
    input: sum("input"),
    output: sum("output"),
    reasoning: sum("reasoning"),
    cacheRead: sum("cacheRead"),
    cacheWrite: sum("cacheWrite"),
    reportedUSD: sum("reportedUSD"),
  };
  // OpenCode records disjoint, potentially context-scaled input buckets, not invoice units.
  const { input, cacheRead, cacheWrite } = totals;
  return {
    partial:
      counters.some((key) => totals[key] === null) ||
      sessions.some((row) => !row.agent || !row.model),
    traversalComplete,
    sessions,
    totals,
    cacheReadRatio: ratio(input, cacheRead, cacheWrite),
  };
}

type Report = ReturnType<typeof summarize>;

// START_BLOCK_TRAVERSE
export async function readSessionTree(
  client: OpenCodeClient,
  sessionID: string,
): Promise<Report | undefined> {
  if (!diagnosticSessionID(sessionID)) return;
  const signal = AbortSignal.timeout(15_000);
  const deadline = new Promise<undefined>((resolve) => {
    signal.addEventListener("abort", () => resolve(undefined), { once: true });
  });
  const root = await Promise.race([client.session.get({ sessionID }, { signal }), deadline]).catch(
    () => undefined,
  );
  if (
    root?.id !== sessionID ||
    (root.parentID != null && (!diagnosticSessionID(root.parentID) || root.parentID === sessionID))
  )
    return;

  const sessions = [project(root)];
  const seen = new Set([sessionID]);
  if (root.parentID) seen.add(root.parentID);
  let pages = 0;
  let complete = true;
  for (const { sessionID: parentID } of sessions) {
    const cursors = new Set<string>();
    let cursor: string | undefined;
    while (true) {
      if (signal.aborted || ++pages > maxPages) return summarize(sessions, false);
      // Omit archived to include both states. 2.5.1 embeds the filter in the cursor
      // and supplies next even on the last nonempty page.
      const query = cursor ? { cursor, limit: pageSize } : { parentID, limit: pageSize };
      const page = await Promise.race([client.session.list(query, { signal }), deadline]).catch(
        () => undefined,
      );
      if (!Array.isArray(page?.data) || page.data.length > pageSize) {
        complete = false;
        break;
      }
      for (const child of page.data) {
        if (
          !diagnosticSessionID(child?.id) ||
          child.parentID !== parentID ||
          child.fork != null ||
          seen.has(child.id)
        ) {
          complete = false;
          continue;
        }
        if (sessions.length >= maxSessions) return summarize(sessions, false);
        seen.add(child.id);
        sessions.push(project(child));
      }
      const next = page.cursor?.next;
      if (
        !page.data.length &&
        next == null &&
        page.cursor &&
        typeof page.cursor === "object" &&
        !Array.isArray(page.cursor)
      )
        break;
      if (
        !page.data.length ||
        typeof next !== "string" ||
        !next ||
        next.length > 4096 ||
        cursors.has(next)
      ) {
        complete = false;
        break;
      }
      cursors.add(next);
      cursor = next;
    }
  }
  return summarize(sessions, complete);
}
// END_BLOCK_TRAVERSE

export function formatSessionTree(report: Report): string {
  const percent = (value: number | null) =>
    value === null ? "unavailable" : `${(100 * value).toFixed(1)}%`;
  const metrics = (row: Metrics) =>
    counters.map((key) => `${key}=${row[key] ?? "unavailable"}`).join(" ");
  return [
    `Session tree (${report.sessions.length}${report.partial ? ", partial" : ""})`,
    "OpenCode reported counters and USD, not a bill. Agent/model are session selections.",
    "Zero counters may include unreported usage. USD may use catalog prices.",
    ...report.sessions.map(
      (row) =>
        `${row.sessionID} parent=${row.parentID ?? "-"} agent=${row.agent ?? "unavailable"} model=${row.model ?? "unavailable"}\n  ${metrics(row)} cacheReadRatio=${percent(row.cacheReadRatio)}`,
    ),
    report.traversalComplete
      ? `Totals  ${metrics(report.totals)}`
      : "Totals unavailable: incomplete traversal.",
    `Cache read / prompt: ${percent(report.cacheReadRatio)}`,
  ].join("\n");
}
