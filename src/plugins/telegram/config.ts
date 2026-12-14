import { createHash } from "node:crypto";
import { resolveEnvPlaceholders } from "../../lib/env-substitution.js";
import type { VvocTelegramConfig } from "../../lib/vvoc-config.js";

/** Default minutes a session stays active after its last update before its topic closes. */
export const DEFAULT_TELEGRAM_ACTIVITY_WINDOW_MINUTES = 240;

/** Default number of session topics kept live beside General; older topics are deleted. */
export const DEFAULT_TELEGRAM_MAX_TOPICS = 20;

/** Default owner-tunable delivery settings: reasoning hidden, tool detail compact, markdown replies. */
export const DEFAULT_TELEGRAM_SETTINGS = {
  showReasoning: false,
  showToolCalls: true,
  formatMode: "markdown",
  codeFileMaxKb: 100,
  mergeWindowMs: 1_500,
} as const;

/** Fully defaulted delivery settings consumed by the delivery layer. */
export type TelegramRuntimeSettings = {
  readonly showReasoning: boolean;
  readonly showToolCalls: boolean;
  readonly formatMode: "markdown" | "raw";
  readonly codeFileMaxKb: number;
  readonly mergeWindowMs: number;
};

/** Why the gateway stays disabled; never carries token material. */
export type TelegramDisabledReason =
  | "section-absent"
  | "disabled"
  | "token-empty"
  | "token-unresolved";

/** Enabled gateway configuration, or a disabled result with a value-free reason. */
export type ResolvedTelegramConfig =
  | {
      readonly enabled: false;
      readonly reason: TelegramDisabledReason;
      /** Referenced ${VAR} names that resolved to nothing, in first-reference order; never values. */
      readonly missingVars: readonly string[];
    }
  | {
      readonly enabled: true;
      readonly botToken: string;
      readonly allowedUserIds: readonly number[];
      readonly activityWindowMinutes: number;
      readonly maxTopics: number;
      readonly apiRoot: string | undefined;
      readonly proxyUrl: string | undefined;
      readonly settings: TelegramRuntimeSettings;
    };

export function resolveTelegramConfig(
  section: VvocTelegramConfig | undefined,
  env: NodeJS.ProcessEnv,
): ResolvedTelegramConfig {
  if (section === undefined) {
    return { enabled: false, reason: "section-absent", missingVars: [] };
  }
  if (section.enabled === false) {
    return { enabled: false, reason: "disabled", missingVars: [] };
  }

  const resolution = resolveEnvPlaceholders(section.botToken, env);
  if (resolution.missing.length > 0) {
    return { enabled: false, reason: "token-unresolved", missingVars: resolution.missing };
  }
  const botToken = resolution.value.trim();
  if (botToken.length === 0) {
    return { enabled: false, reason: "token-empty", missingVars: [] };
  }

  const settings = section.settings ?? {};
  return {
    enabled: true,
    botToken,
    allowedUserIds: [...section.allowedUserIds],
    activityWindowMinutes:
      section.activityWindowMinutes ?? DEFAULT_TELEGRAM_ACTIVITY_WINDOW_MINUTES,
    maxTopics: section.maxTopics ?? DEFAULT_TELEGRAM_MAX_TOPICS,
    apiRoot: section.apiRoot,
    proxyUrl: section.proxyUrl,
    settings: {
      showReasoning: settings.showReasoning ?? DEFAULT_TELEGRAM_SETTINGS.showReasoning,
      showToolCalls: settings.showToolCalls ?? DEFAULT_TELEGRAM_SETTINGS.showToolCalls,
      formatMode: settings.formatMode ?? DEFAULT_TELEGRAM_SETTINGS.formatMode,
      codeFileMaxKb: settings.codeFileMaxKb ?? DEFAULT_TELEGRAM_SETTINGS.codeFileMaxKb,
      mergeWindowMs: settings.mergeWindowMs ?? DEFAULT_TELEGRAM_SETTINGS.mergeWindowMs,
    },
  };
}

export function telegramBotFingerprint(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 16);
}
