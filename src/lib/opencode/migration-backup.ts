// FILE: src/lib/opencode/migration-backup.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Save exclusive, byte-identical recovery files before config migration.
//   SCOPE: Project, Git and linked inputs use a private profile directory outside discovery; ordinary global files retain sibling recovery.
//   DEPENDS: [node:fs/promises, node:path, node:crypto, src/lib/vvoc-paths.ts]
//   LINKS: [M-CLI-CONFIG, V-M-CLI-CONFIG]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   BackupSafetyError - Value-free safety refusal suitable for migration diagnostics.
//   saveMigrationBackup - Validate the location and persist original bytes without overwrite.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-V3-READINESS - Keep migration copies out of working trees.]
// END_CHANGE_SUMMARY

import { createHash } from "node:crypto";
import { lstat, mkdir, open, readFile, realpath, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { getGlobalVvocDataDir } from "../vvoc-paths.js";

async function entry(path: string) {
  return lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
}

async function inRepository(path: string) {
  for (let dir = path; ; dir = dirname(dir)) {
    if (await entry(join(dir, ".git"))) return true;
    if (dir === dirname(dir)) return false;
  }
}

// START_BLOCK_PRIVATE_BACKUP
export class BackupSafetyError extends Error {}

export async function saveMigrationBackup(
  path: string,
  original: Buffer,
  source: string,
  projectRoot?: string,
): Promise<string> {
  const file = resolve(path);
  const info = await lstat(file);
  if (!info.isFile() || info.nlink !== 1 || !(await readFile(file)).equals(original))
    throw new BackupSafetyError(`Unsafe or changed migration input: ${file}`);
  const name = `${basename(file)}.vvoc-backup-${Date.now()}`;
  let dir = dirname(file);
  const parent = await realpath(dir);
  if (projectRoot || resolve(source) !== file || (await inRepository(parent))) {
    const root = getGlobalVvocDataDir();
    const key = createHash("sha256").update(resolve(source)).digest("hex");
    dir = join(root, "backups", key);
    if (!isAbsolute(root) || (await inRepository(dir)))
      throw new BackupSafetyError(`Unsafe backup location: ${dir}`);
    for (const excluded of [parent, ...(projectRoot ? [await realpath(projectRoot)] : [])]) {
      if (dir === excluded || dir.startsWith(excluded + sep))
        throw new BackupSafetyError(`Backup location inside configuration or project: ${dir}`);
    }
    // Validate each component before descending. Never chmod existing user directories.
    const chain: string[] = [];
    for (let p = dir; p !== dirname(p); p = dirname(p)) chain.unshift(p);
    for (const p of chain) {
      if (!(await entry(p))) {
        await mkdir(p, { mode: 0o700 }).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== "EEXIST") throw error;
        });
      }
      const current = await lstat(p);
      const privateDir = p === dirname(dir) || p === dir;
      if (
        !current.isDirectory() ||
        (privateDir && (current.mode & 0o077) !== 0) ||
        ((privateDir || p === root) && process.getuid && current.uid !== process.getuid())
      )
        throw new BackupSafetyError(`Unsafe backup directory: ${p}`);
    }
  }
  const backup = join(dir, name);
  const handle = await open(backup, "wx", 0o600);
  try {
    await handle.writeFile(original);
    await handle.sync();
  } catch (error) {
    await rm(backup, { force: true });
    throw error;
  } finally {
    await handle.close();
  }
  return backup;
}
// END_BLOCK_PRIVATE_BACKUP
