import { visit } from "jsonc-parser";
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { noDefault, type SchemaFor, type Setting } from "./config-schema.js";
import {
  BUILTIN_ROLE_NAMES,
  parseModelSelection,
  REFLECTOR_ROLE_NAME,
  ROLE_ID_PATTERN,
  type BuiltInRoleName,
} from "./model-roles.js";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./package.js";
import { ALL_WEEKDAYS, DEFAULT_PEAK_TIMEZONE } from "./peak-hours.js";
import {
  DEFAULT_COMPACT_SKILL_DISCOVERY,
  DEFAULT_DECISION_ANALYTICS,
  DEFAULT_DECISION_MODEL,
  DEFAULT_FETCH_PROVIDER,
  DEFAULT_GUARDIAN_BACKEND,
  DEFAULT_LOW_RISK_THRESHOLD,
  DEFAULT_SEARCH_PROVIDER,
  DEFAULT_TELEGRAM_ACTIVITY_WINDOW_MINUTES,
  DEFAULT_TELEGRAM_MAX_TOPICS,
  DEFAULT_TELEGRAM_SETTINGS,
  IDLE_DEFAULT_RESUME_PROBABILITY,
} from "./plugin-defaults.js";
import { BUILTIN_VVOC_PRESET_REGISTRY, isBuiltinVvocPresetName } from "./vvoc-preset-registry.js";
import {
  createDefaultPluginToggleConfig,
  DEFAULT_HASHLINE_EDIT_ROUTING,
  DEFAULT_PEAK_HOURS_ENTRY,
  EDIT_MODES,
  type VvocPluginToggleConfig,
} from "./plugin-toggle-config.js";

const DEFAULT_GUARDIAN_TIMEOUT_MS = 90_000;
const DEFAULT_GUARDIAN_APPROVAL_RISK_THRESHOLD = 80;
const DEFAULT_SECRETS_REDACTION_TTL_MS = 3_600_000;
const DEFAULT_SECRETS_REDACTION_MAX_MAPPINGS = 10_000;
export const VVOC_CONFIG_VERSION = 4;
export const VVOC_CONFIG_SCHEMA_URL = `https://cdn.jsdelivr.net/npm/${PACKAGE_NAME}@${PACKAGE_VERSION}/schemas/vvoc/v4.json`;

const JSON_SCHEMA_DRAFT_2020_12 = "https://json-schema.org/draft/2020-12/schema";
/**
 * Credentials-first default builtin pattern list: known credential formats and
 * the context-scoped bearer/JWT patterns. Privacy masking (email, uuid, ipv4,
 * mac, hex_token) and the broad generic-token heuristics (bearer_token,
 * bearer_dot) are NOT defaults anymore — they stay valid opt-in builtins with
 * unchanged semantics for configs that list them explicitly.
 */
const BUILTIN_SECRETS_REDACTION_PATTERNS = [
  "openai_key",
  "anthropic_key",
  "github_token",
  "aws_access_key",
  "stripe_key",
  "syn_key",
  "bearer_auth",
  "jwt",
] as const;
type JsonObject = Record<string, unknown>;
type VvocConfigVersion = typeof VVOC_CONFIG_VERSION;

export type VvocRoleAssignments = Partial<Record<string, string>>;
/** A partial preset omits roles; each present key has a concrete selection. */
export type VvocPresetAgents = Record<string, string>;

export type VvocPreset = {
  description?: string;
  agents: VvocPresetAgents;
};

export type VvocPresets = Record<string, VvocPreset>;

export type GuardianConfig = {
  model?: string;
  timeoutMs: number;
  approvalRiskThreshold: number;
  reviewToastDurationMs: number;
  decisionBackend?: GuardianDecisionBackend;
  lowRiskThreshold?: number;
};

export type GuardianConfigOverrides = Partial<GuardianConfig>;

export type GuardianDecisionBackend = "fast" | "native";

export type SecretsRedactionKeywordRule = {
  value: string;
  category?: string;
  /** Exact-value matching is case-sensitive when true; default is case-insensitive. */
  caseSensitive?: boolean;
};

export type SecretsRedactionRegexRule = {
  pattern: string;
  category: string;
};

export type SecretsRedactionConfig = {
  secret: string;
  ttlMs: number;
  maxMappings: number;
  patterns: {
    keywords: SecretsRedactionKeywordRule[];
    regex: SecretsRedactionRegexRule[];
    builtin: string[];
    exclude: string[];
  };
  debug: boolean;
};

export type VvocWebRegion = "international" | "china";

export type VvocWebSearchConfig =
  | {
      provider?: "exa" | "brave" | "deepseek";
      region?: never;
      apiKey?: string;
    }
  | {
      provider: "zai";
      region: VvocWebRegion;
      apiKey?: string;
    };

export type VvocWebFetchConfig =
  | {
      provider?: "native" | "spider" | "deepseek";
      region?: never;
      apiKey?: string;
    }
  | {
      provider: "zai";
      region: VvocWebRegion;
      apiKey?: string;
    };

export type VvocWebConfig = {
  search?: VvocWebSearchConfig;
  fetch?: VvocWebFetchConfig;
};

/** Owner-tunable Telegram delivery defaults; persisted runtime settings seed from these. */
export type VvocTelegramSettings = {
  showReasoning?: boolean;
  showToolCalls?: boolean;
  formatMode?: "markdown" | "raw";
  codeFileMaxKb?: number;
  mergeWindowMs?: number;
};

/** Optional top-level telegram bridge section of canonical vvoc.json. */
export type VvocTelegramConfig = {
  enabled?: boolean;
  botToken: string;
  allowedUserIds: number[];
  activityWindowMinutes?: number;
  maxTopics?: number;
  apiRoot?: string;
  proxyUrl?: string;
  settings?: VvocTelegramSettings;
};

