import type { VvocConfig } from "../../lib/vvoc-config.js";
import { IDLE_DEFAULT_RESUME_PROBABILITY } from "../../lib/plugin-defaults.js";
import { cacheOverrides, type CacheOverrides } from "./cache-policy.js";
import { finiteNonNegative, finitePositive, isRecord } from "./host-context.js";

/** Conservative expected-reuse probability when the config omits one. */
export { IDLE_DEFAULT_RESUME_PROBABILITY };
/** Shortest cache TTL that still leaves a safe pre-expiry dispatch window. */
export const IDLE_MIN_CACHE_TTL_MS = 2_000;

const IDLE_SUMMARY_OUTPUT_RATIO = 0.1;
const IDLE_SUMMARY_MIN_OUTPUT_TOKENS = 512;
const IDLE_SUMMARY_MAX_OUTPUT_TOKENS = 4_096;
const DEFAULT_KEEP_TOKENS = 15_000;

/** Bounded, user-content-free reason and lifecycle code. */
export type IdleReason =
  | "workspace_started"
  | "workspace_finished"
  | "workspace_cancelled"
  | "workspace_failed"
  | "workspace_recent"
  | "workspace_unavailable"
  | "workspace_short_window"
  | "idle_disabled"
  | "config_unavailable"
  | "resume_probability_invalid"
  | "not_family_root"
  | "family_unavailable"
  | "family_not_recorded"
  | "recorded_family_disabled"
  | "session_unavailable"
  | "not_idle"
  | "cache_expired"
  | "activity_detected"
  | "activity_unknown"
  | "session_active"
  | "pending_inbox"
  | "descendant_work"
  | "background_work"
  | "model_missing"
  | "model_unknown"
  | "model_changed"
  | "native_compaction_mode"
  | "host_config_unavailable"
  | "cache_ttl_unknown"
  | "cache_ttl_too_short"
  | "cost_unknown"
  | "usage_unknown"
  | "cache_evidence_missing"
  | "warming_horizon_unknown"
  | "not_beneficial"
  | "thread_closed"
  | "duplicate_candidate"
  | "admitted"
  | "admission_failed"
  | "compaction_completed"
  | "compaction_failed";

/** The live policy; expiry is an estimate, not guaranteed eviction. */
export interface IdlePolicy {
  readonly prepareWorkspace?: true;
  readonly decisionModel?: string | false;
  readonly resumeProbability: number;
  readonly overrides?: CacheOverrides;
}

/** Readable policy or a bounded skip reason. */
export type IdlePolicyRead =
  | { readonly ok: true; readonly policy: IdlePolicy }
  | { readonly ok: false; readonly reason: IdleReason };

/** Stable snapshot key for comparing live policy reads across waits. */
export function idlePolicyKey(policy: IdlePolicy): string {
  return JSON.stringify(policy);
}

/**
 * Explicit pricing, usage, reuse, expiry, retained-tail and warming inputs.
 * `warming` is required only so an enabled keep-alive horizon is known and can
 * be validated; future pings are never assumed to succeed or to extend savings.
 */
export interface IdleEconomicsInput {
  /** Measured current context tokens. */
  readonly contextTokens: number;
  /** Measured cache tokens from the last request; zero means no cache evidence. */
  readonly measuredCacheTokens: number;
  /** Parsed provider cache TTL. */
  readonly cacheTtlMs: number;
  /** Expected probability that the session resumes after the cache would expire. */
  readonly resumeProbability: number;
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
  readonly cacheReadUsdPerMillion: number;
  readonly cacheWriteUsdPerMillion?: number;
  readonly cacheLossProbability?: number;
  /** Estimated summary output tokens. */
  readonly summaryOutputTokens: number;
  /** Estimated recent context the host retains after compaction. */
  readonly retainedTailTokens: number;
  readonly warming?:
    | {
        readonly enabled: boolean;
        /** Parsed keep-alive duration when enabled; never used to extend savings. */
        readonly horizonMs?: number | undefined;
      }
    | undefined;
}

/** Estimated component costs, savings and the admission decision. */
export interface IdleEconomics {
  readonly admitted: boolean;
  readonly reason: IdleReason;
  readonly summaryInputUsd: number;
  readonly summaryOutputUsd: number;
  readonly compactedColdReadUsd: number;
  readonly expectedBaselineUsd: number;
  readonly expectedCompactedUsd: number;
  readonly estimatedSavingsUsd: number;
}

