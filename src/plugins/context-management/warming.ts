// FILE: src/plugins/context-management/warming.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Share one automatic idle decision per period; only VVOC-owned schedules may suppress a confirmed idle ping.
//   PURPOSE: Supply location-owned interval defaults to OpenCode's existing warming scheduler.
//   SCOPE: Resolve effective config before prompt dispatch, avoid overriding explicit native choices, guard automatic pings for disabled families, release transforms on teardown. No additional timers, credentials, config writes or provider retention fields.
//   DEPENDS: [@opencode/plugin, ../../runtime/context.ts, ../../lib/config-layers.ts, ../../lib/host-compat.ts, ./cache-policy.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, M-NATIVE-RUNTIME, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   DEFAULT_WARM_PROMPT - OpenCode 2.5.1 built-in keep-alive text.
//   registerWarming - Install the model overlay and admission hooks for one location.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-DECISION-GUARDS T-002 - Automatic decisions and independent deferred-return deadlines.]
//   PREVIOUS: [C-IDLE-DECISIONS T-003 - Coordinate session-local decisions and warming.]
//   PREVIOUS: [C-AUTOMATIC-CACHE-POLICY T-003 - Keep scheduling estimates out of retention settings.]
// END_CHANGE_SUMMARY

import type { Plugin } from "@opencode/plugin";
import { VERIFIED_HOST_VERSION } from "../../lib/host-compat.js";
import { loadEffectiveVvocConfig } from "../../lib/config-layers.js";
import type { NativeSnapshotRuntime } from "../../runtime/context.js";
import {
  cacheLifetime,
  cacheOverrides,
  warmingSchedule,
  type CacheOverrides,
} from "./cache-policy.js";

// START_BLOCK_WARMING
export const DEFAULT_WARM_PROMPT =
  "This is a keep-alive request. Do not perform any work or use tools. Reply with exactly: OK";

export async function registerWarming(
  ctx: Plugin.Context,
  runtime: NativeSnapshotRuntime,
  readEntry: (cwd: string) => Promise<unknown> = async (cwd) =>
    (await loadEffectiveVvocConfig({ cwd })).config.plugins["context-management"],
  managed = new Set<string>(),
) {
  if (ctx.app?.version !== VERIFIED_HOST_VERSION || !ctx.model?.transform || !ctx.model.reload)
    return async () => {};
  const directory = ctx.location.directory;
  const registrations: Array<{ dispose(): Promise<void> }> = [];
  let overrides: CacheOverrides | undefined;
  let disposed = false;
  const key = (provider: string, model: string) => `${provider}/${model}`;
  const read = async () => {
    const entry = await readEntry(directory);
    if (!entry || (typeof entry === "object" && "enabled" in entry && entry.enabled === false))
      return;
    const client = await runtime.client();
    const entries = await client.config.get({ location: { directory } });
    // A model setting would otherwise override even a global warming:false.
    if (
      !entries.some((e) => e.type === "document") ||
      entries.some((e) => e.type === "document" && e.info.warming !== undefined)
    )
      return;
    return cacheOverrides(entry);
  };
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    managed.clear();
    const changed = overrides !== undefined;
    overrides = undefined;
    for (const r of registrations.reverse()) await r.dispose().catch(() => {});
    if (changed) await ctx.model.reload().catch(() => {});
  };
  try {
    registrations.push(
      await ctx.model.transform((editor) => {
        managed.clear();
        if (!overrides || disposed) return;
        for (const row of editor.list()) {
          if (!row.enabled) continue;
          const { id, providerID } = row;
          const provider = editor.provider.get(providerID)?.provider.settings?.cache;
          const cache = row.settings?.cache;
          if (provider?.warming !== undefined || cache?.warming !== undefined) continue;
          const schedule = warmingSchedule(
            cacheLifetime(providerID, id, cache?.ttl ?? provider?.ttl, overrides),
          );
          if (!schedule) continue;
          editor.update(providerID, id, (model) => {
            model.settings ??= {};
            model.settings.cache = { ...model.settings.cache, warming: schedule };
          });
          managed.add(key(providerID, id));
        }
      }),
    );
    // Resolve only after setup: shared-service client discovery during plugin
    // initialization can deadlock the host. Coalesce concurrent admissions.
    let refresh: Promise<void> | undefined;
    registrations.push(
      await ctx.session.hook("prompt", async (e) => {
        const family = await runtime.settings.configFor(e.sessionID).catch(() => undefined);
        if (family?.source !== "metadata" || disposed) return;
        refresh ??= (async () => {
          const next = await read().catch(() => undefined);
          if (disposed || JSON.stringify(next) === JSON.stringify(overrides)) return;
          overrides = next;
          await ctx.model.reload();
        })()
          .catch(() => {
            overrides = undefined;
          })
          .finally(() => {
            refresh = undefined;
          });
        await refresh;
      }),
    );
    // The host schedules per model. Never spend on a stale automatic ping
    // for a disabled family. Do not intercept ordinary generate requests.
    registrations.push(
      await ctx.session.hook("generate", async (e) => {
        const tail = e.messages.at(-1);
        if (
          tail?.role !== "user" ||
          tail.content.length !== 1 ||
          tail.content[0]?.type !== "text" ||
          tail.content[0].text !== DEFAULT_WARM_PROMPT
        )
          return;
        const { providerID, id } = e.model;
        if (!managed.has(key(providerID, id))) return;
        const session = await ctx.session.get({ sessionID: e.sessionID });
        if (session.location.directory !== directory) return;
        const family = await runtime.settings.configFor(e.sessionID);
        const current = await read().catch(() => undefined);
        if (
          disposed ||
          !current ||
          family?.source !== "metadata" ||
          family.settings.plugins["context-management"] !== true ||
          JSON.stringify(current) !== JSON.stringify(overrides) ||
          (session.model && (session.model.id !== id || session.model.providerID !== providerID))
        ) {
          throw new Error("VVOC automatic warming is no longer eligible");
        }
      }),
    );
    return dispose;
  } catch {
    await dispose();
    return async () => {};
  }
}
// END_BLOCK_WARMING
