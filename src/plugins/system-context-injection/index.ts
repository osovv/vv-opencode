import { Plugin } from "@opencode/plugin";
import { policyForRecordedProfile } from "../../lib/orchestration.js";
import { isVvocPluginEnabled } from "../../lib/plugin-toggle-config.js";
import {
  acquireNativeSnapshotRuntime,
  type NativeSnapshotContext,
  type NativeSnapshotRuntime,
} from "../../runtime/context.js";
import { withRegistrations } from "../../runtime/dispose.js";

const VV_CONTROLLER_AGENT = "vv-controller" as const;

export interface SystemContextInjectionPluginOptions {
  /** Test-only injectable runtime acquisition. Default acquires the real shared runtime. */
  acquireRuntime?: (ctx: NativeSnapshotContext) => Promise<NativeSnapshotRuntime>;
}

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

/** Native plugin factory; the default export acquires the real shared runtime. */
export function createSystemContextInjectionPlugin(
  options: SystemContextInjectionPluginOptions = {},
): Plugin.Plugin {
  return Plugin.define({
    id: "vvoc.system-context-injection",
    setup: async (ctx) => {
      const runtime = await (options.acquireRuntime ?? acquireNativeSnapshotRuntime)(ctx);
      return withRegistrations(runtime, async (own) => {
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
        own(registration);
      });
    },
  });
}

export const SystemContextInjectionPlugin: Plugin.Plugin = createSystemContextInjectionPlugin();
export default SystemContextInjectionPlugin;
