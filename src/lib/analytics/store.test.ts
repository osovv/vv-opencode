// FILE: src/lib/analytics/store.test.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify native usage projection against disposable OpenCode 2.5.1 SQLite fixtures.
//   SCOPE: Read-only native relative paths, symlink WAL access, sanitized rejection, message identity, filters, forks, attribution, optional labels and prompt versions.
//   DEPENDS: [bun:test, bun:sqlite, node:fs, node:os, node:path, src/lib/analytics/store.ts]
//   LINKS: [M-PLUGIN-ANALYTICS, V-M-PLUGIN-ANALYTICS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   root - Isolated XDG data home.
//   directory - Native OpenCode data directory.
//   path - Fixture database filename.
//   start - UTC fixture boundary.
//   tokens - Complete native counters.
//   step - Synthetic assistant message with private content.
//   marked - User message with admission metadata.
//   fixture - Create native session and message tables in an isolated data home.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-USAGE T-001 - Exercise native usage and read-only access.]
// END_CHANGE_SUMMARY

import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readAnalyticsRecords } from "./store.js";

let root: string;
let directory: string;
let path: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "vvoc-native-"));
  directory = join(root, "opencode");
  path = join(directory, "opencode.db");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const start = Date.parse("2026-08-19T00:00:00Z");
const tokens = { input: 5, output: 4, reasoning: 3, cache: { read: 2, write: 1 } };
const step = {
  model: { id: "one", providerID: "host" },
  agent: "build",
  tokens,
  cost: 0,
  content: [{ text: "private" }],
};
const marked = { text: "private", metadata: { vvocVersion: "1.2.3-beta.1+build" } };

function fixture() {
  mkdirSync(directory);
  const db = new Database(path);
  db.run(`
    CREATE TABLE session_v2(id TEXT PRIMARY KEY, project_id TEXT, directory TEXT,
      version TEXT, title TEXT, time_created INTEGER, fork_session_id TEXT, agent TEXT, model TEXT);
    CREATE TABLE session_message(id TEXT PRIMARY KEY, session_id TEXT, type TEXT,
      seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT, UNIQUE(session_id, seq));
    INSERT INTO session_v2 VALUES
      ('a','project','/work','2.5.1','Title',${start - 100},NULL,'fallback','fallback'),
      ('b','project','/work','2.5.0',NULL,${start},'a','fallback','fallback');
  `);
  function add(seq: number, type: string, data: unknown, time = start, session = "a") {
    db.run("INSERT INTO session_message VALUES (?, ?, ?, ?, ?, ?, ?)", [
      `${session}-${seq}`,
      session,
      type,
      seq,
      time,
      time + 1,
      typeof data === "string" ? data : JSON.stringify(data),
    ]);
  }
  return { db, add };
}

test("projects only native steps with step-local identity and optional titles", async () => {
  const { db, add } = fixture();
  add(1, "user", marked);
  add(2, "assistant", step);
  add(3, "compaction", { tokens, summary: "private", model: { id: "two", providerID: "other" } });
  add(4, "assistant", { tokens });
  add(5, "idle", step);
  add(6, "user", step);
  db.close();
  const records = await readAnalyticsRecords({ dataHomeOverride: root });
  expect(records).toHaveLength(3);
  expect(records[0]).toEqual({
    kind: "usage",
    ts: "2026-08-19T00:00:00.000Z",
    projectID: "project",
    projectDirectory: "/work",
    sessionID: "a",
    messageID: "a-2",
    providerID: "host",
    modelID: "one",
    agent: "build",
    cost: 0,
    tokens: { input: 5, output: 4, reasoning: 3, cacheRead: 2, cacheWrite: 1 },
    opencodeVersion: "2.5.1",
    vvocVersion: "unknown",
  });
  expect(records[1]).toMatchObject({ modelID: "two", providerID: "other", agent: "", cost: NaN });
  expect(records[2]).toMatchObject({ modelID: "", providerID: "", agent: "", messageID: "a-4" });
  expect(JSON.stringify(records)).not.toContain("private");
  const titled = await readAnalyticsRecords({ dataHomeOverride: root, includeTitles: true });
  expect(titled.filter((r) => r.kind === "session")).toEqual([
    { kind: "session", ts: records[0].ts, projectID: "project", sessionID: "a", title: "Title" },
  ]);
});

