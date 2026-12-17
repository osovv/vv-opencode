import { defineCommand } from "citty";
import { PLUGIN_TOGGLE_NAMES, type PluginName } from "../lib/plugin-toggle-config.js";
import { resolvePaths } from "../lib/opencode.js";
import { updateVvocConfigDocument } from "../lib/opencode/vvoc-config-io.js";
import type { Scope } from "../lib/opencode.js";

async function togglePlugin(
  pluginName: PluginName,
  enabled: boolean,
  scope: Scope,
  cwd: string,
  configDir?: string,
): Promise<string> {
  const paths = await resolvePaths({ scope, cwd, configDir });

  await updateVvocConfigDocument(paths, (config) => {
    const existing = config.plugins[pluginName];
    // Preserve plugin-owned policy (e.g. the edit-routing table); toggle only
    // the enabled flag, and keep a boolean entry boolean.
    config.plugins[pluginName] =
      existing && typeof existing === "object" && !Array.isArray(existing)
        ? { ...existing, enabled }
        : enabled;
  });

  const state = enabled ? "enabled" : "disabled";
  return `Plugin "${pluginName}" ${state}. Restart the session to apply.`;
}

async function runToggle(args: Record<string, unknown>, enabled: boolean): Promise<void> {
  const pluginName = readPluginName(args.plugin);
  const scope = (args.scope === "project" ? "project" : "global") as Scope;
  const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
  console.log(await togglePlugin(pluginName, enabled, scope, process.cwd(), configDir));
}

function readPluginName(value: unknown): PluginName {
  const pluginName = typeof value === "string" ? value.trim() : "";
  const name = PLUGIN_TOGGLE_NAMES.find((candidate) => candidate === pluginName);
  if (!name) {
    throw new Error(
      `Unknown plugin "${pluginName}". Available plugins: ${PLUGIN_TOGGLE_NAMES.join(", ")}`,
    );
  }
  return name;
}

const pluginArg = {
  type: "positional" as const,
  description: "Plugin name to toggle (e.g. secrets-redaction, edit-routing).",
  required: true,
};

const scopeArg = {
  type: "enum" as const,
  options: ["global", "project"],
  default: "global",
  description: "Config scope.",
};

const configDirArg = {
  type: "string" as const,
  description: "Override the global config home.",
};

export const enableCommand = defineCommand({
  meta: {
    name: "enable",
    description: "Enable a vvoc-managed plugin.",
  },
  args: {
    plugin: pluginArg,
    scope: scopeArg,
    "config-dir": configDirArg,
  },
  async run({ args }) {
    await runToggle(args, true);
  },
});

export const disableCommand = defineCommand({
  meta: {
    name: "disable",
    description: "Disable a vvoc-managed plugin until re-enabled.",
  },
  args: {
    plugin: pluginArg,
    scope: scopeArg,
    "config-dir": configDirArg,
  },
  async run({ args }) {
    await runToggle(args, false);
  },
});
