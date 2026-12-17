import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readCompactions, type Scope } from "./compactions.js";

const start = Date.UTC(2026, 11, 17);
const model = { providerID: "local", id: "m" };
const usage = (input: unknown, read = 0, write: number | undefined = 0) => ({
  model,
  tokens: { input, cache: { read, write } },
  parts: [{ type: "tool", text: "PRIVATE" }],
});
const completed = { ...usage(50), status: "completed", reason: "manual", summary: "PRIVATE" };
let root: string, db: Database;
function session(
  id: string,
  directory = root,
  parent: string | null = null,
  project = "p",
  fork: string | null = null,
) {
  db.run("INSERT INTO session_v2 VALUES(?,?,?,?,?,?)", [
    id,
    parent,
    project,
    directory,
    start - 1,
    fork,
  ]);
}
function add(
  seq: number | null,
  type: string,
  data: unknown = {},
  at = start,
  sid = "a",
  id = `${sid}-${seq}`,
) {
  db.run("INSERT INTO session_message VALUES(?,?,?,?,?,?)", [
    id,
    sid,
    type,
    seq,
    at,
    typeof data === "string" ? data : JSON.stringify(data),
  ]);
}
function report(scope: Scope = { kind: "checkout", checkout: root }, offset = 0, size = 100) {
  return readCompactions(scope, { since: "2026-12-17", beforeMs: start + 100 }, offset, size, root);
}
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vv-compaction-"));
  mkdirSync(join(root, "opencode"));
  db = new Database(join(root, "opencode", "opencode.db"));
  db.exec(`CREATE TABLE session_v2(id,parent_id,project_id,directory,time_created,fork_session_id);
    CREATE TABLE session_message(id,session_id,type,seq,time_created,data);`);
  session("a");
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

test("raw neighbors include tool-only and auxiliary work, with ordered distinct boundaries", () => {
  add(1, "assistant", usage(2100, 224000), start - 2);
  add(3, "compaction", completed);
  const tags = ["user", "idle", "agent-switched", "model-switched", "location-switched"];
  [...tags, "user", "shell", "synthetic", "system", "skill"].forEach((type, i) =>
    add(i + 4, type, { synthetic: true }),
  );
  add(15, "assistant", usage(23000, 17000));
  add(16, "assistant", { ...usage(0), synthetic: true });
  add(17, "assistant", usage(2, 0, 1));
  add(18, "assistant", usage(999));
  const r = report();
  expect(r.status).toBe("ok");
  expect(r.items[0]).toMatchObject({
    boundaries: tags,
    baseline: { messageID: "a-1", inputSize: 226100 },
    outcome: "reduced",
  });
  expect(r.items[0].followUps.map((m) => m?.inputSize)).toEqual([40000, 0, 3]);
  expect(r.summary.followUps.map((p) => p.hitRate)).toEqual([0.425, null, 0]);
  expect(JSON.stringify(r)).not.toContain("PRIVATE");
});

test("lineage, exact moved session, fork boundary and local selection", () => {
  session("child", "/", "a");
  session("foreign", root, "a", "q");
  session("moved", "/");
  session("sub", join(root, "opencode"));
  session("fork", root, null, "p", "a");
  for (const sid of ["a", "child", "foreign", "moved", "sub", "fork"])
    add(4, "compaction", completed, start, sid);
  add(1, "compaction", completed, start - 2, "fork");
  add(2, "assistant", usage(100), start - 2, "fork");
  add(5, "assistant", usage(50), start, "fork");
  const ids = (scope?: Scope) => report(scope).items.map((x) => x.compaction.sessionID);
  expect(ids()).toEqual(["a", "child"]);
  expect(ids({ kind: "session", sessionID: "a" })).toEqual(["a"]);
  expect(ids({ kind: "session", sessionID: "moved" })).toEqual(["moved"]);
  expect(ids({ kind: "all-projects" })).toEqual(["a", "child", "foreign", "fork", "moved", "sub"]);
  expect(report({ kind: "session", sessionID: "fork" }).items[0]).toMatchObject({
    baselineExcluded: "inherited",
    outcome: "no-baseline",
  });
  db.run("UPDATE session_message SET time_created=? WHERE id='fork-2'", [start - 1]);
  expect(report({ kind: "session", sessionID: "fork" }).items[0].outcome).toBe("reduced");
});

test("cutoff applies to stops too; never bridge consecutive attempts", () => {
  add(1, "assistant", usage(300));
  add(2, "user");
  add(3, "compaction", completed);
  add(4, "compaction", completed, start + 100);
  add(5, "assistant", usage(40));
  add(6, "idle");
  add(7, "compaction", { status: "failed", reason: "auto" });
  add(8, "compaction", completed);
  add(9, "compaction", { status: "running", reason: "auto" });
  add(10, "assistant", usage(1));
  add(11, "compaction", completed);
  add(12, "assistant", usage(2), start + 100);
  const r = report();
  expect(r.items.map((i) => i.outcome)).toEqual([
    "reduced",
    "not-completed",
    "no-baseline",
    "not-completed",
    "no-follow-up",
  ]);
  expect(r.items[0].boundaries).toEqual([]);
  expect(r.items[0].followUps[1]).toBeNull();
  expect(r.items[2].followUps[0]).toBeNull();
  expect(r.status).toBe("ok");
});