export type VvocConfig = {
  decisionModel?: string | false;
  decisionAnalytics?: boolean;
  $schema: string;
  version: number;
  roles: Record<string, string>;
  guardian: GuardianConfig;
  secretsRedaction: SecretsRedactionConfig;
  presets: VvocPresets;
  plugins: VvocPluginToggleConfig;
  web?: VvocWebConfig;
  telegram?: VvocTelegramConfig;
};

export type ParsedVvocConfig = {
  sourceSchema: string;
  sourceVersion: VvocConfigVersion;
  config: VvocConfig;
};

const GUARDIAN_CONFIG_SCHEMA = {
  type: "object",
  $comment: noDefault.section,
  description: "Review permission requests. If Guardian cannot confirm low risk, you decide.",
  additionalProperties: false,
  required: ["timeoutMs", "approvalRiskThreshold", "reviewToastDurationMs"],
  properties: {
    model: {
      type: "string",
      $comment: noDefault.inherited,
      minLength: 1,
      description:
        "Legacy field. The fast backend uses the fast role unless OPENCODE_GUARDIAN_MODEL overrides it.",
    },
    timeoutMs: {
      type: "integer",
      minimum: 1,
      default: DEFAULT_GUARDIAN_TIMEOUT_MS,
      description: "Milliseconds to wait for a review before leaving the request to you.",
    },
    approvalRiskThreshold: {
      type: "integer",
      minimum: 0,
      maximum: 100,
      default: DEFAULT_GUARDIAN_APPROVAL_RISK_THRESHOLD,
      description: "Only approve low-risk actions with a risk score strictly below this value.",
    },
    reviewToastDurationMs: {
      type: "integer",
      minimum: 1,
      default: DEFAULT_GUARDIAN_TIMEOUT_MS,
      description: "How long to show the review notification, in milliseconds.",
    },
    decisionBackend: {
      type: "string",
      enum: ["fast", "native"],
      default: DEFAULT_GUARDIAN_BACKEND,
      description:
        "Use the fast role or send action and history excerpts to the native decision model. Both may incur charges.",
    },
    lowRiskThreshold: {
      type: "number",
      minimum: 0,
      maximum: 1,
      default: DEFAULT_LOW_RISK_THRESHOLD,
      description:
        "Minimum low-risk score required by the native backend, in addition to the approval threshold.",
    },
  },
} satisfies Setting<GuardianConfig>;

const TELEGRAM_SETTINGS_SCHEMA = {
  type: "object",
  $comment: noDefault.section,
  description: "Initial delivery preferences. Saved bot settings take precedence.",
  additionalProperties: false,
  properties: {
    showReasoning: {
      type: "boolean",
      default: DEFAULT_TELEGRAM_SETTINGS.showReasoning,
      description: "Show available reasoning in Telegram.",
    },
    showToolCalls: {
      type: "boolean",
      default: DEFAULT_TELEGRAM_SETTINGS.showToolCalls,
      description: "Show tool calls in the session topic.",
    },
    formatMode: {
      type: "string",
      enum: ["markdown", "raw"],
      default: DEFAULT_TELEGRAM_SETTINGS.formatMode,
      description: "Render Markdown or send the original text.",
    },
    codeFileMaxKb: {
      type: "integer",
      minimum: 1,
      default: DEFAULT_TELEGRAM_SETTINGS.codeFileMaxKb,
      description:
        "Send fenced code as a file when its length exceeds this value times 1,024 characters.",
    },
    mergeWindowMs: {
      type: "integer",
      minimum: 0,
      default: DEFAULT_TELEGRAM_SETTINGS.mergeWindowMs,
      description: "Combine consecutive messages into one prompt within this many milliseconds.",
    },
  },
} satisfies Setting<VvocTelegramSettings>;

/**
 * Optional top-level telegram bridge section. Present means configured: botToken
 * and the single-owner allowlist are required, the activity window defaults are
 * applied at resolution time, and apiRoot plus proxyUrl are mutually exclusive
 * connectivity modes (configuring both is a validation error).
 */
const TELEGRAM_CONFIG_SCHEMA = {
  type: "object",
  $comment: noDefault.optional,
  description:
    "Forward session activity to a private bot chat and accept prompts and approvals there. Omit this section to leave the bridge off.",
  additionalProperties: false,
  required: ["botToken", "allowedUserIds"],
  properties: {
    enabled: {
      type: "boolean",
      default: true,
      description: "Start the configured bot when the Telegram plugin is enabled.",
    },
    botToken: {
      type: "string",
      $comment: noDefault.credential,
      minLength: 1,
      description:
        "Telegram bot token. Either a literal value or ${VAR} placeholders resolved from the OpenCode process environment at startup; never committed to project config.",
    },
    allowedUserIds: {
      type: "array",
      $comment: noDefault.required,
      minItems: 1,
      items: { type: "integer" },
      description: "Numeric Telegram user ids allowed to interact with the bot.",
    },
    activityWindowMinutes: {
      type: "integer",
      minimum: 1,
      default: DEFAULT_TELEGRAM_ACTIVITY_WINDOW_MINUTES,
      description: "Minutes a session stays active after its last update.",
    },
    maxTopics: {
      type: "integer",
      minimum: 1,
      maximum: 100,
      default: DEFAULT_TELEGRAM_MAX_TOPICS,
      description:
        "Maximum topics besides General. Exceeding this limit deletes older topics and their Telegram history.",
    },
    apiRoot: {
      type: "string",
      $comment: noDefault.optional,
      minLength: 1,
      description:
        "Override https://api.telegram.org. Use only a trusted server: it receives the bot token. Cannot be combined with proxyUrl.",
    },
    proxyUrl: {
      type: "string",
      $comment: noDefault.optional,
      minLength: 1,
      description:
        "Outbound proxy URL for Telegram Bot API traffic. Cannot be combined with apiRoot.",
    },
    settings: TELEGRAM_SETTINGS_SCHEMA,
  },
  allOf: [
    {
      if: { required: ["apiRoot", "proxyUrl"] },
      // oxlint-disable-next-line unicorn/no-thenable -- JSON Schema conditional keyword.
      then: false,
    },
  ],
} satisfies Setting<VvocTelegramConfig>;

