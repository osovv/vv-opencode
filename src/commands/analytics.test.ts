import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildCacheHitRateRows,
  cacheHitRateCommand,
  orderGroups,
  renderCacheHitRateTable,
  sessionDisplayLabel,
} from "./analytics.js";
import { Database } from "bun:sqlite";
import { decisionsCommand } from "./history.js";
import { createDefaultVvocConfig } from "../lib/vvoc-config.js";
import { existsSync, symlinkSync, readFileSync, writeFileSync } from "node:fs";

test("local CLI: anchored pagination, cutoff, backfill and workspace identity", async () => {
  const home = await mkdtemp(join(tmpdir(), "report-"));
  const root = join(home, "a/repo"),
    other = join(home, "b/repo"),
    sub = join(root, "sub");
  const file = join(home, "fixture.db");
  const db = new Database(file);
  const run = (cwd: string, ...args: string[]) =>
    Bun.spawnSync([process.execPath, join(import.meta.dir, "../cli.ts"), "analytics", ...args], {
      cwd,
      env: { PATH: process.env.PATH, HOME: home, XDG_DATA_HOME: home, OPENCODE_DB: file },
    });
  try {
    for (const cwd of [root, other]) Bun.spawnSync(["git", "init", "-q", cwd]);
    await mkdir(sub);
    symlinkSync(sub, join(home, "link"));
    const path = (cwd: string) => run(cwd, "path").stdout.toString().trim();
    const fallback = path(root);
    expect(fallback).toContain("/analytics/root.");
    expect(path(other)).not.toBe(fallback);
    db.exec(`CREATE TABLE session_v2(id,parent_id,project_id,directory,time_created,fork_session_id);
 CREATE TABLE session_message(id,session_id,type,seq,time_created,data);`);
    for (const [id, dir] of [
      ["a", root],
      ["b", other],
    ])
      db.run("INSERT INTO session_v2 VALUES(?,NULL,'project',?,1,NULL)", [id, dir]);
    expect(path(join(home, "link"))).toBe(join(home, "vvoc/analytics/project"));
    expect(path(other)).toBe(path(root));
    expect(existsSync(join(home, "vvoc"))).toBe(false);
    expect(JSON.parse(run(root, "sessions", "--json").stdout.toString())).toMatchObject({
      status: "ok",
      total: 0,
      items: [],
    });
    const add = (id: string, sid: string, seq: number, time: number) =>
      db.run(`INSERT INTO session_message VALUES(?,?,'user',?,?, '{"text":"private"}')`, [
        id,
        sid,
        seq,
        time,
      ]);
    add("one", "a", 1, 10);
    add("two", "a", 2, 10);
    add("other", "b", 1, 10);
    const page = (n: number) => {
      const r = run(
        root,
        "sessions",
        "--json",
        "--before-ms",
        "20",
        "--page-size",
        "1",
        "--offset",
        String(n),
      );
      expect(r.stderr.toString()).toBe("");
      expect(r.exitCode).toBe(0);
      expect(r.stdout.toString()).not.toContain("private");
      return JSON.parse(r.stdout.toString());
    };
    const first = page(0);
    expect(first.total).toBe(2);
    add("late", "a", 3, 20);
    const second = page(first.nextOffset);
    expect([first.items[0].messageID, second.items[0].messageID, second.nextOffset]).toEqual([
      "one",
      "two",
      null,
    ]);
    add("backfill", "a", 0, 9);
    expect(page(0).items[0].messageID).toBe("backfill");
    expect(run(root, "sessions", "--since", "2026-02-30").exitCode).toBe(1);
    expect(run(root, "sessions", "--page-size", "0").exitCode).toBe(1);
    expect(run(home, "path").exitCode).toBe(1);
    await mkdir(path(root), { recursive: true });
    writeFileSync(join(path(root), "saved.json"), JSON.stringify(first));
    expect(JSON.parse(readFileSync(join(path(other), "saved.json"), "utf8"))).toEqual(first);
    db.run("UPDATE session_v2 SET project_id='../unsafe'");
    expect(path(root)).toBe(fallback);
  } finally {
    db.close();
    await rm(home, { recursive: true, force: true });
  }
}, 30000);
import type { AnalyticsRecord, GroupedMetrics, UsageRecord } from "../lib/analytics/types.js";

function usage(overrides: Partial<UsageRecord> = {}): UsageRecord {
  return {
    kind: "usage",
    ts: "2026-08-19T10:00:00.000Z",
    projectID: "p1",
    projectDirectory: "/home/al/dev/project",
    sessionID: "ses_11111111",
    messageID: "msg_1",
    providerID: "anthropic",
    modelID: "claude-sonnet-4-5",
    agent: "build",
    tokens: { input: 100, output: 10, reasoning: 0, cacheRead: 900, cacheWrite: 100 },
    cost: 0.01,
    vvocVersion: "1.2.11",
    opencodeVersion: "1.18.18",
    ...overrides,
  };
}