test("uses the nearest prompt by sequence, never crossing an idle or unmarked boundary", async () => {
  const { db, add } = fixture();
  add(1, "user", marked, start - 1);
  add(2, "assistant", step);
  add(3, "compaction", step);
  add(4, "idle", {});
  add(5, "assistant", step);
  let seq = 6;
  for (const bad of [
    undefined,
    123,
    "01.2.3",
    "1.2.3-00",
    "1.2.3-",
    "1.2.3+" + "x".repeat(128),
    "secret",
  ]) {
    add(seq++, "user", marked, start + 1);
    add(seq++, "user", { metadata: { vvocVersion: bad } });
    add(seq++, "assistant", step);
  }
  add(seq++, "user", marked);
  add(seq++, "user", "{");
  add(seq++, "assistant", step);
  db.close();
  const rows = await readAnalyticsRecords({
    dataHomeOverride: root,
    includeVersion: true,
    since: "2026-08-19",
  });
  const versions = rows.map((r) => r.kind === "usage" && r.vvocVersion);
  expect(versions).toEqual([
    "1.2.3-beta.1+build",
    "1.2.3-beta.1+build",
    ...Array(9).fill("unknown"),
  ]);
});

test("excludes inherited steps and markers; scopes large ID lists and inclusive UTC dates", async () => {
  const { db, add } = fixture();
  add(1, "user", marked);
  add(2, "assistant", step);
  add(1, "user", marked, start - 2, "b");
  add(2, "assistant", step, start - 1, "b");
  add(3, "assistant", step, start, "b");
  add(4, "assistant", step, start + 86_399_999, "b");
  add(5, "assistant", step, start + 86_400_000, "b");
  db.close();
  const options = { dataHomeOverride: root, includeVersion: true };
  expect(await readAnalyticsRecords(options)).toHaveLength(4);
  expect(await readAnalyticsRecords({ ...options, sessionIDs: [] })).toEqual([]);
  const rows = await readAnalyticsRecords({
    ...options,
    sessionIDs: [...Array(40000).fill("x' OR 1=1"), "b", "b"],
    since: "2026-08-19",
    until: "2026-08-19",
  });
  expect(rows.map((r) => r.kind === "usage" && r.messageID)).toEqual(["b-3", "b-4"]);
  expect(await readAnalyticsRecords({ ...options, sessionIDs: ["missing"] })).toEqual([]);
  expect(rows[0]).toMatchObject({ vvocVersion: "unknown", opencodeVersion: "2.5.0" });
});

test("malformed rows and missing usage do not manufacture steps or hide valid neighbors", async () => {
  const { db, add } = fixture();
  add(1, "assistant", "{");
  add(2, "compaction", {});
  add(3, "assistant", { tokens: { input: 0 } });
  let seq = 4;
  for (const input of [-1, 0.5, true, "1", null, {}, Number.MAX_SAFE_INTEGER + 1]) {
    add(seq++, "assistant", { tokens: { ...tokens, input } });
  }
  add(seq++, "assistant", step, Number.MAX_SAFE_INTEGER);
  add(seq++, "assistant", { tokens, agent: { text: "private" }, cost: true });
  db.close();
  const rows = await readAnalyticsRecords({ dataHomeOverride: root });
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ agent: "", cost: NaN });
});

