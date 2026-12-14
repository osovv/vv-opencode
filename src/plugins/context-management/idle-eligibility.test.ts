import { describe, expect, test } from "bun:test";
import {
  IDLE_WARMING_DEFAULT_DURATION_MS,
  documentConfiguresNativeCompaction,
  idleDispatchDelayMs,
  idleTimingKey,
  isTextVariant,
  parseDurationMs,
  readDocumentWarming,
  readIdleCacheLifetime,
  readModelCompactionType,
  readWarmingTiming,
} from "./idle-eligibility.js";

const model = { providerID: "provider-a", modelID: "model-a" };

describe("host timing", () => {
  test("host duration strings parse without treating auto or malformed text as a duration", () => {
    expect(parseDurationMs("1000 millis")).toBe(1_000);
    expect(parseDurationMs("1 second")).toBe(1_000);
    expect(parseDurationMs("5m")).toBe(300_000);
    expect(parseDurationMs("1.5h")).toBe(5_400_000);
    expect(parseDurationMs("auto")).toBeUndefined();
    expect(parseDurationMs("soon")).toBeUndefined();
    expect(parseDurationMs("0s")).toBeUndefined();
  });

  test("dispatch stays before the expected cache expiry", () => {
    expect(idleDispatchDelayMs(300_000)).toBe(270_000);
    expect(idleDispatchDelayMs(8_000)).toBe(7_000);
    expect(idleDispatchDelayMs(2_000)).toBe(1_000);
  });

  test("warming timing resolves configured and default horizons", () => {
    expect(readWarmingTiming(undefined, "5m")).toEqual({ enabled: false });
    expect(readWarmingTiming(false, undefined)).toEqual({ enabled: false });
    expect(readWarmingTiming(true, "5m")).toEqual({
      enabled: true,
      intervalMs: 270_000,
      horizonMs: IDLE_WARMING_DEFAULT_DURATION_MS,
    });
    expect(readWarmingTiming(true, undefined)).toEqual({
      enabled: true,
      intervalMs: 240_000,
      horizonMs: IDLE_WARMING_DEFAULT_DURATION_MS,
    });
    expect(readWarmingTiming({ interval: "270s", duration: "600s" }, undefined)).toEqual({
      enabled: true,
      intervalMs: 270_000,
      horizonMs: 600_000,
    });
    expect(readWarmingTiming({ interval: "auto" }, "5m")).toEqual({
      enabled: true,
      intervalMs: 270_000,
      horizonMs: IDLE_WARMING_DEFAULT_DURATION_MS,
    });
    expect(readWarmingTiming({ interval: "soon" }, "5m")).toEqual({ enabled: true, invalid: true });
  });

  test("a candidate timing key changes only with the host timing it observed", () => {
    const warming = { enabled: true, intervalMs: 270_000, horizonMs: 600_000 };
    const key = idleTimingKey(300_000, { ...warming }, undefined);
    expect(idleTimingKey(300_000, { ...warming }, undefined)).toBe(key);
    expect(idleTimingKey(300_000, { ...warming, horizonMs: 900_000 }, undefined)).not.toBe(key);
    expect(idleTimingKey(300_000, { ...warming }, "ping")).not.toBe(key);
    expect(idleTimingKey(600_000, { ...warming }, undefined)).not.toBe(key);
  });

  test("cache lifetime is verified before it can gate paid work", () => {
    expect(readIdleCacheLifetime({}, model)).toEqual({ ok: false, reason: "cache_ttl_unknown" });
    expect(readIdleCacheLifetime({ settings: { cache: { ttl: "1s" } } }, model)).toEqual({
      ok: false,
      reason: "cache_ttl_too_short",
    });
    expect(readIdleCacheLifetime({ settings: { cache: { ttl: "5m" } } }, model)).toEqual({
      ok: true,
      ttlMs: 300_000,
    });
    expect(readIdleCacheLifetime({}, model, { "provider-a": false })).toEqual({
      ok: false,
      reason: "cache_ttl_unknown",
    });
    expect(
      readIdleCacheLifetime({}, { providerID: "openai", modelID: "gpt-6.3-astra-fast" }),
    ).toEqual({ ok: true, ttlMs: 1_800_000 });
  });
});

describe("host eligibility", () => {
  test("only a summary or unspecified variant is priced as text", () => {
    const info = { variants: [{ id: "opaque", settings: { compaction: { type: "native" } } }] };
    expect(isTextVariant(info)).toBe(true);
    expect(isTextVariant(info, "opaque")).toBe(false);
    expect(isTextVariant(info, "missing")).toBe(false);
    expect(isTextVariant({}, "opaque")).toBe(false);
    expect(readModelCompactionType({ settings: { compaction: { type: "summary" } } })).toBe(
      "summary",
    );
    expect(readModelCompactionType({})).toBeUndefined();
  });

  test("host documents configure native compaction only for their own provider or model", () => {
    const providerNative = [
      {
        type: "document",
        info: { providers: { "provider-a": { settings: { compaction: { type: "native" } } } } },
      },
    ];
    const modelNative = [
      {
        type: "document",
        info: {
          providers: {
            "provider-a": {
              models: { "model-a": { settings: { compaction: { type: "native" } } } },
            },
          },
        },
      },
    ];
    expect(documentConfiguresNativeCompaction(providerNative, model)).toBe(true);
    expect(documentConfiguresNativeCompaction(modelNative, model)).toBe(true);
    expect(
      documentConfiguresNativeCompaction(providerNative, {
        providerID: "provider-b",
        modelID: "model-a",
      }),
    ).toBe(false);
    expect(documentConfiguresNativeCompaction([], model)).toBe(false);
  });

  test("the last host document warming setting wins", () => {
    const entries = [
      { type: "document", info: { warming: { prompt: "first" } } },
      { type: "document", info: { warming: { prompt: "last" } } },
    ];
    expect(readDocumentWarming(entries)).toEqual({ prompt: "last" });
    expect(readDocumentWarming([{ type: "document", info: {} }])).toBeUndefined();
    expect(readDocumentWarming([])).toBeUndefined();
  });
});
