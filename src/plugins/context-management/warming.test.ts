// FILE: src/plugins/context-management/warming.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Exercise location-level warming transforms and per-family ping guards without a real provider.
//   SCOPE: Script native editor, recorded and fallback settings, failure, refresh, control precedence, isolation and teardown.
//   DEPENDS: [bun:test, ./warming.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   harness - Disposable native hook, config and catalog fixtures.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-AUTOMATIC-CACHE-POLICY T-003 - Exercise native defaults and manual precedence.]
// END_CHANGE_SUMMARY
import { expect, test } from "bun:test";
import { registerWarming, DEFAULT_WARM_PROMPT } from "./warming.js";

async function harness() {
  const hooks = new Map<string, (e: unknown) => Promise<void>>();
  let transform: ((editor: unknown) => void) | undefined;
  const state = {
    global: undefined as unknown,
    provider: undefined as unknown,
    model: undefined as unknown,
    enabled: true,
    source: "metadata",
    foreign: false,
    fail: false,
    reloads: 0,
  };
  const directory = "/virtual/disposable";
  const model = { providerID: "openai", id: "gpt-6.3-astra-fast" };
  const run = () => {
    const row = {
      ...model,
      enabled: true,
      settings: { baseURL: "http://example.invalid", cache: { warming: state.model } },
    };
    transform?.({
      list: () => [row],
      provider: { get: () => ({ provider: { settings: { cache: { warming: state.provider } } } }) },
      update: (p: string, m: string, f: (v: unknown) => void) => {
        expect([p, m]).toEqual([model.providerID, model.id]);
        f(row);
      },
    });
    expect(row.settings.baseURL).toBe("http://example.invalid");
    expect(row.settings.cache).not.toHaveProperty("ttl");
    return row.settings.cache.warming;
  };
  const ctx = {
    app: { version: "2.5.1" },
    location: { directory },
    model: {
      transform: async (f: typeof transform) => {
        transform = f;
        return {
          dispose: async () => {
            transform = undefined;
          },
        };
      },
      reload: async () => {
        state.reloads++;
        run();
      },
    },
    session: {
      get: async () => ({ location: { directory }, model }),
      hook: async (k: string, f: (e: unknown) => Promise<void>) => {
        hooks.set(k, f);
        return {
          dispose: async () => {
            hooks.delete(k);
          },
        };
      },
    },
  };
  const runtime = {
    settings: {
      configFor: async () =>
        state.foreign
          ? undefined
          : {
              source: state.source,
              settings: { plugins: { "context-management": state.enabled } },
            },
    },
    client: async () => ({
      config: {
        get: async () => {
          if (state.fail) throw Error("unavailable");
          return [{ type: "document", info: { warming: state.global } }];
        },
      },
    }),
  };
  const close = await registerWarming(ctx as never, runtime as never, async () => true);
  const prompt = () => hooks.get("prompt")!({ sessionID: "session" });
  const ping = (text = DEFAULT_WARM_PROMPT) =>
    hooks.get("generate")!({
      sessionID: "session",
      model,
      messages: [{ role: "user", content: [{ type: "text", text }] }],
    });
  return { state, run, prompt, ping, close, hooks };
}

test("one location overlay keeps proxy routes and skips manual values and failures", async () => {
  const h = await harness();
  h.state.foreign = true;
  await h.prompt();
  expect(h.run()).toBeUndefined();
  h.state.foreign = false;
  await Promise.all([h.prompt(), h.prompt()]);
  await h.prompt();
  expect(h.state.reloads).toBe(1);
  expect(h.run()).toEqual({ interval: "1620000 millis", duration: "1800000 millis" });
  h.state.enabled = false;
  await expect(h.ping()).rejects.toThrow("no longer eligible");
  await h.ping("ordinary generate");
  h.state.enabled = true;
  h.state.source = "config";
  await expect(h.ping()).rejects.toThrow("no longer eligible");
  h.state.source = "metadata";
  await h.ping();
  h.state.provider = false;
  expect(h.run()).toBeUndefined();
  h.state.model = { interval: "10 minutes" };
  expect(h.run()).toEqual(h.state.model);
  h.state.model = undefined;
  h.state.provider = undefined;
  for (const explicit of [true, false, { prompt: "mine" }]) {
    h.state.global = explicit;
    await h.prompt();
    expect(h.run()).toBeUndefined();
  }
  h.state.global = undefined;
  await h.prompt();
  expect(h.run()).toBeDefined();
  h.state.fail = true;
  await h.prompt();
  expect(h.run()).toBeUndefined();
  await h.close();
  await h.close();
  expect(h.hooks.size).toBe(0);
});
