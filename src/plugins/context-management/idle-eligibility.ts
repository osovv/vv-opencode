import type { FamilySettingsView } from "../../runtime/session-settings.js";
import type { ModelSelection } from "../../runtime/types.js";
import { cacheLifetime, type CacheOverrides } from "./cache-policy.js";
import {
  finitePositive,
  isRecord,
  type readSession,
  readString,
  sameModel,
  sameModelIdentity,
  type ContextUsage,
} from "./host-context.js";
import {
  estimateSummaryOutputTokens,
  IDLE_MIN_CACHE_TTL_MS,
  idlePolicyKey,
  readCostRates,
  readRetainedTailTokens,
  type IdleEconomicsInput,
  type IdlePolicy,
  type IdlePolicyRead,
  type IdleReason,
} from "./idle-decision.js";

const IDLE_MAX_TIMER_DELAY_MS = 2_147_483_647;

/** Host default keep-alive duration used to validate the warming horizon. */
export const IDLE_WARMING_DEFAULT_DURATION_MS = 1_800_000;

const IDLE_WARMING_AUTO_TTL_RATIO = 0.9;
const IDLE_DISPATCH_MARGIN_RATIO = 0.1;
const IDLE_DISPATCH_MIN_MARGIN_MS = 1_000;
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

export interface WarmingTiming {
  readonly enabled: boolean;
  readonly intervalMs?: number | undefined;
  readonly horizonMs?: number | undefined;
  readonly invalid?: boolean | undefined;
}

/** Verified cache lifetime or the bounded reason it cannot gate paid work. */
export type IdleCacheLifetime =
  | { readonly ok: true; readonly ttlMs: number }
  | { readonly ok: false; readonly reason: IdleReason };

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

/** Choose a delay that keeps dispatch before the expected cache expiry. */
export function idleDispatchDelayMs(cacheTtlMs: number): number {
  if (!isFinitePositive(cacheTtlMs)) return 0;
  const margin = Math.min(
    Math.max(IDLE_DISPATCH_MIN_MARGIN_MS, Math.round(cacheTtlMs * IDLE_DISPATCH_MARGIN_RATIO)),
    Math.floor(cacheTtlMs / 2),
  );
  return Math.max(1, cacheTtlMs - margin);
}

export function readWarmingTiming(raw: unknown, nativeLifetime: unknown): WarmingTiming {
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

export function readModelCompactionType(modelInfo: Record<string, unknown>): string | undefined {
  const settings = readModelSettings(modelInfo);
  const compaction = isRecord(settings?.compaction) ? settings.compaction : undefined;
  return readString(compaction?.type);
}

export function isTextVariant(model: Record<string, unknown>, id?: string): boolean {
  if (!id) return true;
  if (!Array.isArray(model.variants)) return false;
  const variant = model.variants.find((v) => isRecord(v) && v.id === id);
  if (!isRecord(variant)) return false;
  const policy = readModelSettings(variant)?.compaction;
  return policy === undefined || (isRecord(policy) && policy.type === "summary");
}

export function documentConfiguresNativeCompaction(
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

export function readDocumentWarming(entries: readonly unknown[]): unknown {
  let warming: unknown;
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== "document") continue;
    const info = isRecord(entry.info) ? entry.info : undefined;
    if (info !== undefined && Object.hasOwn(info, "warming")) warming = info.warming;
  }
  return warming;
}

/**
 * Resolve the model's cache lifetime and reject one that is unknown or too
 * short to leave a safe pre-expiry dispatch window.
 */
export function readIdleCacheLifetime(
  modelInfo: Record<string, unknown>,
  model: ModelSelection,
  overrides?: CacheOverrides,
): IdleCacheLifetime {
  const ttlMs = cacheLifetime(model.providerID, model.modelID, nativeTtl(modelInfo), overrides);
  if (ttlMs === undefined) return { ok: false, reason: "cache_ttl_unknown" };
  if (ttlMs < IDLE_MIN_CACHE_TTL_MS) return { ok: false, reason: "cache_ttl_too_short" };
  return { ok: true, ttlMs };
}

