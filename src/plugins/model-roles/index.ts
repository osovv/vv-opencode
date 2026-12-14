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

/** Native model-roles plugin: applies vvoc role overrides through the shared snapshot runtime. */
export const ModelRolesPlugin = Plugin.define({
  id: "vvoc.model-roles",
  setup: async (ctx) => {
    const registration = await registerModelRoles(ctx, {});
    return () => registration.dispose();
  },
});

export default ModelRolesPlugin;
