import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const READER = new URL(
  "../../templates/skills/vvoc-project-session-history/scripts/context_history.py",
  import.meta.url,
).pathname;

test.skipIf(!Bun.which("python3"))(
  "installed history examples recover scoped evidence without private parts",
  async () => {
    const text = await Bun.file(
      new URL("../../templates/skills/vvoc-project-session-history/SKILL.md", import.meta.url),
    ).text();
    const examples = [...text.matchAll(/```sql\n([\s\S]*?)```/g)].map((m) => m[1]);
    const dir = mkdtempSync(join(tmpdir(), "history-sql-"));
    try {
      const file = join(dir, "history.db");
      const db = new Database(file);
      db.exec(`CREATE TABLE session_v2(id,parent_id,project_id,fork_session_id,time_created);
 INSERT INTO session_v2 VALUES ('s',NULL,'p',NULL,1),('child','s','p',NULL,2),
 ('other','s','foreign',NULL,2),('fork','s','p','s',2);
 CREATE TABLE session_message(id,session_id,seq,time_created,type,data);
 INSERT INTO session_message VALUES ('u','s',1,1,'user','{"text":"before"}'),
 ('a','s',2,2,'assistant','{"content":[]}'),('u2','s',3,3,'user','{"text":"after"}'),
 ('fake','s',4,4,'user','{"synthetic":true,"text":"private"}'),
 ('late','s',5,10,'user','{"text":"private"}');
 CREATE TABLE session_part(message_id,session_id,ordinal,time_created,type,data);
 INSERT INTO session_part VALUES ('a','s',0,2,'reasoning','{"text":"private"}'),
 ('a','s',2,3,'text','{"text":"second"}'),('a','s',1,2,'text','{"text":"first"}'),
 ('a','s',3,4,'tool','{"name":"question","callID":"c","state":{"status":"completed","metadata":{"answers":[["A","B"]]},"output":"private"}}'),
 ('a','s',4,5,'text','{"ignored":true,"text":"private"}'),
 ('a','s',5,10,'text','{"text":"private"}');`);
      db.close();
      const output = execFileSync(
        "python3",
        [
          "-c",
          `
import sqlite3,sys,json,pathlib
with sqlite3.connect(pathlib.Path(sys.argv[1]).as_uri()+"?mode=ro",uri=True) as db:
    db.execute("PRAGMA query_only=ON")
    args=dict(sid="s",mid="a",lo=1,hi=5,cutoff=10)
    print(json.dumps([db.execute(sql,args).fetchall() for sql in json.load(sys.stdin)]))
`,
          file,
        ],
        { input: JSON.stringify(examples), encoding: "utf8" },
      );
      expect(JSON.parse(output)).toEqual([
        [
          ["u", 1, "user", "before"],
          ["u2", 3, "user", "after"],
        ],
        [
          [1, "first"],
          [2, "second"],
        ],
        [["child", "s"]],
        [["c", "completed", '[["A","B"]]']],
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test.skipIf(!Bun.which("python3"))(
  "reader pages every matched event, preserves rereads and isolates project and payload",
  () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), "context-history-")));
    const file = join(dir, "history?.db");
    const now = Date.UTC(2026, 11, 5);
    const run = (...args: string[]) =>
      spawnSync(
        "python3",
        [
          READER,
          "--project",
          dir,
          "--db",
          file,
          "--since",
          "2026-12-05",
          "--until",
          "2026-12-05",
          "--before-ms",
          String(now + 86400000),
          ...args,
        ],
        { encoding: "utf8" },
      );
    const page = (...args: string[]) => {
      const r = run(...args);
      expect(r.status).toBe(0);
      expect(r.stdout).not.toContain("DO_NOT_PRINT");
      return JSON.parse(r.stdout);
    };
    try {
      execFileSync("git", ["init", "-q", dir]);
      writeFileSync(join(dir, "AGENTS.md"), "fixture");
      for (let i = 4; i < 24; i++) writeFileSync(join(dir, `guide-${i}.md`), "fixture");
      execFileSync("git", ["-C", dir, "add", "."]);
      const alias = join(dir, "alias");
      symlinkSync(dir, alias, "dir");
      expect(run().status).not.toBe(0);
      expect(existsSync(file)).toBe(false);
      const db = new Database(file);
      db.exec(`CREATE TABLE session_v2(id TEXT, parent_id TEXT, project_id TEXT, directory TEXT,time_created INTEGER,time_updated INTEGER);
      CREATE TABLE session_message(id TEXT, session_id TEXT, type TEXT, data TEXT,time_created INTEGER, seq INTEGER);
      CREATE TABLE session_part(message_id TEXT, session_id TEXT, type TEXT,data TEXT,time_created INTEGER, ordinal INTEGER)`);
      for (const [id, parent, project, path] of [
        ["one", null, "p", alias],
        ["child", "one", "p", dir],
        ["other", null, "p", dir + "-sibling"],
        ["DO_NOT_PRINT", "one", "foreign", dir + "-foreign"],
        ["unassigned", null, null, dir],
        ["DO_NOT_PRINT_NULL", "unassigned", null, dir + "-foreign"],
      ]) {
        db.run("INSERT INTO session_v2 VALUES(?,?,?,?,?,?)", [
          id!,
          parent!,
          project!,
          path!,
          now,
          now + 1000,
        ]);
      }
      db.run("INSERT INTO session_message VALUES('u','one','user',?,?,0)", [
        JSON.stringify({ text: "I meant reviewed and fixed tests instead: DO_NOT_PRINT" }),
        now,
      ]);
      for (let i = 0; i < 24; i++) {
        const call = JSON.stringify({
          type: "tool",
          id: `c${i}`,
          name: i === 2 ? "edit" : "read",
          state: {
            status: i === 4 ? "error" : "completed",
            input: {
              path: join(alias, i < 4 ? "AGENTS.md" : `guide-${i}.md`),
              content: "DO_NOT_PRINT",
            },
            content: "DO_NOT_PRINT",
          },
        });
        db.run("INSERT INTO session_part VALUES('a','one','tool',?,?,?)", [call, now + i + 1, i]);
        if (i === 0)
          db.run("INSERT INTO session_message VALUES('a','one','assistant',?,?,1)", [
            JSON.stringify({
              content: [JSON.parse(call), { type: "reasoning", text: "DO_NOT_PRINT" }],
            }),
            now + i + 1,
          ]);
      }
      db.close();
      expect(page().items).toEqual([
        { session: "child", parent: "one" },
        { session: "one", parent: null },
        { session: "unassigned", parent: null },
      ]);
      expect(page("--exclude-session", "one").items).toEqual([
        { session: "unassigned", parent: null },
      ]);
      expect(page("--session", "one", "--before-ms", String(now + 4)).total).toBe(4);
      expect(run("--session", "other").status).not.toBe(0);
      const first = page("--session", "one", "--page-size", "20");
      const last = page("--session", "one", "--offset", String(first.next_offset));
      const events = [...first.items, ...last.items];
      expect(first.total).toBe(25);
      expect(last.next_offset).toBeNull();
      expect(events.map((e) => e.seq)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
      expect(events[0].hints).toEqual(["possible-correction", "review", "repair", "tests"]);
      expect(events.slice(2, 5).map((e) => [e.tool, e.file])).toEqual([
        ["read", "AGENTS.md"],
        ["edit", "AGENTS.md"],
        ["read", "AGENTS.md"],
      ]);
      expect(events[5].status).toBe("error");
      expect(new Set(events.slice(1).map((e) => e.file)).size).toBe(21);
      expect(page("--since", "2026-12-07", "--until", "2026-12-08").total).toBe(0);
      const malformed = new Database(file);
      malformed.run("INSERT INTO session_message VALUES('bad','child','user','null',?,0)", [now]);
      malformed.run("INSERT INTO session_part VALUES('bad','unassigned','tool',?,?,0)", [
        JSON.stringify(["DO_NOT_PRINT"]),
        now,
      ]);
      malformed.close();
      for (const id of ["child", "unassigned"]) {
        const result = run("--session", id);
        expect(result.status).toBe(1);
        expect(result.stdout).toBe("");
        expect(result.stderr.trim()).toBe(
          "History unavailable: unsupported history record: expected a JSON object",
        );
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
