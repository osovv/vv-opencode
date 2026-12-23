import { createHash, randomUUID } from "node:crypto";
import {
  link,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { ResolvedPaths } from "./paths.js";
import { getGlobalOpencodeDir } from "../vvoc-paths.js";
import { parseObjectDocument } from "./shared-utils.js";
import type { JsonObject, WriteResult } from "./shared-utils.js";

// SHA-256 of full discovered Markdown, not the templates.
const retired = {
  "vv-implementer": [
    "7c5c4e9a1115b2053f7365fbc57c9a38827c89caf3ecf14027b6c3655d3b5633",
    "8dca0daa1427475d479d126a6bcfefa5a3195876d122a829e1dc6d4f2e80df1a", // fd51d44
    "22af5f25fc6b11aa7cd147f15df3e4c625f2a41304f5e4c7d30b3b11fa6102e7", // f122c5b
  ],
  enhancer: "852a6a5d184788c6d7ad860c725ec0c33d7ebc53f89a568ec323c48c9796d5dd",
  investigator: "0ba0cb7df941cbe92b91950410e3bccdbebbaee39e91d2a745e22c9a19035076",
  "vv-code-reviewer": "f8dae51f31c520addfdad36022c4c3727a58d679a7357de0d0d4f1456bcb9cf4",
  "vv-spec-reviewer": "196815bfea5b9384482c846cfe71a67075f76157461be2259113050b1ddc22f8",
};

const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");

export function preserveAgentSelection(name: unknown): boolean {
  return typeof name === "string" && (Object.hasOwn(retired, name) || /\{(?:env|file):/.test(name));
}

// SHA-256 after template substitution, excluding the separately checked header
// and native frontmatter. Keep these when changing a shipped prompt.
const published: Record<string, readonly string[]> = {
  "vv-reviewer": ["b92888c6d94786abf4c172220a24839a925d7299f285d8fc769a262c29101079"],
  "vv-controller": [
    "e7db0c5da44d2f9515daa940611a5deac45013aa0fb489c248c47b9ab2f29668",
    "f21c89f0e58f717e0248650fdb0b0cf4e3036894992d5fbc1fe17a309a6850c9",
    "616478de91e8e244b9a1861ac7046caa3918ddc974ab8de2f03b6f53842f40d6",
    "d0f8317ceea0482a53f783bbbc1512a659ad8e1e3bc79bfa1cb827521defa4da",
    "5d536e9c0ad10e52cacdc154d92f28f908046ca2e585d6ddb7f162c9fa641322", // 2.14.2
    "893523516728c3aa06587405e580e09f85ad035578413bbce590cc6c0eba902e",
    "43e3543ce9691a70ab9ed0a256bf417b647702bffc48e0671ea5fe9404a0ca2c", // RC6/7
    "a47238bf365c0f9a39b47ef7a28825f36819063f5c9b16cf5e243372fd041660", // v3.0.0-rc.10
  ],
  "vv-reflector": [
    "3bc5cf8f33957b83655cec09b830d7d63e0afb5f6174abca3a84212fc3905839",
    "0778c9b827a7b34f32703f761fe778d56580b55c2bbc0c9801932270e7f7919f",
    "83547fffb6a19db1881548376f1f22c4766a02b094de1a0e1a8e7fa139e42a19", // 2.14.2
    "c42e3653876a326335341f6e8c080192ad296ee03e5df2bd3c4e99fd9c90a695",
    "7e9a9a51fe16ee7887c3390ff70dddc7b9ab29c39582be11f778a3b3403b93b7",
    "a370a10e97dc37733779e9be2626832be81205dd81efbeb59ff3abe238bc4f35", // RC6/7
  ],
  guardian: ["eeb7d899d0e914cc35fe04598c12db39e7beb5c17a88d75c007eaf672aa75a2f"],
};

export function isPublishedPrompt(name: string, body: string): boolean {
  return published[name]?.includes(digest(Buffer.from(body))) ?? false;
}

// Same publication protocol as native-assets: never truncate a destination
// and never replace a file that appeared after inspecting a missing path.
export async function commitAgentFile(path: string, expected: Buffer | undefined, text?: string) {
  const dir = dirname(path);
  const check = async () => {
    if (await unsafeAgentDirectory(dir)) throw new Error(`Unsafe agent directory: ${dir}`);
    const actual = await inspectAgentFile(path);
    if (actual === "unsafe" || (actual ? !expected?.equals(actual) : expected !== undefined))
      throw new Error(`Agent changed: ${path}`);
  };
  await check();
  if (text === undefined) {
    if (expected) await unlink(path);
    return;
  }
  await mkdir(dir, { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, text, { flag: "wx", mode: 0o600 });
  try {
    await check();
    if (expected) await rename(temp, path);
    else await link(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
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
      !(Array.isArray(hash) ? hash.includes(digest(data)) : hash === digest(data)) ||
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
    await commitAgentFile(path, data);
    results.push({ action: "deleted", path, reason: "retired stock agent" });
  }
  return results;
}
