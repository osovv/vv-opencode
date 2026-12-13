// FILE: src/runtime/session-actions.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Own family settings actions and summaries independently of CLI and TUI adapters.
//   SCOPE: Parse text actions, resolve effective defaults and presets, read and edit family settings through an injected client. Display canonical plugin names, store v1 names and drop legacy profiles on rewrite.
//   DEPENDS: [src/lib/config-layers.ts, src/lib/model-roles.ts, src/lib/plugin-toggle-config.ts, src/runtime/session-settings.ts]
//   LINKS: [M-NATIVE-RUNTIME, V-M-NATIVE-RUNTIME, V-M-CLI-COMMANDS, V-M-PLUGIN-CONTEXT-TUI]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   SessionSettingsAction - One explicit settings change requested by name.
//   parseSessionSettingsAction - Parse the text action syntax used by the TUI.
//   applySessionSettingsAction - Resolve the family root and read-modify-write its settings key.
//   describeFamilySettings - Render a settings record as bounded summary lines.
//   readFamilySettingsViaClient - Read the current settings of a session's family root.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-002 - Extract settings operations shared by CLI and TUI.]
// END_CHANGE_SUMMARY

import { loadVvocConfigForRead } from "../lib/config-layers.js";
import { parseModelSelection } from "../lib/model-roles.js";
import {
  canonicalPluginName,
  familyPluginName,
  PLUGIN_TOGGLE_NAMES,
} from "../lib/plugin-toggle-config.js";
import {
  readSettingsFromMetadata,
  resolveFamilyRootViaClient,
  settingsFromConfig,
  updateFamilySettingsViaClient,
  type FamilySettings,
  type SessionSettingsClient,
} from "./session-settings.js";

const ROLE_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

/** One explicit settings change requested by name. */
export type SessionSettingsAction =
  | { readonly kind: "preset"; readonly name: string }
  | { readonly kind: "role-set"; readonly roleId: string; readonly model: string }
  | { readonly kind: "role-unset"; readonly roleId: string }
  | { readonly kind: "plugin"; readonly plugin: string; readonly enabled: boolean }
  | { readonly kind: "pull-defaults" };

/** Parse one mutation. The TUI handles empty input as a read before parsing. */
export function parseSessionSettingsAction(raw: string | undefined): SessionSettingsAction {
  const text = (raw ?? "").trim();
  if (text.length === 0) throw new Error("settings action required");
  const [head, ...rest] = text.split(/\s+/);
  switch (head) {
    case "preset": {
      const name = rest.join(" ").trim();
      if (!name) throw new Error("usage: preset <name>");
      return { kind: "preset", name };
    }
    case "role": {
      const roleId = rest[0]?.trim() ?? "";
      const model = rest.slice(1).join(" ").trim();
      if (!roleId) throw new Error("usage: role <id> <model> | role unset <id>");
      if (roleId === "unset") {
        const unsetId = rest[1]?.trim() ?? "";
        if (!unsetId) throw new Error("usage: role unset <id>");
        return { kind: "role-unset", roleId: unsetId };
      }
      if (!model) throw new Error("usage: role <id> <model>");
      return { kind: "role-set", roleId, model };
    }
    case "plugin": {
      const plugin = rest[0]?.trim() ?? "";
      const state = rest[1]?.trim().toLowerCase() ?? "";
      if (!plugin || (state !== "on" && state !== "off")) {
        throw new Error("usage: plugin <name> on|off");
      }
      return { kind: "plugin", plugin, enabled: state === "on" };
    }
    case "pull-defaults":
      return { kind: "pull-defaults" };
    default:
      throw new Error(
        "unknown settings action; accepted: preset <name> | role <id> <model> | role unset <id> | plugin <name> on|off | pull-defaults",
      );
  }
}

function normalizeRoleId(roleId: string): string {
  const normalized = roleId.trim();
  if (!ROLE_ID_PATTERN.test(normalized)) {
    throw new Error(
      `invalid role id \`${roleId}\`; expected lowercase letters, digits, and hyphens`,
    );
  }
  return normalized;
}

function assertToggleName(input: string): string {
  const plugin = canonicalPluginName(input);
  if (!PLUGIN_TOGGLE_NAMES.includes(plugin as (typeof PLUGIN_TOGGLE_NAMES)[number])) {
    throw new Error(
      `unknown plugin "${plugin}"; available plugins: ${PLUGIN_TOGGLE_NAMES.join(", ")}`,
    );
  }
  return familyPluginName(plugin);
}

