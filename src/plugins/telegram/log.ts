import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { getGlobalVvocDataDir } from "../../lib/vvoc-paths.js";

/** Size cap in bytes before the log rotates to its .1 sibling. */
export const TELEGRAM_LOG_MAX_BYTES = 1_000_000;

/** Resolve the plugin log file path under the vvoc data dir. */
export function getTelegramLogPath(dataHomeOverride?: string): string {
  return join(getGlobalVvocDataDir(dataHomeOverride), "telegram", "telegram.log");
}

export function createTelegramFileLog(
  options: { path?: string; maxBytes?: number; now?: () => Date } = {},
): (level: "info" | "warn", message: string) => void {
  const path = options.path ?? getTelegramLogPath();
  const maxBytes = options.maxBytes ?? TELEGRAM_LOG_MAX_BYTES;
  const now = options.now ?? (() => new Date());
  return (level, message) => {
    try {
      mkdirSync(dirname(path), { recursive: true });
      if (existsSync(path) && statSync(path).size >= maxBytes) {
        renameSync(path, `${path}.1`);
      }
      appendFileSync(path, `${now().toISOString()} [${level}] ${message}\n`);
    } catch {
      // Diagnostics are best-effort and never break the gateway.
    }
  };
}

/** Read up to N trailing lines from the plugin log file; an absent or unreadable file yields none. */
export function readTelegramLogTail(
  lines = 50,
  options: { path?: string } = {},
): readonly string[] {
  const path = options.path ?? getTelegramLogPath();
  try {
    if (!existsSync(path)) return [];
    const content = readFileSync(path, "utf8");
    const all = content.split("\n").filter((line) => line.length > 0);
    const limit = Math.max(1, Math.trunc(lines));
    return all.slice(Math.max(0, all.length - limit));
  } catch {
    return [];
  }
}
