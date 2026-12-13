// FILE: src/commands/install.ts
// VERSION: 0.6.0
// START_MODULE_CONTRACT
//   PURPOSE: Install vv-opencode into OpenCode config and bootstrap the canonical vvoc.json config plus managed prompts.
//   SCOPE: Select one profile for shared setup, preserving user-owned assets even under force.
//   DEPENDS: [citty, src/commands/setup.ts, src/lib/opencode.ts]
//   LINKS: [M-CLI-COMMANDS, M-CLI-CONFIG]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   default - Install command definition for plugin registration and vvoc config bootstrap.
//   runInstall - Verify the host and setup roots before installing into the selected scope.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-OWNERSHIP-CACHE T-003 - Use shared setup with ownership-safe force.]
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import type { OpenCodeRuntimeInspection } from "../lib/opencode.js";
import { runSetup } from "./setup.js";

export default defineCommand({
  meta: {
    name: "install",
    description: "Install vv-opencode into OpenCode config.",
  },
  args: {
    scope: {
      type: "enum",
      options: ["global", "project"],
      default: "global",
      description: "Write to global or project config.",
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
    await runInstall(args);
  },
});

export async function runInstall(
  args: Record<string, unknown>,
  options: { inspectRuntime?: () => Promise<OpenCodeRuntimeInspection> } = {},
): Promise<void> {
  // START_BLOCK_APPLY_INSTALL_COMMAND
  await runSetup({
    command: "install",
    scope: args.scope === "project" ? "project" : "global",
    cwd: process.cwd(),
    configDir: typeof args["config-dir"] === "string" ? args["config-dir"] : undefined,
    force: Boolean(args.force),
    inspectRuntime: options.inspectRuntime,
  });
  // END_BLOCK_APPLY_INSTALL_COMMAND
}