/** Read-modify-write the settings key of a session's family root. */
export async function applySessionSettingsAction(input: {
  readonly client: SessionSettingsClient;
  readonly sessionID: string;
  readonly action: SessionSettingsAction;
  readonly cwd?: string;
  readonly configDir?: string;
}): Promise<{ readonly rootID: string; readonly settings: FamilySettings }> {
  const action = input.action;
  if (action.kind === "pull-defaults") {
    const config = await effectiveConfig(input);
    return updateFamilySettingsViaClient({
      client: input.client,
      sessionID: input.sessionID,
      apply: () => settingsFromConfig(config),
    });
  }
  return updateFamilySettingsViaClient({
    client: input.client,
    sessionID: input.sessionID,
    apply: (current) => applyToSettings(current, action, input),
  });
}

async function applyToSettings(
  current: FamilySettings | undefined,
  action: Exclude<SessionSettingsAction, { kind: "pull-defaults" }>,
  input: { readonly cwd?: string; readonly configDir?: string },
): Promise<FamilySettings> {
  if (action.kind === "preset") {
    const config = await effectiveConfig(input);
    const presetName = action.name.trim();
    const preset = config.presets[presetName];
    if (preset === undefined) {
      const available = Object.keys(config.presets).sort().join(", ");
      throw new Error(`unknown preset: ${presetName}. Available presets: ${available || "<none>"}`);
    }
    const roles: Record<string, string> = {};
    for (const [roleId, rawModel] of Object.entries(preset.agents)) {
      roles[normalizeRoleId(roleId)] = parseModelSelection(String(rawModel)).normalized;
    }
    const plugins = current?.plugins ?? settingsFromConfig(config).plugins;
    return { version: 1, preset: presetName, roles, plugins };
  }
  const base = current ?? settingsFromConfig(await effectiveConfig(input));
  // Every explicit rewrite drops a legacy recorded profile: the boundary marker
  // is cleared by any session-settings change, including pull-defaults.
  const baseRecord: FamilySettings = {
    version: base.version,
    roles: base.roles,
    plugins: base.plugins,
    preset: base.preset,
  };
  switch (action.kind) {
    case "role-set":
      return {
        ...baseRecord,
        roles: {
          ...baseRecord.roles,
          [normalizeRoleId(action.roleId)]: parseModelSelection(action.model).normalized,
        },
      };
    case "role-unset": {
      const roleId = normalizeRoleId(action.roleId);
      const { [roleId]: _removed, ...remaining } = baseRecord.roles;
      return { ...baseRecord, roles: remaining };
    }
    case "plugin":
      return {
        ...baseRecord,
        plugins: {
          ...baseRecord.plugins,
          [assertToggleName(action.plugin)]: action.enabled,
        },
      };
  }
}

async function effectiveConfig(input: { readonly cwd?: string; readonly configDir?: string }) {
  const { config } = await loadVvocConfigForRead({
    scope: "effective",
    cwd: input.cwd ?? process.cwd(),
    configDir: input.configDir,
    allowDefault: true,
  });
  return config;
}

/** Render a settings record as bounded summary lines. */
export function describeFamilySettings(settings: FamilySettings): string[] {
  const lines: string[] = [];
  if (settings.preset !== undefined) lines.push(`preset: ${settings.preset}`);
  const roles = Object.entries(settings.roles)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([roleId, model]) => `${roleId}=${model}`);
  lines.push(roles.length === 0 ? "roles: (none)" : `roles: ${roles.join(", ")}`);
  if (settings.profile !== undefined) lines.push(`profile: ${settings.profile}`);
  const plugins = Object.entries(settings.plugins)
    .map(([name, enabled]) => [canonicalPluginName(name), enabled] as const)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, enabled]) => `${name}=${enabled ? "on" : "off"}`);
  lines.push(plugins.length === 0 ? "plugins: (defaults)" : `plugins: ${plugins.join(", ")}`);
  return lines;
}

/** Read the current settings of a session's family root (undefined when unborn). */
export async function readFamilySettingsViaClient(input: {
  readonly client: SessionSettingsClient;
  readonly sessionID: string;
}): Promise<FamilySettings | undefined> {
  const root = await resolveFamilyRootViaClient(input.client, input.sessionID);
  const read = readSettingsFromMetadata(root.metadata);
  if (read === undefined) return undefined;
  if ("error" in read) {
    throw new Error(`Family settings for ${root.id} are invalid: ${read.error}`);
  }
  return read.settings;
}
