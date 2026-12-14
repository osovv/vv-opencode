import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, rename, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { getGlobalVvocDataDir } from "../lib/vvoc-paths.js";

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;
export function nativeObjectId(value: object): number {
  const existing = objectIds.get(value);
  if (existing !== undefined) return existing;
  const id = nextObjectId++;
  objectIds.set(value, id);
  return id;
}

// The host replaces the whole metadata object. A JS mutex cannot protect a
// CLI and a TUI in separate processes. Never steal or recursively remove a lock.
export async function withFamilyLock<T>(familyID: string, write: () => Promise<T>): Promise<T> {
  const home = getGlobalVvocDataDir();
  const name = `.family-${createHash("sha256").update(familyID).digest("hex")}.lock`;
  const path = join(home, name);
  await mkdir(home, { recursive: true, mode: 0o700 });
  // Publish a nonempty directory atomically. rename cannot overwrite a
  // nonempty directory. A stale observer can only remove the exact marker
  // it inspected, never the marker of a successor (including a reused PID).
  const marker = `${process.pid}-${randomUUID()}`;
  const pending = `${path}-${marker}`;
  await mkdir(join(pending, marker), { recursive: true, mode: 0o700 });
  const until = performance.now() + 5000;
  let acquired = false;
  try {
    while (!acquired) {
      try {
        await rename(pending, path);
        acquired = true;
      } catch (error) {
        if (
          !["ENOTEMPTY", "EEXIST", "EPERM", "EACCES"].includes(
            (error as NodeJS.ErrnoException).code ?? "",
          )
        )
          throw error;
        if (performance.now() >= until)
          throw new Error(`Family settings busy. Check ${name} in the VVOC data directory.`);
        const entries = await readdir(path).catch(() => undefined);
        const owner = entries?.[0];
        if (owner && entries?.length === 1 && /^[1-9]\d{0,8}-[0-9a-f-]{36}$/.test(owner)) {
          try {
            process.kill(Number(owner.split("-")[0]), 0);
          } catch (e) {
            if ((e as NodeJS.ErrnoException).code === "ESRCH") {
              await rmdir(join(path, owner)).catch(() => {});
              await rmdir(path).catch(() => {});
            }
          }
        }
        if (entries?.length === 0) await rmdir(path).catch(() => {});
        await Bun.sleep(25);
      }
    }
    return await write();
  } finally {
    const dir = acquired ? path : pending;
    await rmdir(join(dir, marker));
    // A waiting POSIX writer may already have renamed over our empty directory.
    await rmdir(dir).catch((error) => {
      if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
    });
  }
}
