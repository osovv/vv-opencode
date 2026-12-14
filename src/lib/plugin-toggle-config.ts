export const PLUGIN_TOGGLE_NAMES = [
  "guardian",
  "edit-routing",
  "model-roles",
  "secrets-redaction",
  "context",
  "web-tools",
  "context-management",
  "analytics",
  "peak-hours",
  "telegram",
] as const;

export type VvocPluginEntryConfig = {
  enabled?: boolean;
  routing?: Record<string, unknown>;
} & Record<string, unknown>;

export type VvocPluginToggleConfig = Record<string, boolean | VvocPluginEntryConfig>;

export const EDIT_MODES = [
  "apply_patch",
  "edit",
  "str_replace_editor",
  "hashline_edit",
  "native",
  "dsh",
] as const;

// New profiles expose the same routing defaults as the runtime.
export const DEFAULT_HASHLINE_EDIT_ROUTING = {
  default: "hashline_edit",
  rules: {
    deepseek: "dsh",
    kimi: "edit",
    qwen: "edit",
    glm: "edit",
    gpt: "native",
    codex: "native",
  },
} as const;

// Revision-dated best-effort peak windows verified on 2026-08-21 from provider
// documentation; users own their copy after materialization and providers move
// these clocks. deepseek: x2 surcharge windows effective 2026-08-16
// (api-docs.deepseek.com). z-ai: GLM Coding Plan weekday clock, 14:00-18:00
// UTC+8 (docs.z.ai), matching the zai-coding-plan and zhipuai-coding-plan
// provider ids. qwen: Alibaba Token Plan off-peak 22:00-08:00 UTC+8, i.e. peak
// 00:00-14:00 UTC daily, matching the alibaba-token-plan and
// alibaba-token-plan-cn provider ids. Bare pay-per-token API providers (zai,
// zhipuai, alibaba, alibaba-cn) publish no peak surcharge and are never gated.
export const DEFAULT_PEAK_HOURS_SCHEDULES_REVISION = "2026-08-21";

export const DEFAULT_PEAK_HOURS_SCHEDULES = {
  deepseek: {
    windows: [
      { start: "01:00", end: "04:00", tz: "UTC" },
      { start: "06:00", end: "10:00", tz: "UTC" },
    ],
  },
  "z-ai": {
    windows: [{ start: "06:00", end: "10:00", tz: "UTC", days: [1, 2, 3, 4, 5] }],
  },
  qwen: {
    windows: [{ start: "00:00", end: "14:00", tz: "UTC" }],
  },
} as const;

export const DEFAULT_PEAK_HOURS_ENTRY = {
  enabled: true,
  mode: "soft",
  graceActiveSessions: true,
  schedules: DEFAULT_PEAK_HOURS_SCHEDULES,
} as const;

export function createDefaultPluginToggleConfig(): VvocPluginToggleConfig {
  const config: VvocPluginToggleConfig = {};
  for (const name of PLUGIN_TOGGLE_NAMES) {
    config[name] = true;
  }
  return config;
}

export function isPluginEnabled(
  config: { plugins?: VvocPluginToggleConfig },
  pluginName: string,
): boolean {
  const pluginValue = config.plugins?.[pluginName];
  return typeof pluginValue === "boolean" ? pluginValue : pluginValue?.enabled !== false;
}

export const isVvocPluginEnabled = isPluginEnabled;
