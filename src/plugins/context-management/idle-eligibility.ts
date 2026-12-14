import type { ModelSelection } from "../../runtime/types.js";
import { cacheLifetime, type CacheOverrides } from "./cache-policy.js";
import { finitePositive, isRecord, readString } from "./host-context.js";
import { IDLE_MIN_CACHE_TTL_MS, type IdleReason } from "./idle-decision.js";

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

export function nativeTtl(modelInfo: Record<string, unknown>): unknown {
  const settings = readModelSettings(modelInfo);
  const cache = isRecord(settings?.cache) ? settings.cache : undefined;
  return cache?.ttl;
}

export function readModelWarming(modelInfo: Record<string, unknown>): unknown {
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

function readModelSettings(
  modelInfo: Record<string, unknown>,
): Record<string, unknown> | undefined {
  return isRecord(modelInfo.settings) ? modelInfo.settings : undefined;
}

function isFinitePositive(value: unknown): value is number {
  return finitePositive(value) !== undefined;
}
