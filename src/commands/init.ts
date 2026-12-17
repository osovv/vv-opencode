import { defineCommand } from "citty";
import * as p from "@clack/prompts";
import type { OpenCodeRuntimeInspection, Scope } from "../lib/opencode.js";
import { runSetup } from "./setup.js";

export default defineCommand({
  meta: {
    name: "init",
    description: "Choose an installation scope interactively.",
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
      description: "Compatibility option. Use vvoc plugin to change enabled plugins.",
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
    const nonInteractive = args["non-interactive"] === true;
    const scope = args.scope === "project" ? "project" : "global";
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
  },
});

export async function runInit(options: {
  scope: Scope;
  cwd: string;
  configDir?: string;
  nonInteractive: boolean;
  inspectRuntime?: () => Promise<OpenCodeRuntimeInspection>;
}): Promise<void> {
  if (options.nonInteractive) return runSetup({ ...options, command: "batch" });
  await runSetup({
    ...options,
    command: "interactive",
    log: p.log.info,
    async selectScope(scope) {
      const answer = await p.select({
        message: "Select installation scope:",
        options: [
          { label: "Global (all projects)", value: "global" },
          { label: "Project (current directory only)", value: "project" },
        ],
        initialValue: scope,
      });
      if (p.isCancel(answer)) throw new Error("ABORTED");
      return answer as Scope;
    },
    async confirmOverwrite() {
      const overwrite = await p.confirm({
        message: "@osovv/vv-opencode is already configured. Overwrite?",
        initialValue: false,
      });
      if (p.isCancel(overwrite)) throw new Error("ABORTED");
      if (!overwrite) p.cancel("Already configured. Run `vvoc sync` to update configs.");
      return overwrite;
    },
  });
}
