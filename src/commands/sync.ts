// FILE: src/commands/sync.ts
// VERSION: 0.5.0
// START_MODULE_CONTRACT
//   PURPOSE: Sync VVOC and OpenCode registrations and prompts, preserving linked vvoc.json documents outside explicit migration and reporting native migrations without a host version.
//   SCOPE: Scope parsing, path resolution, explicit host-gated legacy-orchestration migration of project and global vvoc configs, host-gated V1 OpenCode config materialization, pinned runtime/TUI plugin sync, managed OpenCode agent sync, managed agent prompt sync, managed native skill sync, and canonical vvoc config rewrite. Manage only native skills and report shadow risks without replacing foreign assets. Migrate obsolete guard and orchestration keys together in both scopes before registration.
//   DEPENDS: [citty, node:path, src/lib/managed-skills.ts, src/lib/opencode.ts, src/lib/opencode/vvoc-orchestration-migration.ts]
//   LINKS: [M-CLI-COMMANDS, M-CLI-CONFIG]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   default - Sync command definition for vvoc-managed config files.
//   runSync - Verify the host and all affected setup roots before migration and sync.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-HOST-FLOOR T-001 - Avoid naming a retired host in migration output.]
// END_CHANGE_SUMMARY

import { resolve } from "node:path";
import { assertSetupRoots, skillDiscoveryWarnings } from "../lib/managed-skills.js";
import { defineCommand } from "citty";
import {
  assertSupportedOpenCodeRuntime,
  describeWriteResult,
  ensureManagedSkillSymlink,
  ensureCliPackageInstalled,
  ensurePackageInstalled,
  migrateOpenCodeConfig,
  resolvePaths,
  readVvocConfig,
  syncManagedAgentPrompts,
  syncManagedAgentRegistrations,
  syncVvocConfig,
  syncManagedSkillFiles,
  type OpenCodeRuntimeInspection,
  type Scope,
} from "../lib/opencode.js";
import { migrateVvocConfig } from "../lib/opencode/vvoc-orchestration-migration.js";

export default defineCommand({
  meta: {
    name: "sync",
    description: "Sync managed vv-opencode config files.",
  },
  args: {
    scope: {
      type: "enum",
      options: ["global", "project"],
      default: "global",
      description: "Sync global or project config.",
    },
    "config-dir": {
      type: "string",
      description: "Override the global config home used for opencode/ and vvoc/.",
    },
    force: {
      type: "boolean",
      description: "Force agent prompt refresh. Verified native skill files refresh automatically.",
    },
  },
  async run({ args }) {
    await runSync(args as Record<string, unknown>);
  },
});

export async function runSync(
  args: Record<string, unknown>,
  options: { inspectRuntime?: () => Promise<OpenCodeRuntimeInspection> } = {},
): Promise<void> {
  // START_BLOCK_APPLY_SYNC_COMMAND
  const scope = args.scope === "project" ? "project" : "global";
  const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
  const paths = await resolvePaths({
    scope: scope as Scope,
    cwd: process.cwd(),
    configDir,
  });
  // Preflight: fail closed on an unverifiable or out-of-window host, and
  // strictly validate any existing vvoc.json, before mutating anything so the
  // command fails loudly up front instead of after a partial sync.
  await assertSupportedOpenCodeRuntime(options.inspectRuntime);
  // Both layers may contain retired settings. Prepare both before replacing either.
  const projectPaths = await resolvePaths({
    scope: "project",
    cwd: process.cwd(),
    configDir,
  });
  const globalPaths = await resolvePaths({
    scope: "global",
    cwd: process.cwd(),
    configDir,
  });
  await assertSetupRoots(
    paths,
    scope === "project" ? globalPaths.vvocBaseDir : projectPaths.vvocBaseDir,
  );
  const { linked } = await migrateVvocConfig([projectPaths, globalPaths], "sync");
  await readVvocConfig(paths);
  for (const warning of await skillDiscoveryWarnings(paths)) console.warn(`Warning: ${warning}`);
  // Host-gated V1-to-V2 materialization: only runs once the host is inside the
  // supported window, before the native document is validated and rewritten.
  const migration = await migrateOpenCodeConfig(paths);
  for (const legacyTuiPath of migration.legacyTuiPaths) {
    console.log(`Reported legacy TUI config (left unchanged): ${legacyTuiPath}`);
  }
  if (migration.action === "aborted") {
    const details = [...migration.unmappable, ...migration.reportOnly];
    throw new Error(
      `OpenCode config migration needs manual work before sync can continue:\n${details
        .map((detail) => `  - ${detail}`)
        .join("\n")}`,
    );
  }
  if (migration.action === "migrated") {
    console.log(
      `Migrated ${migration.path} to the native OpenCode shape (backup: ${migration.backupPath})`,
    );
  }
  const opencode = await ensurePackageInstalled(paths);
  const cliPin = await ensureCliPackageInstalled(paths);
  const managedAgents = await syncManagedAgentRegistrations(paths);
  const managedPrompts = await syncManagedAgentPrompts(paths, { force: Boolean(args.force) });
  const managedSkills = await syncManagedSkillFiles(paths, { force: Boolean(args.force) });
  const vvocConfig = linked.has(resolve(paths.vvocConfigPath))
    ? { action: "kept" as const, path: paths.vvocConfigPath, reason: "symlink preserved" }
    : await syncVvocConfig(paths);

  console.log(`${opencode.changed ? "Updated" : "Kept"} ${opencode.path}`);
  console.log(`${cliPin.changed ? "Updated" : "Kept"} ${cliPin.path} (TUI client pin)`);
  console.log(
    `${managedAgents.changed ? "Updated" : "Kept"} ${managedAgents.path} (managed agents)`,
  );
  for (const result of managedPrompts) {
    console.log(describeWriteResult(result));
  }
  for (const result of managedSkills) {
    console.log(describeWriteResult(result));
  }
  console.log(describeWriteResult(vvocConfig));

  if (paths.scope === "global") {
    const symlinkResult = await ensureManagedSkillSymlink(configDir);
    console.log(describeWriteResult(symlinkResult));
  }
  // END_BLOCK_APPLY_SYNC_COMMAND
}
