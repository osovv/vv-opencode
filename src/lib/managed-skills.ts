// FILE: src/lib/managed-skills.ts
// VERSION: 0.5.3
// START_MODULE_CONTRACT
//   PURPOSE: Describe vvoc-managed OpenCode skills and load them from bundled templates (skill documents, references, and script files) or scoped vvoc config roots.
//   SCOPE: Native skill catalog and asset loading, read-only shadow diagnostics and setup preflight from the selected project/config home. Refuse linked installation roots before registration or writes.
//   DEPENDS: [node:fs/promises, node:path, node:url, src/lib/vvoc-paths.ts]
//   LINKS: M-CLI-MANAGED-SKILLS
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   MANAGED_SKILL_NAMES - Canonical vvoc-managed skill names: native analytics and history only.
//   skillDiscoveryWarnings - Inspect managed and native discovery paths for potential shadowing.
//   linkedSkillPath - Identify linked components before reading or writing managed assets.
//   assertSetupRoots - Reject redirection of a write via a linked native or VVOC base directory.
//   ManagedSkillName - Type for vvoc-managed skill names.
//   getManagedSkillFilePath - Resolves the skill file path inside a vvoc skills directory.
//   loadManagedSkillTemplate - Loads the bundled skill template for a managed skill.
//   loadManagedSkillReference - Loads a bundled reference file for a managed skill.
//   listManagedSkillReferenceNames - Lists reference file names for a managed skill.
//   loadManagedSkillScript - Loads a bundled script file for a managed skill.
//   listManagedSkillScriptNames - Lists script file names for a managed skill.
//   loadManagedSkillText - Loads a managed skill from project or global vvoc config and errors if neither exists.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-VVOC-3-INDEPENDENT-SKILLS - Manage only native skills and report shadow risks without replacing foreign assets.]
// END_CHANGE_SUMMARY

import { lstat, readlink, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { getGlobalVvocDir, getProjectVvocDir, getVvocSkillsDir } from "./vvoc-paths.js";

// Detection only: names cannot establish ownership, even with --force.
const formerSkillNames = [
  "vv-spec",
  "vv-plan",
  "vv-review",
  "vv-execute",
  "vv-verification",
  "vv-reflect",
  "vv-improve-context",
  "vv-handoff",
  "vv-write-for-humans",
  "vv-write-for-agents",
  "vv-ui-design-principles",
];

export const MANAGED_SKILL_NAMES = [
  "vvoc-usage-analytics",
  "vvoc-project-session-history",
] as const;

// START_BLOCK_DISCOVERY_SAFETY
async function statEntry(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export async function linkedSkillPath(
  root: string,
  ...parts: string[]
): Promise<string | undefined> {
  const base = dirname(root);
  if ((await statEntry(base))?.isSymbolicLink()) return base;
  let path = root;
  for (const part of ["", ...parts]) {
    path = join(path, part);
    if ((await statEntry(path))?.isSymbolicLink()) return path;
  }
  return undefined;
}

// Paths below the selected project or config home can redirect all setup writes.
export async function assertSetupRoots(
  paths: {
    vvocBaseDir: string;
    opencodeBaseDir: string;
    cliConfigPath: string;
  },
  otherVvocRoot?: string,
): Promise<void> {
  for (const dir of new Set([
    paths.vvocBaseDir,
    paths.opencodeBaseDir,
    dirname(paths.cliConfigPath),
    otherVvocRoot,
  ])) {
    if (dir && (await statEntry(dir))?.isSymbolicLink()) {
      throw new Error(
        `${dir}: setup root is a symbolic link; inspect and resolve it manually before continuing.`,
      );
    }
  }
}

export async function skillDiscoveryWarnings(paths: {
  managedSkillsDirPath: string;
  opencodeSkillsDirPath: string;
}): Promise<string[]> {
  const warnings: string[] = [];
  const managed = paths.managedSkillsDirPath;
  const native = join(paths.opencodeSkillsDirPath, "vvoc");
  const warn = (path: string) =>
    warnings.push(
      `${path} may shadow independently installed skills. Inspect and resolve manually; VVOC will not remove it.`,
    );
  const roots = [managed];
  const nativeLink = await linkedSkillPath(paths.opencodeSkillsDirPath);
  if (nativeLink) warn(nativeLink);
  else {
    const link = await statEntry(native);
    if (link?.isSymbolicLink()) {
      const target = resolve(dirname(native), await readlink(native));
      if (target !== resolve(managed)) warn(`${native} -> ${target}`);
    } else if (link?.isDirectory()) roots.push(native);
    else if (link) warn(native);
  }
  for (const root of roots) {
    const linked = await linkedSkillPath(root);
    if (linked) {
      warn(linked);
      continue;
    }
    const entry = await statEntry(root);
    if (!entry) continue;
    if (!entry.isDirectory()) {
      warn(root);
      continue;
    }
    for (const name of formerSkillNames) {
      const path = join(root, name);
      const child = await statEntry(path);
      if (
        child?.isSymbolicLink() ||
        (child?.isDirectory() && (await statEntry(join(path, "SKILL.md"))))
      )
        warn(path);
    }
  }
  return warnings;
}
// END_BLOCK_DISCOVERY_SAFETY

export type ManagedSkillName = (typeof MANAGED_SKILL_NAMES)[number];

export function getManagedSkillFilePath(skillsDirPath: string, name: ManagedSkillName): string {
  if (!MANAGED_SKILL_NAMES.includes(name)) throw new Error(`Not a managed skill: ${name}`);
  return join(skillsDirPath, name, "SKILL.md");
}

export async function loadManagedSkillTemplate(name: ManagedSkillName): Promise<string> {
  const assetUrl = new URL(`../../templates/skills/${name}/SKILL.md`, import.meta.url);
  return readFile(assetUrl, "utf8");
}

export async function loadManagedSkillReference(
  name: ManagedSkillName,
  referenceFileName: string,
): Promise<string> {
  const assetUrl = new URL(
    `../../templates/skills/${name}/references/${referenceFileName}`,
    import.meta.url,
  );
  return readFile(assetUrl, "utf8");
}

export async function listManagedSkillReferenceNames(name: ManagedSkillName): Promise<string[]> {
  const refDirUrl = new URL(`../../templates/skills/${name}/references/`, import.meta.url);
  try {
    const entries = await readdir(refDirUrl, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

export async function loadManagedSkillScript(
  name: ManagedSkillName,
  scriptFileName: string,
): Promise<string> {
  const assetUrl = new URL(
    `../../templates/skills/${name}/scripts/${scriptFileName}`,
    import.meta.url,
  );
  return readFile(assetUrl, "utf8");
}

export async function listManagedSkillScriptNames(name: ManagedSkillName): Promise<string[]> {
  const scriptDirUrl = new URL(`../../templates/skills/${name}/scripts/`, import.meta.url);
  try {
    const entries = await readdir(scriptDirUrl, { withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw error;
  }
}

export async function loadManagedSkillText(
  directory: string,
  name: ManagedSkillName,
): Promise<string> {
  const candidatePaths = [
    getManagedSkillFilePath(getVvocSkillsDir(getProjectVvocDir(directory)), name),
    getManagedSkillFilePath(getVvocSkillsDir(getGlobalVvocDir()), name),
  ];

  for (const candidatePath of candidatePaths) {
    try {
      return await readFile(candidatePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        continue;
      }
      throw error;
    }
  }

  throw new Error(
    `vvoc managed skill not found for ${name}. Run \`vvoc install\` or \`vvoc sync\`. Checked: ${candidatePaths.join(", ")}`,
  );
}
