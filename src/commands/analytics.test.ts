// FILE: src/commands/analytics.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify the analytics CLI against disposable OpenCode SQLite fixtures.
//   SCOPE: Ordering rules, native session titles and version grouping, table rendering, flag validation, JSON output, empty state and env-directed store reads.
//   DEPENDS: [bun:test, node:fs/promises, node:os, node:path, src/commands/analytics.ts, src/lib/analytics/store.ts, src/lib/analytics/types.ts]
//   LINKS: [M-CLI-COMMANDS, V-M-CLI-COMMANDS, V-M-PLUGIN-ANALYTICS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   usage - Builds a usage record fixture.
//   group - Builds a grouped metrics fixture.
//   runCommand - Invokes the cache-hit-rate command with captured output.
//   withStore - Seeds an isolated data home with records and runs a callback.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-USAGE T-003 - Exercise scalar usage and admission version grouping.]
// END_CHANGE_SUMMARY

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
    await cacheHitRateCommand.run!({
      args: args as never,
      ctx: {} as never,
      cmd: cacheHitRateCommand,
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