test.each([null, 1, 1.5])("unorderable sequence %s retains attempt without guessing", (seq) => {
  add(1, "assistant", usage(300));
  add(seq, "assistant", usage(200), start, "a", "other");
  add(3, "compaction", completed);
  add(4, "assistant", usage(40));
  const r = report();
  expect(r.status).toBe("partial");
  expect(r.items[0]).toMatchObject({ outcome: "insufficient-data", baseline: null });
});

test.each([null, 1.5])("pre-window seq %s cannot obscure in-window replies", (seq) => {
  add(seq, "assistant", usage(300), start - 1);
  add(2, "compaction", completed);
  add(3, "assistant", usage(40));
  add(4, "assistant", usage(20));
  const r = report();
  expect(r.items[0]).toMatchObject({
    baseline: null,
    outcome: "insufficient-data",
    gaps: [{ slot: "baseline", code: "ambiguous-order" }],
  });
  expect(r.items[0].followUps.map((s) => s?.messageID)).toEqual(["a-3", "a-4", undefined]);
  expect(r.summary.followUps[0]).toMatchObject({ observed: 1, usable: 1, input: 40 });
  expect(r.status).toBe("partial");
});

test("a pre-window row cannot create a tie in the follow-up window", () => {
  add(1, "assistant", usage(300));
  add(2, "compaction", completed);
  add(3, "assistant", usage(10), start - 1, "a", "old");
  add(3, "assistant", usage(40));
  expect(report().items[0]).toMatchObject({ outcome: "reduced", gaps: [] });
});

test("tied attempts are definite stops in both directions", () => {
  const failed = { status: "failed", reason: "auto" };
  add(1, "assistant", usage(300));
  add(2, "compaction", completed);
  add(3, "compaction", failed);
  add(3, "compaction", failed, start, "a", "other");
  add(4, "compaction", completed);
  add(5, "assistant", usage(40));
  const r = report();
  expect(r.items.map((i) => i.outcome)).toEqual([
    "no-follow-up",
    "not-completed",
    "not-completed",
    "no-baseline",
  ]);
  expect(r.items[0].gaps).toEqual([]);
  expect(r.items[3].gaps).toEqual([]);
  expect(r.coverage.gaps).toBe(2);
});

test.each(["0", "z"])("a stop tied with an assistant still obscures adjacency (%s)", (id) => {
  add(1, "assistant", usage(300));
  add(2, "compaction", completed);
  add(3, "compaction", { status: "failed", reason: "auto" });
  add(3, "assistant", usage(40), start, "a", id);
  add(4, "assistant", usage(20));
  const item = report().items[0];
  expect(item.outcome).toBe("insufficient-data");
  expect(item.followUps).toEqual([null, null, null]);
});

test("tied assistants consume two unknown slots but leave the third measurable", () => {
  add(1, "assistant", usage(300));
  add(2, "compaction", completed);
  add(4, "assistant", usage(10));
  add(4, "assistant", usage(30), start, "a", "other");
  add(5, "assistant", usage(40));
  const r = report();
  expect(r.items[0].followUps.map((s) => s?.messageID)).toEqual([undefined, undefined, "a-5"]);
  expect(r.items[0].outcome).toBe("insufficient-data");
  expect(r.summary.followUps[2]).toMatchObject({ usable: 1, input: 40 });
});

test.each(["0", "z"])("boundary tied with the first answer ignores ID order (%s)", (id) => {
  add(3, "user", {}, start, "a", id);
  const r = pair(usage(100), usage(30));
  expect(r.items[0]).toMatchObject({
    boundaries: [],
    outcome: "reduced",
    gaps: [{ slot: "followUp1", code: "ambiguous-order" }],
  });
  expect(r.status).toBe("partial");
  expect(r.summary.followUps[0].input).toBe(30);
});

test("nonparticipants cannot make adjacency ambiguous", () => {
  add(null, "system");
  add(1, "skill", {}, start, "a", "skill");
  expect(pair(usage(100), usage(30)).items[0].outcome).toBe("reduced");
});

test("exact fork never evaluates the parent's message types", () => {
  session("f", root, null, "p", "a");
  add(1, "compaction", completed, start, "f");
  add(1, "compaction", completed);
  db.exec(`ALTER TABLE session_message RENAME TO raw;
    CREATE VIEW session_message AS SELECT id,session_id,seq,time_created,data,
    CASE WHEN session_id='a' THEN json('invalid') ELSE type END AS type FROM raw`);
  expect(report({ kind: "session", sessionID: "f" }).total).toBe(1);
});

