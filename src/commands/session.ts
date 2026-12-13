// FILE: src/commands/session.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Share discovery of an already running service with the read-only inspector.
//   PURPOSE: Adapt `vvoc session set` to the runtime family settings actions.
//   SCOPE: Discover the running service, translate flags into exactly one action and print its summary.
//   DEPENDS: [citty, @opencode/client, @opencode/client/service, src/runtime/session-actions.ts, src/runtime/types.ts]
//   LINKS: [M-CLI-COMMANDS, M-NATIVE-RUNTIME, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   parseSessionSettingsAction - Parse the shared text action syntax used by the TUI.
//   applySessionSettingsAction - Resolve the family root and read-modify-write its settings key.
//   describeFamilySettings - Render a settings record as bounded summary lines.
//   readFamilySettingsViaClient - Read the current settings of a session's family root.
//   acquireSessionClient - Discover the running native service and build an authenticated client.
//   default - Session command group with the `set` subcommand.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-002 - Delegate settings operations to the runtime and retain existing consumer exports.]
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import { OpenCode } from "@opencode/client";
import { Service } from "@opencode/client/service";
import {
  applySessionSettingsAction,
  describeFamilySettings,
  type SessionSettingsAction,
} from "../runtime/session-actions.js";
import { isSupportedServiceVersion } from "../runtime/types.js";

export {
  applySessionSettingsAction,
  describeFamilySettings,
  parseSessionSettingsAction,
  readFamilySettingsViaClient,
} from "../runtime/session-actions.js";

/** Discover the running native service and build an authenticated client. */
export async function acquireSessionClient() {
  const endpoint = await Service.discover({ version: isSupportedServiceVersion });
  if (endpoint === undefined) {
    throw new Error(
      "No running OpenCode service was discovered. Start the host (`opencode` or `vvoc launch`) and retry.",
    );
  }
  const headers = Service.headers(endpoint);
  return OpenCode.make({ baseUrl: endpoint.url, headers });
}

const sessionArg = {
  type: "string" as const,
  required: true,
  description: "Session id of any member of the target family.",
};

const presetArg = {
  type: "string" as const,
  description: "Apply a configured preset's roles to the family.",
};

const roleArg = {
  type: "string" as const,
  description: "Set one role: --role <id>=<model>, or remove one: --role unset:<id>.",
};

const pluginArg = {
  type: "string" as const,
  description: "Toggle one vvoc-managed plugin: --plugin <name>=on|off.",
};

const pullDefaultsArg = {
  type: "boolean" as const,
  description: "Replace the family settings with the current effective defaults.",
};

const configDirArg = {
  type: "string" as const,
  description: "Override the global config home.",
};

const sessionSet = defineCommand({
  meta: {
    name: "set",
    description: "Change the session-owned settings of one session family.",
  },
  args: {
    session: sessionArg,
    preset: presetArg,
    role: roleArg,
    plugin: pluginArg,
    "pull-defaults": pullDefaultsArg,
    "config-dir": configDirArg,
  },
  async run({ args }) {
    const actions: SessionSettingsAction[] = [];
    if (typeof args.preset === "string" && args.preset.trim().length > 0) {
      actions.push({ kind: "preset", name: args.preset });
    }
    if (typeof args.role === "string" && args.role.trim().length > 0) {
      const raw = args.role.trim();
      if (raw.startsWith("unset:")) {
        actions.push({ kind: "role-unset", roleId: raw.slice("unset:".length) });
      } else {
        const separator = raw.indexOf("=");
        if (separator <= 0) {
          throw new Error("--role expects <id>=<model> or unset:<id>");
        }
        actions.push({
          kind: "role-set",
          roleId: raw.slice(0, separator),
          model: raw.slice(separator + 1),
        });
      }
    }
    if (typeof args.plugin === "string" && args.plugin.trim().length > 0) {
      const separator = args.plugin.indexOf("=");
      if (separator <= 0) {
        throw new Error("--plugin expects <name>=on|off");
      }
      const state = args.plugin
        .slice(separator + 1)
        .trim()
        .toLowerCase();
      if (state !== "on" && state !== "off") {
        throw new Error("--plugin expects <name>=on|off");
      }
      actions.push({
        kind: "plugin",
        plugin: args.plugin.slice(0, separator),
        enabled: state === "on",
      });
    }
    if (args["pull-defaults"] === true) {
      actions.push({ kind: "pull-defaults" });
    }
    if (actions.length === 0) {
      throw new Error("nothing to set; pass --preset, --role, --plugin, or --pull-defaults");
    }
    if (actions.length > 1) {
      throw new Error("pass exactly one settings action per invocation");
    }
    const sessionID =
      typeof args.session === "string" && args.session.trim().length > 0
        ? args.session.trim()
        : undefined;
    if (sessionID === undefined) {
      throw new Error("--session <id> is required");
    }

    const client = await acquireSessionClient();
    const result = await applySessionSettingsAction({
      client,
      sessionID,
      action: actions[0]!,
      configDir: typeof args["config-dir"] === "string" ? args["config-dir"] : undefined,
    });
    console.log(`Family ${result.rootID} settings updated:`);
    for (const line of describeFamilySettings(result.settings)) {
      console.log(`  ${line}`);
    }
  },
});

export default defineCommand({
  meta: {
    name: "session",
    description: "Inspect and change session-owned family settings.",
  },
  subCommands: {
    set: sessionSet,
  },
});
