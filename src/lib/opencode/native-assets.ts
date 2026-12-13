// FILE: src/lib/opencode/native-assets.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Share a trusted inventory and classification between native skill delivery and diagnostics.
//   SCOPE: Scope-local receipts are advisory only. Match bytes against package templates and path-specific historical digests, including previous analytics guidance for both storage generations, before replacement.
//   DEPENDS: [node:crypto, node:fs/promises, node:path, src/lib/managed-skills.ts, src/lib/package.ts, src/lib/opencode/shared-utils.ts]
//   LINKS: [M-CLI-CONFIG, M-CLI-MANAGED-SKILLS, V-M-CLI-CONFIG]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   inspectNativeAssets - Classify each package asset and its required-reader policy without following user links.
//   deliverNativeAssets - Write missing and verified stale assets, then record the verified inventory.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-USAGE T-004 - Support upgrades to the native usage skill.]
// END_CHANGE_SUMMARY

import { createHash, randomUUID } from "node:crypto";
import { link, lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  MANAGED_SKILL_NAMES,
  linkedSkillPath,
  listManagedSkillReferenceNames,
  listManagedSkillScriptNames,
  loadManagedSkillReference,
  loadManagedSkillScript,
  loadManagedSkillTemplate,
} from "../managed-skills.js";
import { PACKAGE_VERSION } from "../package.js";
import type { WriteResult } from "./shared-utils.js";

const requiredReader = "vvoc-project-session-history/scripts/session-graph.py";

// Keep published content hashes when changing a file. Never extend this list from a receipt.
const history: Record<string, readonly string[]> = {
  "vvoc-project-session-history/SKILL.md": [
    "bf8b7496abf07eb3798102367df8e5e4c0434697a7e40616b9fad50919281f34",
    "f16fb289d9bf9b6cb5fb2ba8b973d1a5c5dd979c3068cea8d9a695780fde94d6",
  ],
  [requiredReader]: ["9e363de2b972d29c3e8dd609bf846a49d322fc17ac699882b8139b0d386dbef1"],
  "vvoc-project-session-history/scripts/context_history.py": [
    "b4a457c38cbb4b2200b275f9766b05e518cf2725867b42684249d73e438bbf40",
  ],
  "vvoc-project-session-history/scripts/project_history.py": [
    "6a14e445867f741ade67fd1145f12a9cdd454b478c8bee83cf959785da5a9406",
  ],
  "vvoc-usage-analytics/SKILL.md": [
    "aef6b6e5ae0dbf7b0267bb34a8f98ed5d26dd6d66ba5089d51cc262d85cac1ad",
    "7e7cd4c98e1c4445e8044b0b884fe8ae7d2334b60bf773a475ce9438121463e3",
    "f61df0177d24a3661b8bbdc82d6743b2370ebb85a50d090dce79b70a17cc524a",
  ],
  "vvoc-usage-analytics/references/opencode-db-queries.md": [
    "a52bf464cbea7ed42d1f126167c647c8f853f9607f7f4e9a64de39e70fcfc0d1",
    "fa43a47e21b9b8ca0415c6d56670720e5cd3cbaeff5fc04468201886751a32c9",
    "fb1d8fae61178b65e5859fc6a4cb3a929c3c77d31c66938ea3b0a887576508f0",
  ],
};

const digest = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

async function localHash(root: string, key: string) {
  const parts = key.split("/");
  try {
    if (await linkedSkillPath(root, ...parts)) return "untrusted";
    const path = join(root, ...parts);
    const stat = await lstat(path);
    if (!stat.isFile() || stat.nlink !== 1) return "untrusted";
    return digest(await readFile(path));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "untrusted";
  }
}

// START_BLOCK_NATIVE_ASSETS
export async function inspectNativeAssets(root: string) {
  const assets = [];
  for (const name of MANAGED_SKILL_NAMES) {
    const files = new Map([["SKILL.md", await loadManagedSkillTemplate(name)]]);
    for (const ref of (await listManagedSkillReferenceNames(name)).sort())
      files.set(`references/${ref}`, await loadManagedSkillReference(name, ref));
    for (const script of (await listManagedSkillScriptNames(name)).sort())
      files.set(`scripts/${script}`, await loadManagedSkillScript(name, script));
    let blocked = false;
    for (const [file, text] of files) {
      const key = `${name}/${file}`;
      const hash = digest(text);
      const actual = await localHash(root, key);
      const state =
        actual === hash
          ? "healthy"
          : actual === "missing" || actual === "untrusted"
            ? actual
            : history[key]?.includes(actual)
              ? "stale"
              : "customized";
      assets.push({
        key,
        required: key === requiredReader,
        path: join(root, key),
        text,
        hash,
        actual,
        state,
        blocked,
      });
      if (file === "SKILL.md") blocked = state === "customized" || state === "untrusted";
    }
  }
  return assets;
}

async function replaceVerified(root: string, key: string, actual: string, text: string) {
  const path = join(root, key);
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, text, { flag: "wx", mode: 0o600 });
  try {
    if ((await localHash(root, key)) !== actual) throw new Error(`Asset changed: ${path}`);
    if (actual === "missing") await link(temp, path);
    else await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function deliverNativeAssets(root: string): Promise<WriteResult[]> {
  const results: WriteResult[] = [];
  const files: Record<string, string> = {};
  for (const asset of await inspectNativeAssets(root)) {
    const { path, key, actual, state, text, hash, blocked } = asset;
    if (blocked) continue;
    if (state === "customized" || state === "untrusted") {
      results.push({ action: "skipped", path, reason: `${state} asset; inspect manually` });
      continue;
    }
    if (state !== "healthy") await replaceVerified(root, key, actual, text);
    files[key] = hash;
    results.push({
      action: state === "healthy" ? "kept" : state === "missing" ? "created" : "updated",
      path,
    });
  }
  if (Object.keys(files).length > 0) {
    const base = dirname(root);
    const name = ".vvoc-native-assets.json";
    const format = "vvoc-native-assets-v1";
    const receipt = JSON.stringify({ format, version: PACKAGE_VERSION, files }, null, 2) + "\n";
    const actual = await localHash(base, name);
    if (actual === "untrusted" || actual === digest(receipt)) return results;
    if (actual !== "missing") {
      try {
        const existing = JSON.parse(await readFile(join(base, name), "utf8"));
        if (
          existing?.format !== format ||
          typeof existing.version !== "string" ||
          !existing.files ||
          typeof existing.files !== "object" ||
          Array.isArray(existing.files)
        )
          return results;
      } catch {
        return results;
      }
    }
    await replaceVerified(base, name, actual, receipt);
  }
  return results;
}
// END_BLOCK_NATIVE_ASSETS
