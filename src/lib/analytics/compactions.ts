import type { Database } from "bun:sqlite";
import { lineage, type Window } from "./history.js";
import { withHistoryDatabase } from "./store.js";

export type Scope =
  | { kind: "checkout"; checkout: string }
  | { kind: "session"; sessionID: string }
  | { kind: "all-projects" };
type Session = { id: string; project_id: string | null; forkStart: number | null };
type Row = { id: string; type: string; seq: number; time_created: number };
const positions = ["followUp1", "followUp2", "followUp3"] as const;
type Slot = "compaction" | "baseline" | (typeof positions)[number];
type Gap = {
  slot: Slot;
  code:
    | "missing-usage"
    | "malformed"
    | "invalid-input"
    | "unknown-status"
    | "missing-route"
    | "ambiguous-order"
    | "overflow";
};
const boundaryTypes = new Set([
  "user",
  "idle",
  "model-switched",
  "agent-switched",
  "location-switched",
]);

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function decode(text: string) {
  try {
    const value: unknown = JSON.parse(text);
    if (object(value)) return value;
  } catch {
    // The row still occupies a position, even when its payload is unreadable.
  }
  return null;
}
function counter(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
function label(value: unknown) {
  return typeof value === "string" && value.trim() ? value : null;
}

function observe(
  session: Session,
  row: Row,
  data: ReturnType<typeof decode>,
  slot: Slot,
  gaps: Gap[],
) {
  const status = data?.status;
  const model = object(data?.model) ? data.model : {};
  const providerID = label(model.providerID),
    modelID = label(model.id);
  const tokens = object(data?.tokens) ? data.tokens : {};
  const cache = object(tokens.cache) ? tokens.cache : {};
  const input = counter(tokens.input),
    cacheRead = counter(cache.read),
    cacheWrite = counter(cache.write);
  let inputSize: number | null = null;
  if (!data) gaps.push({ slot, code: "malformed" });
  else {
    if ((slot === "baseline" || slot === "followUp1") && (!modelID || !providerID))
      gaps.push({ slot, code: "missing-route" });
    if (input !== null && cacheRead !== null && cacheWrite !== null) {
      inputSize = counter(input + cacheRead + cacheWrite);
      if (inputSize === null) gaps.push({ slot, code: "overflow" });
    } else {
      const raw = [tokens.input, cache.read, cache.write];
      if (
        (data.tokens != null && !object(data.tokens)) ||
        (tokens.cache != null && !object(tokens.cache)) ||
        raw.some((n) => n != null && counter(n) === null)
      )
        gaps.push({ slot, code: "invalid-input" });
      if ((slot !== "compaction" || status === "completed") && raw.some((n) => n == null))
        gaps.push({ slot, code: "missing-usage" });
    }
  }
  return {
    sessionID: session.id,
    projectID: session.project_id,
    messageID: row.id,
    seq: Number.isSafeInteger(row.seq) ? row.seq : null,
    atMs: row.time_created,
    providerID,
    modelID,
    inputSize,
    tokens: {
      input,
      cacheRead,
      cacheWrite,
      output: counter(tokens.output),
      reasoning: counter(tokens.reasoning),
    },
  };
}
type Step = ReturnType<typeof observe>;

function compare(status: string, ambiguous: boolean, before: Step | null, after: Step | null) {
  if (status !== "completed") return { outcome: "not-completed", reduction: null };
  if (ambiguous) return { outcome: "insufficient-data", reduction: null };
  if (!before) return { outcome: "no-baseline", reduction: null };
  if (!after) return { outcome: "no-follow-up", reduction: null };
  if (
    !before.providerID ||
    !before.modelID ||
    !after.providerID ||
    !after.modelID ||
    !before.inputSize ||
    after.inputSize === null
  )
    return { outcome: "insufficient-data", reduction: null };
  if (before.providerID !== after.providerID || before.modelID !== after.modelID)
    return { outcome: "model-changed", reduction: null };
  const reduction = (before.inputSize - after.inputSize) / before.inputSize;
  const outcome = reduction > 0 ? "reduced" : reduction < 0 ? "increased" : "unchanged";
  return { outcome, reduction };
}

// Group only rows eligible for this direction. A tie between stops is
// different from a tie that might put an assistant on either side of a stop.
function sequenceIndex(rows: Row[]) {
  const groups = new Map<number, { assistants: number; stops: number }>();
  let unplaced = false;
  for (const row of rows) {
    if (row.type !== "compaction" && row.type !== "assistant") continue;
    if (!Number.isSafeInteger(row.seq)) unplaced = true;
    const group = groups.get(row.seq) ?? { assistants: 0, stops: 0 };
    if (row.type === "assistant") group.assistants++;
    else group.stops++;
    groups.set(row.seq, group);
  }
  function ambiguousAnchor(seq: number) {
    const group = groups.get(seq)!;
    return unplaced || group.assistants > 0 || group.stops > 1;
  }
  return { groups, ambiguousAnchor };
}

function attempts(
  session: Session,
  rows: Row[],
  start: number,
  load: (id: string) => ReturnType<typeof decode>,
) {
  const inherited = (row: Row) =>
    session.forkStart !== null && row.time_created < session.forkStart;
  const inWindow = (row: Row) => row.time_created >= start && !inherited(row);
  const windowRows = rows.filter(inWindow);
  const forward = sequenceIndex(windowRows);
  const backward = windowRows.length === rows.length ? forward : sequenceIndex(rows);
  const notices = new Map<number, string | null>();
  let unplacedNotice = false;
  for (const row of windowRows) {
    if (boundaryTypes.has(row.type)) {
      if (!Number.isSafeInteger(row.seq)) unplacedNotice = true;
      else if (notices.has(row.seq) && notices.get(row.seq) !== row.type)
        notices.set(row.seq, null);
      else notices.set(row.seq, row.type);
    }
  }
  return rows.flatMap((row, i) => {
    if (row.type !== "compaction" || !inWindow(row)) return [];
    const gaps: Gap[] = [];
    const data = load(row.id);
    const status =
      data?.status === "completed" || data?.status === "running" || data?.status === "failed"
        ? data.status
        : "unknown";
    const reason = data?.reason === "auto" || data?.reason === "manual" ? data.reason : "unknown";
    if (status === "unknown") gaps.push({ slot: "compaction", code: "unknown-status" });
    const compaction = { ...observe(session, row, data, "compaction", gaps), status, reason };
    let baseline: Step | null = null,
      baselineExcluded: "inherited" | null = null;
    const followUps: (Step | null)[] = positions.map(() => null);
    const boundaries = new Set<string>();
    let uncertainBoundary = unplacedNotice || notices.has(row.seq);
    const uncertainAttempt = forward.ambiguousAnchor(row.seq);
    if (backward.ambiguousAnchor(row.seq)) {
      gaps.push({ slot: uncertainAttempt ? "compaction" : "baseline", code: "ambiguous-order" });
    } else {
      for (let j = i - 1; j >= 0; j--) {
        const prev = rows[j];
        if (prev.type !== "compaction" && prev.type !== "assistant") continue;
        const group = backward.groups.get(prev.seq)!;
        if (!group.assistants) break;
        if (group.stops || group.assistants > 1) {
          gaps.push({ slot: "baseline", code: "ambiguous-order" });
          break;
        }
        if (inherited(prev)) baselineExcluded = "inherited";
        else baseline = observe(session, prev, load(prev.id), "baseline", gaps);
        break;
      }
    }
    if (!uncertainAttempt) {
      let n = 0;
      for (let j = i + 1; j < rows.length && n < positions.length; j++) {
        const next = rows[j];
        if (!inWindow(next)) continue;
        const group = forward.groups.get(next.seq);
        if (!n && notices.has(next.seq)) {
          const type = notices.get(next.seq);
          if (!type || group) uncertainBoundary = true;
          else boundaries.add(type);
        }
        if (next.type !== "assistant" && next.type !== "compaction") continue;
        if (!group?.assistants) break;
        if (group.stops || group.assistants > 1) {
          gaps.push({ slot: positions[n++], code: "ambiguous-order" });
          if (group.stops) break;
          continue;
        }
        followUps[n] = observe(session, next, load(next.id), positions[n], gaps);
        n++;
      }
    }
    const ambiguous = gaps.some(
      (g) => g.code === "ambiguous-order" && g.slot !== "followUp2" && g.slot !== "followUp3",
    );
    // An uncertain boundary does not make an otherwise known assistant ambiguous.
    if (uncertainBoundary && !ambiguous) gaps.push({ slot: "followUp1", code: "ambiguous-order" });
    return [
      {
        compaction,
        baseline,
        baselineExcluded,
        followUps,
        boundaries: [...boundaries],
        ...compare(status, ambiguous, baseline, followUps[0]),
        gaps,
      },
    ];
  });
}
type Item = ReturnType<typeof attempts>[number];

function collect(db: Database, scope: Scope, window: Window) {
  const start = Date.parse(window.since);
  // Only fetch payloads at selected positions. Do not filter out invalid JSON.
  const payload = db.query<{ data: string }, [string, string]>(
    "SELECT data FROM session_message WHERE session_id=? AND id=?",
  );
  const messages = db.query<
    Row,
    [string, number]
  >(`SELECT id,type,seq,time_created FROM session_message
    WHERE session_id=? AND time_created<? ORDER BY seq,id`);
  const sessions: Session[] =
    scope.kind === "checkout"
      ? lineage(db, scope.checkout, window.beforeMs).map((s) => ({ ...s, forkStart: null }))
      : db
          .query<Session, string[]>(`SELECT id,project_id,
      CASE WHEN fork_session_id IS NOT NULL THEN time_created END AS forkStart
      FROM session_v2 ${scope.kind === "session" ? "WHERE id=?" : ""}`)
          .all(...(scope.kind === "session" ? [scope.sessionID] : []));
  if (scope.kind === "session" && !sessions.length) return null;
  const active = db.query<
    { found: number },
    [string, number, number]
  >(`SELECT 1 AS found FROM session_message
    WHERE session_id=? AND type='compaction' AND time_created>=? AND time_created<? LIMIT 1`);
  const items: Item[] = [];
  for (const session of sessions) {
    if (!active.get(session.id, start, window.beforeMs)) continue;
    const rows = messages.all(session.id, window.beforeMs);
    for (const item of attempts(session, rows, start, (id) =>
      decode(payload.get(session.id, id)!.data),
    ))
      items.push(item);
  }
  const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return items.sort(
    ({ compaction: a }, { compaction: b }) =>
      a.atMs - b.atMs ||
      order(a.sessionID, b.sessionID) ||
      (a.seq ?? -1) - (b.seq ?? -1) ||
      order(a.messageID, b.messageID),
  );
}

function summarize(items: Item[]) {
  const byStatus: Record<string, number> = {},
    byOutcome: Record<string, number> = {};
  let comparable = 0;
  for (const { compaction, outcome, reduction } of items) {
    byStatus[compaction.status] = (byStatus[compaction.status] ?? 0) + 1;
    byOutcome[outcome] = (byOutcome[outcome] ?? 0) + 1;
    if (reduction !== null) comparable++;
  }
  const completed = items.filter((i) => i.compaction.status === "completed");
  const followUps = positions.map((slot, n) => {
    let observed = 0,
      cachePositive = 0,
      input = 0,
      cacheRead = 0,
      cacheWrite = 0;
    const contributors: Item[] = [];
    for (const item of completed) {
      const step = item.followUps[n];
      if (!step) continue;
      observed++;
      if (step.inputSize === null) continue;
      contributors.push(item);
      input += step.tokens.input!;
      cacheRead += step.tokens.cacheRead!;
      cacheWrite += step.tokens.cacheWrite!;
      if (step.tokens.cacheRead! + step.tokens.cacheWrite! > 0) cachePositive++;
    }
    const usable = contributors.length;
    const total = counter(input + cacheRead + cacheWrite);
    if (total === null) for (const item of contributors) item.gaps.push({ slot, code: "overflow" });
    return {
      position: n + 1,
      observed,
      usable,
      cachePositive,
      input: usable ? counter(input) : null,
      cacheRead: usable ? counter(cacheRead) : null,
      cacheWrite: usable ? counter(cacheWrite) : null,
      hitRate: cachePositive && total ? cacheRead / total : null,
    };
  });
  return {
    sessionCount: new Set(items.map((i) => i.compaction.sessionID)).size,
    byStatus,
    byOutcome,
    comparable,
    followUps,
  };
}

export function readCompactions(
  scope: Scope,
  { since, beforeMs }: Window,
  offset: number,
  size: number,
  root?: string,
) {
  let reason: "unsupported-layout" | "database-unavailable" | "session-not-found" | null = null;
  let items: Item[] = [];
  try {
    const result = withHistoryDatabase((db) => {
      try {
        return collect(db, scope, { since, beforeMs });
      } catch {
        return undefined;
      }
    }, root);
    if (result === undefined) reason = "unsupported-layout";
    else if (result === null) reason = "session-not-found";
    else items = result;
  } catch {
    reason = "database-unavailable";
  }
  const summary = summarize(items);
  const coverage = {
    gaps: items.filter((i) => i.gaps.some((g) => g.code !== "missing-usage")).length,
    missingUsage: items.filter((i) => i.gaps.some((g) => g.code === "missing-usage")).length,
  };
  const total = items.length,
    stop = offset + size;
  return {
    schemaVersion: 1,
    source: "OpenCode V2",
    scope,
    since,
    beforeMs,
    status: reason ? "unavailable" : coverage.gaps ? "partial" : "ok",
    reason,
    coverage,
    total,
    offset,
    nextOffset: stop < total ? stop : null,
    items: items.slice(offset, stop),
    summary,
  };
}
