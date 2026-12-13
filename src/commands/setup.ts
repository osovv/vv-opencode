// FILE: src/commands/setup.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Share host, root and migration preflight and ordered setup delivery across install, init and sync.
//   SCOPE: Confirm interactive setup before migration, preflight native sync before VVOC edits, preserve linked profiles and configured batch defaults, and report skipped assets.
//   DEPENDS: [node:path, src/lib/managed-skills.ts, src/lib/opencode.ts, src/lib/opencode/config-migration.ts, src/lib/opencode/plugin-registration.ts, src/lib/opencode/vvoc-orchestration-migration.ts, src/lib/opencode/migration-backup.ts, src/lib/opencode/cli-plugin-registration.ts, src/lib/package.ts]
//   LINKS: [M-CLI-COMMANDS, M-CLI-INIT, M-CLI-CONFIG]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   runSetup - Execute setup with the selected command's policy.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-OWNERSHIP-CACHE T-003 - Centralize setup order.]
// END_CHANGE_SUMMARY

import { dirname, resolve } from "node:path";
import { getPinnedPackageSpecifier } from "../lib/package.js";
import { assertNativeWritable, readMigrationInput } from "../lib/opencode/migration-backup.js";
import { ensureCliPackageConfigText } from "../lib/opencode/cli-plugin-registration.js";
import { assertSetupRoots, skillDiscoveryWarnings } from "../lib/managed-skills.js";
import { prepareOpenCodeConfigMigration } from "../lib/opencode/config-migration.js";
import {
  ensureGlobalPluginDefaults,
  planGlobalPluginDefaults,
  ensurePackageConfigText,
} from "../lib/opencode/plugin-registration.js";
import { migrateVvocConfig } from "../lib/opencode/vvoc-orchestration-migration.js";
import {
  assertSupportedOpenCodeRuntime,
  describeWriteResult,
  ensureCliPackageInstalled,
  ensureManagedSkillSymlink,
  ensurePackageInstalled,
  inspectInstallation,
  installManagedAgentPrompts,
  installManagedSkillFiles,
  installVvocConfig,
  readVvocConfig,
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

export async function runSetup(options: SetupOptions): Promise<void> {
  await assertSupportedOpenCodeRuntime(options.inspectRuntime);
  const { command, cwd, configDir } = options;
  const scope =
    command === "interactive" ? await options.selectScope(options.scope) : options.scope;
  const paths = await resolvePaths({ scope, cwd, configDir });
  const sync = command === "sync";
  const other = sync
    ? await resolvePaths({ scope: scope === "project" ? "global" : "project", cwd, configDir })
    : undefined;
  await assertSetupRoots(paths, other?.vvocBaseDir);
  const native = await readMigrationInput(paths.opencodeConfigPath);
  const client = await readMigrationInput(paths.cliConfigPath);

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
    assertNativeWritable(native.info);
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
      if (next !== undefined && next !== current) assertNativeWritable(client.info);
    }
  }
  const profiles = !other ? [paths] : scope === "project" ? [paths, other] : [other, paths];
  const { linked } = await migrateVvocConfig(profiles, sync ? "sync" : "setup");
  await readVvocConfig(paths);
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
  if (linked.has(resolve(paths.vvocConfigPath))) {
    report({ action: "kept", path: paths.vvocConfigPath, reason: "symlink preserved" });
  } else {
    report(await (sync ? syncVvocConfig(paths) : installVvocConfig(paths)));
  }
  if (scope === "global") report(await ensureManagedSkillSymlink(configDir));
}