function group(overrides: Partial<GroupedMetrics> = {}): GroupedMetrics {
  return {
    key: "2026-08-19",
    steps: 10,
    eligibleSteps: 9,
    coverage: 0.9,
    hitRate: 0.85,
    cacheRead: 900_000,
    cacheWrite: 100_000,
    input: 60_000,
    output: 20_000,
    reasoning: 5_000,
    ...overrides,
  };
}

describe("orderGroups", () => {
  test("date order sorts group keys descending", () => {
    const ordered = orderGroups(
      [group({ key: "2026-08-01" }), group({ key: "2026-08-19" }), group({ key: "2026-08-05" })],
      "date",
    );
    expect(ordered.map((entry) => entry.key)).toEqual(["2026-08-19", "2026-08-05", "2026-08-01"]);
  });

  test("steps order sorts descending by steps", () => {
    const ordered = orderGroups(
      [group({ key: "a", steps: 2 }), group({ key: "b", steps: 9 })],
      "steps",
    );
    expect(ordered.map((entry) => entry.key)).toEqual(["b", "a"]);
  });

  test("hit-rate order sorts descending with null rates last", () => {
    const ordered = orderGroups(
      [
        group({ key: "null", hitRate: null }),
        group({ key: "low", hitRate: 0.4 }),
        group({ key: "high", hitRate: 0.95 }),
      ],
      "hit-rate",
    );
    expect(ordered.map((entry) => entry.key)).toEqual(["high", "low", "null"]);
  });
});

describe("buildCacheHitRateRows", () => {
  test("labels session groups with the latest known title and short id", () => {
    const titles = new Map([["ses_11111111", "Fix cache bug"]]);
    const rows = buildCacheHitRateRows([group({ key: "ses_11111111" })], "session", titles);
    expect(rows[0].group).toBe("Fix cache bug ses_1111");
  });

  test("falls back to the short session id without a title", () => {
    expect(sessionDisplayLabel("ses_11111111", new Map())).toBe("ses_1111");
  });

  test("keeps non-session keys verbatim and preserves metric fields", () => {
    const rows = buildCacheHitRateRows([group({ key: "1.2.11" })], "vvoc", new Map());
    expect(rows[0]).toMatchObject({
      group: "1.2.11",
      steps: 10,
      eligibleSteps: 9,
      coverage: 0.9,
      hitRate: 0.85,
      cacheRead: 900_000,
      cacheWrite: 100_000,
      input: 60_000,
    });
  });
});

describe("renderCacheHitRateTable", () => {
  test("renders the documented header and formatted cells", () => {
    const table = renderCacheHitRateTable(
      buildCacheHitRateRows(
        [
          group({ key: "2026-08-19" }),
          group({ key: "2026-08-20", hitRate: null, eligibleSteps: 0, coverage: 0 }),
        ],
        "day",
        new Map(),
      ),
    );
    const lines = table.split("\n");
    expect(lines[0]).toContain("GROUP");
    expect(lines[0]).toContain("STEPS");
    expect(lines[0]).toContain("COVERAGE");
    expect(lines[0]).toContain("HIT-RATE");
    expect(lines[0]).toContain("CACHE-READ");
    expect(lines[0]).toContain("CACHE-WRITE");
    expect(lines[0]).toContain("FRESH-IN");
    expect(lines[1]).toContain("85.0%");
    expect(lines[1]).toContain("900.0k");
    expect(lines[1]).toContain("60.0k");
    expect(lines[2]).toContain("n/a");
  });
});

async function runCommand(
  args: Record<string, unknown>,
  command: typeof cacheHitRateCommand | ReturnType<typeof decisionsCommand> = cacheHitRateCommand,
): Promise<{ stdout: string[]; stderr: string[]; exitCode: number }> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  const originalExitCode = process.exitCode ?? 0;
  let exitCode = 0;
  console.log = (line: string) => {
    stdout.push(line);
  };
  console.error = (line: string) => {
    stderr.push(line);
  };
  try {
    await command.run!({
      args: args as never,
      ctx: {} as never,
      cmd: command,
      rawArgs: [] as never,
      options: {} as never,
      subCommand: undefined as never,
    } as never);
    exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = typeof originalExitCode === "number" ? originalExitCode : 0;
  }
  return { stdout, stderr, exitCode };
}

