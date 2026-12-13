// FILE: src/plugins/model-roles/index.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Resolve the toggle from the shared loaded config and release the lease if override setup fails.
//   PURPOSE: Native ModelRolesPlugin that delegates to the shared native runtime, enabling vvoc role overriding for newly created sessions when the model-roles toggle is on.
//   SCOPE: Native Plugin.define default export, plugin-toggle check, shared runtime acquisition, role-override enablement, and scoped release. Family settings resolution, auxiliary work, and creation-level role application live in the shared runtime, so this toggle never disables other plugins' settings resolution. No V1 fake client, no singleton startup config, no forced location reload, no stateless generation, and no cosmetic compatibility cast.
//   DEPENDS: [@opencode/plugin, src/lib/plugin-toggle-config.ts, src/runtime/context.ts]
//   LINKS: [M-PLUGIN-MODEL-ROLES, M-NATIVE-RUNTIME, V-M-PLUGIN-MODEL-ROLES]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   ModelRolesRegistration - Releasable plugin-owned registration.
//   registerModelRoles - Enable or disable vvoc role overriding on the shared native runtime.
//   ModelRolesPlugin - Native Plugin.define object for vvoc model-roles.
//   default - Default export: the native ModelRolesPlugin object.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-003 - Resolve the toggle from the shared loaded config and release the lease if override setup fails.]
//   PREVIOUS: [C-OPENCODE-V2-NATIVE T-002 - Delegated to acquireNativeSnapshotRuntime so the toggle only controls role overriding.]
// END_CHANGE_SUMMARY

import { Plugin } from "@opencode/plugin";
import { isVvocPluginEnabled } from "../../lib/plugin-toggle-config.js";
import {
  acquireNativeSnapshotRuntime,
  type NativeImportClient,
  type NativeSnapshotContext,
  type NativeSnapshotRuntimeOptions,
} from "../../runtime/context.js";
import type { OpenCodeClient } from "@opencode/client";

/** Releasable plugin-owned registration. */
export interface ModelRolesRegistration {
  dispose(): Promise<void> | void;
}

/**
 * Enable or disable vvoc role overriding on the shared native runtime. Family
 * settings resolution and auxiliary work stay active regardless, so another
 * plugin sharing the same context keeps its stable settings service.
 */
export async function registerModelRoles<Client extends NativeImportClient = OpenCodeClient>(
  ctx: NativeSnapshotContext,
  options: { readonly enabled?: boolean } & NativeSnapshotRuntimeOptions<Client>,
): Promise<ModelRolesRegistration> {
  const runtime = await acquireNativeSnapshotRuntime(ctx, {
    ...(options.runtimeDeps === undefined ? {} : { runtimeDeps: options.runtimeDeps }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  try {
    await runtime.setRoleOverride(
      options.enabled ?? isVvocPluginEnabled(runtime.effectiveConfig().vvoc, "model-roles"),
    );
    return { dispose: runtime.release };
  } catch (error) {
    await runtime.release().catch(() => undefined);
    throw error;
  }
}

// START_BLOCK_PLUGIN_ENTRY
/** Native model-roles plugin: applies vvoc role overrides through the shared snapshot runtime. */
export const ModelRolesPlugin = Plugin.define({
  id: "vvoc.model-roles",
  setup: async (ctx) => {
    const registration = await registerModelRoles(ctx, {});
    return () => registration.dispose();
  },
});

export default ModelRolesPlugin;
// END_BLOCK_PLUGIN_ENTRY
