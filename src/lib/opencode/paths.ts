import { join } from "node:path";
import { resolveConfigWriteTargets } from "../config-layers.js";
import { getConfigHome, getGlobalOpencodeDir, getVvocSkillsDir } from "../vvoc-paths.js";
import { readOptionalText } from "./shared-utils.js";

const OPENCODE_CONFIG_FILE_NAMES = ["opencode.json", "opencode.jsonc"] as const;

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

async function resolveOpenCodeAlternates(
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
