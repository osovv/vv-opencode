// Shared by plugin resolvers and the editor-facing vvoc.json schema.
export const DEFAULT_DECISION_MODEL = "auto";
export const DEFAULT_DECISION_ANALYTICS = true;
export const DEFAULT_COMPACT_SKILL_DISCOVERY = false;
export const DEFAULT_GUARDIAN_BACKEND = "fast";
export const DEFAULT_LOW_RISK_THRESHOLD = 0.95;
export const IDLE_DEFAULT_RESUME_PROBABILITY = 0.5;
export const DEFAULT_SEARCH_PROVIDER = "exa";
export const DEFAULT_FETCH_PROVIDER = "native";

export const DEFAULT_TELEGRAM_ACTIVITY_WINDOW_MINUTES = 240;
export const DEFAULT_TELEGRAM_MAX_TOPICS = 20;
export const DEFAULT_TELEGRAM_SETTINGS = {
  showReasoning: false,
  showToolCalls: true,
  formatMode: "markdown",
  codeFileMaxKb: 100,
  mergeWindowMs: 1_500,
} as const;