const redactionDefaults = createDefaultSecretsRedactionConfig();
const SECRETS_REDACTION_CONFIG_SCHEMA = {
  type: "object",
  $comment: noDefault.section,
  description:
    "Mask recognized credentials in model requests. Unmatched values and secrets inside media can still be sent.",
  additionalProperties: false,
  required: ["secret", "ttlMs", "maxMappings", "patterns", "debug"],
  properties: {
    secret: {
      type: "string",
      minLength: 1,
      default: redactionDefaults.secret,
      description:
        "Key for generating placeholders. Use an environment variable, not a committed secret. An empty expansion uses a random key.",
    },
    ttlMs: {
      type: "integer",
      minimum: 0,
      default: redactionDefaults.ttlMs,
      description:
        "Age in milliseconds after which cleanup can remove a mapping. Zero disables periodic cleanup.",
    },
    maxMappings: {
      type: "integer",
      minimum: 1,
      default: redactionDefaults.maxMappings,
      description: "Maximum number of placeholders kept in memory per session family.",
    },
    debug: {
      type: "boolean",
      default: redactionDefaults.debug,
      description: "Reserved diagnostic flag. Leave disabled.",
    },
    patterns: {
      type: "object",
      $comment: noDefault.section,
      description: "Combine built-in detectors, literal matches and regular expressions.",
      additionalProperties: false,
      required: ["keywords", "regex", "builtin", "exclude"],
      properties: {
        keywords: {
          type: "array",
          description: "Literal substrings to mask.",
          default: redactionDefaults.patterns.keywords,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["value"],
            properties: {
              value: {
                type: "string",
                $comment: noDefault.required,
                minLength: 1,
                description: "Text to match literally, even inside longer strings.",
              },
              category: {
                type: "string",
                minLength: 1,
                default: "KEYWORD",
                description: "Label for the placeholder.",
              },
              caseSensitive: {
                type: "boolean",
                default: false,
                description: "Require an exact match for upper and lower case.",
              },
            },
          },
        },
        regex: {
          type: "array",
          description: "Additional patterns for credentials specific to your organization.",
          default: redactionDefaults.patterns.regex,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["pattern", "category"],
            properties: {
              pattern: {
                type: "string",
                $comment: noDefault.required,
                minLength: 1,
                description:
                  "Regular expression source without delimiters. Matching is global and case-insensitive.",
              },
              category: {
                type: "string",
                $comment: noDefault.required,
                minLength: 1,
                description: "Label for the placeholder.",
              },
            },
          },
        },
        builtin: {
          type: "array",
          description:
            "Detector names. This list replaces the defaults. Broad detectors can also mask ordinary identifiers.",
          default: redactionDefaults.patterns.builtin,
          items: { type: "string", minLength: 1 },
        },
        exclude: {
          type: "array",
          description: "Matched values to leave visible to the model. Comparison ignores case.",
          default: redactionDefaults.patterns.exclude,
          items: { type: "string", minLength: 1 },
        },
      },
    },
  },
} satisfies Setting<SecretsRedactionConfig>;

const ROLE_MODEL_SCHEMA = {
  type: "string",
  minLength: 1,
  description: "Model for this role, as provider/model or provider/model#variant.",
} as const;

const ROLE_ASSIGNMENTS_SCHEMA = {
  type: "object",
  $comment: noDefault.required,
  description:
    "Role assignments to change when applying this preset. Other roles keep their current models.",
  propertyNames: { minLength: 1, pattern: ROLE_ID_PATTERN.source },
  minProperties: 1,
  additionalProperties: ROLE_MODEL_SCHEMA,
} satisfies Setting<VvocPresetAgents>;

const VVOC_PRESET_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["agents"],
  properties: {
    description: {
      type: "string",
      $comment: noDefault.optional,
      minLength: 1,
      description: "Summary shown by vvoc preset list.",
    },
    agents: ROLE_ASSIGNMENTS_SCHEMA,
  },
} satisfies SchemaFor<VvocPreset>;

const WEB_SEARCH_PROVIDERS = ["exa", "brave", "zai", "deepseek"] as const;
const WEB_FETCH_PROVIDERS = ["native", "spider", "zai", "deepseek"] as const;
const WEB_REGIONS = ["international", "china"] as const;

const ZAI_REGION_REQUIREMENT = Object.fromEntries([
  [
    "if",
    {
      properties: { provider: { const: "zai" } },
      required: ["provider"],
    },
  ],
  // oxlint-disable-next-line unicorn/no-thenable -- JSON Schema conditional keyword.
  ["then", { required: ["region"] }],
]);

const WEB_API_KEY_SCHEMA = {
  type: "string",
  $comment: noDefault.credential,
  minLength: 1,
  description:
    "Use a ${VAR} placeholder rather than committing a key. The provider's environment variable takes precedence.",
} satisfies Setting<string>;

const WEB_REGION_SCHEMA = {
  type: "string",
  $comment: noDefault.required,
  enum: [...WEB_REGIONS],
  description: "Required for zai. Choose the region where your API key is valid.",
} satisfies Setting<VvocWebRegion>;