test("absent, corrupt and incompatible databases fail closed without creating files or using old logs", async () => {
  const old = join(root, "vvoc", "analytics");
  mkdirSync(old, { recursive: true });
  const log = join(old, "usage-2026-08.jsonl");
  const line = '{"kind":"usage","messageID":"old"}\n';
  writeFileSync(log, line);
  const read = () => readAnalyticsRecords({ dataHomeOverride: root });
  expect(await readAnalyticsRecords({ dataHomeOverride: root, sessionIDs: [] })).toEqual([]);
  await expect(read()).rejects.toThrow(/^OpenCode usage database unavailable\.$/);
  expect(readdirSync(root)).toEqual(["vvoc"]);
  mkdirSync(directory);
  await expect(read()).rejects.toThrow(/^OpenCode usage database unavailable\.$/);
  expect(readdirSync(directory)).toEqual([]);
  const db = new Database(path);
  db.run("CREATE TABLE session_message(id TEXT)");
  db.close();
  await expect(read()).rejects.toThrow(/^OpenCode usage database unavailable\.$/);
  writeFileSync(path, "corrupt");
  await expect(read()).rejects.toThrow(/^OpenCode usage database unavailable\.$/);
  expect(readFileSync(path, "utf8")).toBe("corrupt");
  expect(readFileSync(log, "utf8")).toBe(line);
});

test("resolves relative OPENCODE_DB from the data directory and follows the target WAL", async () => {
  const { db, add } = fixture();
  const previous = process.env.OPENCODE_DB;
  const home = process.env.OPENCODE_DATA_HOME;
  try {
    db.run("PRAGMA journal_mode=WAL");
    db.run("PRAGMA wal_checkpoint(TRUNCATE)");
    add(1, "assistant", step);
    symlinkSync(path, join(root, "custom.db"));
    process.env.OPENCODE_DATA_HOME = root;
    process.env.OPENCODE_DB = "custom.db";
    expect(await readAnalyticsRecords()).toHaveLength(1);
  } finally {
    db.close();
    if (previous === undefined) delete process.env.OPENCODE_DB;
    else process.env.OPENCODE_DB = previous;
    if (home === undefined) delete process.env.OPENCODE_DATA_HOME;
    else process.env.OPENCODE_DATA_HOME = home;
  }
});

test("reads committed WAL steps but never silently loses a detached WAL", async () => {
  const { db, add } = fixture();
  db.run("PRAGMA journal_mode=WAL");
  add(1, "assistant", step);
  db.run("BEGIN");
  add(2, "assistant", step);
  expect(await readAnalyticsRecords({ dataHomeOverride: root })).toHaveLength(1);
  db.run("ROLLBACK");
  const wal = readFileSync(`${path}-wal`);
  db.close();
  writeFileSync(`${path}-wal`, wal);
  await expect(readAnalyticsRecords({ dataHomeOverride: root })).rejects.toThrow(
    /^OpenCode usage database unavailable\.$/,
  );
  expect(readdirSync(directory).sort()).toEqual(["opencode.db", "opencode.db-wal"]);
});

test("respects explicit database and home overrides without fallback or WAL sidecar creation", async () => {
  const { db, add } = fixture();
  db.run("PRAGMA journal_mode=WAL");
  add(1, "assistant", step);
  db.close();
  const before = readFileSync(path);
  const keys = ["OPENCODE_DB", "OPENCODE_DATA_HOME", "XDG_DATA_HOME"];
  const saved = keys.map((k) => process.env[k]);
  try {
    process.env.XDG_DATA_HOME = root;
    delete process.env.OPENCODE_DB;
    delete process.env.OPENCODE_DATA_HOME;
    expect(await readAnalyticsRecords()).toHaveLength(1);
    process.env.OPENCODE_DATA_HOME = root;
    await expect(readAnalyticsRecords()).rejects.toThrow(/^OpenCode usage database unavailable\.$/);
    process.env.OPENCODE_DB = path;
    expect(await readAnalyticsRecords()).toHaveLength(1);
    process.env.OPENCODE_DATA_HOME = directory;
    for (const bad of ["", ":memory:", join(root, "missing")]) {
      process.env.OPENCODE_DB = bad;
      await expect(readAnalyticsRecords()).rejects.toThrow(
        /^OpenCode usage database unavailable\.$/,
      );
      expect(await readAnalyticsRecords({ dataHomeOverride: root })).toHaveLength(1);
    }
    delete process.env.OPENCODE_DB;
    expect(await readAnalyticsRecords()).toHaveLength(1);
  } finally {
    keys.forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key];
      else process.env[key] = saved[i];
    });
  }
  expect(readdirSync(directory)).toEqual(["opencode.db"]);
  expect(readFileSync(path)).toEqual(before);
});
