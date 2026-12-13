// FILE: src/plugins/context-management/idle.ts
// VERSION: 0.1.0
// START_MODULE_CONTRACT
//   INVARIANT: Keep deferred-return checkpoints independent of ping callbacks. Share one early nonblocking idle decision per period; only VVOC-owned schedules may suppress a confirmed idle ping. Use the same family config operation at both admission checks.
//   PURPOSE: Evaluate one profitable checkpoint by default per eligible root idle period, near the last confirmed cache expiry, respecting opt-outs, current family, route and activity.
//   SCOPE: Protect native decision text under family policy before truncation and encoding; fail closed when unavailable. One cancellation path per idle period and one activity veto. Require measured evidence for idle even when pressure can use an estimate. One optional native `experimental.idle` hook, resume/context/generate cancellation hooks, a cheap fail-soft event observer for model, inbox, execution, compaction and deletion transitions, an injected clock and timer, an injected uncached effective-config read at scheduling and immediately before admission, native model/session/context/config reads, conservative summary-plus-cold-read economics with expected resume probability and a retained tail, and idempotent reverse disposal. Bounded native idle decisions via ./disposition.ts. No provider probes, warming generation, native summary mode, note or file access, permission grants, transcript edits, model switching, user content in diagnostics, or claim that admission is completion.
//   DEPENDS: [../secrets-redaction/index.ts, ./host-context.ts, src/runtime/types.ts, src/runtime/dispose.ts, @opencode/plugin, src/lib/config-layers.ts, src/lib/vvoc-config.ts, src/lib/host-compat.ts, src/runtime/context.ts, src/runtime/session-settings.ts, ./cache-policy.ts, ./warming.ts, ./disposition.ts]
//   LINKS: [M-PLUGIN-SECRETS-REDACTION, M-PLUGIN-CONTEXT-MANAGEMENT, M-NATIVE-RUNTIME, M-PLUGIN-TOGGLE-CONFIG, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   IDLE_DEFAULT_RESUME_PROBABILITY - Conservative expected-reuse probability when the config omits one.
//   IDLE_MIN_CACHE_TTL_MS - Shortest cache TTL that still leaves a safe pre-expiry dispatch window.
//   IDLE_WARMING_DEFAULT_DURATION_MS - Host default keep-alive duration used to validate the warming horizon.
//   IdleReason - Bounded, user-content-free reason and lifecycle code.
//   IdleOutcome - Bounded admission, completion, failure or skip observation.
//   IdlePolicy - Live automatic eligibility and sparse scheduling overrides.
//   IdlePolicyRead - Readable policy or a bounded skip reason.
//   IdleEconomicsInput - Explicit pricing, usage, reuse, expiry, retained-tail and warming inputs.
//   IdleEconomics - Estimated component costs, savings and the admission decision.
//   IdleOptions - Injectable clock, timer, config reader and bounded outcome sink for tests and the aggregate.
//   parseDurationMs - Parse host duration strings such as `5m`, `1 second` or `1000 millis`.
//   readIdlePolicy - Read automatic idle eligibility and explicit opt-outs from the effective config.
//   idleDispatchDelayMs - Choose a delay that keeps dispatch before the expected cache expiry.
//   evaluateIdleCompaction - Decide admission from explicit economics with no host or clock access.
//   registerIdle - Register the optional idle lifecycle and return an idempotent reverse disposer.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-DECISION-GUARDS T-002 - Automatic decisions and independent deferred-return deadlines.]
//   PREVIOUS: [C-DECISION-GUARDS T-001 - Mask native decision inputs before rendering.]
//   PREVIOUS: [C-AUTO-DECISIONS T-002 - Run one early, non-blocking forecast with a global selector.]
//   PREVIOUS: [C-IDLE-DECISIONS T-003 - Coordinate session-local decisions and warming.]
//   PREVIOUS: [C-CONTEXT-READINGS T-001 - Share fresh model and usage reads, not admission policy.]
//   PREVIOUS: [C-RUNTIME-OWNERSHIP T-003 - Use the same family config operation at both admission checks.]
// END_CHANGE_SUMMARY

import type { ModelSelection } from "../../runtime/types.js";
import {
  type NativeClient,
  acquireClient,
  readUsage,
  readSession,
  readModels,
  findModel,
  readModel,
  sameModelIdentity,
  sameModel,
  isControlAgent,
  readString,
  isRecord,
  finitePositive,
  finiteNonNegative,
} from "./host-context.js";
import { disposeAll } from "../../runtime/dispose.js";
import type { Plugin } from "@opencode/plugin";
import { VERIFIED_HOST_VERSION } from "../../lib/host-compat.js";
import { loadEffectiveVvocConfig } from "../../lib/config-layers.js";
import type { VvocConfig } from "../../lib/vvoc-config.js";
import type { NativeSnapshotRuntime } from "../../runtime/context.js";
import { cacheLifetime, cacheOverrides, type CacheOverrides } from "./cache-policy.js";
import { DEFAULT_WARM_PROMPT } from "./warming.js";
import { assessDisposition, conversationTail, type Disposition } from "./disposition.js";
import { decisionMask } from "../secrets-redaction/index.js";

// START_BLOCK_CONSTANTS
/** Conservative expected-reuse probability when the config omits one. */
export const IDLE_DEFAULT_RESUME_PROBABILITY = 0.5;
/** Shortest cache TTL that still leaves a safe pre-expiry dispatch window. */
export const IDLE_MIN_CACHE_TTL_MS = 2_000;
/** Host default keep-alive duration used to validate the warming horizon. */
export const IDLE_WARMING_DEFAULT_DURATION_MS = 1_800_000;

