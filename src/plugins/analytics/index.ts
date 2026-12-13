// FILE: src/plugins/analytics/index.ts
// VERSION: 3.0.1
// START_MODULE_CONTRACT
//   PURPOSE: Mark incoming native user prompts with the admitting VVOC version.
//   SCOPE: Resolve family policy on every prompt. Add only missing metadata.vvocVersion when enabled. No usage subscription, storage or session updates.
//   DEPENDS: [@opencode/plugin, src/lib/package.ts, src/lib/plugin-toggle-config.ts, src/runtime/context.ts, src/runtime/dispose.ts]
//   LINKS: [M-PLUGIN-ANALYTICS, M-NATIVE-RUNTIME, V-M-PLUGIN-ANALYTICS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
//   INVARIANT: Release the runtime even if hook setup or disposal fails.
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   AnalyticsPluginDependencies - Injectable shared runtime acquisition.
//   createAnalyticsPlugin - Register the family-gated prompt marker.
//   AnalyticsPlugin - Production native analytics plugin.
//   default - Default export alias of AnalyticsPlugin.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-001 - Unwind prompt hook registration.]
// END_CHANGE_SUMMARY

import { Plugin } from "@opencode/plugin";
import { PACKAGE_VERSION } from "../../lib/package.js";
import { isVvocPluginEnabled } from "../../lib/plugin-toggle-config.js";
import {
  acquireNativeSnapshotRuntime,
  type NativeSnapshotContext,
  type NativeSnapshotRuntime,
} from "../../runtime/context.js";
import { withRegistrations } from "../../runtime/dispose.js";

export type AnalyticsPluginDependencies = {
  acquireRuntime?: (ctx: NativeSnapshotContext) => Promise<NativeSnapshotRuntime>;
};

// START_BLOCK_CREATE_ANALYTICS_PLUGIN
export function createAnalyticsPlugin({
  acquireRuntime = acquireNativeSnapshotRuntime,
}: AnalyticsPluginDependencies = {}): Plugin.Plugin {
  return Plugin.define({
    id: "vvoc.analytics",
    setup: async (ctx) => {
      const runtime = await acquireRuntime(ctx);
      return withRegistrations(runtime, async (own) => {
        const registration = await ctx.session.hook("prompt", async (event) => {
          try {
            if (event.metadata && Object.hasOwn(event.metadata, "vvocVersion")) return;
            // configFor can bind a new root before its first context hook and
            // rechecks location ownership even before a move event arrives.
            const family = await runtime.settings.configFor(event.sessionID);
            if (!family || !isVvocPluginEnabled(family.vvoc, "analytics")) return;
            event.metadata = { ...event.metadata, vvocVersion: PACKAGE_VERSION };
          } catch {
            // Optional metadata must never prevent prompt admission.
          }
        });
        own(registration);
      });
    },
  });
}

export const AnalyticsPlugin: Plugin.Plugin = createAnalyticsPlugin();
export default AnalyticsPlugin;
// END_BLOCK_CREATE_ANALYTICS_PLUGIN
