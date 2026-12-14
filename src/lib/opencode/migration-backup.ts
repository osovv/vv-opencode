import { createHash, randomUUID } from "node:crypto";
import { constants, type Stats } from "node:fs";
import { lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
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

export class BackupSafetyError extends Error {}

export function assertNativeWritable(info: Stats) {
  if (process.getuid && (info.uid !== process.getuid() || !(info.mode & 0o200))) {
    throw new BackupSafetyError("OpenCode configuration is read-only or owned by another user");
  }
}

export async function readMigrationInput(path: string) {
  const info = await entry(path);
  if (!info) return undefined;
  if (!info.isFile() || info.nlink !== 1 || (await lstat(dirname(path))).isSymbolicLink())
    throw new BackupSafetyError(
      `${path}: refuse linked or non-regular configuration; inspect manually.`,
    );
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const current = await handle.stat();
    if (current.dev !== info.dev || current.ino !== info.ino || current.nlink !== 1)
      throw new BackupSafetyError(`${path}: original changed during migration`);
    return { info: current, bytes: await handle.readFile() };
  } finally {
    await handle.close();
  }
}

async function stillOwned(path: string, created: Stats) {
  const info = await entry(path);
  return info?.isFile() && info.nlink === 1 && info.dev === created.dev && info.ino === created.ino;
}

async function writePrivate(path: string, data: Buffer | string) {
  const handle = await open(path, "wx", 0o600);
  let created: Stats | undefined;
  try {
    try {
      created = await handle.stat();
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (created && (await stillOwned(path, created))) await rm(path, { force: true });
    throw error;
  }
  return created;
}

export async function saveMigrationBackup(
  path: string,
  original: Buffer,
  source: string,
  projectRoot?: string,
) {
  const file = resolve(path);
  const input = await readMigrationInput(file);
  if (!input?.bytes.equals(original))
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
  const backupPath = join(dir, name);
  const saved = await writePrivate(backupPath, original);
  if (!(await stillOwned(backupPath, saved)))
    throw new BackupSafetyError(`Backup changed: ${backupPath}`);
  return {
    backupPath,
    file,
    source: resolve(source),
    original,
    dev: input.info.dev,
    ino: input.info.ino,
  };
}

export async function replaceMigrationFile(
  backup: Awaited<ReturnType<typeof saveMigrationBackup>>,
  edited: string,
  kind: "opencode" | "vvoc",
) {
  const { file, source, original, dev, ino } = backup;
  const temp = `${file}.${randomUUID()}.tmp`;
  const staged = await writePrivate(temp, edited);
  try {
    const current = await readMigrationInput(file);
    if (
      !current ||
      current.info.dev !== dev ||
      current.info.ino !== ino ||
      !current.bytes.equals(original) ||
      (source !== file && (await realpath(source)) !== file)
    )
      throw new BackupSafetyError("original changed during migration");
    // Directory write access alone would otherwise allow replacing read-only files.
    if (kind === "opencode") assertNativeWritable(current.info);
    if (!(await stillOwned(temp, staged))) throw new BackupSafetyError("staging file changed");
    await rename(temp, file);
  } catch (error) {
    if (await stillOwned(temp, staged)) await rm(temp, { force: true });
    throw error;
  }
}
