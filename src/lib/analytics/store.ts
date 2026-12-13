// FILE: src/lib/analytics/store.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Project native OpenCode step usage for local CLI diagnostics without collecting data.
//   SCOPE: Read-only SQLite access using canonical native data paths with WAL consistency checks, unique message IDs, session and UTC day filters, fork exclusion, optional titles and prompt version. Reject unavailable databases without revealing values.
//   DEPENDS: [bun:sqlite, node:fs, node:path, node:url, src/lib/vvoc-paths.ts, src/lib/analytics/types.ts]
//   LINKS: [M-PLUGIN-ANALYTICS, M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   readAnalyticsRecords - Read chronological native usage and optional session labels, failing closed.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-USAGE T-001 - Replace local persistence with native scalar projections.]
// END_CHANGE_SUMMARY

import { constants, Database } from "bun:sqlite";
import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { getDataHome } from "../vvoc-paths.js";
import type { AnalyticsRecord, UsageTokens } from "./types.js";

type ReadOptions = {
  dataHomeOverride?: string | undefined;
  sessionIDs?: readonly string[] | undefined;
  since?: string | undefined;
  until?: string | undefined;
  includeTitles?: boolean | undefined;
  includeVersion?: boolean | undefined;
};

function databasePath(root?: string): string {
  if (root !== undefined) return root.trim() ? join(root, "opencode", "opencode.db") : "";
  const { OPENCODE_DB, OPENCODE_DATA_HOME } = process.env;
  const file = OPENCODE_DB ?? "opencode.db";
  if (!file.trim() || file === ":memory:") return "";
  if (isAbsolute(file)) return file;
  const home = OPENCODE_DATA_HOME ?? join(getDataHome(), "opencode");
  return home.trim() ? join(home, file) : "";
}

function openReader(path: string) {
  const before = statSync(path, { bigint: true });
  if (!before.isFile()) return;
  // Even a read-only SQLite connection can create WAL sidecars. Use the main
  // file alone only when no WAL data needs replaying; never ignore live writes.
  const wal = statSync(`${path}-wal`, { throwIfNoEntry: false });
  if (wal && !wal.isFile()) return;
  if (wal && statSync(`${path}-shm`, { throwIfNoEntry: false })?.isFile())
    return { db: new Database(path, { readonly: true }) };
  if (!wal?.size && !statSync(`${path}-journal`, { throwIfNoEntry: false })) {
    // A writer may have opened or checkpointed the DB while the main file
    // was being read. Discard that result instead of returning stale totals.
    const verify = () => {
      const after = statSync(path, { bigint: true });
      if (
        before.ino !== after.ino ||
        before.dev !== after.dev ||
        before.ctimeNs !== after.ctimeNs ||
        statSync(`${path}-wal`, { throwIfNoEntry: false })?.size ||
        statSync(`${path}-journal`, { throwIfNoEntry: false })
      )
        throw new Error();
    };
    return {
      verify,
      db: new Database(
        `${pathToFileURL(path).href}?immutable=1`,
        constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
      ),
    };
  }
}

const semver =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function promptVersion(value: string | null) {
  if (!value || value.length > 128) return "unknown";
  const match = semver.exec(value);
  if (!match || match[1]?.split(".").some((id) => /^0\d+$/.test(id))) return "unknown";
  return value;
}

// Select the boundary before validating its marker: malformed or unmarked
// prompts and idle must not let an older version leak into the next turn.
const versionSQL = `(
  SELECT CASE WHEN p.type = 'user' AND json_valid(p.data) THEN
    CASE WHEN json_type(p.data, '$.metadata.vvocVersion') = 'text'
      AND length(CAST(json_extract(p.data, '$.metadata.vvocVersion') AS BLOB)) <= 128
      AND instr(json_extract(p.data, '$.metadata.vvocVersion'), char(0)) = 0
      THEN json_extract(p.data, '$.metadata.vvocVersion') END
    END
  FROM session_message p
  WHERE p.session_id = m.session_id AND p.seq < m.seq AND p.type IN ('user', 'idle')
    AND (s.fork_session_id IS NULL OR p.time_created >= s.time_created)
  ORDER BY p.seq DESC LIMIT 1
)`;

type Row = UsageTokens & {
  created: number;
  sessionID: string;
  messageID: string;
  projectID: string;
  projectDirectory: string;
  opencodeVersion: string;
  title: string | null;
  version: string | null;
  agent: string;
  providerID: string;
  modelID: string;
  cost: number | null;
};

