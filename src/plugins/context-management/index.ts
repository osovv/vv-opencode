// FILE: src/plugins/context-management/index.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Share one automatic idle decision per period; only VVOC-owned schedules may suppress a confirmed idle ping. Honor the separate session context UI toggle when collecting primary observations.
//   PURPOSE: Coordinate portable context management on a single native runtime lease per host location.
//   SCOPE: Retire workspace ownership on session deletion and guard late prompt completion after shutdown. Drain all owned registrations even after failure. Resolve family toggles and projected skill discovery policy together at use time, register workspace, native warming defaults, control, checkpoint and idle features, unwind partial setup and dispose in reverse.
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
//   LAST_CHANGE: [C-DECISION-GUARDS T-002 - Automatic decisions and independent deferred-return deadlines.]
//   PREVIOUS: [C-IDLE-DECISIONS T-003 - Coordinate session-local decisions and warming.]
//   PREVIOUS: [C-RUNTIME-OWNERSHIP T-003 - Retain only active runtime contracts and drain owned resources.]
// END_CHANGE_SUMMARY

import { disposeAll } from "../../runtime/dispose.js";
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
    const dispose = () =>
      disposeAll(cleanups).catch(() => console.warn("[vvoc context-management] cleanup failed"));
    const policyFor = async (sessionID: string, readOnly = false) => {
      const family = readOnly
        ? await runtime.settings.readOnly(sessionID)
        : await runtime.settings.configFor(sessionID);
      // Unknown/foreign session: do not remove another location's instruction.
      if (!family) throw new Error("Session policy unavailable");
      const entry = family.vvoc.plugins["context-management"];
      return {
        enabled: family.settings.plugins["context-management"] === true,
        inspect: family.settings.plugins.context !== false,
        compactSkillDiscovery:
          typeof entry === "object" &&
          entry !== null &&
          !Array.isArray(entry) &&
          entry.compactSkillDiscovery === true,
      };
    };
    const enabled = async (sessionID: string) => (await policyFor(sessionID)).enabled;
    try {
      cleanups.push(await registerWorkspace(ctx, enabled, runtime.onSessionDeleted));
      const managed = new Set<string>();
      cleanups.push(await registerWarming(ctx, runtime, undefined, managed));
      cleanups.push(await registerPressure(ctx, policyFor, runtime));
      cleanups.push(await registerCheckpoint(ctx, enabled));
      cleanups.push(
        await registerIdle(ctx, runtime, {
          managed,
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