const WEB_CONFIG_SCHEMA = {
  type: "object",
  $comment: noDefault.section,
  description:
    "Search and retrieval services independent of the chat model. External services may charge for requests.",
  additionalProperties: false,
  properties: {
    search: {
      type: "object",
      $comment: noDefault.section,
      description: "Settings for web_search.",
      additionalProperties: false,
      properties: {
        provider: {
          type: "string",
          enum: [...WEB_SEARCH_PROVIDERS],
          default: DEFAULT_SEARCH_PROVIDER,
          description: "Service that receives search queries.",
        },
        region: WEB_REGION_SCHEMA,
        apiKey: WEB_API_KEY_SCHEMA,
      },
      allOf: [ZAI_REGION_REQUIREMENT],
    },
    fetch: {
      type: "object",
      $comment: noDefault.section,
      description: "Settings for web_fetch.",
      additionalProperties: false,
      properties: {
        provider: {
          type: "string",
          enum: [...WEB_FETCH_PROVIDERS],
          default: DEFAULT_FETCH_PROVIDER,
          description: "Fetch URLs directly with native or use an external reader.",
        },
        region: WEB_REGION_SCHEMA,
        apiKey: WEB_API_KEY_SCHEMA,
      },
      allOf: [ZAI_REGION_REQUIREMENT],
    },
  },
} satisfies Setting<VvocWebConfig>;

const pluginEnabled = {
  type: "boolean",
  default: true,
  description: "Enable this plugin.",
} as const;

function toggle(description: string) {
  return {
    description,
    default: true,
    anyOf: [
      { type: "boolean" },
      { type: "object", properties: { enabled: pluginEnabled }, additionalProperties: false },
    ],
  } as const;
}

export const VVOC_CONFIG_SCHEMA = {
  $schema: JSON_SCHEMA_DRAFT_2020_12,
  $id: VVOC_CONFIG_SCHEMA_URL,
  title: "VVOC configuration",
  description: "Model assignments, presets and plugin settings for OpenCode.",
  type: "object",
  additionalProperties: false,
  required: ["$schema", "version", "roles", "guardian", "secretsRedaction", "presets", "plugins"],
  properties: {
    $schema: {
      type: "string",
      $comment: noDefault.computed,
      minLength: 1,
      description: "Hosted JSON Schema URL for vvoc.json.",
    },
    version: {
      type: "integer",
      $comment: noDefault.required,
      const: VVOC_CONFIG_VERSION,
      description: "Configuration format version, independent of the VVOC package version.",
    },
    decisionAnalytics: {
      type: "boolean",
      default: DEFAULT_DECISION_ANALYTICS,
      description:
        "Allow vvoc analytics decisions to classify past exchanges on request. Masked excerpts may go to another provider and incur charges. Local reports remain available when disabled.",
    },
    decisionModel: {
      default: DEFAULT_DECISION_MODEL,
      description:
        "Native decisions for idle sessions, retrospective reports and native Guardian. Auto prefers the session provider but may send excerpts elsewhere at a cost. Pin provider/model to prevent fallback or use false to disable native decisions.",
      anyOf: [
        { enum: [false, "auto"] },
        { type: "string", pattern: "^[^\\s/]+/[^\\s/]+(?:/[^\\s/]+)*$" },
      ],
    },
    roles: {
      type: "object",
      description:
        "Map roles to models. The controller uses smart, Guardian uses fast, reviews use reviewer and retrospectives use reflector. Implementation uses implementer when set, otherwise default.",
      default: createDefaultRoleAssignments(),
      propertyNames: { minLength: 1, pattern: ROLE_ID_PATTERN.source },
      required: [...BUILTIN_ROLE_NAMES],
      additionalProperties: ROLE_MODEL_SCHEMA,
    },
    guardian: GUARDIAN_CONFIG_SCHEMA,
    secretsRedaction: SECRETS_REDACTION_CONFIG_SCHEMA,
    presets: {
      type: "object",
      $comment: noDefault.required,
      description:
        "Named sets of role assignments. Use distinct names for custom presets; sync refreshes built-in presets.",
      propertyNames: { minLength: 1 },
      additionalProperties: VVOC_PRESET_SCHEMA,
    },
    plugins: {
      type: "object",
      $comment: noDefault.section,
      description:
        "Use true or false to toggle a plugin or an object for its settings. Existing session families keep their recorded switches.",
      additionalProperties: false,
      properties: {
        guardian: toggle(
          "Let Guardian approve routine low-risk permission requests. Disable to keep reviews manual.",
        ),
        "edit-routing": {
          description: "Select editing tools by model ID, independently of the provider.",
          default: true,
          anyOf: [
            { type: "boolean" },
            {
              type: "object",
              additionalProperties: false,
              properties: {
                enabled: pluginEnabled,
                routing: {
                  type: "object",
                  description:
                    "Omit to use the built-in table. A custom table replaces it rather than merging individual rules.",
                  default: DEFAULT_HASHLINE_EDIT_ROUTING,
                  additionalProperties: false,
                  properties: {
                    default: {
                      type: "string",
                      enum: EDIT_MODES,
                      default: DEFAULT_HASHLINE_EDIT_ROUTING.default,
                      description:
                        "Editor for unmatched models. Choose native to let OpenCode select it.",
                    },
                    rules: {
                      type: "object",
                      description:
                        "Match model IDs ignoring case. An exact =model-id match wins, then the first matching substring.",
                      default: {},
                      propertyNames: { not: { pattern: "^=?\\s*$" } },
                      additionalProperties: { type: "string", enum: EDIT_MODES },
                    },
                  },
                },
              },
            },
          ],
        },
        "model-roles": toggle("Resolve agent roles to the models assigned in this profile."),
        "secrets-redaction": toggle(
          "Mask configured secrets before sending requests to the model.",
        ),
        context: toggle("Show the /context inspector in the terminal UI."),
        "web-tools": toggle(
          "Offer web_search and web_fetch in place of OpenCode's built-in web tools.",
        ),
        "context-management": {
          description:
            "Manage session notes, checkpoints and cache warming. Background calls can incur charges.",
          default: true,
          anyOf: [
            { type: "boolean" },
            {
              type: "object",
              properties: {
                enabled: pluginEnabled,
                idleCompaction: {
                  type: "boolean",
                  default: true,
                  description:
                    "Allow idle summaries and their decision requests. Disabling this does not stop warming or OpenCode's own compaction.",
                },
                compactSkillDiscovery: {
                  type: "boolean",
                  default: DEFAULT_COMPACT_SKILL_DISCOVERY,
                  description:
                    "Shorten the initial skill list sent to the model. Changing this can invalidate a cached prompt prefix.",
                },
                cacheTtl: {
                  type: "object",
                  $comment: noDefault.computed,
                  description:
                    "Estimate cache lifetime by provider or provider/model. Model entries win. A native TTL overrides durations, but false still disables VVOC automation for that route. Explicit OpenCode warming schedules are independent.",
                  examples: [{ anthropic: "5m", "local/chat": false }],
                  propertyNames: {
                    pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._:-]*)?$",
                    maxLength: 256,
                  },
                  additionalProperties: {
                    description:
                      "Duration such as 5m or 1h. Use false to skip VVOC warming defaults and idle summaries for this route.",
                    anyOf: [
                      { const: false },
                      {
                        type: "string",
                        pattern: "^([5-9]s|[1-5][0-9]s|[1-9]m|[1-5][0-9]m|[1-9]h|1[0-9]h|2[0-4]h)$",
                      },
                    ],
                  },
                },
                resumeProbability: {
                  type: "number",
                  minimum: 0,
                  maximum: 1,
                  default: IDLE_DEFAULT_RESUME_PROBABILITY,
                  description:
                    "Estimated chance of returning to this session, used to weigh the cost of an idle summary.",
                },
              },
              additionalProperties: false,
            },
          ],
        },
        analytics: toggle(
          "Show the cache indicator and mark prompts with the VVOC version. Disabling this does not disable history reports.",
        ),
        "peak-hours": {
          description:
            "Warn or block during configured provider pricing windows. Does not switch models.",
          default: true,
          anyOf: [
            { type: "boolean" },
            {
              type: "object",
              properties: {
                enabled: pluginEnabled,
                mode: {
                  type: "string",
                  enum: ["soft", "hard"],
                  default: DEFAULT_PEAK_HOURS_ENTRY.mode,
                  description: "Warn in soft mode or block eligible requests in hard mode.",
                },
                graceActiveSessions: {
                  type: "boolean",
                  default: DEFAULT_PEAK_HOURS_ENTRY.graceActiveSessions,
                  description: "Warn instead of blocking sessions started before the peak window.",
                },
                schedules: {
                  type: "object",
                  description:
                    "Provider schedules. New profiles include editable windows. VVOC does not fetch current prices.",
                  default: {},
                  propertyNames: { minLength: 1 },
                  additionalProperties: {
                    type: "object",
                    properties: {
                      mode: {
                        type: "string",
                        $comment: noDefault.inherited,
                        enum: ["soft", "hard"],
                        description:
                          "Override the plugin mode for this provider. Omit to inherit it.",
                      },
                      windows: {
                        type: "array",
                        $comment: noDefault.required,
                        description: "Peak periods for this provider. Windows may cross midnight.",
                        minItems: 1,
                        items: {
                          type: "object",
                          properties: {
                            start: {
                              type: "string",
                              $comment: noDefault.required,
                              pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$",
                              description: "Start time in HH:MM, inclusive.",
                            },
                            end: {
                              type: "string",
                              $comment: noDefault.required,
                              pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$",
                              description: "End time in HH:MM, exclusive. Must differ from start.",
                            },
                            tz: {
                              type: "string",
                              minLength: 1,
                              default: DEFAULT_PEAK_TIMEZONE,
                              description: "Time zone for this window, such as Asia/Shanghai.",
                            },
                            days: {
                              type: "array",
                              description:
                                "Days on which the window starts, from Sunday (0) to Saturday (6).",
                              default: [...ALL_WEEKDAYS],
                              minItems: 1,
                              items: { type: "integer", minimum: 0, maximum: 6 },
                            },
                          },
                          required: ["start", "end"],
                          additionalProperties: false,
                        },
                      },
                    },
                    required: ["windows"],
                    additionalProperties: false,
                  },
                },
              },
              additionalProperties: false,
            },
          ],
        },
        telegram: toggle("Allow the Telegram bridge to run. Requires a separate telegram section."),
      },
    },
    web: WEB_CONFIG_SCHEMA,
    telegram: TELEGRAM_CONFIG_SCHEMA,
  },
} satisfies SchemaFor<VvocConfig>;

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateWithSchema = ajv.compile(VVOC_CONFIG_SCHEMA);