const IDLE_WARMING_AUTO_TTL_RATIO = 0.9;
const IDLE_DISPATCH_MARGIN_RATIO = 0.1;
const IDLE_DISPATCH_MIN_MARGIN_MS = 1_000;
const IDLE_SUMMARY_OUTPUT_RATIO = 0.1;
const IDLE_SUMMARY_MIN_OUTPUT_TOKENS = 512;
const IDLE_SUMMARY_MAX_OUTPUT_TOKENS = 4_096;
const DEFAULT_KEEP_TOKENS = 15_000;
const IDLE_IDLE_CONFIRM_TOLERANCE_MS = 60_000;
const MILLISECONDS_PER_UNIT: Readonly<Record<string, number>> = {
  ms: 1,
  millis: 1,
  millisecond: 1,
  seconds: 1_000,
  second: 1_000,
  secs: 1_000,
  sec: 1_000,
  s: 1_000,
  minutes: 60_000,
  minute: 60_000,
  mins: 60_000,
  min: 60_000,
  m: 60_000,
  hours: 3_600_000,
  hour: 3_600_000,
  hrs: 3_600_000,
  hr: 3_600_000,
  h: 3_600_000,
  days: 86_400_000,
  day: 86_400_000,
  d: 86_400_000,
};
const DURATION_PATTERN = /^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\s*$/iu;
// END_BLOCK_CONSTANTS

// START_BLOCK_TYPES
/** Bounded, user-content-free reason and lifecycle code. */
export type IdleReason =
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

/** Bounded admission, completion, failure or skip observation. */
export interface IdleOutcome {
  readonly stage: "skipped" | "admission" | "completed" | "failed";
  readonly reason: IdleReason;
  /** Host session identifier only; never message text, note text or a path. */
  readonly sessionID: string;
  readonly estimatedSavingsUsd?: number;
  readonly contextTokens?: number;
  readonly cacheTtlMs?: number;
}

/** The live policy; expiry is an estimate, not guaranteed eviction. */
export interface IdlePolicy {
  readonly decisionModel?: string | false;
  readonly resumeProbability: number;
  readonly overrides?: CacheOverrides;
}

/** Readable policy or a bounded skip reason. */
export type IdlePolicyRead =
  | { readonly ok: true; readonly policy: IdlePolicy }
  | { readonly ok: false; readonly reason: IdleReason };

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

/** Injectable clock, timer, config reader and bounded outcome sink. */
export interface IdleOptions {
  readonly managed?: ReadonlySet<string>;
  readonly now?: (() => number) | undefined;
  readonly setTimer?:
    | ((callback: () => void | Promise<void>, delayMs: number) => unknown)
    | undefined;
  readonly clearTimer?: ((handle: unknown) => void) | undefined;
  readonly loadConfig?: ((cwd: string) => Promise<VvocConfig>) | undefined;
  readonly report?: ((outcome: IdleOutcome) => void | Promise<void>) | undefined;
}
// END_BLOCK_TYPES

// START_BLOCK_POLICY
/**
 * Parse a host duration string such as `5m`, `1 second` or `1000 millis`.
 * Returns undefined for `auto`, malformed text and non-positive durations; the
 * caller decides whether an absent value is acceptable.
 */
export function parseDurationMs(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const match = DURATION_PATTERN.exec(value);
  if (match === null) return undefined;
  const amount = Number(match[1]);
  const unit = match[2]?.toLowerCase();
  const factor = unit === undefined ? undefined : MILLISECONDS_PER_UNIT[unit];
  if (!Number.isFinite(amount) || amount <= 0 || factor === undefined) return undefined;
  const milliseconds = Math.round(amount * factor);
  return Number.isFinite(milliseconds) && milliseconds > 0 ? milliseconds : undefined;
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
      ...(isRecord(config) &&
      (typeof config.decisionModel === "string" || config.decisionModel === false)
        ? { decisionModel: config.decisionModel }
        : {}),
      ...(entry.cacheTtl === undefined ? {} : { overrides: cacheOverrides(entry) }),
    },
  };
}
// END_BLOCK_POLICY

// START_BLOCK_ECONOMICS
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

/** Choose a delay that keeps dispatch before the expected cache expiry. */
export function idleDispatchDelayMs(cacheTtlMs: number): number {
  if (!isFinitePositive(cacheTtlMs)) return 0;
  const margin = Math.min(
    Math.max(IDLE_DISPATCH_MIN_MARGIN_MS, Math.round(cacheTtlMs * IDLE_DISPATCH_MARGIN_RATIO)),
    Math.floor(cacheTtlMs / 2),
  );
  return Math.max(1, cacheTtlMs - margin);
}

function estimateSummaryOutputTokens(contextTokens: number): number {
  const scaled = Math.ceil(contextTokens * IDLE_SUMMARY_OUTPUT_RATIO);
  return Math.min(IDLE_SUMMARY_MAX_OUTPUT_TOKENS, Math.max(IDLE_SUMMARY_MIN_OUTPUT_TOKENS, scaled));
}

// END_BLOCK_ECONOMICS

// START_BLOCK_HOST_READERS
interface CostRates {
  readonly cacheWriteUsdPerMillion: number;
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
  readonly cacheReadUsdPerMillion: number;
}

interface WarmingTiming {
  readonly enabled: boolean;
  readonly intervalMs?: number | undefined;
  readonly horizonMs?: number | undefined;
  readonly invalid?: boolean | undefined;
}

interface IdleCandidate {
  readonly controller: AbortController;
  readonly policyKey: string;
  readonly warmInterval: number;
  suppress?: boolean;
  vetoTimer?: unknown;
  readonly decisionModel?: string | false;
  readonly sessionID: string;
  readonly model: ModelSelection;
  readonly scheduledAt: number;
  warmingUntil: number;
  readonly horizon: number;
  readonly route: string;
  forecast?: Disposition;
  forecastTimer?: unknown;
  readonly warmPrompt?: string;
  readonly timing: string;
  warmingSent?: { at: number; read: number; write: number };
  lastRequest: number;
  timer: unknown;
}

interface IdleRuntimeState {
  disposed: boolean;
  readonly candidates: Map<string, IdleCandidate>;
  readonly admitted: Set<string>;
  readonly completed: Set<string>;
}

function readModelSettings(
  modelInfo: Record<string, unknown>,
): Record<string, unknown> | undefined {
  return isRecord(modelInfo.settings) ? modelInfo.settings : undefined;
}

function nativeTtl(modelInfo: Record<string, unknown>): unknown {
  const settings = readModelSettings(modelInfo);
  const cache = isRecord(settings?.cache) ? settings.cache : undefined;
  return cache?.ttl;
}

