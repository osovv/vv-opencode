// FILE: src/commands/init.ts
// VERSION: 0.7.1
// START_MODULE_CONTRACT
//   PURPOSE: Interactive project initialization: registers @osovv/vv-opencode runtime/TUI entries and scaffolds the canonical vvoc.json config plus managed prompts/skills. Uses @clack/prompts for TTY prompts. Interactive mode is the default; --non-interactive flag enables batch mode.
//   SCOPE: Scope selection, runtime/TUI plugin registration, managed agents, skills and config scaffolding. Migrate selected profiles after confirmation or in batch mode. Configured batch reruns only reconcile missing global built-ins after preflight and migration.
//   DEPENDS: [citty, @clack/prompts, src/lib/managed-skills.ts, src/lib/opencode.ts, src/lib/opencode/plugin-registration.ts, src/lib/opencode/vvoc-orchestration-migration.ts]
//   LINKS: M-CLI-INIT, M-CLI-CONFIG
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   default - Init command definition for vvoc.
//   runInit - Validate setup roots before interactive or batch initialization.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-INIT-DEFAULTS T-001 - Reconcile global defaults before the configured batch exit.]
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import * as p from "@clack/prompts";
import { assertSetupRoots } from "../lib/managed-skills.js";
import { ensureGlobalPluginDefaults } from "../lib/opencode/plugin-registration.js";
import { migrateVvocConfig } from "../lib/opencode/vvoc-orchestration-migration.js";
import {
  assertSupportedOpenCodeRuntime,
  ensureManagedSkillSymlink,
  ensureCliPackageInstalled,
  ensurePackageInstalled,
  installManagedAgentPrompts,
  installVvocConfig,
  readVvocConfig,
  installManagedSkillFiles,
  inspectInstallation,
  resolvePaths,
  syncManagedAgentRegistrations,
  type OpenCodeRuntimeInspection,
  type Scope,
} from "../lib/opencode.js";

export default defineCommand({
  meta: {
    name: "init",
    description: "Initialize vvoc in a project or globally.",
  },
  args: {
    scope: {
      type: "enum",
      options: ["global", "project"],
      default: "global",
      description: "Initialize globally or per-project.",
    },
    plugins: {
      type: "string",
      default: "@osovv/vv-opencode",
      description: "Comma-separated list of plugins to enable.",
    },
    "non-interactive": {
      type: "boolean",
      default: false,
      description: "Skip interactive prompts and use defaults.",
    },
    "config-dir": {
      type: "string",
      description: "Override the global config home.",
    },
  },
  async run({ args }) {
    // START_BLOCK_RUN_INIT
    const nonInteractive = args["non-interactive"] === true;
    const scope = (args.scope === "project" ? "project" : "global") as Scope;
    const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
    const cwd = process.cwd();

    p.intro("Initializing vvoc");

    try {
      await runInit({ scope, cwd, configDir, nonInteractive });
      p.outro("vvoc initialized successfully");
    } catch (err) {
      if (err instanceof Error && err.message === "ABORTED") {
        p.cancel("Initialization cancelled");
        process.exitCode = 130;
      } else {
        p.cancel("Initialization failed: " + (err instanceof Error ? err.message : String(err)));
        process.exitCode = 1;
      }
    }
    // END_BLOCK_RUN_INIT
  },
});