/** Stable identity for the host timing a candidate was scheduled against. */
export function idleTimingKey(ttlMs: number, warming: WarmingTiming, prompt: unknown): string {
  return JSON.stringify([ttlMs, warming, prompt]);
}

type IdleSessionSnapshot = Awaited<ReturnType<typeof readSession>>;

function failed<Reason extends IdleReason>(reason: Reason) {
  return { ok: false as const, reason };
}

export function planIdleSchedule(input: {
  readonly modelInfo: Record<string, unknown>;
  readonly documentWarming: unknown;
  readonly ttlMs: number;
  readonly start: number;
  readonly now: number;
  readonly defaultWarmPrompt: string;
}) {
  const warming = readWarmingTiming(
    readModelWarming(input.modelInfo) ?? input.documentWarming,
    nativeTtl(input.modelInfo),
  );
  if (warming.invalid) return failed("warming_horizon_unknown");
  const intervalMs = warming.intervalMs ?? 0;
  const horizonMs = warming.horizonMs ?? 0;
  const expectWarm = warming.enabled && intervalMs > 0 && intervalMs < horizonMs;
  if (expectWarm && intervalMs >= input.ttlMs) return { ok: false as const, reason: undefined };
  const delayMs =
    input.start + (expectWarm ? horizonMs : idleDispatchDelayMs(input.ttlMs)) - input.now;
  if (delayMs <= 0 || delayMs > IDLE_MAX_TIMER_DELAY_MS) {
    return { ok: false as const, reason: undefined };
  }
  const documentWarming = isRecord(input.documentWarming) ? input.documentWarming : undefined;
  const prompt = documentWarming?.prompt;
  return {
    ok: true as const,
    intervalMs,
    horizonMs,
    expectWarm,
    delayMs,
    warmingUntil: input.start + (expectWarm ? horizonMs : 0),
    timingKey: idleTimingKey(input.ttlMs, warming, prompt),
    ...(expectWarm ? { warmPrompt: readString(prompt) ?? input.defaultWarmPrompt } : {}),
  };
}

export function checkIdleSession(
  session: IdleSessionSnapshot,
  expected: {
    readonly model: ModelSelection;
    readonly scheduledAt: number;
    readonly suppress?: boolean | undefined;
  },
  options: { readonly toleranceMs: number; readonly allowLateWhenSuppressed?: boolean },
) {
  if (session === undefined) return failed("session_unavailable");
  if (!session.root) return failed("not_family_root");
  if (session.idleAt === undefined) return failed("not_idle");
  const late =
    session.idleAt - expected.scheduledAt > options.toleranceMs &&
    !(options.allowLateWhenSuppressed && expected.suppress === true);
  if (session.idleAt < expected.scheduledAt || late) return failed("not_idle");
  if (session.model === undefined) return failed("model_missing");
  if (!sameModel(session.model, expected.model)) return failed("model_changed");
  return { ok: true as const, model: session.model, idleAt: session.idleAt };
}

export function checkRecordedFamily(view: FamilySettingsView | undefined, sessionID: string) {
  if (view === undefined) return failed("family_unavailable");
  if (view.familyId !== sessionID) return failed("not_family_root");
  if (view.source !== "metadata") return failed("family_not_recorded");
  if (view.settings.plugins["context-management"] !== true) {
    return failed("recorded_family_disabled");
  }
  return { ok: true as const };
}

export function checkIdleCacheWindow(
  candidate: {
    readonly lastRequest: number;
    readonly warmingUntil: number;
    readonly suppress?: boolean | undefined;
    readonly warmingSent?: unknown;
  },
  ttlMs: number,
  now: number,
) {
  const expires = candidate.lastRequest + ttlMs;
  if (
    candidate.warmingSent !== undefined ||
    now >= expires ||
    (!candidate.suppress && now < candidate.warmingUntil)
  ) {
    return failed("cache_expired");
  }
  return { ok: true as const, expires };
}

