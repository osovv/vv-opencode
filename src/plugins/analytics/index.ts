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
