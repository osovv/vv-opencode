import { dirname, join } from "node:path";
import { resolveConfigWriteTargets, OPENCODE_CONFIG_FILE_NAMES } from "../config-layers.js";
import { PACKAGE_NAME } from "../package.js";
import { getConfigHome, getGlobalOpencodeDir, getVvocSkillsDir } from "../vvoc-paths.js";
import {
  readOptionalText,
  parseObjectDocument,
  readPluginEntries,
  isManagedPluginTarget,
} from "./shared-utils.js";

const CLI_CONFIG_FILE_NAME = "cli.json";

export type Scope = "global" | "project";

export type ResolvedPaths = {
  scope: Scope;
  cwd: string;
  configHome: string;
  projectRoot?: string;
  opencodeBaseDir: string;
  vvocBaseDir: string;
  vvocConfigPath: string;
  /** Native discovered agent markdown directory: `<configRoot>/agents/**`. */
  managedAgentsDirPath: string;
  /** vvoc-owned skills source directory materialized from bundled templates. */
  managedSkillsDirPath: string;
  /** vvoc-owned agent prompt directory (`.vvoc/agents`) used by managed prompt loaders. */
  vvocAgentsDirPath: string;
  /** Native discovered skills directory: `<configRoot>/skills/**`. */
  opencodeSkillsDirPath: string;
  opencodeConfigPath: string;
  opencodeAlternatePaths: string[];
  /** Native TUI client config (global-only): `<global opencode dir>/cli.json`. */
  cliConfigPath: string;
};

export type ProfileWriteOptions = { cwd?: string; configDir?: string; scope?: Scope };

/** Unqualified CLI mutations target the global profile, never an inherited read layer. */
export function resolveProfileWritePaths(options: ProfileWriteOptions) {
  return resolvePaths({
    scope: options.scope ?? "global",
    cwd: options.cwd ?? process.cwd(),
    configDir: options.configDir,
  });
}

export async function resolvePaths(options: {
  scope: Scope;
  cwd: string;
  configDir?: string;
}): Promise<ResolvedPaths> {
  const targets = await resolveConfigWriteTargets(options);
  const configHome = getConfigHome(options.configDir);
  const managedAgentsDirPath = join(targets.opencodeBaseDir, "agents");
  const managedSkillsDirPath = getVvocSkillsDir(targets.vvocBaseDir);
  const opencodeSkillsDirPath = join(targets.opencodeBaseDir, "skills");
  const vvocAgentsDirPath = join(targets.vvocBaseDir, "agents");

  return {
    scope: options.scope,
    cwd: options.cwd,
    configHome,
    projectRoot: targets.projectRoot,
    opencodeBaseDir: targets.opencodeBaseDir,
    vvocBaseDir: targets.vvocBaseDir,
    vvocConfigPath: targets.vvocConfigPath,
    managedAgentsDirPath,
    managedSkillsDirPath,
    opencodeSkillsDirPath,
    vvocAgentsDirPath,
    opencodeConfigPath: targets.opencodeConfigPath,
    opencodeAlternatePaths: await resolveOpenCodeAlternates(
      targets.opencodeBaseDir,
      targets.opencodeConfigPath,
    ),
    cliConfigPath: join(getGlobalOpencodeDir(options.configDir), CLI_CONFIG_FILE_NAME),
  };
}

export async function resolveOpenCodeAlternates(
  opencodeBaseDir: string,
  selectedPath: string,
): Promise<string[]> {
  return resolveConfigAlternates(opencodeBaseDir, selectedPath, OPENCODE_CONFIG_FILE_NAMES);
}

async function resolveConfigAlternates(
  baseDir: string,
  selectedPath: string,
  fileNames: readonly string[],
): Promise<string[]> {
  const alternates: string[] = [];

  for (const candidate of fileNames.map((name) => join(baseDir, name))) {
    if (candidate !== selectedPath && (await readOptionalText(candidate)) !== undefined) {
      alternates.push(candidate);
    }
  }

  return alternates;
}

export type ManagedPinConflict = Readonly<{
  /** The file a vvoc write would target. */
  targetPath: string;
  /** Sibling files that also declare a managed vvoc package entry. */
  conflictPaths: readonly string[];
  guidance: string;
}>;

/**
 * Native OpenCode 2.5.1 reads sibling `opencode.json` and `opencode.jsonc`
 * documents. A vvoc write can update only one file; when another sibling
 * already carries the pin, the edit must be declined with guidance instead of
 * silently producing a duplicate or leaving a stale pin behind.
 */
export async function findManagedPinConflict(
  paths: Pick<ResolvedPaths, "opencodeConfigPath">,
): Promise<ManagedPinConflict | undefined> {
  const conflictPaths: string[] = [];
  const candidates = OPENCODE_CONFIG_FILE_NAMES.map((name) =>
    join(dirname(paths.opencodeConfigPath), name),
  );

  for (const candidate of candidates) {
    if (candidate === paths.opencodeConfigPath) continue;
    if (await declaresManagedPin(candidate)) conflictPaths.push(candidate);
  }

  if (conflictPaths.length === 0) return undefined;

  return {
    targetPath: paths.opencodeConfigPath,
    conflictPaths,
    guidance:
      `A sibling OpenCode config already declares a ${PACKAGE_NAME} package pin: ` +
      `${[paths.opencodeConfigPath, ...conflictPaths].join(", ")}. Native OpenCode loads both files, ` +
      `so a write could duplicate the package. Keep exactly one managed pin in ${paths.opencodeConfigPath}; ` +
      `merge any options from ${conflictPaths.join(", ")} before removing the old entry.`,
  };
}

/** Declines a managed-pin write before any file is touched. */
export async function assertManagedPinWriteAllowed(
  paths: Pick<ResolvedPaths, "opencodeConfigPath">,
): Promise<void> {
  const conflict = await findManagedPinConflict(paths);
  if (conflict) throw new Error(conflict.guidance);
}

async function declaresManagedPin(path: string): Promise<boolean> {
  const text = await readOptionalText(path);
  if (text === undefined) return false;
  const document = parseObjectDocument(text, path);
  return readPluginEntries(document, path).some((entry) =>
    isManagedPluginTarget(typeof entry === "string" ? entry : entry.package),
  );
}
