// FILE: src/lib/session-tree.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Report OpenCode session counters and cache read ratios for a selected session and its delegated subtree.
//   SCOPE: Bound parent-filtered reads including archived children. Exclude fork edges, histories and free-form fields. Withhold unsupported totals and distinguish reported USD from billing.
//   INVARIANT: Only explicit grouping reads local analytics. Use the observed step, never a session selection, and reconcile each session against native counters.
//   DEPENDS: [@opencode/client, ./diagnostic-identifier.ts, ./analytics/store.ts, ./analytics/metrics.ts, ./analytics/types.ts]
//   LINKS: [M-CLI-COMMANDS, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   TreeGroup - Supported per-observation dimensions.
//   readSessionTree - Collect allowlisted rows and supported totals or return undefined without a verified root.
//   formatSessionTree - Render standalone text with explicit gaps.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-WORKFLOW-EVIDENCE T-001 - Group existing local observations within native tree membership.]
// END_CHANGE_SUMMARY

import type { OpenCodeClient, SessionInfo } from "@opencode/client";
import { readAnalyticsRecords } from "./analytics/store.js";
import { dedupeUsageRecords } from "./analytics/metrics.js";
import type { AnalyticsRecord, UsageRecord } from "./analytics/types.js";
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

function totalsOf(sessions: Metrics[], traversalComplete = true) {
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
  return {
    input: sum("input"),
    output: sum("output"),
    reasoning: sum("reasoning"),
    cacheRead: sum("cacheRead"),
    cacheWrite: sum("cacheWrite"),
    reportedUSD: sum("reportedUSD"),
  };
}

function summarize(sessions: Row[], traversalComplete: boolean) {
  const totals = totalsOf(sessions, traversalComplete);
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
export type TreeGroup = "agent" | "model" | "provider";

// START_BLOCK_GROUP
function groupSteps(
  tree: Report,
  projects: Map<string, string>,
  by: TreeGroup,
  records: AnalyticsRecord[],
) {
  const groups = new Map<string | null, UsageRecord[]>();
  const sessions = new Map<string, UsageRecord[]>();
  const rows = dedupeUsageRecords(
    records.filter(
      (r): r is UsageRecord =>
        r?.kind === "usage" &&
        typeof r.projectID === "string" &&
        r.projectID.length > 0 &&
        projects.get(r.sessionID) === r.projectID &&
        typeof r.partID === "string" &&
        r.partID.length > 0,
    ),
  );
  const metrics = (r: UsageRecord) => ({
    input: count(r.tokens?.input),
    output: count(r.tokens?.output),
    reasoning: count(r.tokens?.reasoning),
    cacheRead: count(r.tokens?.cacheRead),
    cacheWrite: count(r.tokens?.cacheWrite),
    reportedUSD: Number.isFinite(r.cost) && r.cost >= 0 ? r.cost : null,
  });
  for (const r of rows) {
    const provider = diagnosticIdentifier(r.providerID) ? r.providerID : null;
    const label =
      by === "agent"
        ? diagnosticIdentifier(r.agent)
          ? r.agent
          : null
        : by === "provider"
          ? provider
          : provider && diagnosticModelID(r.modelID)
            ? `${provider}/${r.modelID}`
            : null;
    const batch = groups.get(label) ?? [];
    batch.push(r);
    groups.set(label, batch);
    const observed = sessions.get(r.sessionID) ?? [];
    observed.push(r);
    sessions.set(r.sessionID, observed);
  }
  const agrees = (s: Metrics, sums: Metrics) =>
    counters.every(
      (k) =>
        sums[k] !== null &&
        s[k] !== null &&
        (k === "reportedUSD" ? Math.abs(sums[k] - s[k]) < 1e-6 : sums[k] === s[k]),
    );
  const matched = tree.sessions.filter((s) => {
    const records = sessions.get(s.sessionID);
    return records && agrees(s, totalsOf(records.map(metrics)));
  }).length;
  const totals = rows.length ? totalsOf(rows.map(metrics)) : null;
  const ranked = Array.from(groups, ([label, items]) => {
    const values = totalsOf(items.map(metrics));
    return {
      label,
      steps: items.length,
      sessions: new Set(items.map((r) => r.sessionID)).size,
      ...values,
      shareOfRecordedUSD:
        totals?.reportedUSD && values.reportedUSD !== null
          ? values.reportedUSD / totals.reportedUSD
          : null,
    };
  }).sort((a, b) => (b.reportedUSD ?? -1) - (a.reportedUSD ?? -1) || b.steps - a.steps);
  return {
    by,
    source: "local-analytics",
    recordedSteps: rows.length,
    recordedSessions: sessions.size,
    matchedSessions: matched,
    unknownSteps: groups.get(null)?.length ?? 0,
    reconciled:
      tree.traversalComplete &&
      matched === tree.sessions.length &&
      totals !== null &&
      agrees(tree.totals, totals),
    totals,
    groups: ranked.slice(0, 50),
    omittedGroups: Math.max(0, ranked.length - 50),
  };
}
// END_BLOCK_GROUP

// START_BLOCK_TRAVERSE
export async function readSessionTree(
  client: OpenCodeClient,
  sessionID: string,
  groupBy?: TreeGroup,
  load = readAnalyticsRecords,
): Promise<(Report & { grouping?: ReturnType<typeof groupSteps> }) | undefined> {
  const projects = new Map<string, string>();
  const tree = await readNativeTree(client, sessionID, projects);
  if (!tree || !groupBy) return tree;
  const records = await load({
    dataHomeOverride: process.env.VVOC_ANALYTICS_DATA_HOME?.trim() || undefined,
  }).catch(() => []);
  const grouping = groupSteps(tree, projects, groupBy, records);
  return { ...tree, grouping };
}

async function readNativeTree(
  client: OpenCodeClient,
  sessionID: string,
  projects: Map<string, string>,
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
  projects.set(root.id, root.projectID);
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
        projects.set(child.id, child.projectID);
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

export function formatSessionTree(
  report: NonNullable<Awaited<ReturnType<typeof readSessionTree>>>,
): string {
  const percent = (value: number | null) =>
    value === null ? "unavailable" : `${(100 * value).toFixed(1)}%`;
  const metrics = (row: Metrics) =>
    counters.map((key) => `${key}=${row[key] ?? "unavailable"}`).join(" ");
  const g = report.grouping;
  if (g) {
    const usd = (v: number | null) => (v === null ? "unavailable" : `$${v.toFixed(4)}`);
    return [
      `Recorded steps by ${g.by} · local analytics · not a bill`,
      `Sessions: ${g.recordedSessions}/${report.sessions.length} recorded, ${g.matchedSessions} match native counters${report.traversalComplete ? "" : " (incomplete tree)"}`,
      `Native USD: ${usd(report.totals.reportedUSD)} · recorded USD: ${usd(g.totals?.reportedUSD ?? null)} · ${g.reconciled ? "reconciled" : "not reconciled"}`,
      ...(g.recordedSteps
        ? [
            `Steps: ${g.recordedSteps} · unknown ${g.by}: ${g.unknownSteps} · shares of recorded USD`,
            ...g.groups.map(
              (r) =>
                `  ${r.label ?? "(unknown)"}  sessions=${r.sessions}  steps=${r.steps}  ${usd(r.reportedUSD)}  ${percent(r.shareOfRecordedUSD)}`,
            ),
            ...(g.omittedGroups ? [`${g.omittedGroups} more groups not shown`] : []),
          ]
        : ["No matching local observations available; attribution unavailable."]),
    ].join("\n");
  }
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