export function createGuardianConfig(overrides: GuardianConfigOverrides = {}): GuardianConfig {
  const timeoutMs = overrides.timeoutMs ?? DEFAULT_GUARDIAN_TIMEOUT_MS;

  return compactObject({
    model: normalizeOptionalString(overrides.model),
    timeoutMs,
    approvalRiskThreshold:
      overrides.approvalRiskThreshold ?? DEFAULT_GUARDIAN_APPROVAL_RISK_THRESHOLD,
    reviewToastDurationMs: overrides.reviewToastDurationMs ?? timeoutMs,
    decisionBackend: normalizeGuardianDecisionBackend(overrides.decisionBackend),
    lowRiskThreshold:
      overrides.lowRiskThreshold === undefined
        ? undefined
        : readUnitInterval(overrides.lowRiskThreshold, "guardian.lowRiskThreshold"),
  });
}

function normalizeGuardianDecisionBackend(
  value: GuardianDecisionBackend | undefined,
): GuardianDecisionBackend | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === "fast" || value === "native") {
    return value;
  }
  throw new Error(`guardian: decisionBackend must be "fast" or "native"`);
}

export function createDefaultSecretsRedactionConfig(): SecretsRedactionConfig {
  return {
    secret: "${VVOC_SECRET}",
    ttlMs: DEFAULT_SECRETS_REDACTION_TTL_MS,
    maxMappings: DEFAULT_SECRETS_REDACTION_MAX_MAPPINGS,
    patterns: {
      keywords: [],
      regex: [],
      builtin: [...BUILTIN_SECRETS_REDACTION_PATTERNS],
      exclude: [],
    },
    debug: false,
  };
}