export async function runInit(options: {
  scope: Scope;
  cwd: string;
  configDir?: string;
  nonInteractive: boolean;
  inspectRuntime?: () => Promise<OpenCodeRuntimeInspection>;
}): Promise<void> {
  const { scope, cwd, configDir, nonInteractive } = options;

  // Preflight: fail closed on an unverifiable or out-of-window host before any
  // runtime/TUI/vvoc/agent/skill write.
  await assertSupportedOpenCodeRuntime(options.inspectRuntime);

  if (nonInteractive) {
    await runInitNonInteractive({ scope, cwd, configDir });
    return;
  }

  let selectedScope: Scope = scope;
  const scopeAnswer = await p.select({
    message: "Select installation scope:",
    options: [
      { label: "Global (all projects)", value: "global" },
      { label: "Project (current directory only)", value: "project" },
    ],
    initialValue: scope,
  });

  if (p.isCancel(scopeAnswer)) {
    throw new Error("ABORTED");
  }
  selectedScope = scopeAnswer as Scope;

  const reloadedPaths = await resolvePaths({ scope: selectedScope, cwd, configDir });
  await assertSetupRoots(reloadedPaths);
  const inspection = await inspectInstallation(reloadedPaths);
  for (const warning of inspection.warnings) console.warn(`Warning: ${warning}`);

  if (inspection.opencode.pluginConfigured && inspection.vvoc.exists) {
    const overwrite = await p.confirm({
      message: `@osovv/vv-opencode is already configured. Overwrite?`,
      initialValue: false,
    });

    if (p.isCancel(overwrite)) {
      throw new Error("ABORTED");
    }
    if (!overwrite) {
      p.cancel("Already configured. Run `vvoc sync` to update configs.");
      return;
    }
  }

  const finalPaths = reloadedPaths;
  await migrateVvocConfig([finalPaths], "setup");
  await readVvocConfig(finalPaths);

  p.log.step("Registering plugin in OpenCode config...");
  const pkgResult = await ensurePackageInstalled(finalPaths);
  p.log.info(pkgResult.path + " - " + (pkgResult.changed ? "updated" : "already up to date"));
  const cliResult = await ensureCliPackageInstalled(finalPaths);
  p.log.info(
    cliResult.path +
      " - " +
      (cliResult.changed ? "updated" : "already up to date") +
      " (TUI client pin)",
  );

  p.log.step("Registering managed agents...");
  const agentRegistration = await syncManagedAgentRegistrations(finalPaths);
  p.log.info(
    agentRegistration.path + " - " + (agentRegistration.changed ? "updated" : "already up to date"),
  );

  p.log.step("Scaffolding managed agent prompts...");
  for (const result of await installManagedAgentPrompts(finalPaths, { force: true })) {
    p.log.info(result.path + " - " + result.action);
  }

  p.log.step("Scaffolding managed skills...");
  for (const result of await installManagedSkillFiles(finalPaths, { force: true })) {
    p.log.info(result.path + " - " + result.action);
  }

  p.log.step("Scaffolding canonical vvoc config...");
  const vvocConfigResult = await installVvocConfig(finalPaths);
  p.log.info(vvocConfigResult.path + " - " + vvocConfigResult.action);

  if (finalPaths.scope === "global") {
    p.log.step("Creating skill symlink...");
    const symlinkResult = await ensureManagedSkillSymlink(configDir);
    p.log.info(symlinkResult.path + " - " + symlinkResult.action);
  }

  p.outro(`vvoc initialized successfully`);
}

async function runInitNonInteractive(options: {
  scope: Scope;
  cwd: string;
  configDir?: string;
}): Promise<void> {
  const { scope, cwd, configDir } = options;
  const paths = await resolvePaths({ scope, cwd, configDir });

  await assertSetupRoots(paths);
  await migrateVvocConfig([paths], "setup");
  await readVvocConfig(paths);
  const inspection = await inspectInstallation(paths);
  for (const warning of inspection.warnings) console.warn(`Warning: ${warning}`);
  if (inspection.opencode.pluginConfigured && inspection.vvoc.exists) {
    await ensureGlobalPluginDefaults(paths);
    console.log("Already configured. Run `vvoc sync` to update configs.");
    return;
  }

  await ensurePackageInstalled(paths);
  await ensureCliPackageInstalled(paths);
  await syncManagedAgentRegistrations(paths);
  await installManagedAgentPrompts(paths, { force: true });
  for (const result of await installManagedSkillFiles(paths, { force: true })) {
    if (result.action === "skipped") console.warn(`Skipped ${result.path}: ${result.reason}`);
  }
  await installVvocConfig(paths);
  if (paths.scope === "global") {
    await ensureManagedSkillSymlink(configDir);
  }
}
