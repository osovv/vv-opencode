import type { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { realpathSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import { getGlobalVvocDataDir } from "../vvoc-paths.js";
import { withHistoryDatabase } from "./store.js";

export function checkoutRoot() {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).replace(/\n$/, "");
  if (!isAbsolute(root)) throw new Error();
  return realpathSync(root);
}

export function matches(root: string, directory: string) {
  try {
    return isAbsolute(directory) && realpathSync(directory) === root;
  } catch {
    return false;
  }
}

export function projectKey(root: string, db?: Database) {
  const ids = new Set<string>();
  if (db)
    for (const sql of [
      "SELECT id,worktree AS directory FROM project",
      "SELECT project_id AS id,directory FROM project_directory",
      "SELECT DISTINCT project_id AS id,directory FROM session_v2",
    ]) {
      try {
        for (const row of db.query<{ id: string; directory: string }, []>(sql).iterate())
          if (row.id != null && matches(root, row.directory)) ids.add(row.id);
      } catch {
        /* Optional source in this storage generation. */
      }
    }
  const [id] = ids;
  if (
    ids.size === 1 &&
    typeof id === "string" &&
    id !== "global" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(id)
  )
    return id;
  return `root.${createHash("sha256").update(root).digest("hex")}`;
}

export function analyticsPath(root: string) {
  let key;
  try {
    key = withHistoryDatabase((db) => projectKey(root, db));
  } catch {
    key = projectKey(root);
  }
  return resolve(getGlobalVvocDataDir(), "analytics", key);
}
