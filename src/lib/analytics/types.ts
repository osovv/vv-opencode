/** Token counters for one completed model step. All values are non-negative integers. */
export type UsageTokens = {
  /** Fresh (uncached) input tokens reported by the provider. */
  input: number;
  /** Output tokens as reported by the provider. */
  output: number;
  /** Reasoning tokens reported separately by the provider. */
  reasoning: number;
  /** Tokens served from the provider prompt cache. */
  cacheRead: number;
  /** Tokens written into the provider prompt cache this step. */
  cacheWrite: number;
};

/** One assistant or compaction message with reported usage. */
export type UsageRecord = {
  kind: "usage";
  /** ISO timestamp of native message creation (UTC). */
  ts: string;
  projectID: string;
  projectDirectory: string;
  sessionID: string;
  messageID: string;
  providerID: string;
  modelID: string;
  agent: string;
  tokens: UsageTokens;
  /** Cost recorded by OpenCode for the step; NaN when unrecorded. */
  cost: number;
  /** Nearest user admission marker in this turn, not an execution-time fact. */
  vvocVersion: string;
  /** Version stored on the session; may be inherited or set by import. */
  opencodeVersion: string;
};

/** Current title, read only for explicit session grouping. */
export type SessionRecord = {
  kind: "session";
  ts: string;
  sessionID: string;
  projectID: string;
  title: string;
};

export type AnalyticsRecord = UsageRecord | SessionRecord;

/** Grouping keys supported by `vvoc analytics cache-hit-rate --group-by`. */
export type AnalyticsGroupKey =
  | "session"
  | "day"
  | "week"
  | "month"
  | "model"
  | "provider"
  | "project"
  | "vvoc"
  | "opencode";

/** Aggregated metrics for one group. hitRate is null when no eligible steps exist. */
export type GroupedMetrics = {
  key: string;
  steps: number;
  eligibleSteps: number;
  /** eligibleSteps / steps; 0 when steps === 0. */
  coverage: number;
  /** Reads / (reads + writes + fresh input) across all steps; null without cache evidence. */
  hitRate: number | null;
  cacheRead: number;
  cacheWrite: number;
  input: number;
  output: number;
  reasoning: number;
};

/** Latest cumulative session usage, not a step delta. */
export type IndicatorTokens = Pick<UsageTokens, "cacheRead" | "cacheWrite" | "input">;