function readModelWarming(modelInfo: Record<string, unknown>): unknown {
  const settings = readModelSettings(modelInfo);
  const cache = isRecord(settings?.cache) ? settings.cache : undefined;
  return cache?.warming;
}

function readModelCompactionType(modelInfo: Record<string, unknown>): string | undefined {
  const settings = readModelSettings(modelInfo);
  const compaction = isRecord(settings?.compaction) ? settings.compaction : undefined;
  return readString(compaction?.type);
}

function isTextVariant(model: Record<string, unknown>, id?: string): boolean {
  if (!id) return true;
  if (!Array.isArray(model.variants)) return false;
  const variant = model.variants.find((v) => isRecord(v) && v.id === id);
  if (!isRecord(variant)) return false;
  const policy = readModelSettings(variant)?.compaction;
  return policy === undefined || (isRecord(policy) && policy.type === "summary");
}

function readCostRates(cost: unknown, contextTokens: number): CostRates | undefined {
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

function readDocumentRetainedTailTokens(entries: readonly unknown[]): number | undefined {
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

function readDocumentWarming(entries: readonly unknown[]): unknown {
  let warming: unknown;
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== "document") continue;
    const info = isRecord(entry.info) ? entry.info : undefined;
    if (info !== undefined && Object.hasOwn(info, "warming")) warming = info.warming;
  }
  return warming;
}

function documentConfiguresNativeCompaction(
  entries: readonly unknown[],
  model: ModelSelection,
): boolean {
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== "document") continue;
    const info = isRecord(entry.info) ? entry.info : undefined;
    const providers = isRecord(info?.providers) ? info.providers : undefined;
    const rawProvider = providers?.[model.providerID];
    const provider = isRecord(rawProvider) ? rawProvider : undefined;
    const providerSettings = isRecord(provider?.settings) ? provider.settings : undefined;
    const providerCompaction = isRecord(providerSettings?.compaction)
      ? providerSettings.compaction
      : undefined;
    if (providerCompaction?.type === "native") return true;
    const models = isRecord(provider?.models) ? provider.models : undefined;
    const rawModelEntry = models?.[model.modelID];
    const modelEntry = isRecord(rawModelEntry) ? rawModelEntry : undefined;
    const modelSettings = isRecord(modelEntry?.settings) ? modelEntry.settings : undefined;
    const modelCompaction = isRecord(modelSettings?.compaction)
      ? modelSettings.compaction
      : undefined;
    if (modelCompaction?.type === "native") return true;
  }
  return false;
}

function readWarmingTiming(raw: unknown, nativeLifetime: unknown): WarmingTiming {
  if (raw === undefined || raw === null || raw === false) return { enabled: false };
  const ttlMs = parseDurationMs(nativeLifetime);
  const autoInterval =
    ttlMs === undefined ? 240_000 : Math.max(1, Math.round(ttlMs * IDLE_WARMING_AUTO_TTL_RATIO));
  if (raw === true) {
    return {
      enabled: true,
      intervalMs: autoInterval,
      horizonMs: IDLE_WARMING_DEFAULT_DURATION_MS,
    };
  }
  if (!isRecord(raw)) return { enabled: true, invalid: true };
  const rawInterval = raw.interval;
  const intervalMs =
    rawInterval === undefined || rawInterval === "auto"
      ? autoInterval
      : parseDurationMs(rawInterval);
  const rawDuration = raw.duration;
  const durationMs =
    rawDuration === undefined ? IDLE_WARMING_DEFAULT_DURATION_MS : parseDurationMs(rawDuration);
  if (intervalMs === undefined || durationMs === undefined || intervalMs <= 0 || durationMs <= 0) {
    return { enabled: true, invalid: true };
  }
  return { enabled: true, intervalMs, horizonMs: durationMs };
}
// END_BLOCK_HOST_READERS

// START_BLOCK_PLUGIN_ENTRY
/**
 * Register the optional idle lifecycle. The caller keeps ownership of the
 * shared runtime lease; this registration only observes, schedules and asks the
 * host to compact when every gate passes. An unsupported idle hook degrades to a
 * no-op disposer instead of failing plugin setup.
 */
