// FILE: src/commands/sync.ts
// VERSION: 0.6.0
// START_MODULE_CONTRACT
//   PURPOSE: Sync VVOC and OpenCode registrations and prompts, preserving linked vvoc.json documents outside explicit migration and reporting native migrations without a host version.
//   SCOPE: Select sync policy for host-gated migration of both VVOC profiles and delivery to the selected scope only.
//   DEPENDS: [citty, src/commands/setup.ts, src/lib/opencode.ts]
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
//   LAST_CHANGE: [C-OWNERSHIP-CACHE T-003 - Use shared setup with native migration preflight before VVOC writes.]
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import type { OpenCodeRuntimeInspection } from "../lib/opencode.js";
import { runSetup } from "./setup.js";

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
      description:
        "Compatibility flag. Verified prompts refresh automatically; custom files are preserved.",
    },
  },
  async run({ args }) {
    await runSync(args);
  },
});

export async function runSync(
  args: Record<string, unknown>,
  options: { inspectRuntime?: () => Promise<OpenCodeRuntimeInspection> } = {},
): Promise<void> {
  // START_BLOCK_APPLY_SYNC_COMMAND
  await runSetup({
    command: "sync",
    scope: args.scope === "project" ? "project" : "global",
    cwd: process.cwd(),
    configDir: typeof args["config-dir"] === "string" ? args["config-dir"] : undefined,
    force: Boolean(args.force),
    inspectRuntime: options.inspectRuntime,
  });
  // END_BLOCK_APPLY_SYNC_COMMAND
}
