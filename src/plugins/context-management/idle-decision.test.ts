import { describe, expect, test } from "bun:test";
import {
  IDLE_DEFAULT_RESUME_PROBABILITY,
  evaluateIdleCompaction,
  readCostRates,
  readIdlePolicy,
  readRetainedTailTokens,
  type IdleEconomicsInput,
} from "./idle-decision.js";

function entryConfig(entry: unknown, decisionModel?: string | false): unknown {
  return { decisionModel, plugins: { "context-management": entry } };
}

describe("idle policy", () => {
  test("enabled RC.4 profiles evaluate idle by default without overriding a veto", () => {
    for (const entry of [true, { enabled: true, idleCompaction: true }, { enabled: true }, {}]) {
      expect(readIdlePolicy(entryConfig(entry))).toEqual({
        ok: true,
        policy: { resumeProbability: IDLE_DEFAULT_RESUME_PROBABILITY },
      });
    }
    expect(readIdlePolicy(entryConfig({ resumeProbability: 0.8 }))).toEqual({
      ok: true,
      policy: { resumeProbability: 0.8 },
    });
    for (const entry of [false, { enabled: false }, undefined, { idleCompaction: "true" }]) {
      expect(readIdlePolicy(entryConfig(entry)).ok).toBe(false);
    }
    expect(readIdlePolicy(entryConfig({ idleCompaction: false }))).toEqual({
      ok: false,
      reason: "idle_disabled",
    });
    expect(readIdlePolicy(entryConfig({ idleCompaction: true, resumeProbability: 1.2 }))).toEqual({
      ok: false,
      reason: "resume_probability_invalid",
    });
  });

  test("policy carries the decision model and cache overrides it was given", () => {
    expect(readIdlePolicy(entryConfig(true, false))).toEqual({
      ok: true,
      policy: { resumeProbability: IDLE_DEFAULT_RESUME_PROBABILITY, decisionModel: false },
    });
    expect(readIdlePolicy(entryConfig(true, "decision/model"))).toEqual({
      ok: true,
      policy: {
        resumeProbability: IDLE_DEFAULT_RESUME_PROBABILITY,
        decisionModel: "decision/model",
      },
    });
    expect(
      readIdlePolicy(entryConfig({ cacheTtl: { "provider-a": "30m", "provider-b": false } })),
    ).toEqual({
      ok: true,
      policy: {
        resumeProbability: IDLE_DEFAULT_RESUME_PROBABILITY,
        overrides: { "provider-a": "30m", "provider-b": false },
      },
    });
  });
});

describe("idle economics", () => {
  const base = {
    contextTokens: 100_000,
    measuredCacheTokens: 100_000,
    cacheTtlMs: 300_000,
    resumeProbability: 0.5,
    inputUsdPerMillion: 3,
    outputUsdPerMillion: 15,
    cacheReadUsdPerMillion: 0.3,
    summaryOutputTokens: 4_096,
    retainedTailTokens: 20_000,
    warming: { enabled: false },
  } as const satisfies IdleEconomicsInput;

  test("resuming does not imply cold billing, and expensive writes can reverse the decision", () => {
    expect(evaluateIdleCompaction(base).admitted).toBe(false);
    const result = evaluateIdleCompaction({ ...base, resumeProbability: 1 });
    expect(result.expectedBaselineUsd).toBeCloseTo(0.165);
    expect(
      evaluateIdleCompaction({ ...base, resumeProbability: 1, cacheLossProbability: 0 }).admitted,
    ).toBe(false);
    expect(
      evaluateIdleCompaction({ ...base, resumeProbability: 1, cacheWriteUsdPerMillion: 12 })
        .admitted,
    ).toBe(false);
    expect(result.admitted).toBe(true);
    expect(result.reason).toBe("admitted");
    expect(result.estimatedSavingsUsd).toBeGreaterThan(0);
    expect(result.summaryInputUsd).toBeCloseTo(0.03);
    expect(result.summaryOutputUsd).toBeCloseTo(0.06144);
    expect(result.compactedColdReadUsd).toBeCloseTo(0.072288);
  });

  test("a loss-making cold read is rejected instead of spending on a summary", () => {
    expect(evaluateIdleCompaction({ ...base, measuredCacheTokens: 1 }).admitted).toBe(false);
    const result = evaluateIdleCompaction({
      ...base,
      inputUsdPerMillion: 0.01,
      outputUsdPerMillion: 1_000,
      cacheReadUsdPerMillion: 0.5,
    });
    expect(result.admitted).toBe(false);
    expect(result.reason).toBe("not_beneficial");
    expect(result.estimatedSavingsUsd).toBeLessThanOrEqual(0);
  });

  test("missing cache evidence and an unknown warming horizon are not guessed", () => {
    expect(evaluateIdleCompaction({ ...base, measuredCacheTokens: 0 }).reason).toBe(
      "cache_evidence_missing",
    );
    expect(evaluateIdleCompaction({ ...base, warming: { enabled: true } }).reason).toBe(
      "warming_horizon_unknown",
    );
    expect(evaluateIdleCompaction({ ...base, cacheTtlMs: 1_000 }).reason).toBe(
      "cache_ttl_too_short",
    );
  });
});

describe("idle economics inputs", () => {
  test("the largest eligible context tier sets the rates", () => {
    const cost = [
      {
        tier: { type: "context", size: 200_000 },
        input: 6,
        output: 30,
        cache: { read: 0.6, write: 7.5 },
      },
      { input: 3, output: 15, cache: { read: 0.3, write: 3.75 } },
    ];
    expect(readCostRates(cost, 100_000)).toEqual({
      inputUsdPerMillion: 3,
      outputUsdPerMillion: 15,
      cacheReadUsdPerMillion: 0.3,
      cacheWriteUsdPerMillion: 3.75,
    });
    expect(readCostRates(cost, 250_000)).toEqual({
      inputUsdPerMillion: 6,
      outputUsdPerMillion: 30,
      cacheReadUsdPerMillion: 0.6,
      cacheWriteUsdPerMillion: 7.5,
    });
    expect(readCostRates(undefined, 100_000)).toBeUndefined();
    expect(readCostRates([{ output: 15 }], 100_000)).toBeUndefined();
  });

  test("the retained tail is the host keep budget capped by the measured context", () => {
    const entries = [{ type: "document", info: { compaction: { keep: { tokens: 20_000 } } } }];
    expect(readRetainedTailTokens(100_000, entries)).toBe(20_000);
    expect(readRetainedTailTokens(10_000, entries)).toBe(10_000);
    expect(readRetainedTailTokens(100_000, [])).toBe(15_000);
  });
});
