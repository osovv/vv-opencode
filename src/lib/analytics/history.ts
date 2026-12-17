import type { Database } from "bun:sqlite";
import { matches, projectKey } from "./project.js";
import { withHistoryDatabase } from "./store.js";

// Historical marker: keep recognizing stored pings even if the live prompt changes.
const DEFAULT_WARM_PROMPT =
  "This is a keep-alive request. Do not perform any work or use tools. Reply with exactly: OK";

type Session = {
  id: string;
  parent_id: string | null;
  project_id: string | null;
  directory: string;
  time_created: number;
};
type Message = { id: string; seq: number; type: string; time_created: number; data: string };
type Part = Record<string, unknown>;
type Split = Omit<Message, "seq" | "id"> & { message_id: string; ordinal: number; updated: number };
export type Window = { since: string; beforeMs: number; uncertainCaller?: string };
export type Episode = {
  sessionID: string;
  messageID: string;
  seq: number;
  ordinal: number;
  atMs: number;
  provenance: "child" | "root";
  kind: "user" | "assistant" | "compaction" | "question" | "gap";
  userMessageID?: string;
  assistantMessageID?: string;
  callID?: string;
  state?: "answered" | "pending" | "failed" | "unknown";
  selections?: number;
};
export type Candidate = { anchor: Episode; user?: string; assistant: string; ambiguous: boolean };

export function lineage(db: Database, root: string, end: number) {
  const tree: Session[] = [];
  const children = new Map<string, Session[]>();
  for (const row of db
    .query<Session, [number]>(`SELECT id,parent_id,project_id,directory,time_created
 FROM session_v2 WHERE time_created<? AND fork_session_id IS NULL ORDER BY id`)
    .iterate(end)) {
    if (row.parent_id === null) {
      if (matches(root, row.directory)) tree.push(row);
    } else {
      const list = children.get(row.parent_id) ?? [];
      list.push(row);
      children.set(row.parent_id, list);
    }
  }
  for (const parent of tree) {
    for (const child of children.get(parent.id) ?? [])
      if (
        child.project_id === parent.project_id &&
        (child.project_id !== null || matches(root, child.directory))
      )
        tree.push(child);
    children.delete(parent.id);
  }
  return tree;
}