function createDefaultRoleAssignments(overrides: VvocRoleAssignments = {}): Record<string, string> {
  const defaults: Record<BuiltInRoleName, string> = {
    default: "openai/gpt-5.6-terra#high",
    smart: "openai/gpt-5.6-sol#xhigh",
    fast: "openai/gpt-6-luna#low",
    reviewer: "openai/gpt-5.6-sol#xhigh",
  } as const;
  const roles: Record<string, string> = {
    ...defaults,
    // Dedicated reflection role: seeded so the bundled vv-reflector agent always
    // resolves, and overridable with `vvoc role set reflector <provider/model>`.
    [REFLECTOR_ROLE_NAME]: "openai/gpt-6-luna#low",
  };

  for (const [roleId, modelSelection] of Object.entries(overrides)) {
    if (typeof modelSelection !== "string") {
      continue;
    }
    const normalizedRoleId = normalizeRoleId(roleId, `role ${roleId}`);
    roles[normalizedRoleId] = normalizeRoleModelSelection(
      modelSelection,
      `role ${normalizedRoleId}`,
    );
  }

  return roles;
}

export function createDefaultVvocPresets(): VvocPresets {
  return Object.fromEntries(
    Object.entries(BUILTIN_VVOC_PRESET_REGISTRY).map(([presetName, preset]) => [
      presetName,
      createVvocPreset(preset),
    ]),
  );
}

export function createDefaultVvocConfig(): VvocConfig {
  return {
    $schema: VVOC_CONFIG_SCHEMA_URL,
    version: VVOC_CONFIG_VERSION,
    roles: createDefaultRoleAssignments(),
    guardian: createGuardianConfig(),
    secretsRedaction: createDefaultSecretsRedactionConfig(),
    presets: createDefaultVvocPresets(),
    plugins: createDefaultPluginToggleConfig(),
  };
}

export function parseGuardianConfigText(text: string, label: string): GuardianConfigOverrides {
  const value = parseStrictJson(text, label);
  if (!isPlainObject(value)) {
    throw new Error(`${label}: expected a top-level object`);
  }

  assertAllowedKeys(
    value,
    [
      "model",
      "timeoutMs",
      "approvalRiskThreshold",
      "reviewToastDurationMs",
      "decisionBackend",
      "lowRiskThreshold",
    ],
    label,
  );

  const overrides: GuardianConfigOverrides = {};

  if (Object.hasOwn(value, "model")) {
    overrides.model = readNonEmptyString(value.model, `${label}: model`);
  }
  if (Object.hasOwn(value, "timeoutMs")) {
    overrides.timeoutMs = readPositiveInteger(value.timeoutMs, `${label}: timeoutMs`);
  }
  if (Object.hasOwn(value, "approvalRiskThreshold")) {
    overrides.approvalRiskThreshold = readThreshold(
      value.approvalRiskThreshold,
      `${label}: approvalRiskThreshold`,
    );
  }
  if (Object.hasOwn(value, "reviewToastDurationMs")) {
    overrides.reviewToastDurationMs = readPositiveInteger(
      value.reviewToastDurationMs,
      `${label}: reviewToastDurationMs`,
    );
  }
  if (Object.hasOwn(value, "decisionBackend")) {
    overrides.decisionBackend = normalizeGuardianDecisionBackend(
      value.decisionBackend as GuardianDecisionBackend,
    );
  }
  if (Object.hasOwn(value, "lowRiskThreshold")) {
    overrides.lowRiskThreshold = readUnitInterval(
      value.lowRiskThreshold,
      `${label}: lowRiskThreshold`,
    );
  }
  return overrides;
}

export function renderGuardianConfig(overrides: GuardianConfigOverrides = {}): string {
  return renderJson(createGuardianConfig(overrides));
}

/** A validated source document, without materializing runtime defaults. */
export function parseVvocConfigDocument(text: string, label: string): VvocConfig {
  const value = parseStrictJson(text, label);
  const errors = validateVvocConfigDocument(value);

  if (errors.length > 0) {
    throw new Error(`${label}: ${errors.join("; ")}`);
  }

  return value as VvocConfig;
}

export function parseVersionedVvocConfigText(text: string, label: string): ParsedVvocConfig {
  return normalizeStrictVvocConfig(parseVvocConfigDocument(text, label));
}

export function parseVvocConfigText(text: string, label: string): VvocConfig {
  return parseVersionedVvocConfigText(text, label).config;
}

