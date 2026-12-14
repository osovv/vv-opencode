export type CacheOverrides = Readonly<Record<string, string | false>>;

// Local timing only. A configured proxy keeps its provider's identity. Never
// infer a provider from a package, URL, display name or model substring.
const defaults: CacheOverrides = {
  anthropic: "5m",
  deepseek: false,
  "zai-coding-plan": false,
  xiaomi: false,
};

export function cacheOverrides(entry: unknown): CacheOverrides {
  if (!entry || typeof entry !== "object" || !("cacheTtl" in entry)) return {};
  const map = entry.cacheTtl;
  return map && typeof map === "object" && !Array.isArray(map) ? (map as CacheOverrides) : {};
}

export function cacheLifetime(
  provider: string,
  model: string,
  nativeTtl: unknown,
  overrides: CacheOverrides = {},
): number | undefined {
  const key = `${provider}/${model}`;
  const override = Object.hasOwn(overrides, key)
    ? overrides[key]
    : Object.hasOwn(overrides, provider)
      ? overrides[provider]
      : undefined;
  if (override === false) return;
  const fallback =
    provider === "openai" &&
    /^gpt-6\.[123]-(?:astra|sol|terra)(?:-healthcare)?(?:-fast|-ultrafast|-pro)?$/.test(model)
      ? "30m"
      : Object.hasOwn(defaults, provider)
        ? defaults[provider]
        : undefined;
  const value = nativeTtl === undefined ? (override ?? fallback) : nativeTtl;
  if (typeof value !== "string") return;
  const match = /^([1-9]\d*)(ms|s|m|h|d)$/.exec(value);
  if (!match) return;
  const unit = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }[match[2]!];
  if (unit === undefined) return;
  const ms = Number(match[1]) * unit;
  return Number.isSafeInteger(ms) && ms > 0 && ms <= 86_400_000 ? ms : undefined;
}

export function warmingSchedule(ttl: number | undefined) {
  if (!ttl || ttl < 5000) return;
  const interval = Math.floor(ttl * 0.9);
  // Never exceed the normal 30-minute warming window or seven pings.
  const duration = Math.min(1_800_000, Math.floor(interval * (ttl < 60_000 ? 1.5 : 7.5)));
  if (interval >= duration) return;
  return { interval: `${interval} millis`, duration: `${duration} millis` };
}
