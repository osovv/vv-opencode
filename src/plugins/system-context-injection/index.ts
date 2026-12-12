// FILE: src/plugins/system-context-injection/index.ts
// VERSION: 2.2.0
// START_MODULE_CONTRACT
//   PURPOSE: Deliver a recorded legacy work policy only on the final user turn for vv-controller.
//   SCOPE: Exact agent identity, family toggle and recorded profile resolution, transient tail deduplication and cleanup. The host owns the system prompt.
//   DEPENDS: [@opencode/plugin, src/lib/orchestration.ts, src/lib/plugin-toggle-config.ts, src/runtime/context.ts]
//   LINKS: [M-PLUGIN-SYSTEM-CONTEXT-INJECTION, M-ORCHESTRATION-PROFILES, M-NATIVE-RUNTIME, V-M-PLUGIN-SYSTEM-CONTEXT-INJECTION]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   SystemContextInjectionPluginOptions - Optional injectable runtime acquisition for tests.
//   createSystemContextInjectionPlugin - Native plugin factory; the default export acquires the real shared runtime.
//   SystemContextInjectionPlugin - Default production native system-context-injection plugin object.
//   default - Default export alias of SystemContextInjectionPlugin.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-CONTROLLER T-002 - Leave system prompts to native delivery and retain only recorded user-tail policies.]
// END_CHANGE_SUMMARY

import { Plugin } from "@opencode/plugin";
import { policyForRecordedProfile } from "../../lib/orchestration.js";
import { isVvocPluginEnabled } from "../../lib/plugin-toggle-config.js";
import {
  acquireNativeSnapshotRuntime,
  type NativeSnapshotContext,
  type NativeSnapshotRuntime,
} from "../../runtime/context.js";

const VV_CONTROLLER_AGENT = "vv-controller" as const;

export interface SystemContextInjectionPluginOptions {
  /** Test-only injectable runtime acquisition. Default acquires the real shared runtime. */
  acquireRuntime?: (ctx: NativeSnapshotContext) => Promise<NativeSnapshotRuntime>;
}

// START_BLOCK_SYSTEM_CONTEXT_FORMATTING
/**
 * Append the variable legacy orchestration policy to the tail of the request
 * exactly once, but only when the last message is a user turn. The part is transient:
 * it changes only the provider copy, so it never lands in stored history, and
 * keeping it out of the system prefix means a profile change does not
 * invalidate the cached prefix. Injecting into a tool or assistant message
 * would corrupt the provider payload shape, and mid-turn continuation requests
 * keep the guidance already delivered at the turn's user message.
 */
function appendTailContext(
  messages: Array<{ role?: unknown; content?: unknown }>,
  context: string,
): void {
  const last = messages[messages.length - 1];
  if (last?.role !== "user") return;
  const content = last.content;
  if (!Array.isArray(content)) return;
  for (const part of content) {
    if (part === null || typeof part !== "object") continue;
    const text = (part as { text?: unknown }).text;
    if (typeof text === "string" && text.includes(context)) return;
  }
  content.push({ type: "text", text: context });
}
// END_BLOCK_SYSTEM_CONTEXT_FORMATTING

// START_BLOCK_PLUGIN_ENTRY
/** Native plugin factory; the default export acquires the real shared runtime. */
export function createSystemContextInjectionPlugin(
  options: SystemContextInjectionPluginOptions = {},
): Plugin.Plugin {
  return Plugin.define({
    id: "vvoc.system-context-injection",
    setup: async (ctx) => {
      const acquire =
        options.acquireRuntime ?? ((c: NativeSnapshotContext) => acquireNativeSnapshotRuntime(c));
      const runtime = await acquire(ctx);
      try {
        const registration = await ctx.session.hook("context", async (event) => {
          if (event.agent !== VV_CONTROLLER_AGENT) return;
          try {
            const family = await runtime.settings.configFor(String(event.sessionID));
            if (!family || !isVvocPluginEnabled(family.vvoc, "system-context-injection")) return;
            const tail = policyForRecordedProfile(family.settings.profile)?.controllerSystemContext;
            if (tail !== undefined && Array.isArray(event.messages)) {
              appendTailContext(
                event.messages,
                `This family's recorded work policy supersedes the normal defaults:\n\n${tail}`,
              );
            }
          } catch {
            // Legacy policy lookup must never fail a model request.
          }
        });
        return async () => {
          await Promise.allSettled([registration.dispose()]);
          await runtime.release();
        };
      } catch (error) {
        await runtime.release();
        throw error;
      }
    },
  });
}

export const SystemContextInjectionPlugin: Plugin.Plugin = createSystemContextInjectionPlugin();
export default SystemContextInjectionPlugin;
// END_BLOCK_PLUGIN_ENTRY
