import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readHistory } from "./history.js";
import { DEFAULT_WARM_PROMPT } from "../../plugins/context-management/warming.js";

test("split events use their own UTC window, not the containing message's date", () => {
  const root = mkdtempSync(join(tmpdir(), "vv-history-midnight-"));
  const old = process.env.OPENCODE_DB;
  process.env.OPENCODE_DB = join(root, "db");
  const start = Date.UTC(2026, 11, 16);
  const beforeMs = start + 10;
  try {
    const db = new Database(process.env.OPENCODE_DB);
    db.exec(`CREATE TABLE session_v2(id,parent_id,project_id,directory,time_created,fork_session_id);
      CREATE TABLE session_message(id,session_id,type,seq,time_created,data);
      CREATE TABLE session_part(message_id,session_id,type,ordinal,time_created,time_updated,data)`);
    db.run("INSERT INTO session_v2 VALUES('s',NULL,'p',?,1,NULL)", [root]);
    for (const [seq, id] of ["old", "new"].entries()) {
      db.run("INSERT INTO session_message VALUES(?,'s','assistant',?,?,?)", [
        id,
        seq,
        start - 1 + seq,
        seq ? "{}" : '{"text":"old inline"}',
      ]);
      db.run("INSERT INTO session_part VALUES(?,'s','tool',1,?,?,?)", [
        id,
        start,
        start,
        JSON.stringify({ name: "question", callID: `call_${id}`, state: { status: "running" } }),
      ]);
    }
    for (const [i, at] of [start - 1, start + 1, beforeMs].entries()) {
      db.run("INSERT INTO session_part VALUES('old','s','text',?,?,?,?)", [
        i + 2,
        at,
        at,
        JSON.stringify({ text: ["old split", "visible", "late"][i] }),
      ]);
    }
    db.run("INSERT INTO session_part VALUES('old','s','tool',5,?,?,?)", [
      start + 2,
      beforeMs,
      '{"name":"question","callID":"edited"}',
    ]);
    db.close();
    const { items, candidates, report } = readHistory(root, { since: "2026-12-16", beforeMs });
    expect(items.map((e) => [e.messageID, e.kind, e.callID, e.atMs])).toEqual([
      ["old", "question", "call_old", start],
      ["new", "question", "call_new", start],
      ["old", "assistant", undefined, start + 1],
    ]);
    expect(candidates.map((c) => c.assistant)).toEqual(["visible"]);
    expect(report.coverage).toMatchObject({ gaps: 0, candidates: 1 });
  } finally {
    if (old === undefined) delete process.env.OPENCODE_DB;
    else process.env.OPENCODE_DB = old;
    rmSync(root, { recursive: true, force: true });
  }
});

test("V2 manifest: scope, cutoff, visible roles and structural questions", () => {
  const root = mkdtempSync(join(tmpdir(), "vv-history-"));
  const file = join(root, "db"),
    old = process.env.OPENCODE_DB;
  process.env.OPENCODE_DB = file;
  const read = () =>
    readHistory(root, { since: "1970-01-02", beforeMs: 90000000, uncertainCaller: "r" });
  try {
    expect(read().report.reason).toBe("database-unavailable");
    expect(readdirSync(root)).toEqual([]);
    const db = new Database(file);
    db.exec(
      "PRAGMA journal_mode=WAL; CREATE TABLE session_v2(id,parent_id,project_id,directory,time_created,fork_session_id)",
    );
    expect(read().report.reason).toBe("unsupported-layout");
    db.exec("CREATE TABLE session_message(id,session_id,type,seq,time_created,data)");
    for (const [id, parent, project, directory, fork] of [
      ["r", null, "p", root, null],
      ["c", "r", "p", "/", null],
      ["g", "c", "p", "/", null],
      ["null", null, null, root, null],
      ["bad", "null", null, "/", null],
      ["sib", null, "p", "/", null],
      ["fork", null, "p", root, "r"],
      ["foreign", "r", "q", root, null],
    ] as const) {
      db.run("INSERT INTO session_v2 VALUES(?,?,?,?,1,?)", [id, parent, project, directory, fork]);
      db.run("INSERT INTO session_message VALUES(?,?,'user',1,86400000,?)", [
        id,
        id,
        '{"text":"same"}',
      ]);
    }
    const add = (n: number, type: string, data: unknown) =>
      db.run("INSERT INTO session_message VALUES(?,'r',?,?,?,?)", [
        "m" + n,
        type,
        n,
        86400000 + n,
        JSON.stringify(data),
      ]);
    add(2, "assistant", { content: [{ type: "text", text: "first" }] });
    expect(read().items.map((x) => x.messageID)).toEqual(["c", "g", "null", "r", "m2"]);
    db.exec("CREATE TABLE session_part(message_id,session_id,type,ordinal,time_created,data)");
    const part = (i: number, type: string, data: unknown, at = 86400002) =>
      db.run("INSERT INTO session_part VALUES('m2','r',?,?,?,?)", [
        type,
        i,
        at,
        JSON.stringify(data),
      ]);
    part(0, "text", { text: "first" });
    part(1, "text", { text: " + next" });
    part(2, "text", { text: "late" }, 90000000);
    for (const [i, status] of ["completed", "running", "error", "completed"].entries())
      part(3 + i, "tool", {
        name: "question",
        callID: `q${i}`,
        state: { status, metadata: i ? {} : { answers: [["secret", "b"], ["c"]] } },
      });
    add(3, "assistant", {
      content: [
        { type: "tool", output: "secret" },
        { type: "reasoning", text: "secret" },
      ],
    });
    add(4, "user", { text: "same" });
    add(5, "assistant", null);
    add(6, "assistant", { text: "standalone" });
    add(7, "user", { text: DEFAULT_WARM_PROMPT });
    add(8, "assistant", { text: "OK" });
    add(9, "user", { text: "synthetic", synthetic: true });
    add(10, "compaction", {});
    add(11, "assistant", { text: "new" });
    const files = readdirSync(root);
    const { report, items, candidates } = read();
    expect(readdirSync(root)).toEqual(files);
    expect(report.sessions.map((s) => s.sessionID)).toEqual(["null", "r", "c", "g"]);
    expect(items[0].provenance).toBe("child");
    expect(items.map((x) => x.messageID)).toEqual([
      "c",
      "g",
      "null",
      "r",
      "m2",
      "m2",
      "m2",
      "m2",
      "m2",
      "m4",
      "m5",
      "m6",
      "m10",
      "m11",
    ]);
    expect(items.slice(5, 9).map((q) => [q.callID, q.state, q.selections])).toEqual([
      ["q0", "answered", 3],
      ["q1", "pending", undefined],
      ["q2", "failed", undefined],
      ["q3", "unknown", undefined],
    ]);
    expect(candidates.map((c) => [c.assistant, c.user, c.ambiguous])).toEqual([
      ["first + next", "same", true],
      ["standalone", undefined, true],
      ["new", undefined, true],
    ]);
    expect(JSON.stringify(items)).not.toContain("secret");
    db.close();
    const bytes = readFileSync(file);
    expect(read().items).toEqual(items);
    expect(readFileSync(file)).toEqual(bytes);
    expect(readdirSync(root)).toEqual(["db"]);
  } finally {
    if (old === undefined) delete process.env.OPENCODE_DB;
    else process.env.OPENCODE_DB = old;
    rmSync(root, { recursive: true, force: true });
  }
});
