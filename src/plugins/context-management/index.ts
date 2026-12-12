// FILE: src/plugins/context-management/index.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Coordinate portable context management on a single native runtime lease per host location.
//   SCOPE: Resolve family toggles at use time, register workspace, native warming defaults, control, checkpoint and idle features, unwind partial setup and dispose in reverse.
//   DEPENDS: [@opencode/plugin, src/runtime/context.ts, ./workspace.ts, ./pressure.ts, ./checkpoint.ts, ./idle.ts, ./warming.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, M-NATIVE-RUNTIME, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   ContextManagementPlugin - Native aggregate component and standalone entry.
//   default - Standalone plugin.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-AUTOMATIC-CACHE-POLICY T-003 - Register location-owned native cache timing defaults.]
// END_CHANGE_SUMMARY

import { Plugin } from "@opencode/plugin";
import { acquireNativeSnapshotRuntime } from "../../runtime/context.js";
import { registerWorkspace } from "./workspace.js";
import { registerCheckpoint } from "./checkpoint.js";
import { registerPressure } from "./pressure.js";
import { registerIdle } from "./idle.js";
import { registerWarming } from "./warming.js";

// START_BLOCK_PLUGIN
/** Register against this exact context, not a process-wide session registry. */
export const ContextManagementPlugin = Plugin.define({
  id: "vvoc.context-management",
  async setup(ctx) {
    const runtime = await acquireNativeSnapshotRuntime(ctx);
    const cleanups: Array<() => Promise<void>> = [() => runtime.release()];
    const dispose = async () => {
      for (const cleanup of cleanups.splice(0).reverse()) {
        try {
          await cleanup();
        } catch {
          console.warn("[vvoc context-management] cleanup failed");
        }
      }
    };
    const enabled = async (sessionID: string) => {
      const family = await runtime.settings.configFor(sessionID);
      // Unknown/foreign session: do not remove another location's instruction.
      if (!family) throw new Error("Session policy unavailable");
      return family.settings.plugins["context-management"] === true;
    };
    try {
      cleanups.push(await registerWorkspace(ctx, enabled));
      cleanups.push(await registerWarming(ctx, runtime));
      cleanups.push(await registerPressure(ctx, enabled, runtime));
      cleanups.push(await registerCheckpoint(ctx, enabled));
      cleanups.push(
        await registerIdle(ctx, runtime, {
          report: ({ stage, reason }) =>
            console.info(`[vvoc context-management] idle ${stage}: ${reason}`),
        }),
      );
      return dispose;
    } catch (error) {
      await dispose();
      throw error;
    }
  },
});
export default ContextManagementPlugin;
// END_BLOCK_PLUGIN
