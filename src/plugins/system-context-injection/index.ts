// FILE: src/plugins/system-context-injection/index.ts
// VERSION: 2.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Match vv-controller guidance on primary, managed warming and summary requests, excluding auxiliary child generation.
//   SCOPE: Exact agent identity, bundled guidance loading, line-ending-tolerant deduplication, session settings and plugin toggle resolution, default system policy or legacy user-tail policy, and lifecycle cleanup. All other requests remain untouched.
//   DEPENDS: [@opencode/plugin, src/lib/managed-agents.ts, src/lib/orchestration.ts, src/runtime/context.ts, src/runtime/session-settings.ts, ./guidance.ts]
//   LINKS: [M-PLUGIN-SYSTEM-CONTEXT-INJECTION, M-ORCHESTRATION-PROFILES, M-CLI-MANAGED-AGENTS, M-NATIVE-RUNTIME, V-M-PLUGIN-SYSTEM-CONTEXT-INJECTION]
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
//   LAST_CHANGE: [C-CONTEXT-MANAGEMENT T-003 - Preserve controller prefix on managed generate and compaction requests without replaying legacy tail policy.]
// END_CHANGE_SUMMARY

import { SystemPart } from "@opencode/ai";
import { Plugin } from "@opencode/plugin";
import { loadManagedAgentPromptTemplate } from "../../lib/managed-agents.js";
import { policyForRecordedProfile } from "../../lib/orchestration.js";
import { isVvocPluginEnabled } from "../../lib/plugin-toggle-config.js";
import {
  acquireNativeSnapshotRuntime,
  type NativeSnapshotContext,
  type NativeSnapshotRuntime,
} from "../../runtime/context.js";
import type { FamilySettingsView } from "../../runtime/session-settings.js";
import { createControllerSystemContexts } from "./guidance.js";

const VV_CONTROLLER_AGENT = "vv-controller" as const;

export interface SystemContextInjectionPluginOptions {
  /** Test-only injectable runtime acquisition. Default acquires the real shared runtime. */
  acquireRuntime?: (ctx: NativeSnapshotContext) => Promise<NativeSnapshotRuntime>;
}

// START_BLOCK_SYSTEM_CONTEXT_FORMATTING
/** Native system part text already carrying the context, if any. */
function hasInjectedContext(parts: ReadonlyArray<{ text?: unknown }>, context: string): boolean {
  return parts.some(
    (part) => typeof part.text === "string" && part.text.replace(/\r\n/g, "\n").includes(context),
  );
}

/**
 * Append each context to the native system parts exactly once. Existing parts
 * and their order are preserved; only the provider-context copy the model is
 * about to receive is changed, never the stored user prompt.
 */
function appendSystemContexts(
  system: Array<{ type: "text"; text: string }>,
  contexts: readonly string[],
): void {
  for (const context of contexts) {
    if (hasInjectedContext(system, context)) continue;
    system.push(SystemPart.make(context));
  }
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
  if (messages.length === 0) return;
  const last = messages[messages.length - 1];
  if (last === null || typeof last !== "object") return;
  if (String((last as { role?: unknown }).role ?? "") !== "user") return;
  const content = (last as { content?: unknown }).content;
  if (!Array.isArray(content)) return;
  for (const part of content) {
    if (part === null || typeof part !== "object") continue;
    const text = (part as { text?: unknown }).text;
    if (typeof text === "string" && text.includes(context)) return;
  }
  content.push({ type: "text", text: context });
}
// END_BLOCK_SYSTEM_CONTEXT_FORMATTING

// START_BLOCK_POLICY
async function resolveCapturedFamily(
  runtime: NativeSnapshotRuntime,
  sessionID: string,
): Promise<
  { readonly profile: FamilySettingsView["settings"]["profile"]; managed: boolean } | undefined
> {
  let view: FamilySettingsView | undefined;
  try {
    view = await runtime.settings.configFor(sessionID);
  } catch {
    return undefined;
  }
  if (view === undefined) return undefined;
  if (!isVvocPluginEnabled(view.vvoc, "system-context-injection")) return undefined;
  return {
    profile: view.settings.profile,
    managed: isVvocPluginEnabled(view.vvoc, "context-management"),
  };
}
// END_BLOCK_POLICY

// START_BLOCK_PLUGIN_ENTRY
/** Native plugin factory; the default export acquires the real shared runtime. */
export function createSystemContextInjectionPlugin(
  options: SystemContextInjectionPluginOptions = {},
): Plugin.Plugin {
  return Plugin.define({
    id: "vvoc.system-context-injection",
    setup: async (ctx) => {
      const guidance = createControllerSystemContexts(
        await loadManagedAgentPromptTemplate("vv-controller"),
      );
      const acquire =
        options.acquireRuntime ?? ((c: NativeSnapshotContext) => acquireNativeSnapshotRuntime(c));
      const runtime = await acquire(ctx);
      const registrations: Array<{ dispose(): Promise<void> }> = [];
      const dispose = async () => {
        await Promise.allSettled(registrations.reverse().map((r) => r.dispose()));
        await runtime.release();
      };
      try {
        for (const kind of ["context", "generate", "compaction"] as const) {
          registrations.push(
            await ctx.session.hook(kind, async (event) => {
              if (event.agent !== VV_CONTROLLER_AGENT) return;
              try {
                const family = await resolveCapturedFamily(runtime, String(event.sessionID));
                if (family === undefined || (kind !== "context" && !family.managed)) return;
                // OpenCode only warms parentless sessions. Title generation on a
                // bound child must not pay for the controller's full instructions.
                if (
                  kind === "generate" &&
                  (await ctx.session.get({ sessionID: event.sessionID })).parentID
                )
                  return;
                if (Array.isArray(event.system)) {
                  appendSystemContexts(
                    event.system as Array<{ type: "text"; text: string }>,
                    family.profile === undefined ? guidance.default : guidance.legacy,
                  );
                }
                if (kind !== "context") return;
                const tail = policyForRecordedProfile(family.profile)?.controllerSystemContext;
                if (tail !== undefined && Array.isArray(event.messages)) {
                  appendTailContext(
                    event.messages as Array<{ role?: unknown; content?: unknown }>,
                    tail,
                  );
                }
              } catch {
                // Guidance injection must never fail a model request.
              }
            }),
          );
        }
        return dispose;
      } catch (error) {
        await dispose();
        throw error;
      }
    },
  });
}

export const SystemContextInjectionPlugin: Plugin.Plugin = createSystemContextInjectionPlugin();
export default SystemContextInjectionPlugin;
// END_BLOCK_PLUGIN_ENTRY
