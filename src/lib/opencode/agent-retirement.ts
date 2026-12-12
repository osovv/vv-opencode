// FILE: src/lib/opencode/agent-retirement.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Retire only provably unchanged, unreferenced native profiles.
//   SCOPE: Selected discovery directory, path-specific historical hashes, linked aliases, layered and indirect config references and manual resolution warnings.
//   DEPENDS: [node:crypto, node:fs/promises, node:path, node:os, src/lib/opencode/shared-utils.ts, src/lib/opencode/paths.ts, src/lib/vvoc-paths.ts]
//   LINKS: [M-CLI-CONFIG, V-M-CLI-CONFIG]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   preserveAgentSelection - Preserve a retired or indirectly selected default.
//   isPreviousWorker - Match the exact previously rendered worker.
//   unsafeAgentDirectory - Find a linked or inaccessible discovery ancestor.
//   inspectAgentFile - Read only single-link regular files in the checked directory.
//   skipAgent - Report preserved sources even in noninteractive setup.
//   referencedAgentPaths - Resolve native file aliases before changing discovered files.
//   retireAgents - Remove only verified, unreferenced former profiles.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-AGENT-SIMPLIFICATION T-003 - Verify historical identity before retirement.]
// END_CHANGE_SUMMARY

import { createHash } from "node:crypto";
import { lstat, readFile, readdir, realpath, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { ResolvedPaths } from "./paths.js";
import { getGlobalOpencodeDir } from "../vvoc-paths.js";
import { parseObjectDocument } from "./shared-utils.js";
import type { JsonObject, WriteResult } from "./shared-utils.js";

// SHA-256 of the full discovered Markdown rendered by 22a9932, not the templates.
const retired = {
  enhancer: "852a6a5d184788c6d7ad860c725ec0c33d7ebc53f89a568ec323c48c9796d5dd",
  investigator: "0ba0cb7df941cbe92b91950410e3bccdbebbaee39e91d2a745e22c9a19035076",
  "vv-code-reviewer": "f8dae51f31c520addfdad36022c4c3727a58d679a7357de0d0d4f1456bcb9cf4",
  "vv-spec-reviewer": "196815bfea5b9384482c846cfe71a67075f76157461be2259113050b1ddc22f8",
};

const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");

// START_BLOCK_AGENT_RETIREMENT
export function preserveAgentSelection(name: unknown): boolean {
  return typeof name === "string" && (Object.hasOwn(retired, name) || /\{(?:env|file):/.test(name));
}

export function isPreviousWorker(data: Buffer): boolean {
  return digest(data) === "7c5c4e9a1115b2053f7365fbc57c9a38827c89caf3ecf14027b6c3655d3b5633";
}

export async function unsafeAgentDirectory(root: string): Promise<string | undefined> {
  const parents = [];
  for (let dir = resolve(root); dir !== dirname(dir); dir = dirname(dir)) {
    parents.push(dir);
  }
  for (const dir of parents.reverse()) {
    try {
      if (!(await lstat(dir)).isDirectory()) return dir;
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : dir;
    }
  }
  return undefined;
}

export async function inspectAgentFile(path: string): Promise<Buffer | "unsafe" | undefined> {
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.nlink !== 1) return "unsafe";
    return await readFile(path);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : "unsafe";
  }
}

export function skipAgent(path: string, reason: string): WriteResult {
  console.warn(`Skipped ${path}: ${reason}; inspect manually`);
  return { action: "skipped", path, reason };
}

export async function referencedAgentPaths(
  document: JsonObject,
  configDir: string,
): Promise<Set<string>> {
  const files = new Set<string>();
  JSON.stringify(document, (_, value) => {
    if (typeof value === "string") {
      const expanded = value.replace(/\{env:([^}]+)\}/g, (_, name) => process.env[name] ?? "");
      for (const [, file] of expanded.matchAll(/\{file:([^}]+)\}/g)) {
        files.add(
          file.startsWith("~/") ? join(homedir(), file.slice(2)) : resolve(configDir, file),
        );
      }
    }
    return value;
  });
  return new Set(await Promise.all([...files].map((path) => realpath(path))));
}

// A symlink does not increment its target's link count. Do not retire anything
// in an ambiguous discovery tree, even when the target itself is a stock file.
async function ambiguousDiscovery(paths: ResolvedPaths): Promise<boolean> {
  if (paths.opencodeAlternatePaths?.length) return true;
  try {
    const entries = await readdir(paths.managedAgentsDirPath, { withFileTypes: true });
    if (entries.some((entry) => !entry.isFile())) return true;
    await lstat(join(paths.opencodeBaseDir, "agent"));
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

// Other native layers can refer to this directory without registering an
// override in the document we write. Never edit those layers or log values.
async function otherLayerReferences(paths: ResolvedPaths): Promise<string | undefined> {
  const candidates = new Set<string>();
  const add = (dir: string) => {
    for (const name of ["opencode.json", "opencode.jsonc"]) candidates.add(resolve(dir, name));
  };
  add(getGlobalOpencodeDir(paths.configHome));
  // The host can discover a different native root even with a CLI --config-dir.
  if (process.env.OPENCODE_CONFIG_DIR?.trim()) add(getGlobalOpencodeDir());
  for (let dir = resolve(paths.cwd); ; dir = dirname(dir)) {
    add(dir);
    add(join(dir, ".opencode"));
    if (dirname(dir) === dir) break;
  }
  if (process.env.OPENCODE_CONFIG) candidates.add(resolve(process.env.OPENCODE_CONFIG));
  candidates.delete(resolve(paths.opencodeConfigPath));
  const texts = [process.env.OPENCODE_CONFIG_CONTENT ?? ""];
  for (const file of candidates) {
    const data = await inspectAgentFile(file);
    if (data === "unsafe") return undefined;
    if (data === undefined) continue;
    try {
      texts.push(JSON.stringify(parseObjectDocument(data.toString(), file)));
    } catch {
      return undefined;
    }
  }
  return texts.join("\n");
}

export async function retireAgents(
  paths: ResolvedPaths,
  document: JsonObject,
  references: ReadonlySet<string>,
): Promise<WriteResult[]> {
  const results: WriteResult[] = [];
  // Include agent keys, modelIntent, default_agent and references from other profiles.
  const config = JSON.stringify(document);
  const indirectDefault =
    typeof document.default_agent === "string" && /\{(?:env|file):/.test(document.default_agent);
  let other: string | undefined;
  for (const [name, hash] of Object.entries(retired)) {
    const path = join(paths.managedAgentsDirPath, `${name}.md`);
    if (config.includes(name) || references.has(resolve(path))) {
      results.push(skipAgent(path, `retired ${name} referenced in ${paths.opencodeConfigPath}`));
      continue;
    }
    const data = await inspectAgentFile(path);
    if (data === undefined) continue;
    if (
      data === "unsafe" ||
      digest(data) !== hash ||
      indirectDefault ||
      (await ambiguousDiscovery(paths))
    ) {
      results.push(skipAgent(path, "linked, customized or ambiguous retired agent"));
      continue;
    }
    other ??= await otherLayerReferences(paths);
    if (other === undefined || other.includes(name) || /\{(?:env|file):/.test(other)) {
      results.push(
        skipAgent(path, "possible retired profile reference in another configuration layer"),
      );
      continue;
    }
    await unlink(path);
    results.push({ action: "deleted", path, reason: "retired stock agent" });
  }
  return results;
}
// END_BLOCK_AGENT_RETIREMENT