/**
 * The existing boolean true entry and an enabled object both opt into
 * evaluation. Missing or malformed effective settings cannot authorize work.
 */
export function readIdlePolicy(config: VvocConfig | unknown): IdlePolicyRead {
  const plugins = isRecord(config) && isRecord(config.plugins) ? config.plugins : undefined;
  const raw = plugins?.["context-management"];
  const entry = raw === true ? {} : raw;
  if (!isRecord(entry)) return { ok: false, reason: "idle_disabled" };
  if (entry.enabled !== undefined && typeof entry.enabled !== "boolean") {
    return { ok: false, reason: "idle_disabled" };
  }
  if (entry.enabled === false) return { ok: false, reason: "idle_disabled" };
  if (entry.idleCompaction !== undefined && entry.idleCompaction !== true)
    return { ok: false, reason: "idle_disabled" };
  const rawProbability =
    entry.resumeProbability === undefined
      ? IDLE_DEFAULT_RESUME_PROBABILITY
      : entry.resumeProbability;
  if (
    typeof rawProbability !== "number" ||
    !Number.isFinite(rawProbability) ||
    rawProbability < 0 ||
    rawProbability > 1
  ) {
    return { ok: false, reason: "resume_probability_invalid" };
  }
  return {
    ok: true,
    policy: {
      resumeProbability: rawProbability,
      ...(entry.prepareWorkspaceBeforeIdleCompaction === true ? { prepareWorkspace: true } : {}),
      ...(isRecord(config) &&
      (typeof config.decisionModel === "string" || config.decisionModel === false)
        ? { decisionModel: config.decisionModel }
        : {}),
      ...(entry.cacheTtl === undefined ? {} : { overrides: cacheOverrides(entry) }),
    },
  };
}

/**
 * Decide admission from explicit economics with no host, clock or config
 * access. Compare a certain summary and a cold checkpoint read on resume
 * against a mixture of warm and cold resumes. Never assume eviction at TTL.
 */
export function evaluateIdleCompaction(input: IdleEconomicsInput): IdleEconomics {
  const zero = {
    summaryInputUsd: 0,
    summaryOutputUsd: 0,
    compactedColdReadUsd: 0,
    expectedBaselineUsd: 0,
    expectedCompactedUsd: 0,
    estimatedSavingsUsd: 0,
  } as const;
  if (!isFinitePositive(input.contextTokens)) {
    return { admitted: false, reason: "usage_unknown", ...zero };
  }
  if (!isFinitePositive(input.measuredCacheTokens)) {
    return { admitted: false, reason: "cache_evidence_missing", ...zero };
  }
  if (!isFinitePositive(input.cacheTtlMs)) {
    return { admitted: false, reason: "cache_ttl_unknown", ...zero };
  }
  if (input.cacheTtlMs < IDLE_MIN_CACHE_TTL_MS) {
    return { admitted: false, reason: "cache_ttl_too_short", ...zero };
  }
  if (
    !Number.isFinite(input.resumeProbability) ||
    input.resumeProbability < 0 ||
    input.resumeProbability > 1
  ) {
    return { admitted: false, reason: "resume_probability_invalid", ...zero };
  }
  if (
    !isFiniteNonNegative(input.inputUsdPerMillion) ||
    !isFiniteNonNegative(input.outputUsdPerMillion) ||
    !isFiniteNonNegative(input.cacheReadUsdPerMillion) ||
    !isFiniteNonNegative(input.summaryOutputTokens) ||
    !isFiniteNonNegative(input.retainedTailTokens)
  ) {
    return { admitted: false, reason: "cost_unknown", ...zero };
  }
  if (input.warming?.enabled === true && !isFinitePositive(input.warming.horizonMs)) {
    return { admitted: false, reason: "warming_horizon_unknown", ...zero };
  }

  const perMillion = 1_000_000;
  // Sensitivity assumption, not measured provider eviction probability.
  const loss = input.cacheLossProbability ?? 0.5;
  const write = input.cacheWriteUsdPerMillion ?? input.inputUsdPerMillion;
  if (!isFiniteNonNegative(loss) || loss > 1 || !isFiniteNonNegative(write))
    return { admitted: false, reason: "cost_unknown", ...zero };
  const cold = Math.max(input.inputUsdPerMillion, write);
  const cached = Math.min(input.measuredCacheTokens, input.contextTokens);
  const summaryInputUsd =
    (cached * input.cacheReadUsdPerMillion + (input.contextTokens - cached) * cold) / perMillion;
  const summaryOutputUsd = (input.summaryOutputTokens / perMillion) * input.outputUsdPerMillion;
  const compactedColdReadUsd =
    ((input.summaryOutputTokens + input.retainedTailTokens) / perMillion) * cold;
  const expectedBaselineUsd =
    input.resumeProbability *
    (input.contextTokens / perMillion) *
    (loss * input.inputUsdPerMillion + (1 - loss) * input.cacheReadUsdPerMillion);
  const expectedCompactedUsd =
    summaryInputUsd + summaryOutputUsd + input.resumeProbability * compactedColdReadUsd;
  const estimatedSavingsUsd = expectedBaselineUsd - expectedCompactedUsd;
  const admitted = Number.isFinite(estimatedSavingsUsd) && estimatedSavingsUsd > 0;
  return {
    admitted,
    reason: admitted ? "admitted" : "not_beneficial",
    summaryInputUsd,
    summaryOutputUsd,
    compactedColdReadUsd,
    expectedBaselineUsd,
    expectedCompactedUsd,
    estimatedSavingsUsd,
  };
}