test("empty scope, absent session and unsupported schema are distinct", () => {
  expect(
    readCompactions(
      { kind: "all-projects" },
      { since: "2026-12-17", beforeMs: start + 1 },
      0,
      1,
      join(root, "missing"),
    ).reason,
  ).toBe("database-unavailable");
  expect(report()).toMatchObject({ status: "ok", total: 0 });
  expect(report({ kind: "session", sessionID: "absent" }).reason).toBe("session-not-found");
  db.exec("DROP TABLE session_message");
  expect(report().reason).toBe("unsupported-layout");
});

function pair(before: unknown, after: unknown, summary: unknown = completed) {
  add(1, "assistant", before);
  add(2, "compaction", summary);
  add(3, "assistant", after);
  add(4, "assistant", usage(99));
  return report();
}
test.each([
  [40, "reduced", 260 / 300],
  [300, "unchanged", 0],
  [340, "increased", -40 / 300],
] as const)("300 to %i", (after, outcome, reduction) => {
  expect(
    pair(usage(300), usage(after), { ...completed, model: { ...model, id: "different" } }).items[0],
  ).toMatchObject({ outcome, reduction });
});
test.each([
  [usage(0), usage(2), completed, "insufficient-data", 0, 0],
  [
    usage(1),
    { ...usage(2), model: { ...model, providerID: "other" } },
    completed,
    "model-changed",
    0,
    0,
  ],
  [usage(1), { model, finish: "error" }, completed, "insufficient-data", 1, 0],
  [
    usage(1),
    { model, tokens: { input: 1, cache: { read: 1 } } },
    completed,
    "insufficient-data",
    1,
    0,
  ],
  [usage(1), usage(2), { status: "completed", reason: "manual" }, "increased", 1, 0],
  [{ ...usage(1), model: { id: "m" } }, usage(2), completed, "insufficient-data", 0, 1],
  [usage(1), { ...usage(2), model: null }, completed, "insufficient-data", 0, 1],
  [
    { ...usage(1), model: null },
    usage(2),
    { status: "completed", reason: "auto" },
    "insufficient-data",
    1,
    1,
  ],
  [usage(1), "{", completed, "insufficient-data", 0, 1],
  [usage(1), usage(2), "{", "not-completed", 0, 1],
  [usage(1), usage(2), { status: "PRIVATE", reason: "PRIVATE" }, "not-completed", 0, 1],
] as const)("precedence and coverage %#", (before, after, summary, outcome, missingUsage, gaps) => {
  const r = pair(before, after, summary);
  expect(r).toMatchObject({ status: gaps ? "partial" : "ok", coverage: { missingUsage, gaps } });
  expect(r.items[0]).toMatchObject({ outcome, compaction: { messageID: "a-2" } });
  expect(r.items[0].followUps.map((m) => m?.messageID)).toEqual(["a-3", "a-4", undefined]);
  if (outcome !== "increased") expect(r.items[0].reduction).toBeNull();
  if (summary === "{") expect(r.items[0].compaction.status).toBe("unknown");
  expect(JSON.stringify(r)).not.toContain("PRIVATE");
});
test.each(["3", true, -1, 1.1, 2 ** 53])("invalid counter %s", (input) => {
  const r = pair(usage(300), usage(input));
  expect(r.coverage).toEqual({ gaps: 1, missingUsage: 0 });
  expect(r.summary.followUps[0]).toMatchObject({
    observed: 1,
    usable: 0,
    input: null,
    hitRate: null,
  });
});
test("aggregate before slicing; changed route and fresh-only contribute, failed does not", () => {
  session("b");
  pair(usage(300), usage(10, 90));
  add(5, "compaction", { status: "failed", reason: "manual" });
  add(6, "assistant", usage(1, 500));
  add(1, "assistant", usage(200), start, "b");
  add(2, "compaction", completed, start, "b");
  add(3, "assistant", { ...usage(900), model: { ...model, id: "other" } }, start, "b");
  for (const offset of [0, 1, 2]) {
    const r = report(undefined, offset, 1);
    expect(r).toMatchObject({
      total: 3,
      nextOffset: offset === 2 ? null : offset + 1,
      summary: {
        sessionCount: 2,
        comparable: 1,
        byStatus: { completed: 2, failed: 1 },
        byOutcome: { reduced: 1, "not-completed": 1, "model-changed": 1 },
      },
    });
    expect(r.summary.followUps[0]).toMatchObject({
      observed: 2,
      usable: 2,
      cachePositive: 1,
      hitRate: 0.09,
    });
  }
});
test("aggregate overflow does not destroy valid pairs", () => {
  for (const n of [0, 3]) {
    add(n + 1, "assistant", usage(100));
    add(n + 2, "compaction", completed);
    add(n + 3, "assistant", usage(2 ** 52, 1));
  }
  const r = report();
  expect(r).toMatchObject({ status: "partial", coverage: { gaps: 2 }, summary: { comparable: 2 } });
  expect(r.summary.followUps[0]).toMatchObject({ input: null, hitRate: null, cacheRead: 2 });
});