export function checkFinalAdmission(
  inspected: {
    readonly sessionID: string;
    readonly session: { readonly model: ModelSelection; readonly idleAt: number };
    readonly policyKey: string;
    readonly ttlMs: number;
  },
  final: {
    readonly policy: IdlePolicyRead;
    readonly modelInfo: Record<string, unknown> | undefined;
    readonly session: IdleSessionSnapshot;
    readonly family: FamilySettingsView | undefined;
  },
) {
  if (!final.policy.ok) return failed(final.policy.reason);
  const policy = final.policy.policy;
  // The host can update the model record while usage and activity are read.
  if (final.modelInfo?.enabled !== true) return failed("model_unknown");
  if (readModelCompactionType(final.modelInfo) === "native")
    return failed("native_compaction_mode");
  const lifetime = readIdleCacheLifetime(
    final.modelInfo,
    inspected.session.model,
    policy.overrides,
  );
  if (
    idlePolicyKey(policy) !== inspected.policyKey ||
    !lifetime.ok ||
    lifetime.ttlMs !== inspected.ttlMs
  ) {
    return failed("activity_detected");
  }
  if (
    final.session === undefined ||
    !final.session.root ||
    final.session.idleAt !== inspected.session.idleAt ||
    final.session.model === undefined ||
    !sameModel(final.session.model, inspected.session.model)
  ) {
    return failed("activity_detected");
  }
  if (!checkRecordedFamily(final.family, inspected.sessionID).ok) {
    return failed("recorded_family_disabled");
  }
  return { ok: true as const };
}

export function readIdleCompactionEligibility(input: {
  readonly candidateTiming: string;
  readonly modelInfo: Record<string, unknown>;
  readonly entries: readonly unknown[];
  readonly documentWarming: unknown;
  readonly sessionModel: ModelSelection;
  readonly policy: IdlePolicy;
  readonly ttlMs: number;
  readonly usage: ContextUsage | undefined;
}) {
  const contextTokens = input.usage?.window?.measured;
  // Pressure can display a measured zero or an estimate; neither can fund a summary.
  if (!contextTokens) return failed("usage_unknown");
  const measuredModel = input.usage?.window?.model;
  if (!measuredModel || !sameModelIdentity(measuredModel, input.sessionModel)) {
    return failed("model_changed");
  }
  if (
    !isTextVariant(input.modelInfo, input.sessionModel.variant) ||
    !isTextVariant(input.modelInfo, measuredModel.variant)
  ) {
    return failed("native_compaction_mode");
  }
  const measuredCacheTokens = input.usage?.cacheRead;
  if (measuredCacheTokens === undefined || measuredCacheTokens === 0) {
    return failed("cache_evidence_missing");
  }

  const modelWarming = readModelWarming(input.modelInfo);
  const warmingTiming = readWarmingTiming(
    modelWarming === undefined ? input.documentWarming : modelWarming,
    nativeTtl(input.modelInfo),
  );
  if (
    input.candidateTiming !==
    idleTimingKey(
      input.ttlMs,
      warmingTiming,
      isRecord(input.documentWarming) ? input.documentWarming.prompt : undefined,
    )
  ) {
    return failed("warming_horizon_unknown");
  }

  // A distinct compaction model cannot reuse this model's cached prefix.
  if (
    input.entries.some(
      (entry) =>
        isRecord(entry) &&
        isRecord(entry.info) &&
        isRecord(entry.info.agents) &&
        isRecord(entry.info.agents.compaction) &&
        entry.info.agents.compaction.model !== undefined,
    )
  ) {
    return failed("cost_unknown");
  }
  const cost = readCostRates(input.modelInfo.cost, contextTokens);
  if (cost === undefined) return failed("cost_unknown");
  const retainedTailTokens = readRetainedTailTokens(contextTokens, input.entries);
  const inputs: IdleEconomicsInput = {
    contextTokens,
    measuredCacheTokens,
    cacheTtlMs: input.ttlMs,
    resumeProbability: input.policy.resumeProbability,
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
  return { ok: true as const, inputs };
}

function readModelSettings(
  modelInfo: Record<string, unknown>,
): Record<string, unknown> | undefined {
  return isRecord(modelInfo.settings) ? modelInfo.settings : undefined;
}

function isFinitePositive(value: unknown): value is number {
  return finitePositive(value) !== undefined;
}
