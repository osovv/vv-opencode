// FILE: src/lib/context-history.test.ts
// START_MODULE_CONTRACT
//   PURPOSE: Exercise the shipped context-review reader at its SQLite and stdout boundaries.
//   SCOPE: Canonical checkout selection, descendants, pagination, event ordering, hint labels, payload exclusion and unavailable or malformed history. Exercise the reader under native session history.
//   DEPENDS: [bun:test, bun:sqlite, node:child_process, node:fs, node:os, node:path, templates/skills/vvoc-project-session-history/scripts/context_history.py]
//   LINKS: [M-CLI-MANAGED-SKILLS, V-M-CLI-MANAGED-SKILLS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   READER - Path to the shipped Python CLI exercised in an isolated checkout.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-VVOC-3-INDEPENDENT-SKILLS - Exercise the reader under native session history.]
// END_CHANGE_SUMMARY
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

// START_BLOCK_READER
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
// END_BLOCK_READER
