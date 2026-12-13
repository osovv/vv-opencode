// FILE: src/commands/plugin-list.ts
// VERSION: 0.4.0
// START_MODULE_CONTRACT
//   PURPOSE: Display installed OpenCode plugins with status, selected source paths and canonical vvoc toggle names.
//   SCOPE: Read native plugins strings, package objects without their options, removal selectors and legacy plugin lists. Present scoped toggles under canonical names.
//   DEPENDS: [citty, src/lib/config-layers.ts, src/lib/plugin-toggle-config.ts, src/lib/opencode/shared-utils.ts]
//   LINKS: M-CLI-PLUGIN-LIST, M-CLI-CONFIG
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   default - PluginList command definition for vvoc.
//   listPlugins - Returns the list of plugins from OpenCode config.
//   renderPluginTable - Renders a table of plugins with name, source, and enabled status.
//   PluginEntry - Parsed plugin entry information.
//   parsePluginSpecifier - Parse plugin specifier string.
//   loadVvocPluginToggles - Read plugin toggle state from the selected vvoc source.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-002 - Display one canonical editor toggle.]
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import {
  loadVvocConfigForRead,
  resolveOpenCodeConfigSource,
  type ConfigReadScope,
} from "../lib/config-layers.js";
import { canonicalPluginName, isVvocPluginEnabled } from "../lib/plugin-toggle-config.js";
import { readPluginEntries } from "../lib/opencode/shared-utils.js";

export type PluginEntry = {
  name: string;
  source: string;
  enabled: boolean;
};

export default defineCommand({
  meta: {
    name: "list",
    description: "List installed OpenCode plugins.",
  },
  args: {
    scope: {
      type: "enum",
      options: ["global", "project", "effective"],
      default: "effective",
      description: "List plugins from global, project-local, or effective layered config.",
    },
    "config-dir": {
      type: "string",
      description: "Override the global config home used for opencode/",
    },
    verbose: {
      type: "boolean",
      default: false,
      description: "Show additional details including config path.",
    },
  },
  async run({ args }) {
    // START_BLOCK_RUN_PLUGIN_LIST
    const scope = resolveReadScope(args.scope);
    const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
    const verbose = args.verbose === true;
    const cwd = process.cwd();

    const source = await resolveOpenCodeConfigSource({ scope, cwd, configDir });
    const plugins = await listPlugins(scope, cwd, configDir);

    if (verbose) {
      console.log(`Scope: ${scope}`);
      console.log(`OpenCode source: ${source.kind}${source.path ? ` ${source.path}` : ""}`);
    }

    const vvocToggles = await loadVvocPluginToggles(scope, cwd, configDir);
    renderPluginTable(plugins, vvocToggles);
    // END_BLOCK_RUN_PLUGIN_LIST
  },
});

export async function listPlugins(
  scope: ConfigReadScope,
  cwd: string,
  configDir?: string,
): Promise<PluginEntry[]> {
  const source = await resolveOpenCodeConfigSource({ scope, cwd, configDir });
  if (source.kind === "missing") {
    if (scope === "project") {
      throw new Error(
        source.reason ?? "project OpenCode config missing; run vvoc install --scope project",
      );
    }
    return [];
  }
  if (!source.path) {
    return [];
  }

  try {
    const { readFileSync } = await import("node:fs");
    const content = readFileSync(source.path, "utf8");
    const { parse } = await import("jsonc-parser");
    const errors: import("jsonc-parser").ParseError[] = [];
    const parsed = parse(content, errors, { allowTrailingComma: true, disallowComments: false });

    if (errors.length > 0 || typeof parsed !== "object" || parsed === null) {
      return [];
    }

    const obj = parsed as Record<string, unknown>;
    if (Object.hasOwn(obj, "plugins")) {
      return readPluginEntries(obj, source.path).map((entry) =>
        parsePluginSpecifier(typeof entry === "string" ? entry : entry.package),
      );
    }
    const pluginField = obj.plugin;

    if (!Array.isArray(pluginField)) {
      return [];
    }

    return pluginField
      .filter((entry): entry is string => typeof entry === "string")
      .map((specifier) => parsePluginSpecifier(specifier));
  } catch {
    return [];
  }
}