export function createTelegramConfig(value: unknown): VvocTelegramConfig | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  assertAllowedKeys(
    value,
    [
      "enabled",
      "botToken",
      "allowedUserIds",
      "activityWindowMinutes",
      "maxTopics",
      "apiRoot",
      "proxyUrl",
      "settings",
    ],
    "telegram",
  );
  const settings = isPlainObject(value.settings) ? value.settings : {};
  const allowedUserIds = Array.isArray(value.allowedUserIds)
    ? value.allowedUserIds.filter((id): id is number => typeof id === "number")
    : [];
  return compactObject({
    enabled: typeof value.enabled === "boolean" ? value.enabled : undefined,
    botToken: readNonEmptyString(value.botToken, "telegram: botToken"),
    allowedUserIds,
    activityWindowMinutes:
      typeof value.activityWindowMinutes === "number" && value.activityWindowMinutes > 0
        ? value.activityWindowMinutes
        : undefined,
    maxTopics:
      typeof value.maxTopics === "number" &&
      Number.isInteger(value.maxTopics) &&
      value.maxTopics >= 1 &&
      value.maxTopics <= 100
        ? value.maxTopics
        : undefined,
    apiRoot: normalizeOptionalString(typeof value.apiRoot === "string" ? value.apiRoot : undefined),
    proxyUrl: normalizeOptionalString(
      typeof value.proxyUrl === "string" ? value.proxyUrl : undefined,
    ),
    settings: compactObject({
      showReasoning:
        typeof settings.showReasoning === "boolean" ? settings.showReasoning : undefined,
      showToolCalls:
        typeof settings.showToolCalls === "boolean" ? settings.showToolCalls : undefined,
      formatMode:
        settings.formatMode === "raw"
          ? "raw"
          : settings.formatMode === "markdown"
            ? "markdown"
            : undefined,
      codeFileMaxKb:
        typeof settings.codeFileMaxKb === "number" && settings.codeFileMaxKb > 0
          ? settings.codeFileMaxKb
          : undefined,
      mergeWindowMs:
        typeof settings.mergeWindowMs === "number" && settings.mergeWindowMs >= 0
          ? settings.mergeWindowMs
          : undefined,
    }),
  }) as VvocTelegramConfig;
}

export function renderVvocConfig(config: VvocConfig = createDefaultVvocConfig()): string {
  const web = createWebConfig(config.web);
  const telegram = createTelegramConfig(config.telegram);
  return renderJson({
    $schema: VVOC_CONFIG_SCHEMA_URL,
    version: VVOC_CONFIG_VERSION,
    decisionModel: config.decisionModel,
    decisionAnalytics: config.decisionAnalytics,
    roles: createDefaultRoleAssignments(config.roles),
    guardian: createGuardianConfig(config.guardian),
    secretsRedaction: createSecretsRedactionConfig(config.secretsRedaction),
    presets: createVvocPresets(config.presets),
    plugins: config.plugins,
    ...(web ? { web } : {}),
    ...(telegram ? { telegram } : {}),
  });
}

export const MIGRATION_GUIDE =
  "https://github.com/osovv/vv-opencode/blob/main/docs/migrate-to-v3.md";

export function validateVvocConfigDocument(document: unknown): string[] {
  if (isPlainObject(document) && document.version !== VVOC_CONFIG_VERSION) {
    return [
      `/version unsupported-version: expected ${VVOC_CONFIG_VERSION}. Ask your agent to migrate the profile using ${MIGRATION_GUIDE}`,
    ];
  }
  if (!validateWithSchema(document)) {
    return (validateWithSchema.errors ?? []).map(formatSchemaError);
  }

  if (isPlainObject(document) && document.version === VVOC_CONFIG_VERSION) {
    return validatePresetSemantics(document);
  }

  return [];
}

function normalizeStrictVvocConfig(value: VvocConfig): ParsedVvocConfig {
  const sourceVersion = readSupportedVersion(value.version, "version");
  return {
    sourceSchema: readNonEmptyString(value.$schema, "$schema"),
    sourceVersion,
    config: {
      $schema: VVOC_CONFIG_SCHEMA_URL,
      version: VVOC_CONFIG_VERSION,
      decisionModel: value.decisionModel,
      decisionAnalytics: value.decisionAnalytics,
      roles: createDefaultRoleAssignments(value.roles),
      guardian: createGuardianConfig(value.guardian),
      secretsRedaction: createSecretsRedactionConfig(value.secretsRedaction),
      presets: createVvocPresets(value.presets as VvocPresets),
      plugins: { ...createDefaultPluginToggleConfig(), ...value.plugins },
      web: createWebConfig(value.web),
      telegram: createTelegramConfig(value.telegram),
    },
  };
}

function normalizeWebProviderSection(
  value: unknown,
  providers: readonly string[],
): { provider?: string; region?: VvocWebRegion; apiKey?: string } | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  const provider =
    typeof value.provider === "string" && providers.includes(value.provider)
      ? value.provider
      : undefined;
  const apiKey = normalizeOptionalString(
    typeof value.apiKey === "string" ? value.apiKey : undefined,
  );
  const region =
    typeof value.region === "string" && (WEB_REGIONS as readonly string[]).includes(value.region)
      ? (value.region as VvocWebRegion)
      : undefined;
  if (provider === undefined && region === undefined && apiKey === undefined) {
    return undefined;
  }
  return compactObject({ provider, region, apiKey });
}

export function createWebConfig(value: unknown): VvocWebConfig | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  const search = normalizeWebProviderSection(value.search, WEB_SEARCH_PROVIDERS);
  const fetch = normalizeWebProviderSection(value.fetch, WEB_FETCH_PROVIDERS);
  if (!search && !fetch) {
    return undefined;
  }
  return compactObject({ search, fetch }) as VvocWebConfig;
}

function createSecretsRedactionConfig(
  overrides: Partial<SecretsRedactionConfig> = {},
): SecretsRedactionConfig {
  const defaults = createDefaultSecretsRedactionConfig();
  const patterns: Partial<SecretsRedactionConfig["patterns"]> = overrides.patterns ?? {};

  return {
    secret: normalizeOptionalString(overrides.secret) ?? defaults.secret,
    ttlMs: overrides.ttlMs ?? defaults.ttlMs,
    maxMappings: overrides.maxMappings ?? defaults.maxMappings,
    patterns: {
      keywords: cloneKeywordRules(patterns.keywords ?? defaults.patterns.keywords),
      regex: cloneRegexRules(patterns.regex ?? defaults.patterns.regex),
      builtin: cloneStringArray(patterns.builtin ?? defaults.patterns.builtin),
      exclude: cloneStringArray(patterns.exclude ?? defaults.patterns.exclude),
    },
    debug: overrides.debug ?? defaults.debug,
  };
}