function record(value: unknown): value is Part {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function question(part: Part, anchor: Episode): Episode {
  const state = record(part.state) ? part.state : {};
  const answers = record(state.metadata) ? state.metadata.answers : null;
  const count =
    Array.isArray(answers) &&
    answers.every((a) => Array.isArray(a) && a.every((x) => typeof x === "string"))
      ? answers.flat().length
      : 0;
  const answered = state.status === "completed" && count > 0;
  return {
    ...anchor,
    kind: "question",
    callID: typeof part.callID === "string" ? part.callID : undefined,
    state: answered
      ? "answered"
      : state.status === "error"
        ? "failed"
        : state.status === "pending" || state.status === "running"
          ? "pending"
          : "unknown",
    selections: answered ? count : undefined,
  };
}

function partsOf(msg: Message, split: Split[], start: number, end: number) {
  const data: unknown = JSON.parse(msg.data);
  if (!record(data) || (data.content != null && !Array.isArray(data.content))) throw new Error();
  // An older message supplies identity and provenance, not its inline transcript.
  const parts = new Map<number, { part: Part; at: number }>();
  if (msg.time_created >= start) {
    if (typeof data.text === "string")
      parts.set(0, { part: { type: "text", text: data.text }, at: msg.time_created });
    for (const [i, part] of (data.content ?? []).entries()) {
      if (!record(part)) throw new Error();
      parts.set(i, { part, at: msg.time_created });
    }
  }
  for (const row of split) {
    if (row.time_created < start || row.time_created >= end || row.updated >= end) {
      parts.delete(row.ordinal);
      continue;
    }
    const part: unknown = JSON.parse(row.data);
    if (!record(part) || (part.type && part.type !== row.type)) throw new Error();
    parts.set(row.ordinal, { part: { ...part, type: row.type }, at: row.time_created });
  }
  return { synthetic: data.synthetic === true, parts: [...parts].sort(([a], [b]) => a - b) };
}

function reconstruct(
  session: Session,
  messages: Iterable<Message>,
  split: Map<string, Split[]>,
  start: number,
  window: Window,
  items: Episode[],
  candidates: Candidate[],
) {
  const sessionID = session.id;
  let user: { id: string; text: string } | undefined;
  let hidden = false;
  let previous: number | undefined;
  for (const msg of messages) {
    const rows = split.get(msg.id) ?? [];
    const anchor: Episode = {
      sessionID,
      messageID: msg.id,
      atMs: msg.time_created >= start ? msg.time_created : rows[0].time_created,
      seq: msg.seq,
      ordinal: -1,
      provenance: session.parent_id === null ? "root" : "child",
      kind: "gap",
    };
    if (previous !== undefined && msg.seq !== previous + 1) {
      items.push(anchor);
      user = undefined;
    }
    previous = msg.seq;
    if (msg.type !== "user" && msg.type !== "assistant") {
      user = undefined;
      hidden = false;
      if (msg.type === "compaction") items.push({ ...anchor, kind: "compaction" });
      else if (msg.type !== "idle") items.push(anchor);
      continue;
    }
    if (msg.type === "user") {
      user = undefined;
      hidden = false;
    }
    try {
      const { synthetic, parts } = partsOf(msg, rows, start, window.beforeMs);
      let text = "";
      const questions: Episode[] = [];
      for (const [ordinal, { part, at }] of parts) {
        if (part.synthetic === true || part.ignored === true) continue;
        if (part.type === "text") {
          if (typeof part.text !== "string") throw new Error();
          text += part.text;
          anchor.atMs = Math.max(anchor.atMs, at);
        }
        if (
          msg.type === "assistant" &&
          part.type === "tool" &&
          (part.name ?? part.tool) === "question"
        )
          questions.push(
            question(part, {
              ...anchor,
              ordinal,
              atMs: at,
              assistantMessageID: msg.id,
              userMessageID: user?.id,
            }),
          );
      }
      if (msg.type === "user") {
        hidden =
          synthetic ||
          text === DEFAULT_WARM_PROMPT ||
          (parts.some(([, p]) => p.part.synthetic === true) && !text);
        if (!hidden && text.trim()) {
          user = { id: msg.id, text };
          items.push({ ...anchor, kind: "user", userMessageID: msg.id });
        }
      } else if (!hidden && !synthetic) {
        if (text.trim()) {
          const response: Episode = {
            ...anchor,
            kind: "assistant",
            userMessageID: user?.id,
            assistantMessageID: msg.id,
          };
          items.push(response);
          candidates.push({
            anchor: response,
            user: user?.text,
            assistant: text,
            ambiguous: sessionID === window.uncertainCaller,
          });
        }
        items.push(...questions);
      }
    } catch {
      user = undefined;
      items.push(anchor);
    }
  }
}

function inspect(db: Database, root: string, window: Window) {
  const items: Episode[] = [],
    candidates: Candidate[] = [];
  const start = Date.parse(window.since);
  const columns = db.query<{ name: string }, []>("PRAGMA table_info(session_part)").all();
  const updated = columns.some((c) => c.name === "time_updated") ? "time_updated" : "time_created";
  // Keep even late ordinals for in-window messages: they suppress inline
  // copies. Older parents contribute only parts created in the window.
  const parts = columns.length
    ? db.query<
        Split,
        [string, number, number]
      >(`SELECT p.message_id,p.ordinal,p.type,p.time_created,p.data,p.${updated} AS updated
 FROM session_part p JOIN session_message m ON m.id=p.message_id AND m.session_id=p.session_id
 WHERE p.session_id=?1 AND m.time_created<?3
   AND (m.time_created>=?2 OR (p.time_created>=?2 AND p.time_created<?3))
 ORDER BY p.time_created,p.ordinal`)
    : null;
  const olderParents = parts
    ? `OR (type IN ('user','assistant') AND id IN (
         SELECT message_id FROM session_part
         WHERE session_id=?1 AND time_created>=?2 AND time_created<?3
       ))`
    : "";
  const messages = db.query<
    Message,
    [string, number, number]
  >(`SELECT id,seq,type,time_created,data FROM session_message
 WHERE session_id=?1 AND time_created<?3 AND (time_created>=?2 ${olderParents})
 ORDER BY seq,id`);
  const tree = lineage(db, root, window.beforeMs);
  const active = new Set<string>();
  for (const session of tree) {
    const split = new Map<string, Split[]>();
    for (const row of parts?.iterate(session.id, start, window.beforeMs) ?? []) {
      const list = split.get(row.message_id) ?? [];
      list.push(row);
      split.set(row.message_id, list);
    }
    const before = items.length;
    reconstruct(
      session,
      messages.iterate(session.id, start, window.beforeMs),
      split,
      start,
      window,
      items,
      candidates,
    );
    if (items.length > before) active.add(session.id);
  }
  for (const s of [...tree].reverse()) if (active.has(s.id) && s.parent_id) active.add(s.parent_id);
  const sessions = tree
    .filter((s) => active.has(s.id))
    .map((s) => ({ sessionID: s.id, parentID: s.parent_id, createdMs: s.time_created }));
  items.sort(
    (a, b) =>
      a.atMs - b.atMs ||
      (a.sessionID < b.sessionID ? -1 : a.sessionID > b.sessionID ? 1 : 0) ||
      a.seq - b.seq ||
      a.ordinal - b.ordinal,
  );
  const gaps = items.filter((e) => e.kind === "gap").length;
  return { project: projectKey(root, db), items, candidates, sessions, gaps, splitParts: !!parts };
}

export function readHistory(checkout: string, window: Window) {
  let reason: string | null = null;
  let result;
  try {
    result = withHistoryDatabase((db) => {
      try {
        return inspect(db, checkout, window);
      } catch {
        reason = "unsupported-layout";
        return undefined;
      }
    });
  } catch {
    reason = "database-unavailable";
  }
  const { project, items, candidates, sessions, gaps, splitParts } = result ?? {
    project: projectKey(checkout),
    items: [],
    candidates: [],
    sessions: [],
    gaps: 0,
    splitParts: false,
  };
  const report = {
    schemaVersion: 1,
    source: "OpenCode V2",
    project,
    checkout,
    since: window.since,
    beforeMs: window.beforeMs,
    status: reason ? "unavailable" : gaps ? "partial" : "ok",
    reason,
    coverage: {
      gaps,
      splitParts,
      uncertainReviewBoundary: !!window.uncertainCaller,
      candidates: candidates.length,
    },
    sessions,
  };
  return { report, items, candidates };
}