export function parsePluginSpecifier(specifier: string): PluginEntry {
  const enabled = !/^[#-]/.test(specifier);
  const source = specifier.replace(/^[#-]/, "").trim();

  const lastSlash = source.lastIndexOf("/");
  const versionIdx = lastSlash >= 0 ? source.indexOf("@", lastSlash + 1) : source.indexOf("@");
  const nameSource = versionIdx > 0 ? source.slice(0, versionIdx) : source;

  let name = nameSource;
  if (nameSource.startsWith("@")) {
    const parts = nameSource.split("/");
    if (parts.length >= 2) {
      name = `${parts[0]}/${parts[1]}`;
    }
  } else if (nameSource.includes("/")) {
    const idx = nameSource.lastIndexOf("/");
    name = nameSource.slice(idx + 1);
  }

  return { name, source, enabled };
}

export async function loadVvocPluginToggles(
  scope: ConfigReadScope = "effective",
  cwd = process.cwd(),
  configDir?: string,
): Promise<Record<string, boolean> | null> {
  try {
    const { config } = await loadVvocConfigForRead({ scope, cwd, configDir, allowDefault: true });
    const toggles: Record<string, boolean> = {};
    for (const pluginName of Object.keys(config.plugins)) {
      toggles[canonicalPluginName(pluginName)] = isVvocPluginEnabled(config, pluginName);
    }
    return toggles;
  } catch {
    return null;
  }
}

export function renderPluginTable(
  plugins: PluginEntry[],
  vvocToggles: Record<string, boolean> | null = null,
): void {
  if (plugins.length === 0) {
    console.log("No plugins configured.");
    return;
  }

  const nameCol = "Name";
  const sourceCol = "Source";
  const statusCol = "Status";

  const nameWidth = Math.max(nameCol.length, ...plugins.map((p) => p.name.length));
  const sourceWidth = Math.max(sourceCol.length, ...plugins.map((p) => p.source.length));

  const header = `  ${nameCol.padEnd(nameWidth)}  ${sourceCol.padEnd(sourceWidth)}  ${statusCol}`;
  const separator = `  ${"-".repeat(nameWidth)}  ${"-".repeat(sourceWidth)}  ${"-".repeat(6)}`;

  console.log(header);
  console.log(separator);

  for (const plugin of plugins) {
    const status = plugin.enabled ? "enabled" : "disabled";
    console.log(
      `  ${plugin.name.padEnd(nameWidth)}  ${plugin.source.padEnd(sourceWidth)}  ${status}`,
    );
  }

  // Render VVoc plugin toggles section
  if (vvocToggles !== null) {
    console.log();
    console.log("VVOC Plugin Toggles:");
    const toggleNameCol = "Plugin";
    const toggleStatusCol = "Status";
    const toggleNameWidth = Math.max(
      toggleNameCol.length,
      ...(Object.keys(vvocToggles).length > 0
        ? Object.keys(vvocToggles).map((n) => n.length)
        : [0]),
    );
    const toggleHeader = `  ${toggleNameCol.padEnd(toggleNameWidth)}  ${toggleStatusCol}`;
    const toggleSep = `  ${"-".repeat(toggleNameWidth)}  ${"-".repeat(9)}`;
    console.log(toggleHeader);
    console.log(toggleSep);
    for (const [pluginName, enabled] of Object.entries(vvocToggles)) {
      const statusText = enabled ? "enabled" : "disabled";
      console.log(`  ${pluginName.padEnd(toggleNameWidth)}  ${statusText}`);
    }
  }
}

function resolveReadScope(value: unknown): ConfigReadScope {
  return value === "global" || value === "project" ? value : "effective";
}
