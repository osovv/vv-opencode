import { defineCommand } from "citty";
import { assertManagedPinWriteAllowed } from "../lib/opencode/paths.js";
import { lstat, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { getPinnedPackageSpecifier } from "../lib/package.js";
import { assertConfigWritable, readConfigInput } from "../lib/opencode/migration-backup.js";
import { ensureCliPackageConfigText } from "../lib/opencode/cli-plugin-registration.js";
import { assertSetupRoots, skillDiscoveryWarnings } from "../lib/managed-skills.js";
import { prepareOpenCodeConfigMigration } from "../lib/opencode/config-migration.js";
import {
  ensureGlobalPluginDefaults,
  planGlobalPluginDefaults,
  ensurePackageConfigText,
} from "../lib/opencode/plugin-registration.js";
import { readOptionalText } from "../lib/opencode/shared-utils.js";
import { MIGRATION_GUIDE, parseVvocConfigText } from "../lib/vvoc-config.js";
import {
  assertSupportedOpenCodeRuntime,
  describeWriteResult,
  ensureCliPackageInstalled,
  ensureManagedSkillSymlink,
  ensurePackageInstalled,
  inspectInstallation,
  installManagedAgentPrompts,
  installManagedSkillFiles,
  resolvePaths,
  syncManagedAgentPrompts,
  syncManagedAgentRegistrations,
  syncManagedSkillFiles,
  syncVvocConfig,
  type OpenCodeRuntimeInspection,
  type ResolvedPaths,
  type Scope,
  type WriteResult,
} from "../lib/opencode.js";

type SetupOptions = {
  cwd: string;
  configDir?: string;
  scope: Scope;
  inspectRuntime?: () => Promise<OpenCodeRuntimeInspection>;
} & (
  | { command: "install" | "sync"; force: boolean }
  | { command: "batch" }
  | {
      command: "interactive";
      selectScope: (scope: Scope) => Promise<Scope>;
      confirmOverwrite: () => Promise<boolean>;
      log: (message: string) => void;
    }
);

async function prepareSync(paths: ResolvedPaths) {
  const migration = await prepareOpenCodeConfigMigration(paths);
  for (const path of migration.legacyTuiPaths) {
    console.log(`Reported legacy TUI config (left unchanged): ${path}`);
  }
  if (migration.action === "aborted") {
    const details = [...migration.unmappable, ...migration.reportOnly];
    throw new Error(
      `OpenCode config migration needs manual work before sync can continue:\n${details
        .map((detail) => `  - ${detail}`)
        .join("\n")}`,
    );
  }
  return migration.action === "pending" ? migration.apply : undefined;
}

async function configuredForInit(paths: ResolvedPaths) {
  const inspection = await inspectInstallation(paths);
  for (const warning of inspection.warnings) console.warn(`Warning: ${warning}`);
  return inspection.opencode.pluginConfigured && inspection.vvoc.exists;
}

type ProfileState = { readonly linked: boolean };

/**
 * Reject a stale or unsupported selected vvoc.json before setup writes any
 * profile. A linked profile is validated through its target and then left
 * alone, so setup preserves both its bytes and the link.
 */
async function validateSelectedVvocProfile(path: string): Promise<ProfileState> {
  const entry = await lstat(path).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (!entry) return { linked: false };
  const linked = entry.isSymbolicLink();
  const target = linked
    ? await stat(path).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return undefined;
        throw error;
      })
    : entry;
  if (!target) {
    throw new Error(
      `${path}: the configuration link target is missing; repair the link before running setup. No files were changed.`,
    );
  }
  if (!target.isFile() || target.nlink !== 1) {
    throw new Error(
      `${path}: refuse linked or non-regular vvoc.json; repair the profile before running setup. No files were changed.`,
    );
  }
  const text = await readOptionalText(path);
  if (text === undefined) {
    throw new Error(
      `${path}: the configuration link target is missing; repair the link before running setup. No files were changed.`,
    );
  }
  try {
    parseVvocConfigText(text, path);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const guide = detail.includes(MIGRATION_GUIDE)
      ? ""
      : `\nMigrate the profile using ${MIGRATION_GUIDE}.`;
    throw new Error(`${detail}${guide}\nNo files were changed.`);
  }
  return { linked };
}

