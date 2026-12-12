// FILE: src/plugins/context-management/cache-policy.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Prove cache schedule identity, precedence and bounds.
//   SCOPE: Pure policy cases, no real provider requests.
//   DEPENDS: [bun:test, ./cache-policy.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   astra - Fast model alias used for precedence cases.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-AUTOMATIC-CACHE-POLICY T-001 - Cover shipped and custom scheduling defaults.]
// END_CHANGE_SUMMARY
import { test, expect } from "bun:test";
import { cacheLifetime, warmingSchedule, cacheOverrides } from "./cache-policy.js";
const astra = "gpt-6.3-astra-fast";
test("match exact provider and supported OpenAI model identifiers, not address or package", () => {
  for (const name of [astra, "gpt-6.2-sol", "gpt-6.1-terra"]) {
    expect(warmingSchedule(cacheLifetime("openai", name, undefined))).toEqual({
      interval: "1620000 millis",
      duration: "1800000 millis",
    });
  }
  expect(warmingSchedule(cacheLifetime("anthropic", "claude", undefined))).toEqual({
    interval: "270000 millis",
    duration: "1800000 millis",
  });
  for (const provider of [
    "deepseek",
    "zai-coding-plan",
    "xiaomi",
    "openai-proxy",
    "unknown",
    "constructor",
  ])
    expect(cacheLifetime(provider, astra, undefined)).toBeUndefined();
  for (const name of ["gpt-5.4", "foo-" + astra, astra + "-proxy"])
    expect(cacheLifetime("openai", name, undefined)).toBeUndefined();
});
test("model overrides provider, native TTL wins over estimates, false vetoes automation", () => {
  const map = cacheOverrides({
    cacheTtl: { openai: "10m", ["openai/" + astra]: "20m", other: false },
  });
  expect(cacheLifetime("openai", astra, undefined, map)).toBe(1200000);
  expect(cacheLifetime("openai", "custom", undefined, map)).toBe(600000);
  expect(cacheLifetime("openai", astra, "1h", map)).toBe(3600000);
  expect(cacheLifetime("other", astra, "1h", map)).toBeUndefined();
  expect(cacheLifetime("openai", astra, "bad", map)).toBeUndefined();
  expect(warmingSchedule(3600000)).toBeUndefined();
  expect(warmingSchedule(1000)).toBeUndefined();
  expect(warmingSchedule(60000)).toEqual({ interval: "54000 millis", duration: "405000 millis" });
});