export async function registerIdle(
  ctx: Plugin.Context,
  runtime: NativeSnapshotRuntime,
  options: IdleOptions = {},
): Promise<() => Promise<void>> {
  if (ctx.app?.version !== VERIFIED_HOST_VERSION) return async () => {};
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? defaultSetTimer;
  const clearTimer = options.clearTimer ?? defaultClearTimer;
  const loadConfig = options.loadConfig ?? defaultLoadConfig;
  const report = options.report ?? (() => undefined);

  const state: IdleRuntimeState = {
    disposed: false,
    candidates: new Map(),
    admitted: new Set(),
    completed: new Set(),
  };
  const controller = new AbortController();
  const sent = new Map<string, number>();
  const suppressed = new Map<string, IdleCandidate>();
  const registrations: Array<{ dispose: () => Promise<void> | void }> = [];

  const emit = (outcome: IdleOutcome): void => {
    try {
      const result = report(outcome);
      if (typeof (result as { then?: unknown } | undefined)?.then === "function") {
        void (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      // A diagnostic sink must never fail host work.
    }
  };

  const cancelCandidate = (sessionID: string): void => {
    const candidate = state.candidates.get(sessionID);
    if (candidate === undefined) return;
    candidate.controller.abort();
    if (candidate.forecastTimer !== undefined) clearTimer(candidate.forecastTimer);
    if (candidate.timer !== undefined) clearTimer(candidate.timer);
    state.candidates.delete(sessionID);
  };

  const clearSuppression = (id: string) => {
    const veto = suppressed.get(id);
    if (veto?.vetoTimer !== undefined) clearTimer(veto.vetoTimer);
    suppressed.delete(id);
  };

  const clearPeriod = (sessionID: string): void => {
    clearSuppression(sessionID);
    sent.delete(sessionID);
    cancelCandidate(sessionID);
    state.admitted.delete(sessionID);
    state.completed.delete(sessionID);
  };

  const handleActivity = (sessionID: string, agent?: string): void => {
    if (state.disposed) return;
    if (isControlAgent(agent)) return;
    clearPeriod(sessionID);
  };

  const finishCandidate = (candidate: IdleCandidate): void => {
    if (state.candidates.get(candidate.sessionID) !== candidate) return;
    cancelCandidate(candidate.sessionID);
  };

  const skip = (
    candidate: IdleCandidate,
    reason: IdleReason,
    extra: { readonly estimatedSavingsUsd?: number | undefined } = {},
  ): void => {
    finishCandidate(candidate);
    emit({
      stage: "skipped",
      reason,
      sessionID: candidate.sessionID,
      ...extra,
    });
  };

  const eventLoop = consumeEvents(ctx, state, controller.signal, {
    onPeriodEnded: (sessionID, reason) => {
      const veto = suppressed.get(sessionID);
      if (veto && reason === "compaction_completed") holdVeto(veto, now() + veto.horizon);
      state.admitted.delete(sessionID);
      state.completed.add(sessionID);
      emit({
        stage: reason === "compaction_completed" ? "completed" : "failed",
        reason,
        sessionID,
      });
    },
    onCompactionStarted: cancelCandidate,
    onActivity: clearPeriod,
    onExecutionStarted: (sessionID) => {
      if (!state.admitted.has(sessionID)) clearSuppression(sessionID);
      cancelCandidate(sessionID);
      state.completed.delete(sessionID);
    },
  });

  let idleRegistration: { dispose: () => Promise<void> | void };
  try {
    idleRegistration = await ctx.session.hook("experimental.idle", async (event) => {
      try {
        await handleIdleEvent(event);
      } catch {
        // The idle hook must never fail the host's transition to idle.
      }
    });
  } catch {
    controller.abort();
    await eventLoop.catch(() => undefined);
    return async () => undefined;
  }
  registrations.push(idleRegistration);

  for (const hookName of ["prompt", "context", "generate"] as const) {
    try {
      const registration = await ctx.session.hook(hookName, async (event) => {
        if (state.disposed) return;
        const sessionID = isRecord(event) ? readString(event.sessionID) : undefined;
        if (sessionID === undefined) return;
        const agent =
          hookName === "context" && isRecord(event) ? readString(event.agent) : undefined;
        if (hookName === "generate" && "messages" in event) {
          const current = state.candidates.get(sessionID);
          const ping = suppressed.get(sessionID) ?? current;
          const tail = event.messages.at(-1);
          const last = tail?.content.at(-1);
          const model = readModel(event.model);
          const matches = (target: IdleCandidate) =>
            model &&
            (sameModel(model, target.model) ||
              (model.variant === "default" &&
                sameModel({ ...model, variant: undefined }, target.model)));
          if (
            ping?.decisionModel &&
            ping.warmPrompt === DEFAULT_WARM_PROMPT &&
            tail?.role === "user" &&
            tail.content.length === 1 &&
            last?.type === "text" &&
            last.text === DEFAULT_WARM_PROMPT &&
            matches(ping) &&
            now() >= ping.lastRequest + ping.warmInterval - 100 &&
            now() < ping.warmingUntil &&
            (await suppressPing(ping))
          ) {
            throw new Error("VVOC idle policy declined automatic warming");
          }
          if (
            current?.warmPrompt &&
            now() <= current.warmingUntil &&
            last?.type === "text" &&
            last.text === current.warmPrompt
          ) {
            if (!matches(current) || current.warmingSent !== undefined) {
              cancelCandidate(sessionID);
              return;
            }
            // 2.5.1 exposes cumulative usage.updated, not a ping receipt.
            // Snapshot counters before dispatch and only count a new cache
            // read while exactly this matching generation is outstanding.
            try {
              const { read, write } = (await ctx.session.get({ sessionID })).tokens.cache;
              if (
                !isFiniteNonNegative(read) ||
                !isFiniteNonNegative(write) ||
                !isCurrent(current) ||
                current.warmingSent !== undefined
              ) {
                cancelCandidate(sessionID);
                return;
              }
              current.warmingSent = { at: now(), read, write };
            } catch {
              cancelCandidate(sessionID);
            }
            return;
          }
        }
        handleActivity(sessionID, agent);
        if (hookName === "context" && agent && !isControlAgent(agent)) sent.set(sessionID, now());
      });
      registrations.push(registration);
    } catch {
      // Cancellation hooks are best-effort; dispatch rechecks current state.
    }
  }

  async function handleIdleEvent(event: unknown): Promise<void> {
    if (state.disposed) return;
    const sessionID = isRecord(event) ? readString(event.sessionID) : undefined;
    if (sessionID === undefined) return;
    const background = isRecord(event) && Array.isArray(event.background) ? event.background : [];
    if (background.length > 0) {
      cancelCandidate(sessionID);
      emit({ stage: "skipped", reason: "background_work", sessionID });
      return;
    }
    if (
      state.candidates.has(sessionID) ||
      state.admitted.has(sessionID) ||
      state.completed.has(sessionID)
    ) {
      emit({ stage: "skipped", reason: "duplicate_candidate", sessionID });
      return;
    }

    const start = sent.get(sessionID);
    if (start === undefined) return;
    const policy = await readLivePolicy();
    if (!policy.ok) return;

    const session = await readSession(ctx, sessionID, "location");
    if (!session?.root) return;
    if (session.model === undefined) {
      emit({ stage: "skipped", reason: "model_missing", sessionID });
      return;
    }

    const client = await acquireClient(runtime);
    if (client === undefined) {
      emit({ stage: "skipped", reason: "activity_unknown", sessionID });
      return;
    }
    const modelInfo = findModel(await readModels(client, ctx), session.model);
    if (modelInfo?.enabled !== true) {
      emit({ stage: "skipped", reason: "model_unknown", sessionID });
      return;
    }
    const ttlMs = cacheLifetime(
      session.model.providerID,
      session.model.modelID,
      nativeTtl(modelInfo),
      policy.policy.overrides,
    );
    if (ttlMs === undefined) {
      emit({ stage: "skipped", reason: "cache_ttl_unknown", sessionID });
      return;
    }
    if (ttlMs < IDLE_MIN_CACHE_TTL_MS) {
      emit({ stage: "skipped", reason: "cache_ttl_too_short", sessionID });
      return;
    }

    const config = await readHostConfig(client, ctx);
    if (!config.readable) {
      emit({ stage: "skipped", reason: "host_config_unavailable", sessionID });
      return;
    }
    if (state.disposed || state.candidates.has(sessionID) || sent.get(sessionID) !== start) return;
    const warming = readWarmingTiming(
      readModelWarming(modelInfo) ?? config.warming,
      nativeTtl(modelInfo),
    );
    if (warming.invalid) {
      emit({ stage: "skipped", reason: "warming_horizon_unknown", sessionID });
      return;
    }
    const interval = warming.intervalMs ?? 0;
    const horizon = warming.horizonMs ?? 0;
    const expectWarm = warming.enabled && interval > 0 && interval < horizon;
    if (expectWarm && interval >= ttlMs) return;
    const delay = start + (expectWarm ? horizon : idleDispatchDelayMs(ttlMs)) - now();
    if (delay <= 0 || delay > 2147483647) return;
    const candidate: IdleCandidate = {
      controller: new AbortController(),
      decisionModel: policy.policy.decisionModel ?? "auto",
      policyKey: JSON.stringify(policy.policy),
      warmInterval: interval,
      horizon,
      route: `${session.model.providerID}/${session.model.modelID}`,
      sessionID,
      timing: JSON.stringify([
        ttlMs,
        warming,
        isRecord(config.warming) ? config.warming.prompt : undefined,
      ]),
      model: session.model,
      scheduledAt: now(),
      lastRequest: start,
      warmingUntil: start + (expectWarm ? horizon : 0),
      warmPrompt: expectWarm
        ? ((isRecord(config.warming) ? readString(config.warming.prompt) : undefined) ??
          DEFAULT_WARM_PROMPT)
        : undefined,
      timer: undefined,
    };
    state.candidates.set(sessionID, candidate);
    sent.delete(sessionID);
    schedule(candidate, delay);
    if (!expectWarm) scheduleForecast(candidate, start + idleDispatchDelayMs(ttlMs));
    else if (
      candidate.warmPrompt === DEFAULT_WARM_PROMPT &&
      options.managed?.has(candidate.route)
    ) {
      scheduleForecast(candidate, start + interval, client, start + idleDispatchDelayMs(ttlMs));
    }
  }

  // The action timer is independent. A stalled forecast cannot postpone it.
  function scheduleForecast(
    candidate: IdleCandidate,
    due: number,
    warmingClient?: NativeClient,
    checkpointDue?: number,
  ) {
    const remaining = due - now();
    if (
      !candidate.decisionModel ||
      !ctx.model?.list ||
      !ctx.experimental?.generate?.decisions ||
      candidate.forecastTimer !== undefined ||
      remaining < 1000
    )
      return;
    const lead = Math.min(60_000, Math.floor(remaining / 2));
    candidate.forecastTimer = setTimer(async () => {
      if (!isCurrent(candidate) || now() >= due) return;
      try {
        let client = warmingClient;
        if (client) {
          if (!options.managed?.has(candidate.route)) return;
        } else {
          const preview = await inspectCompaction(candidate);
          if (
            !preview ||
            typeof preview === "string" ||
            !preview.inputs.resumeProbability ||
            !evaluateIdleCompaction({ ...preview.inputs, resumeProbability: 1 }).admitted
          )
            return;
          client = preview.client;
        }
        const model = await confirmDecision(candidate, client);
        const budget = Math.min(15_000, due - now() - 100);
        if (!model || budget <= 0 || !isCurrent(candidate)) return;
        const result = await assessDisposition(
          ctx,
          candidate.sessionID,
          model,
          async () => {
            if (!isCurrent(candidate) || now() >= due) return;
            const messages = await client.session.context({ sessionID: candidate.sessionID });
            const mask = await decisionMask(runtime, candidate.sessionID, candidate.sessionID);
            const text = conversationTail(messages, mask);
            if (text && (await confirmDecision(candidate, client)) === model && now() < due)
              return text;
          },
          candidate.controller.signal,
          budget,
        );
        if (!isCurrent(candidate) || now() >= due) return;
        if (result === "later" && checkpointDue !== undefined) {
          // A 5s cache needs its check at 4s, before the first ping at 4.5s.
          // Neither ping delivery nor its asynchronous veto owns this deadline.
          if (
            (await confirmDecision(candidate, client)) !== model ||
            !isCurrent(candidate) ||
            !options.managed?.has(candidate.route) ||
            now() >= due ||
            candidate.warmingSent
          )
            return;
          holdVeto(candidate, candidate.warmingUntil);
          clearTimer(candidate.timer);
          schedule(candidate, Math.max(1, checkpointDue - now()));
        }
        candidate.forecast = result;
      } catch {
        // Missing history or an unavailable host leaves the original policy intact.
      }
    }, remaining - lead);
  }

  function schedule(candidate: IdleCandidate, delay: number) {
    try {
      candidate.timer = setTimer(async () => {
        try {
          await dispatch(candidate);
        } catch {
          state.admitted.delete(candidate.sessionID);
          finishCandidate(candidate);
        }
      }, delay);
    } catch {
      finishCandidate(candidate);
    }
  }

  async function readLivePolicy(): Promise<IdlePolicyRead> {
    try {
      return readIdlePolicy(await loadConfig(ctx.location.directory));
    } catch {
      return { ok: false, reason: "config_unavailable" };
    }
  }

  async function confirmDecision(candidate: IdleCandidate, client: NativeClient) {
    const id = candidate.sessionID;
    const policy = await readLivePolicy();
    if (
      !policy.ok ||
      !candidate.decisionModel ||
      JSON.stringify(policy.policy) !== candidate.policyKey
    )
      return;
    const session = await readSession(ctx, id, "location");
    if (
      !session?.model ||
      !session.root ||
      session.idleAt === undefined ||
      session.idleAt < candidate.scheduledAt ||
      (!candidate.suppress &&
        session.idleAt - candidate.scheduledAt > IDLE_IDLE_CONFIRM_TOLERANCE_MS) ||
      !sameModel(session.model, candidate.model)
    )
      return;
    const family = await runtime.settings.configFor(id);
    if (
      family?.source !== "metadata" ||
      family.familyId !== id ||
      family.settings.plugins["context-management"] !== true ||
      !(await readActivity(client, id)).ok ||
      state.disposed ||
      (!isCurrent(candidate) && suppressed.get(id) !== candidate)
    )
      return;
    return candidate.decisionModel;
  }

  function holdVeto(candidate: IdleCandidate, until: number) {
    clearSuppression(candidate.sessionID);
    candidate.suppress = true;
    candidate.warmingUntil = until;
    suppressed.set(candidate.sessionID, candidate);
    candidate.vetoTimer = setTimer(() => {
      if (suppressed.get(candidate.sessionID) === candidate) suppressed.delete(candidate.sessionID);
    }, until - now());
  }

  async function suppressPing(candidate: IdleCandidate): Promise<boolean> {
    if (candidate.forecast !== "closed" && candidate.forecast !== "later") return false;
    try {
      const client = await acquireClient(runtime);
      if (!client) return false;

      if (
        !(await confirmDecision(candidate, client)) ||
        now() >= candidate.warmingUntil ||
        !options.managed?.has(candidate.route)
      )
        return false;
      if (candidate.forecast === "closed" && !candidate.suppress) {
        holdVeto(candidate, candidate.warmingUntil);
        skip(candidate, "thread_closed");
      }
      return true;
    } catch {
      return false;
    }
  }

  async function inspectCompaction(candidate: IdleCandidate) {
    if (!isCurrent(candidate)) return;

    const policy = await readLivePolicy();
    if (!policy.ok) {
      return policy.reason;
    }
    if (!isCurrent(candidate)) return;

    const session = await readSession(ctx, candidate.sessionID, "location");
    if (session === undefined) {
      return "session_unavailable";
    }
    if (!session.root) {
      return "not_family_root";
    }
    if (session.idleAt === undefined) {
      return "not_idle";
    }
    if (
      session.idleAt < candidate.scheduledAt ||
      session.idleAt - candidate.scheduledAt > IDLE_IDLE_CONFIRM_TOLERANCE_MS
    ) {
      return "not_idle";
    }
    if (session.model === undefined) {
      return "model_missing";
    }
    if (!sameModel(session.model, candidate.model)) {
      return "model_changed";
    }
    if (!isCurrent(candidate)) return;

    let view: Awaited<ReturnType<NativeSnapshotRuntime["settings"]["configFor"]>>;
    try {
      view = await runtime.settings.configFor(candidate.sessionID);
    } catch {
      return "family_unavailable";
    }
    if (view === undefined) {
      return "family_unavailable";
    }
    if (view.familyId !== candidate.sessionID) {
      return "not_family_root";
    }
    if (view.source !== "metadata") {
      return "family_not_recorded";
    }
    if (view.settings.plugins["context-management"] !== true) {
      return "recorded_family_disabled";
    }
    if (!isCurrent(candidate)) return;

    const client = await acquireClient(runtime);
    if (client === undefined) {
      return "activity_unknown";
    }

    const activity = await readActivity(client, candidate.sessionID);
    if (!activity.ok) {
      return activity.reason ?? "activity_unknown";
    }
    if (!isCurrent(candidate)) return;

    const modelInfo = findModel(await readModels(client, ctx), session.model);
    if (modelInfo?.enabled !== true) {
      return "model_unknown";
    }
    const compactionType = readModelCompactionType(modelInfo);
    const hostConfig = await readHostConfig(client, ctx);
    if (!hostConfig.readable) {
      return "host_config_unavailable";
    }
    if (
      compactionType === "native" ||
      documentConfiguresNativeCompaction(hostConfig.entries, session.model)
    ) {
      return "native_compaction_mode";
    }

    const ttlMs = cacheLifetime(
      session.model.providerID,
      session.model.modelID,
      nativeTtl(modelInfo),
      policy.policy.overrides,
    );
    if (ttlMs === undefined) {
      return "cache_ttl_unknown";
    }
    if (ttlMs < IDLE_MIN_CACHE_TTL_MS) {
      return "cache_ttl_too_short";
    }
    const expires = candidate.lastRequest + ttlMs;
    if (
      candidate.warmingSent !== undefined ||
      now() >= expires ||
      (!candidate.suppress && now() < candidate.warmingUntil)
    ) {
      return "cache_expired";
    }
    if (!isCurrent(candidate)) return;

    const usage = await readUsage(client, candidate.sessionID);
    // Pressure can display a measured zero or an estimate; neither can fund a summary.
    if (!usage?.window?.measured) {
      return "usage_unknown";
    }
    const { measured: contextTokens, model: measuredModel } = usage.window;
    if (!measuredModel || !sameModelIdentity(measuredModel, session.model)) {
      return "model_changed";
    }
    if (
      !isTextVariant(modelInfo, session.model.variant) ||
      !isTextVariant(modelInfo, measuredModel.variant)
    ) {
      return "native_compaction_mode";
    }
    if (usage.cacheRead === undefined || usage.cacheRead === 0) {
      return "cache_evidence_missing";
    }

    const modelWarming = readModelWarming(modelInfo);
    const warmingTiming = readWarmingTiming(
      modelWarming === undefined ? hostConfig.warming : modelWarming,
      nativeTtl(modelInfo),
    );
    if (
      candidate.timing !==
      JSON.stringify([
        ttlMs,
        warmingTiming,
        isRecord(hostConfig.warming) ? hostConfig.warming.prompt : undefined,
      ])
    ) {
      return "warming_horizon_unknown";
    }

    // A distinct compaction model cannot reuse this model's cached prefix.
    if (
      hostConfig.entries.some(
        (entry) =>
          isRecord(entry) &&
          isRecord(entry.info) &&
          isRecord(entry.info.agents) &&
          isRecord(entry.info.agents.compaction) &&
          entry.info.agents.compaction.model !== undefined,
      )
    ) {
      return "cost_unknown";
    }
    const cost = readCostRates(modelInfo.cost, contextTokens);
    if (cost === undefined) {
      return "cost_unknown";
    }
    const configuredRetainedTail = readDocumentRetainedTailTokens(hostConfig.entries);
    const retainedTailTokens = Math.min(
      contextTokens,
      configuredRetainedTail ?? DEFAULT_KEEP_TOKENS,
    );
    const inputs: IdleEconomicsInput = {
      contextTokens,
      measuredCacheTokens: usage.cacheRead,
      cacheTtlMs: ttlMs,
      resumeProbability: policy.policy.resumeProbability,
      inputUsdPerMillion: cost.inputUsdPerMillion,
      outputUsdPerMillion: cost.outputUsdPerMillion,
      cacheReadUsdPerMillion: cost.cacheReadUsdPerMillion,
      cacheWriteUsdPerMillion: cost.cacheWriteUsdPerMillion,
      summaryOutputTokens: estimateSummaryOutputTokens(contextTokens),
      retainedTailTokens,
      warming: {
        enabled: warmingTiming.enabled,
        ...(warmingTiming.horizonMs === undefined ? {} : { horizonMs: warmingTiming.horizonMs }),
      },
    };
    return {
      inputs,
      policy,
      session: { model: session.model, idleAt: session.idleAt },
      client,
      modelInfo,
      ttlMs,
      expires,
    };
  }

  async function dispatch(candidate: IdleCandidate): Promise<void> {
    const result = await inspectCompaction(candidate);
    if (!result || !isCurrent(candidate)) return;
    if (typeof result === "string") return skip(candidate, result);
    const { inputs, policy, session, client, modelInfo, ttlMs, expires } = result;
    if (
      candidate.suppress &&
      now() < candidate.warmingUntil &&
      (candidate.policyKey !== JSON.stringify(policy.policy) ||
        !options.managed?.has(candidate.route))
    ) {
      clearSuppression(candidate.sessionID);
      candidate.suppress = false;
      candidate.forecast = undefined;
      schedule(candidate, candidate.warmingUntil - now());
      return;
    }
    // A confirmed ping can leave most of another lifetime after warming ends.
    const due = candidate.lastRequest + idleDispatchDelayMs(ttlMs);
    if (due > now()) {
      schedule(candidate, due - now());
      scheduleForecast(candidate, due);
      return;
    }
    const disposition =
      candidate.policyKey === JSON.stringify(policy.policy) ? candidate.forecast : undefined;
    if (disposition === "closed") return skip(candidate, "thread_closed");
    const probability =
      disposition === "pending" && inputs.resumeProbability > 0
        ? Math.max(inputs.resumeProbability, 0.8)
        : inputs.resumeProbability;
    const economics = evaluateIdleCompaction({ ...inputs, resumeProbability: probability });
    if (!economics.admitted) {
      skip(candidate, economics.reason, {
        estimatedSavingsUsd: economics.estimatedSavingsUsd,
      });
      return;
    }

    // The paid admission is the last irreversible step: re-read the uncached
    // policy once more so an intervening disable cannot authorize the summary.
    const finalPolicy = await readLivePolicy();
    if (!finalPolicy.ok) {
      skip(candidate, finalPolicy.reason);
      return;
    }
    if (!isCurrent(candidate)) return;

    if (
      JSON.stringify(finalPolicy.policy) !== JSON.stringify(policy.policy) ||
      cacheLifetime(
        session.model.providerID,
        session.model.modelID,
        nativeTtl(modelInfo),
        finalPolicy.policy.overrides,
      ) !== ttlMs ||
      !(await readActivity(client, candidate.sessionID)).ok
    ) {
      skip(candidate, "activity_detected");
      return;
    }
    const finalSession = await readSession(ctx, candidate.sessionID, "location");
    if (
      finalSession === undefined ||
      !finalSession.root ||
      finalSession.idleAt !== session.idleAt ||
      finalSession.model === undefined ||
      !sameModel(finalSession.model, session.model)
    ) {
      skip(candidate, "activity_detected");
      return;
    }
    const confirmed = await runtime.settings.configFor(candidate.sessionID).catch(() => undefined);
    if (
      confirmed?.familyId !== candidate.sessionID ||
      confirmed.source !== "metadata" ||
      confirmed.settings.plugins["context-management"] !== true
    ) {
      skip(candidate, "recorded_family_disabled");
      return;
    }
    if (!isCurrent(candidate) || candidate.warmingSent !== undefined || now() >= expires) {
      finishCandidate(candidate);
      return;
    }

    state.admitted.add(candidate.sessionID);
    try {
      await ctx.session.compact({ sessionID: candidate.sessionID, delivery: "queue" });
    } catch {
      state.admitted.delete(candidate.sessionID);
      finishCandidate(candidate);
      emit({ stage: "failed", reason: "admission_failed", sessionID: candidate.sessionID });
      return;
    }
    finishCandidate(candidate);
    emit({
      stage: "admission",
      reason: "admitted",
      sessionID: candidate.sessionID,
      estimatedSavingsUsd: economics.estimatedSavingsUsd,
      contextTokens: inputs.contextTokens,
      cacheTtlMs: ttlMs,
    });
  }

  function isCurrent(candidate: IdleCandidate): boolean {
    return !state.disposed && state.candidates.get(candidate.sessionID) === candidate;
  }

  return async () => {
    if (state.disposed) return;
    state.disposed = true;
    controller.abort();
    await eventLoop.catch(() => undefined);
    for (const id of state.candidates.keys()) cancelCandidate(id);
    for (const id of suppressed.keys()) clearSuppression(id);
    sent.clear();
    state.admitted.clear();
    state.completed.clear();
    await disposeAll(registrations.map((r) => () => r.dispose())).catch(() => undefined);
  };
}
// END_BLOCK_PLUGIN_ENTRY

// START_BLOCK_HELPERS
interface HostConfigRead {
  readonly readable: boolean;
  readonly entries: readonly unknown[];
  readonly warming: unknown;
}

const EMPTY_HOST_CONFIG: HostConfigRead = {
  readable: false,
  entries: [],
  warming: undefined,
};

async function readHostConfig(client: NativeClient, ctx: Plugin.Context): Promise<HostConfigRead> {
  const directory = ctx.location.directory;
  try {
    const entries = await client.config.get(
      typeof directory === "string" ? { location: { directory } } : undefined,
    );
    if (!Array.isArray(entries)) return EMPTY_HOST_CONFIG;
    return { readable: true, entries, warming: readDocumentWarming(entries) };
  } catch {
    return EMPTY_HOST_CONFIG;
  }
}

interface ActivityRead {
  readonly ok: boolean;
  readonly reason?: IdleReason | undefined;
}

async function readActivity(client: NativeClient, sessionID: string): Promise<ActivityRead> {
  try {
    const active = await client.session.active();
    if (!isRecord(active)) return { ok: false, reason: "activity_unknown" };
    if (Object.hasOwn(active, sessionID)) {
      return { ok: false, reason: "session_active" };
    }
    // Not all children are jobs: a caller may use session.create({parentID}).
    // Resolve only active lineages, rejecting unknown or cyclic ancestry.
    const unrelated = new Set<string>();
    for (const id of Object.keys(active)) {
      let cursor: string | undefined = id;
      const lineage = new Set<string>();
      while (cursor && !unrelated.has(cursor)) {
        if (cursor === sessionID) return { ok: false, reason: "descendant_work" };
        if (lineage.has(cursor) || lineage.size >= 64)
          return { ok: false, reason: "activity_unknown" };
        lineage.add(cursor);
        const info = await client.session.get({ sessionID: cursor });
        if (info.id !== cursor) return { ok: false, reason: "activity_unknown" };
        cursor = info.parentID;
      }
      for (const seen of lineage) unrelated.add(seen);
    }
    const inbox = await client.session.inbox.list({ sessionID });
    if (!Array.isArray(inbox)) return { ok: false, reason: "activity_unknown" };
    if (inbox.length > 0) return { ok: false, reason: "pending_inbox" };
    const jobs = await client.experimental.job.list({
      sessionID,
      descendants: true,
      status: "running",
    });
    if (!Array.isArray(jobs)) return { ok: false, reason: "activity_unknown" };
    if (jobs.length > 0) return { ok: false, reason: "descendant_work" };
  } catch {
    return { ok: false, reason: "activity_unknown" };
  }
  return { ok: true };
}

interface EventDependencies {
  onPeriodEnded(sessionID: string, reason: "compaction_completed" | "compaction_failed"): void;
  onCompactionStarted(sessionID: string): void;
  onActivity(sessionID: string): void;
  onExecutionStarted(sessionID: string): void;
}

function consumeEvents(
  ctx: Plugin.Context,
  state: IdleRuntimeState,
  signal: AbortSignal,
  dependencies: EventDependencies,
): Promise<void> {
  return (async () => {
    try {
      for await (const rawEvent of ctx.event.subscribe({ signal })) {
        if (signal.aborted || state.disposed) return;
        observeEvent(rawEvent, state, dependencies);
      }
    } catch {
      // An unsupported or closed event stream degrades cancellation only.
    }
  })();
}

function observeEvent(
  event: unknown,
  state: IdleRuntimeState,
  dependencies: EventDependencies,
): void {
  if (!isRecord(event)) return;
  const type = readString(event.type);
  const data = isRecord(event.data) ? event.data : undefined;
  const sessionID = data === undefined ? undefined : readString(data.sessionID);
  if (type === undefined || sessionID === undefined) return;
  switch (type) {
    case "session.deleted":
    case "session.model.selected":
    case "session.metadata.updated":
      dependencies.onActivity(sessionID);
      return;
    case "session.usage.updated": {
      const candidate = state.candidates.get(sessionID);
      if (!data || !candidate?.warmingSent) return;
      const before = candidate.warmingSent;
      if (typeof event.created !== "number" || event.created < before.at) return;
      const cache =
        isRecord(data.tokens) && isRecord(data.tokens.cache) ? data.tokens.cache : undefined;
      const read = finitePositive(cache?.read);
      const write = finiteNonNegative(cache?.write);
      if (
        read === undefined ||
        write === undefined ||
        read <= before.read ||
        write < before.write ||
        read - before.read < write - before.write
      ) {
        dependencies.onActivity(sessionID);
        return;
      }
      candidate.lastRequest = before.at;
      candidate.warmingSent = undefined;
      return;
    }
    case "session.compaction.started":
      dependencies.onCompactionStarted(sessionID);
      return;
    case "session.compaction.ended":
      if (state.admitted.has(sessionID)) {
        dependencies.onPeriodEnded(sessionID, "compaction_completed");
      }
      return;
    case "session.compaction.failed":
      if (state.admitted.has(sessionID)) {
        dependencies.onPeriodEnded(sessionID, "compaction_failed");
      }
      return;
    case "session.execution.started":
      dependencies.onExecutionStarted(sessionID);
      return;
    case "session.inbox.enqueued": {
      const item = isRecord(data?.item) ? data.item : undefined;
      const itemType = readString(item?.type);
      if (itemType === "compaction" || itemType === "move") return;
      dependencies.onActivity(sessionID);
      return;
    }
    case "session.status": {
      const status = isRecord(data?.status) ? data.status : undefined;
      const statusType = readString(status?.type);
      if (statusType === "busy" || statusType === "retry") {
        dependencies.onExecutionStarted(sessionID);
      }
      return;
    }
    default:
      return;
  }
}
// END_BLOCK_HELPERS

// START_BLOCK_UTILITIES
function defaultSetTimer(callback: () => void | Promise<void>, delayMs: number): unknown {
  const handle = setTimeout(() => {
    void (async () => {
      try {
        await callback();
      } catch {
        // A scheduled candidate must never surface an unhandled rejection.
      }
    })();
  }, delayMs);
  if (typeof (handle as { unref?: unknown }).unref === "function") {
    (handle as { unref: () => void }).unref();
  }
  return handle;
}

function defaultClearTimer(handle: unknown): void {
  clearTimeout(handle as ReturnType<typeof setTimeout>);
}

function defaultLoadConfig(cwd: string): Promise<VvocConfig> {
  return loadEffectiveVvocConfig({ cwd }).then((snapshot) => snapshot.config);
}

function isFiniteNonNegative(value: unknown): value is number {
  return finiteNonNegative(value) !== undefined;
}

function isFinitePositive(value: unknown): value is number {
  return finitePositive(value) !== undefined;
}
// END_BLOCK_UTILITIES