export async function runSetup(options: SetupOptions): Promise<void> {
  await assertSupportedOpenCodeRuntime(options.inspectRuntime);
  const { command, cwd, configDir } = options;
  const scope =
    command === "interactive" ? await options.selectScope(options.scope) : options.scope;
  const paths = await resolvePaths({ scope, cwd, configDir });
  const sync = command === "sync";
  await assertSetupRoots(paths);
  await assertManagedPinWriteAllowed(paths);
  const profile = await validateSelectedVvocProfile(paths.vvocConfigPath);
  const native = await readConfigInput(paths.opencodeConfigPath);
  const client = await readConfigInput(paths.cliConfigPath);

  const init = command === "interactive" || command === "batch";
  const configured = init && (await configuredForInit(paths));
  if (command === "interactive" && configured) {
    if (!(await options.confirmOverwrite())) return;
  }

  const applyNative = sync ? await prepareSync(paths) : undefined;
  const defaultsOnly = command === "batch" && configured;
  if (
    native &&
    (!defaultsOnly || planGlobalPluginDefaults(paths, native.bytes.toString()) !== undefined)
  )
    assertConfigWritable(native.info);
  if (!defaultsOnly) {
    const pin = await getPinnedPackageSpecifier();
    if (!applyNative)
      ensurePackageConfigText(native?.bytes.toString(), pin, {
        configDir: dirname(paths.opencodeConfigPath),
        scope,
      });
    if (client) {
      const current = client.bytes.toString();
      const next = ensureCliPackageConfigText(current, pin);
      if (next !== undefined && next !== current) assertConfigWritable(client.info);
    }
  }
  if (defaultsOnly) {
    await ensureGlobalPluginDefaults(paths);
    console.log("Already configured. Run `vvoc sync` to update configs.");
    return;
  }
  if (!init) {
    for (const warning of await skillDiscoveryWarnings(paths)) console.warn(`Warning: ${warning}`);
  }
  if (applyNative) {
    const migration = await applyNative();
    console.log(
      `Migrated ${migration.path} to the native OpenCode shape (backup: ${migration.backupPath})`,
    );
  }

  const log =
    command === "interactive" ? options.log : command === "batch" ? undefined : console.log;
  function report(result: WriteResult) {
    if (result.action === "skipped" && init) console.warn(describeWriteResult(result));
    else log?.(describeWriteResult(result));
  }
  const opencode = await ensurePackageInstalled(paths);
  const cliPin = await ensureCliPackageInstalled(paths);
  const agents = await syncManagedAgentRegistrations(paths);
  log?.(`${opencode.changed ? "Updated" : "Kept"} ${opencode.path}`);
  log?.(`${cliPin.changed ? "Updated" : "Kept"} ${cliPin.path} (TUI client pin)`);
  log?.(`${agents.changed ? "Updated" : "Kept"} ${agents.path} (managed agents)`);

  const force = !init && options.force;
  const prompts = sync ? syncManagedAgentPrompts : installManagedAgentPrompts;
  const skills = sync ? syncManagedSkillFiles : installManagedSkillFiles;
  for (const result of await prompts(paths, { force })) report(result);
  for (const result of await skills(paths, { force })) report(result);
  if (profile.linked) {
    report({ action: "kept", path: paths.vvocConfigPath, reason: "symlink preserved" });
  } else {
    report(await syncVvocConfig(paths));
  }
  if (scope === "global") report(await ensureManagedSkillSymlink(configDir));
}

function setupCommandArgs(scopeDescription: string) {
  return {
    scope: {
      type: "enum" as const,
      options: ["global", "project"],
      default: "global",
      description: scopeDescription,
    },
    "config-dir": {
      type: "string" as const,
      description: "Override the global config home used for opencode/ and vvoc/.",
    },
    force: {
      type: "boolean" as const,
      description:
        "Compatibility flag. Verified prompts refresh automatically; custom files are preserved.",
    },
  };
}

export function defineSetupCommand(options: {
  command: "install" | "sync";
  description: string;
  scopeDescription: string;
}) {
  function run(
    args: Record<string, unknown>,
    { inspectRuntime }: Pick<SetupOptions, "inspectRuntime"> = {},
  ) {
    return runSetup({
      command: options.command,
      scope: args.scope === "project" ? "project" : "global",
      cwd: process.cwd(),
      configDir: typeof args["config-dir"] === "string" ? args["config-dir"] : undefined,
      force: Boolean(args.force),
      inspectRuntime,
    });
  }
  const command = defineCommand({
    meta: {
      name: options.command,
      description: options.description,
    },
    args: setupCommandArgs(options.scopeDescription),
    run: ({ args }) => run(args),
  });
  return { command, run };
}
