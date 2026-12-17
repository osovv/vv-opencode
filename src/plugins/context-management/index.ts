import { disposeAll } from "../../runtime/dispose.js";
import { DEFAULT_COMPACT_SKILL_DISCOVERY } from "../../lib/plugin-defaults.js";
import { Plugin } from "@opencode/plugin";
import { acquireNativeSnapshotRuntime } from "../../runtime/context.js";
import { registerWorkspace } from "./workspace.js";
import { registerCheckpoint } from "./checkpoint.js";
import { registerPressure } from "./pressure.js";
import { registerIdle } from "./idle.js";
import { registerWarming } from "./warming.js";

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
          !Array.isArray(entry) &&
          entry?.compactSkillDiscovery !== undefined
            ? entry.compactSkillDiscovery === true
            : DEFAULT_COMPACT_SKILL_DISCOVERY,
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