export interface CostRates {
  readonly cacheWriteUsdPerMillion: number;
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
  readonly cacheReadUsdPerMillion: number;
}

/** Select the largest eligible context tier, then the untiered default. */
export function readCostRates(cost: unknown, contextTokens: number): CostRates | undefined {
  if (!Array.isArray(cost) || cost.length === 0) return undefined;
  const entries = cost.filter(isRecord);
  if (entries.length === 0) return undefined;
  const tiered: Array<{ readonly entry: Record<string, unknown>; readonly size: number }> = [];
  for (const entry of entries) {
    const tier = isRecord(entry.tier) ? entry.tier : undefined;
    if (tier?.type !== "context") continue;
    const size = finiteNonNegative(tier.size);
    if (size !== undefined) tiered.push({ entry, size });
  }
  let chosen: Record<string, unknown> | undefined;
  if (tiered.length > 0) {
    const eligible = tiered
      .filter((candidate) => contextTokens >= candidate.size)
      .sort((left, right) => right.size - left.size);
    chosen = eligible[0]?.entry;
  }
  chosen ??= entries.find((entry) => entry.tier === undefined);
  if (chosen === undefined) return undefined;
  const input = finiteNonNegative(chosen.input);
  const output = finiteNonNegative(chosen.output);
  const cache = isRecord(chosen.cache) ? chosen.cache : undefined;
  if (input === undefined || output === undefined) return undefined;
  return {
    inputUsdPerMillion: input,
    cacheWriteUsdPerMillion: finiteNonNegative(cache?.write) ?? input,
    outputUsdPerMillion: output,
    cacheReadUsdPerMillion: finiteNonNegative(cache?.read) ?? input,
  };
}

export function estimateSummaryOutputTokens(contextTokens: number): number {
  const scaled = Math.ceil(contextTokens * IDLE_SUMMARY_OUTPUT_RATIO);
  return Math.min(IDLE_SUMMARY_MAX_OUTPUT_TOKENS, Math.max(IDLE_SUMMARY_MIN_OUTPUT_TOKENS, scaled));
}

/** Estimated retained tail: the host keep budget capped by the measured context. */
export function readRetainedTailTokens(contextTokens: number, entries: readonly unknown[]): number {
  return Math.min(contextTokens, readDocumentKeepTokens(entries) ?? DEFAULT_KEEP_TOKENS);
}

function readDocumentKeepTokens(entries: readonly unknown[]): number | undefined {
  let tokens: number | undefined;
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== "document") continue;
    const info = isRecord(entry.info) ? entry.info : undefined;
    const compaction = isRecord(info?.compaction) ? info.compaction : undefined;
    const keep = isRecord(compaction?.keep) ? compaction.keep : undefined;
    const value = finiteNonNegative(keep?.tokens);
    if (value !== undefined) tokens = value;
  }
  return tokens;
}

function isFiniteNonNegative(value: unknown): value is number {
  return finiteNonNegative(value) !== undefined;
}

function isFinitePositive(value: unknown): value is number {
  return finitePositive(value) !== undefined;
}
