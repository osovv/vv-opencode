// FILE: src/plugins/analytics/index.test.ts
// VERSION: 3.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify prompt-only version marking without usage collection.
//   SCOPE: Metadata preservation, live family policy and moves, failure isolation and registration lifecycle.
//   DEPENDS: [bun:test, src/plugins/analytics/index.ts, src/lib/package.ts, src/lib/vvoc-config.ts]
//   LINKS: [M-PLUGIN-ANALYTICS, V-M-PLUGIN-ANALYTICS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   Prompt - Native prompt admission fixture.
//   makeHarness - Capture hook registration, live policy and cleanup.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-USAGE T-002 - Verify the native marker instead of analytics records.]
// END_CHANGE_SUMMARY

import { expect, mock, test } from "bun:test";
import { PACKAGE_VERSION } from "../../lib/package.js";
import { createDefaultVvocConfig } from "../../lib/vvoc-config.js";
import plugin, { AnalyticsPlugin, createAnalyticsPlugin } from "./index.js";

type Prompt = {
  sessionID: string;
  messageID: string;
  prompt: { text: string };
  delivery: string;
  metadata?: Record<string, unknown>;
};

function makeHarness() {
  const policy = new Map<string, boolean | Error>([["root", true]]);
  const release = mock(async () => {});
  const dispose = mock(async () => {});
  const subscribe = mock();
  const update = mock();
  let admit: (event: Prompt) => Promise<void>;
  const hook = mock(async (kind: string, handler: typeof admit) => {
    expect(kind).toBe("prompt");
    admit = handler;
    return { dispose };
  });
  const instance = createAnalyticsPlugin({
    acquireRuntime: async () =>
      ({
        settings: {
          async configFor(id: string) {
            const enabled = policy.get(id);
            if (enabled instanceof Error) throw enabled;
            if (enabled === undefined) return undefined;
            const vvoc = createDefaultVvocConfig();
            vvoc.plugins.analytics = enabled;
            return { familyId: id, vvoc };
          },
        },
        release,
      }) as never,
  });
  const setup = async () =>
    (await instance.setup({
      session: { hook, update },
      event: { subscribe },
    } as never)) as () => Promise<void>;
  async function send(sessionID: string, metadata?: Prompt["metadata"]) {
    const event: Prompt = {
      sessionID,
      messageID: "msg_1",
      prompt: { text: "unchanged" },
      delivery: "steer",
      ...(metadata && { metadata }),
    };
    await admit(event);
    return event;
  }
  return { setup, send, policy, hook, subscribe, update, dispose, release };
}

test("first admission adds only the version; no event subscription or session write", async () => {
  expect(plugin).toBe(AnalyticsPlugin);
  expect(plugin.id).toBe("vvoc.analytics");
  const h = makeHarness();
  const cleanup = await h.setup();
  expect(h.hook).toHaveBeenCalledTimes(1);
  expect(typeof PACKAGE_VERSION).toBe("string");
  expect(await h.send("root")).toEqual({
    sessionID: "root",
    messageID: "msg_1",
    prompt: { text: "unchanged" },
    delivery: "steer",
    metadata: { vvocVersion: PACKAGE_VERSION },
  });
  const mixed = Object.freeze({ vvocPressure: "high", nested: { items: [false, null, 2] } });
  expect((await h.send("root", mixed)).metadata).toEqual({
    ...mixed,
    vvocVersion: PACKAGE_VERSION,
  });
  for (const vvocVersion of ["other", "", null, false, undefined]) {
    const existing = { ...mixed, vvocVersion };
    expect((await h.send("root", existing)).metadata).toBe(existing);
  }
  await cleanup();
  expect(h.subscribe).not.toHaveBeenCalled();
  expect(h.update).not.toHaveBeenCalled();
  expect(h.dispose).toHaveBeenCalledTimes(1);
  expect(h.release).toHaveBeenCalledTimes(1);
});

test("policy follows each family across moves, failures and recovery", async () => {
  const h = makeHarness();
  const cleanup = await h.setup();
  h.policy.set("other", false);
  expect((await h.send("other")).metadata).toBeUndefined();
  expect((await h.send("root")).metadata?.vvocVersion).toBe(PACKAGE_VERSION);
  h.policy.delete("root");
  expect((await h.send("root")).metadata).toBeUndefined();
  const original = { custom: true };
  for (const policy of [false, new Error("unavailable")]) {
    h.policy.set("root", policy);
    expect((await h.send("root", original)).metadata).toBe(original);
  }
  h.policy.set("root", true);
  expect((await h.send("root")).metadata?.vvocVersion).toBe(PACKAGE_VERSION);
  expect(h.update).not.toHaveBeenCalled();
  await cleanup();
});

test("release the shared runtime even when registration or disposal fails", async () => {
  const failed = makeHarness();
  failed.hook.mockRejectedValueOnce(new Error("registration"));
  await expect(failed.setup()).rejects.toThrow("registration");
  expect(failed.release).toHaveBeenCalledTimes(1);

  const h = makeHarness();
  const cleanup = await h.setup();
  h.dispose.mockRejectedValueOnce(new Error("disposal"));
  await expect(cleanup()).rejects.toThrow("disposal");
  expect(h.release).toHaveBeenCalledTimes(1);
});
