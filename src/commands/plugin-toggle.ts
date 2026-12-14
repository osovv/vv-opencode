import { defineCommand } from "citty";
import { readFile, writeFile } from "node:fs/promises";
import { resolvePaths, syncVvocConfig } from "../lib/opencode.js";
import {
  canonicalPluginName,
  PLUGIN_TOGGLE_NAMES,
  storedPluginName,
} from "../lib/plugin-toggle-config.js";
import type { Scope } from "../lib/opencode.js";

async function togglePlugin(
  pluginName: string,
  enabled: boolean,
  scope: Scope,
  cwd: string,
  configDir?: string,
): Promise<string> {
  const paths = await resolvePaths({ scope, cwd, configDir });
  await syncVvocConfig(paths);

  // Read current vvoc.json
  let content: string;
  try {
    content = await readFile(paths.vvocConfigPath, "utf8");
  } catch {
    throw new Error(`Cannot read vvoc config at ${paths.vvocConfigPath}`);
  }

  const config = JSON.parse(content) as Record<string, unknown>;

  // Ensure plugins section exists
  if (typeof config.plugins !== "object" || config.plugins === null) {
    config.plugins = {};
  }

  const plugins = config.plugins as Record<string, unknown>;
  const key = storedPluginName(plugins, pluginName);
  const existing = plugins[key];
  if (typeof existing === "object" && existing !== null && !Array.isArray(existing)) {
    // Preserve plugin-owned config (e.g. routing); toggle only the enabled flag.
    plugins[key] = { ...(existing as Record<string, unknown>), enabled };
  } else {
    plugins[key] = enabled;
  }

  await writeFile(paths.vvocConfigPath, JSON.stringify(config, null, 2) + "\n", "utf8");

  const state = enabled ? "enabled" : "disabled";
  return `Plugin "${pluginName}" ${state}. Restart the session to apply.`;
}

export const enableCommand = defineCommand({
  meta: {
    name: "enable",
    description: "Enable a vvoc-managed plugin.",
  },
  args: {
    plugin: {
      type: "positional",
      description: "Plugin name to enable (e.g. secrets-redaction, edit-routing).",
      required: true,
    },
    scope: {
      type: "enum",
      options: ["global", "project"],
      default: "global",
      description: "Config scope.",
    },
    "config-dir": {
      type: "string",
      description: "Override the global config home.",
    },
  },
  async run({ args }) {
    const pluginName = canonicalPluginName(args.plugin as string);
    const scope = (args.scope === "project" ? "project" : "global") as Scope;
    const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
    const cwd = process.cwd();

    if (!PLUGIN_TOGGLE_NAMES.includes(pluginName as (typeof PLUGIN_TOGGLE_NAMES)[number])) {
      console.error(
        `Unknown plugin "${pluginName}". Available plugins: ${PLUGIN_TOGGLE_NAMES.join(", ")}`,
      );
      process.exit(1);
    }

    try {
      const message = await togglePlugin(pluginName, true, scope, cwd, configDir);
      console.log(message);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  },
});

export const disableCommand = defineCommand({
  meta: {
    name: "disable",
    description: "Disable a vvoc-managed plugin until re-enabled.",
  },
  args: {
    plugin: {
      type: "positional",
      description: "Plugin name to disable (e.g. secrets-redaction, edit-routing).",
      required: true,
    },
    scope: {
      type: "enum",
      options: ["global", "project"],
      default: "global",
      description: "Config scope.",
    },
    "config-dir": {
      type: "string",
      description: "Override the global config home.",
    },
  },
  async run({ args }) {
    const pluginName = canonicalPluginName(args.plugin as string);
    const scope = (args.scope === "project" ? "project" : "global") as Scope;
    const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
    const cwd = process.cwd();

    if (!PLUGIN_TOGGLE_NAMES.includes(pluginName as (typeof PLUGIN_TOGGLE_NAMES)[number])) {
      console.error(
        `Unknown plugin "${pluginName}". Available plugins: ${PLUGIN_TOGGLE_NAMES.join(", ")}`,
      );
      process.exit(1);
    }

    try {
      const message = await togglePlugin(pluginName, false, scope, cwd, configDir);
      console.log(message);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  },
});
