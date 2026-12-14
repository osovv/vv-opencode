import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import crypto from "node:crypto";

export const VVOC_DIRECTORY_NAME = ".vvoc";
export const VVOC_CONFIG_FILE_NAME = "vvoc.json";

export function getConfigHome(configHomeOverride?: string): string {
  if (typeof configHomeOverride === "string" && configHomeOverride.trim()) {
    return configHomeOverride.trim();
  }

  if (typeof process.env.XDG_CONFIG_HOME === "string" && process.env.XDG_CONFIG_HOME.trim()) {
    return process.env.XDG_CONFIG_HOME.trim();
  }

  return join(homedir(), ".config");
}

export function getDataHome(dataHomeOverride?: string): string {
  if (typeof dataHomeOverride === "string" && dataHomeOverride.trim()) {
    return dataHomeOverride.trim();
  }

  if (typeof process.env.XDG_DATA_HOME === "string" && process.env.XDG_DATA_HOME.trim()) {
    return process.env.XDG_DATA_HOME.trim();
  }

  return join(homedir(), ".local", "share");
}

export function getCacheHome(cacheHomeOverride?: string): string {
  if (typeof cacheHomeOverride === "string" && cacheHomeOverride.trim()) {
    return cacheHomeOverride.trim();
  }

  if (typeof process.env.XDG_CACHE_HOME === "string" && process.env.XDG_CACHE_HOME.trim()) {
    return process.env.XDG_CACHE_HOME.trim();
  }

  return join(homedir(), ".cache");
}

/**
 * Resolves the global OpenCode config/asset root. An explicit `configHomeOverride`
 * (the CLI `--config-dir`, an alternate XDG config home) wins by appending
 * `opencode`; otherwise the native `OPENCODE_CONFIG_DIR` replaces the whole root
 * (it is the root itself, not a parent of an `opencode` suffix); otherwise the
 * XDG config home plus `opencode`.
 */
export function getGlobalOpencodeDir(configHomeOverride?: string): string {
  if (typeof configHomeOverride === "string" && configHomeOverride.trim()) {
    return join(configHomeOverride.trim(), "opencode");
  }

  const nativeRoot = process.env.OPENCODE_CONFIG_DIR;
  if (typeof nativeRoot === "string" && nativeRoot.trim()) {
    return resolve(nativeRoot.trim());
  }

  return join(getConfigHome(), "opencode");
}

export function getGlobalOpencodeSkillsDir(configHomeOverride?: string): string {
  return join(getGlobalOpencodeDir(configHomeOverride), "skills");
}

export function getGlobalVvocDir(configHomeOverride?: string): string {
  return join(getConfigHome(configHomeOverride), "vvoc");
}

export function getGlobalVvocConfigPath(configHomeOverride?: string): string {
  return join(getGlobalVvocDir(configHomeOverride), VVOC_CONFIG_FILE_NAME);
}

export function getVvocAgentsDir(vvocDir: string): string {
  return join(vvocDir, "agents");
}

export function getVvocSkillsDir(vvocDir: string): string {
  return join(vvocDir, "skills");
}

export function getGlobalVvocDataDir(dataHomeOverride?: string): string {
  return join(getDataHome(dataHomeOverride), "vvoc");
}

export function getGlobalVvocProjectDataDir(cwd: string, dataHomeOverride?: string): string {
  const resolved = resolve(cwd);
  const name = sanitizeSegment(basename(resolved) || "project");
  const hash = crypto.createHash("sha256").update(resolved).digest("hex").slice(0, 12);
  return join(getGlobalVvocDataDir(dataHomeOverride), "projects", `${name}-${hash}`);
}

export function getProjectVvocDir(cwd: string): string {
  return join(cwd, VVOC_DIRECTORY_NAME);
}

export function getProjectOpencodeDir(cwd: string): string {
  return join(cwd, ".opencode");
}

export function getProjectVvocConfigPath(cwd: string): string {
  return join(getProjectVvocDir(cwd), VVOC_CONFIG_FILE_NAME);
}

function sanitizeSegment(value: string): string {
  const normalized = value.trim().replace(/[^a-zA-Z0-9._-]+/g, "-");
  return normalized || "project";
}