// Only static field paths enter SQL. json_extract alone also returns objects
// as serialized text and booleans as integers.
function scalar(path: string, type: "text" | "number") {
  const types = type === "text" ? "'text'" : "'integer', 'real'";
  return `CASE WHEN json_type(m.data, '$.${path}') IN (${types})
    THEN json_extract(m.data, '$.${path}') ELSE ${type === "text" ? "''" : "NULL"} END`;
}

function query(db: Database, options: ReadOptions) {
  const filters = [];
  const args: (string | number)[] = [];
  if (options.sessionIDs) {
    filters.push("AND m.session_id IN (SELECT value FROM json_each(?))");
    args.push(JSON.stringify(options.sessionIDs));
  }
  if (options.since !== undefined) {
    filters.push("AND m.time_created >= ?");
    args.push(Date.parse(`${options.since}T00:00:00Z`));
  }
  if (options.until !== undefined) {
    filters.push("AND m.time_created <= ?");
    args.push(Date.parse(`${options.until}T23:59:59.999Z`));
  }
  return db
    .query<Row, (string | number)[]>(`
    SELECT m.id AS messageID, m.session_id AS sessionID, m.time_created AS created,
      s.project_id AS projectID, s.directory AS projectDirectory, s.version AS opencodeVersion,
      ${options.includeTitles ? "s.title" : "NULL"} AS title,
      ${options.includeVersion ? versionSQL : "NULL"} AS version,
      ${scalar("agent", "text")} AS agent,
      ${scalar("model.providerID", "text")} AS providerID,
      ${scalar("model.id", "text")} AS modelID,
      ${scalar("cost", "number")} AS cost,
      ${scalar("tokens.input", "number")} AS input,
      ${scalar("tokens.output", "number")} AS output,
      ${scalar("tokens.reasoning", "number")} AS reasoning,
      ${scalar("tokens.cache.read", "number")} AS cacheRead,
      ${scalar("tokens.cache.write", "number")} AS cacheWrite
    FROM session_message m JOIN session_v2 s ON s.id = m.session_id
    WHERE m.type IN ('assistant', 'compaction') AND json_valid(m.data)
      AND (s.fork_session_id IS NULL OR m.time_created >= s.time_created)
      ${filters.join("\n")}
    ORDER BY m.time_created, m.session_id, m.seq
  `)
    .iterate(...args);
}

// START_BLOCK_ANALYTICS_READ
export async function readAnalyticsRecords(options: ReadOptions = {}): Promise<AnalyticsRecord[]> {
  if (options.sessionIDs?.length === 0) return [];
  let db: Database | undefined;
  try {
    const path = databasePath(options.dataHomeOverride);
    if (!path) throw new Error();
    const reader = openReader(realpathSync(path));
    if (!reader) throw new Error();
    db = reader.db;
    db.run("PRAGMA query_only = ON");
    const records: AnalyticsRecord[] = [];
    const titled = new Set<string>();
    for (const row of query(db, options)) {
      const {
        created,
        sessionID,
        projectID,
        messageID,
        title,
        version,
        cost,
        input,
        output,
        reasoning,
        cacheRead,
        cacheWrite,
        ...identity
      } = row;
      if (
        !sessionID ||
        !messageID ||
        !Number.isSafeInteger(created) ||
        created < 0 ||
        created > 8_640_000_000_000_000
      )
        continue;
      const tokens = { input, output, reasoning, cacheRead, cacheWrite };
      if (!Object.values(tokens).every((n) => Number.isSafeInteger(n) && n >= 0)) continue;
      const ts = new Date(created).toISOString();
      if (title && !titled.has(sessionID)) {
        records.push({ kind: "session", ts, sessionID, projectID, title });
        titled.add(sessionID);
      }
      records.push({
        kind: "usage",
        ts,
        sessionID,
        projectID,
        messageID,
        ...identity,
        tokens,
        vvocVersion: promptVersion(version),
        cost: cost !== null && Number.isFinite(cost) && cost >= 0 ? cost : NaN,
      });
    }
    reader.verify?.();
    return records;
  } catch {
    throw new Error("OpenCode usage database unavailable.");
  } finally {
    db?.close();
  }
}
// END_BLOCK_ANALYTICS_READ
