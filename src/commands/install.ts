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
  await runSetup({
    command: "install",
    scope: args.scope === "project" ? "project" : "global",
    cwd: process.cwd(),
    configDir: typeof args["config-dir"] === "string" ? args["config-dir"] : undefined,
    force: Boolean(args.force),
    inspectRuntime: options.inspectRuntime,
  });
}