test("decisions CLI masks split text even with live plugin off; no tool answers", async () => {
  const home = await mkdtemp(join(tmpdir(), "cli-decisions-"));
  const old = {
    OPENCODE_DB: process.env.OPENCODE_DB,
    VVOC_CONFIG: process.env.VVOC_CONFIG,
    OPENCODE_SESSION_ID: process.env.OPENCODE_SESSION_ID,
  };
  const cwd = process.cwd();
  try {
    Bun.spawnSync(["git", "init", "-q", home]);
    process.chdir(home);
    process.env.OPENCODE_DB = join(home, "fixture.db");
    process.env.VVOC_CONFIG = join(home, "config.json");
    delete process.env.OPENCODE_SESSION_ID;
    const config = createDefaultVvocConfig();
    config.plugins["secrets-redaction"] = false;
    config.secretsRedaction.patterns.keywords.push({
      value: "SPLIT_SECRET",
      category: "PRIVATE",
      caseSensitive: true,
    });
    writeFileSync(process.env.VVOC_CONFIG, JSON.stringify(config));
    const db = new Database(process.env.OPENCODE_DB);
    db.exec(`CREATE TABLE session_v2(id,parent_id,project_id,directory,time_created,fork_session_id);
 CREATE TABLE session_message(id,session_id,type,seq,time_created,data);
 CREATE TABLE session_part(message_id,session_id,type,ordinal,time_created,data);
 INSERT INTO session_message VALUES('msg_a','ses_source','assistant',1,1,'{"content":[]}');
 INSERT INTO session_part VALUES('msg_a','ses_source','text',0,1,'{"text":"SPLIT_"}'),
 ('msg_a','ses_source','text',1,1,'{"text":"SECRET 🎯"}'),
 ('msg_a','ses_source','tool',2,1,'{"name":"question","state":{"metadata":{"answers":[["PRIVATE_ANSWER"]]}}}');`);
    db.run("INSERT INTO session_v2 VALUES('ses_source',NULL,'p',?,1,NULL)", [home]);
    db.close();
    let sent = "";
    const command = decisionsCommand(
      async () =>
        ({
          model: { list: async () => ({ data: [{ providerID: "p", id: "m", enabled: true }] }) },
          experimental: {
            generate: {
              decisions: async (input: unknown) => {
                sent = JSON.stringify(input);
                return { answers: [{ name: "user-decision", type: "predicate", probability: 0 }] };
              },
            },
          },
        }) as never,
    );
    const { stdout } = await runCommand({ json: true, "before-ms": "12" }, command);
    expect(sent).toContain("🎯");
    expect(sent).not.toMatch(/SPLIT_SECRET|PRIVATE_ANSWER|msg_a|ses_source/);
    expect(stdout[0]).not.toMatch(/SECRET|PRIVATE_ANSWER|🎯/);
    const saved = join(home, "report.json");
    writeFileSync(saved, stdout[0]);
    process.env.OPENCODE_SESSION_ID = "ses_later";
    expect(JSON.parse(readFileSync(saved, "utf8"))).toMatchObject({
      schemaVersion: 1,
      source: "OpenCode V2",
      since: "1970-01-01",
      beforeMs: 12,
      classifierVersion: 1,
      questionVersion: 1,
      inputPolicyVersion: 1,
      requestedModel: { providerID: "p", id: "m" },
      items: [{ sessionID: "ses_source", messageID: "msg_a", score: 0 }],
      unknownCharges: 1,
    });
  } finally {
    process.chdir(cwd);
    for (const [k, v] of Object.entries(old))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    await rm(home, { recursive: true, force: true });
  }
});

async function withStore(
  records: AnalyticsRecord[] | undefined,
  callback: () => Promise<void>,
): Promise<void> {
  const dataHome = await mkdtemp(join(tmpdir(), "vvoc-analytics-cli-"));
  const previous = process.env.VVOC_ANALYTICS_DATA_HOME;
  process.env.VVOC_ANALYTICS_DATA_HOME = dataHome;
  try {
    if (records) {
      await mkdir(join(dataHome, "opencode"));
      const db = new Database(join(dataHome, "opencode", "opencode.db"));
      try {
        db.exec(`CREATE TABLE session_v2(id TEXT PRIMARY KEY, project_id TEXT, directory TEXT, version TEXT, title TEXT, time_created INTEGER, fork_session_id TEXT);
          CREATE TABLE session_message(id TEXT PRIMARY KEY,session_id TEXT,seq INTEGER,type TEXT,time_created INTEGER,data TEXT);`);
        let seq = 0;
        for (const r of records) {
          db.run("INSERT OR IGNORE INTO session_v2 VALUES(?,?,?,?,NULL,0,NULL)", [
            r.sessionID,
            r.projectID,
            "/home/al/dev/project",
            "2.5.1",
          ]);
          if (r.kind === "session") {
            db.run("UPDATE session_v2 SET title=? WHERE id=?", [r.title, r.sessionID]);
            continue;
          }
          const time = Date.parse(r.ts);
          db.run("INSERT INTO session_message VALUES(?,?,?,'user',?,?)", [
            `user_${++seq}`,
            r.sessionID,
            seq,
            time,
            JSON.stringify({ metadata: { vvocVersion: r.vvocVersion } }),
          ]);
          db.run("INSERT OR REPLACE INTO session_message VALUES(?,?,?,'assistant',?,?)", [
            r.messageID,
            r.sessionID,
            ++seq,
            time,
            JSON.stringify({
              model: { id: r.modelID, providerID: r.providerID },
              agent: r.agent,
              cost: r.cost,
              tokens: {
                ...r.tokens,
                cache: { read: r.tokens.cacheRead, write: r.tokens.cacheWrite },
              },
            }),
          ]);
        }
      } finally {
        db.close();
      }
    }
    await callback();
  } finally {
    if (previous === undefined) {
      delete process.env.VVOC_ANALYTICS_DATA_HOME;
    } else {
      process.env.VVOC_ANALYTICS_DATA_HOME = previous;
    }
    await rm(dataHome, { recursive: true, force: true });
  }
}