function createVvocPresets(overrides: VvocPresets = {}): VvocPresets {
  const presets = createDefaultVvocPresets();

  for (const [presetName, preset] of Object.entries(overrides)) {
    // Managed built-ins are always rewritten from vvoc defaults.
    if (isBuiltinVvocPresetName(presetName)) {
      continue;
    }
    presets[presetName] = createVvocPreset(preset);
  }

  return presets;
}

function createVvocPreset(overrides: Partial<VvocPreset> = {}): VvocPreset {
  return compactObject({
    description: normalizeOptionalString(overrides.description),
    agents: createVvocPresetAgents(overrides.agents),
  });
}

function createVvocPresetAgents(overrides: VvocPresetAgents = {}): VvocPresetAgents {
  const agents: VvocPresetAgents = {};

  for (const [roleId, modelSelection] of Object.entries(overrides)) {
    if (typeof modelSelection !== "string") {
      continue;
    }

    const normalizedRoleId = normalizeRoleId(roleId, `preset role ${roleId}`);
    agents[normalizedRoleId] = normalizeRoleModelSelection(
      modelSelection,
      `preset role ${normalizedRoleId}`,
    );
  }

  return agents;
}

function cloneKeywordRules(rules: SecretsRedactionKeywordRule[]): SecretsRedactionKeywordRule[] {
  return rules.map((rule) =>
    compactObject({
      value: rule.value,
      category: rule.category,
      caseSensitive: rule.caseSensitive,
    }),
  );
}

function cloneRegexRules(rules: SecretsRedactionRegexRule[]): SecretsRedactionRegexRule[] {
  return rules.map((rule) => ({ pattern: rule.pattern, category: rule.category }));
}

function cloneStringArray(values: string[]): string[] {
  return values.slice();
}

function parseStrictJson(text: string, label: string): unknown {
  // JSON.parse silently accepts duplicate keys. Reject ambiguous input before
  // any command can normalize or write a different interpretation of it.
  const objects: Set<string>[] = [];
  visit(
    text,
    {
      onObjectBegin() {
        objects.push(new Set());
      },
      onObjectProperty(key, _offset, _length, line, column) {
        const keys = objects.at(-1)!;
        if (keys.has(key))
          throw new Error(`${label}:${line + 1}:${column + 1} - duplicate JSON key`);
        keys.add(key);
      },
      onObjectEnd() {
        objects.pop();
      },
      onError(_code, _offset, _length, line, column) {
        throw new Error(`${label}:${line + 1}:${column + 1} - invalid JSON`);
      },
    },
    { disallowComments: true, allowTrailingComma: false },
  );
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label}: invalid JSON`);
  }
}

function readSupportedVersion(value: unknown, label: string): VvocConfigVersion {
  if (value === VVOC_CONFIG_VERSION) {
    return value;
  }

  throw new Error(`${label}: expected ${VVOC_CONFIG_VERSION}`);
}

function readNonEmptyString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label}: expected a non-empty string`);
  }

  return value.trim();
}

function readPositiveInteger(value: unknown, label: string): number {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return value;
  }

  throw new Error(`${label}: expected a positive integer`);
}

function readThreshold(value: unknown, label: string): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100) {
    return value;
  }

  throw new Error(`${label}: expected an integer between 0 and 100`);
}

function readUnitInterval(value: unknown, label: string): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) {
    return value;
  }

  throw new Error(`${label}: expected a number between 0 and 1`);
}

function normalizeOptionalString(value: string | undefined): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed || undefined;
}

function isPlainObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function assertAllowedKeys(record: JsonObject, allowedKeys: string[], label: string): void {
  const allowed = new Set(allowedKeys);

  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) {
      throw new Error(`${label}: unsupported field "${key}"`);
    }
  }
}

function compactObject<T extends JsonObject>(value: T): T {
  const nextEntries = Object.entries(value).filter(([, entry]) => entry !== undefined);
  return Object.fromEntries(nextEntries) as T;
}

function renderJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function validatePresetSemantics(document: JsonObject): string[] {
  const rolesValue = document.roles;
  const errors: string[] = [];

  if (isPlainObject(rolesValue)) {
    for (const [roleId, modelValue] of Object.entries(rolesValue)) {
      const location = `/roles/${roleId}`;
      try {
        normalizeRoleId(roleId, location);
        normalizeRoleModelSelection(modelValue, location);
      } catch (error) {
        errors.push(`${location}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  const presetsValue = document.presets;
  if (!isPlainObject(presetsValue)) {
    return errors;
  }

  for (const [presetName, presetValue] of Object.entries(presetsValue)) {
    if (!isPlainObject(presetValue) || !isPlainObject(presetValue.agents)) {
      continue;
    }

    for (const [roleId, modelValue] of Object.entries(presetValue.agents)) {
      const location = `/presets/${presetName}/agents/${roleId}`;

      try {
        normalizeRoleId(roleId, location);
        normalizeRoleModelSelection(modelValue, location);
      } catch (error) {
        errors.push(`${location}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  return errors;
}

function normalizeRoleModelSelection(value: unknown, label: string): string {
  const modelSelection = readNonEmptyString(value, label);
  const parsed = parseModelSelection(modelSelection);
  return parsed.normalized;
}

function normalizeRoleId(value: unknown, label: string): string {
  const roleId = readNonEmptyString(value, label);
  if (!ROLE_ID_PATTERN.test(roleId)) {
    throw new Error(`${label}: expected lowercase letters, digits, and hyphens`);
  }
  return roleId;
}

function formatSchemaError(error: ErrorObject): string {
  const path = error.instancePath || "/";

  if (error.keyword === "required") {
    return `${path} missing required property "${String((error.params as { missingProperty?: string }).missingProperty ?? "unknown")}"`;
  }

  if (error.keyword === "additionalProperties") {
    return `${path} has unsupported property "${String((error.params as { additionalProperty?: string }).additionalProperty ?? "unknown")}"`;
  }

  return `${path} ${error.message ?? "is invalid"}`;
}