describe("cacheHitRateCommand", () => {
  test("unavailable OpenCode data is not reported as zero usage", async () => {
    await withStore(undefined, async () => {
      const result = await runCommand({ json: true });
      expect(result.exitCode).toBe(1);
      expect(result.stderr[0]).toContain("OpenCode");
      expect(result.stdout).toEqual([]);
    });
  });

  test("applies the latest title only to session groups and counts each message once", async () => {
    const { ts, sessionID, projectID } = usage();
    const session = { kind: "session" as const, ts, sessionID, projectID, title: "First" };
    await withStore(
      [
        session,
        usage({ modelID: "old" }),
        usage({ modelID: "new" }),
        { ...session, title: "Last" },
      ],
      async () => {
        for (const [groupBy, label] of [
          ["session", "Last ses_1111"],
          ["model", "anthropic/new"],
        ]) {
          const { stdout } = await runCommand({ "group-by": groupBy, json: true });
          expect(JSON.parse(stdout.join("\n"))).toEqual([
            expect.objectContaining({ group: label, steps: 1 }),
          ]);
        }
      },
    );
  });

  test("prints a table grouped by vvoc version from the fixture store", async () => {
    await withStore(
      [
        usage({ messageID: "a", vvocVersion: "1.2.10" }),
        usage({ messageID: "b", vvocVersion: "1.2.11" }),
        usage({ messageID: "c", vvocVersion: "1.2.11" }),
      ],
      async () => {
        const { stdout } = await runCommand({ "group-by": "vvoc" });
        const output = stdout.join("\n");
        expect(output).toContain("GROUP");
        expect(output).toContain("1.2.10");
        expect(output).toContain("1.2.11");
      },
    );
  });

  test("prints machine-readable JSON with --json", async () => {
    await withStore(
      [usage({ messageID: "a" }), usage({ messageID: "b", ts: "2026-08-18T10:00:00.000Z" })],
      async () => {
        const { stdout } = await runCommand({ "group-by": "day", json: true });
        const rows = JSON.parse(stdout.join("\n")) as Array<{
          group: string;
          hitRate: number | null;
        }>;
        expect(Array.isArray(rows)).toBe(true);
        expect(rows).toHaveLength(2);
        expect(rows[0].group).toBe("2026-08-19");
      },
    );
  });

  test("prints the friendly empty state and exits 0 when nothing matches", async () => {
    await withStore([usage({ messageID: "a" })], async () => {
      const { stdout, exitCode } = await runCommand({ since: "2020-01-01", until: "2020-01-02" });
      expect(stdout[0]).toBe("No analytics records matched the given filters.");
      expect(exitCode).toBe(0);
    });
  });

  test("rejects an invalid --group-by naming the flag", async () => {
    const { stderr, exitCode } = await runCommand({ "group-by": "bogus" });
    expect(stderr[0]).toContain("--group-by");
    expect(exitCode).toBe(1);
  });

  test("rejects an invalid --since naming the flag", async () => {
    const { stderr, exitCode } = await runCommand({ since: "yesterday!" });
    expect(stderr[0]).toContain("--since");
    expect(exitCode).toBe(1);
  });

  test("respects --limit by truncating rendered rows", async () => {
    await withStore(
      [
        usage({ messageID: "d1", ts: "2026-08-17T10:00:00.000Z" }),
        usage({ messageID: "d2", ts: "2026-08-18T10:00:00.000Z" }),
        usage({ messageID: "d3", ts: "2026-08-19T10:00:00.000Z" }),
      ],
      async () => {
        const { stdout } = await runCommand({ "group-by": "day", limit: 2, json: true });
        const rows = JSON.parse(stdout.join("\n")) as unknown[];
        expect(rows).toHaveLength(2);
      },
    );
  });
});
