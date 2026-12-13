// FILE: src/lib/vvoc-config.ts
// VERSION: 3.1.0
// START_MODULE_CONTRACT
//   INVARIANT: Native decisions require explicit per-consumer selectors; legacy System One settings remain readable only for migration. Accept one editor spelling per document and preserve legacy routing and toggle state without seeding a second default.
//   PURPOSE: Define the canonical vvoc.json schema including native and dsh routing with nonempty exact selectors, sparse cache lifetime estimates, idle opt-out and opt-in compact skill discovery.
//   SCOPE: Versioned schema constants, preset-aware default config generation including managed built-in presets, strict current config parsing including direct Z.AI provider regions, section rendering/parsing helpers, and schema plus semantic validation for vvoc-owned configuration including OpenCode alias-model defaults. Orchestration profiles are not part of the canonical document; legacy documents that still carry an orchestration section are rejected loudly and migrated only through the explicit vvoc sync step. Keep read-only rejection of the obsolete guard key and direct users to sync.
//   DEPENDS: [ajv/dist/2020, src/lib/agent-models.ts, src/lib/package.ts, src/lib/vvoc-preset-registry.ts]
//   LINKS: [M-CLI-CONFIG, M-WEB-CONFIG, M-ORCHESTRATION-PROFILES, M-CLI-CONFIG-VALIDATE, M-CLI-PRESET, M-PLUGIN-GUARDIAN, M-PLUGIN-SECRETS-REDACTION]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   VVOC_CONFIG_VERSION - Canonical vvoc config version number.
//   VVOC_CONFIG_SCHEMA_URL - Hosted JSON Schema URL for vvoc config.
//   VvocRoleAssignments - Role assignment record type.
//   VvocPresetAgents - Preset agent assignment record type.
//   VvocPreset - Named preset definition type.
//   VvocPresets - Named preset map type.
//   GuardianConfig - Guardian section configuration type.
//   GuardianConfigOverrides - Guardian config override type.
//   GuardianDecisionBackend - Selected Guardian assessment backend type.
//   GuardianSystemOneConfig - Guardian System One policy type.
//   SystemOneConfig - Optional provider-neutral System One connection type.
//   SecretsRedactionKeywordRule - Keyword rule configuration type.
//   SecretsRedactionRegexRule - Regex rule configuration type.
//   SecretsRedactionConfig - Secrets redaction section configuration type.
//   VvocConfig - Fully seeded canonical vvoc config document shape.
//   ParsedVvocConfig - Parsed vvoc config plus source schema/version.
//   VVOC_CONFIG_SCHEMA - JSON Schema object for validation.
//   createGuardianConfig - Builds a fully seeded guardian section from optional overrides.
//   createGuardianSystemOneConfig - Builds a seeded guardian System One policy from optional overrides.
//   createSystemOneConfig - Normalizes an optional System One connection, returning undefined when absent.
//   createDefaultSecretsRedactionConfig - Builds the seeded secrets-redaction section.
//   createDefaultVvocPresets - Builds the seeded named preset map.
//   createDefaultVvocConfig - Builds the fully seeded canonical vvoc config document.
//   parseGuardianConfigText - Strictly parses a guardian section JSON snippet.
//   renderGuardianConfig - Renders a guardian section JSON snippet.
//   parseSystemOneConfigText - Strictly parses a System One connection JSON snippet.
//   renderSystemOneConfig - Renders a System One connection JSON snippet.
//   parseVersionedVvocConfigText - Strictly parses vvoc.json and returns source version plus config.
//   parseVvocConfigText - Strictly parses the canonical vvoc config document.
//   renderVvocConfig - Renders canonical vvoc.json.
//   retiredPluginError - Diagnose obsolete raw plugin settings before migrations.
//   validateVvocConfigDocument - Validates parsed vvoc config against JSON Schema.
//   VvocWebRegion - Explicit Z.AI Tool API endpoint region.
//   VvocWebSearchConfig - Optional web search provider section type.
//   VvocWebFetchConfig - Optional web fetch provider section type.
//   VvocWebConfig - Optional canonical web tools section type.
//   createWebConfig - Normalizes an optional web section, returning undefined when empty.
//   VvocTelegramSettings - Owner-tunable Telegram delivery defaults type.
//   VvocTelegramConfig - Optional top-level telegram bridge section type.
//   createTelegramConfig - Normalizes an optional telegram section, returning undefined when absent.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-IDLE-DECISIONS T-001 - Separate idle and Guardian model selection.]
//   PREVIOUS: [C-EDIT-ROUTING T-001 - Keep old editor profiles unambiguous and round-trippable.]
//   PREVIOUS: [C-AUTOMATIC-CACHE-POLICY T-002 - Accept bounded per-provider and per-model cacheTtl overrides without materializing defaults.]
//   PREVIOUS: [C-REMOVE-SESSION-ORCHESTRATION-PROFILES T-002 - Removed orchestration from the canonical document, presets, schema, seeding, normalization, and rendering; legacy documents with the section fail strict v3 validation and migrate only through vvoc sync.]
//   PREVIOUS: [direct change - Added deepseek to the canonical web provider vocabularies and types without a region requirement.]
//   PREVIOUS: [C-TELEGRAM-BRIDGE-PLUGIN T-001 - Added the optional strict top-level telegram section with ${VAR} token convention, single-owner allowlist, activity window, mutually exclusive connectivity modes, and delivery settings defaults. Prior: C-SYSTEMONE-DECISION-BACKEND T-002 - Added the optional strict systemone connection section and the guardian decisionBackend and systemone policy fields.]
// END_CHANGE_SUMMARY

import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import {
  BUILTIN_ROLE_NAMES,
  parseModelSelection,
  REFLECTOR_ROLE_NAME,
  type BuiltInRoleName,
} from "./model-roles.js";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./package.js";
import {
  BUILTIN_VVOC_PRESET_REGISTRY,
  isBuiltinVvocPresetName as isManagedBuiltinVvocPresetName,
} from "./vvoc-preset-registry.js";
import {
  createDefaultPluginToggleConfig,
  type VvocPluginEntryConfig,
  type VvocPluginToggleConfig,
} from "./plugin-toggle-config.js";

const DEFAULT_GUARDIAN_TIMEOUT_MS = 90_000;
const DEFAULT_GUARDIAN_APPROVAL_RISK_THRESHOLD = 80;
const DEFAULT_GUARDIAN_SYSTEMONE_LOW_RISK_THRESHOLD = 0.95;
const DEFAULT_SYSTEMONE_TIMEOUT_MS = 5_000;
const DEFAULT_SYSTEMONE_MAX_RETRIES = 1;
const DEFAULT_SECRETS_REDACTION_TTL_MS = 3_600_000;
const DEFAULT_SECRETS_REDACTION_MAX_MAPPINGS = 10_000;
export const VVOC_CONFIG_VERSION = 3;
export const VVOC_CONFIG_SCHEMA_URL = `https://cdn.jsdelivr.net/npm/${PACKAGE_NAME}@${PACKAGE_VERSION}/schemas/vvoc/v3.json`;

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
type VvocConfigVersion = 3;

export type VvocRoleAssignments = Partial<Record<string, string>>;
export type VvocPresetAgents = VvocRoleAssignments;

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
  decisionModel?: string;
  systemone?: GuardianSystemOneConfig;
};

export type GuardianConfigOverrides = Partial<GuardianConfig>;

/** Legacy systemone remains readable but cannot authorize actions. */
export type GuardianDecisionBackend = "fast" | "systemone" | "native";

/** Guardian-specific System One policy: the low-risk noul probability gate. */
export type GuardianSystemOneConfig = {
  lowRiskThreshold: number;
};

/** Resolved connection settings for the optional provider-neutral System One section. */
export type SystemOneConfig = {
  enabled: boolean;
  baseUrl: string;
  model: string;
  apiKey?: string;
  timeoutMs: number;
  maxRetries: number;
};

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
  $schema: string;
  version: number;
  roles: Record<string, string>;
  guardian: GuardianConfig;
  secretsRedaction: SecretsRedactionConfig;
  presets: VvocPresets;
  plugins: VvocPluginToggleConfig;
  web?: VvocWebConfig;
  systemone?: SystemOneConfig;
  telegram?: VvocTelegramConfig;
};

export type ParsedVvocConfig = {
  sourceSchema: string;
  sourceVersion: VvocConfigVersion;
  config: VvocConfig;
};

const GUARDIAN_SYSTEMONE_CONFIG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lowRiskThreshold"],
  properties: {
    lowRiskThreshold: { type: "number", minimum: 0, maximum: 1 },
  },
};

const GUARDIAN_CONFIG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["timeoutMs", "approvalRiskThreshold", "reviewToastDurationMs"],
  properties: {
    model: { type: "string", minLength: 1 },
    timeoutMs: { type: "integer", minimum: 1 },
    approvalRiskThreshold: { type: "integer", minimum: 0, maximum: 100 },
    reviewToastDurationMs: { type: "integer", minimum: 1 },
    decisionBackend: { type: "string", enum: ["fast", "systemone", "native"] },
    decisionModel: { type: "string", pattern: "^[^\\s/]+/[^\\s/]+(?:/[^\\s/]+)*$" },
    systemone: GUARDIAN_SYSTEMONE_CONFIG_SCHEMA,
  },
};

const SYSTEMONE_CONFIG_SCHEMA = {
  type: "object",
  description:
    "Legacy connection retained for migration only. Configure decision providers in OpenCode.",
  additionalProperties: false,
  required: ["baseUrl", "model"],
  properties: {
    enabled: { type: "boolean" },
    baseUrl: { type: "string", minLength: 1 },
    model: { type: "string", minLength: 1 },
    apiKey: {
      type: "string",
      minLength: 1,
      description:
        "Provider API key. Either a literal value or ${VAR} placeholders resolved from the OpenCode process environment at startup.",
    },
    timeoutMs: { type: "integer", minimum: 1 },
    maxRetries: { type: "integer", minimum: 0, maximum: 5 },
  },
};

const TELEGRAM_SETTINGS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    showReasoning: { type: "boolean" },
    showToolCalls: { type: "boolean" },
    formatMode: { type: "string", enum: ["markdown", "raw"] },
    codeFileMaxKb: { type: "integer", minimum: 1 },
    mergeWindowMs: { type: "integer", minimum: 0 },
  },
};

// START_BLOCK_TELEGRAM_SCHEMA
/**
 * Optional top-level telegram bridge section. Present means configured: botToken
 * and the single-owner allowlist are required, the activity window defaults are
 * applied at resolution time, and apiRoot plus proxyUrl are mutually exclusive
 * connectivity modes (configuring both is a validation error).
 */
const TELEGRAM_CONFIG_SCHEMA = {
  type: "object",
  description: "Optional Telegram bridge section enabling the vvoc.telegram server plugin gateway.",
  additionalProperties: false,
  required: ["botToken", "allowedUserIds"],
  properties: {
    enabled: { type: "boolean" },
    botToken: {
      type: "string",
      minLength: 1,
      description:
        "Telegram bot token. Either a literal value or ${VAR} placeholders resolved from the OpenCode process environment at startup; never committed to project config.",
    },
    allowedUserIds: {
      type: "array",
      minItems: 1,
      items: { type: "integer" },
      description: "Numeric Telegram user ids allowed to interact with the bot.",
    },
    activityWindowMinutes: {
      type: "integer",
      minimum: 1,
      description: "Minutes a session stays active after its last update. Default 240.",
    },
    maxTopics: {
      type: "integer",
      minimum: 1,
      maximum: 100,
      description:
        "Maximum number of session topics kept live beside General; older topics are deleted. Default 20.",
    },
    apiRoot: {
      type: "string",
      minLength: 1,
      description: "Custom Telegram Bot API root URL for restricted networks.",
    },
    proxyUrl: {
      type: "string",
      minLength: 1,
      description: "Outbound proxy URL for Telegram Bot API traffic.",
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
};
// END_BLOCK_TELEGRAM_SCHEMA

const SECRETS_REDACTION_CONFIG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["secret", "ttlMs", "maxMappings", "patterns", "debug"],
  properties: {
    secret: { type: "string", minLength: 1 },
    ttlMs: { type: "integer", minimum: 0 },
    maxMappings: { type: "integer", minimum: 1 },
    debug: { type: "boolean" },
    patterns: {
      type: "object",
      additionalProperties: false,
      required: ["keywords", "regex", "builtin", "exclude"],
      properties: {
        keywords: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["value"],
            properties: {
              value: { type: "string", minLength: 1 },
              category: { type: "string", minLength: 1 },
              caseSensitive: { type: "boolean" },
            },
          },
        },
        regex: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["pattern", "category"],
            properties: {
              pattern: { type: "string", minLength: 1 },
              category: { type: "string", minLength: 1 },
            },
          },
        },
        builtin: {
          type: "array",
          items: { type: "string", minLength: 1 },
        },
        exclude: {
          type: "array",
          items: { type: "string", minLength: 1 },
        },
      },
    },
  },
};

const ROLE_ASSIGNMENTS_SCHEMA = {
  type: "object",
  propertyNames: { minLength: 1, pattern: "^[a-z][a-z0-9-]*$" },
  minProperties: 1,
  additionalProperties: { type: "string", minLength: 1 },
};

const VVOC_PRESET_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["agents"],
  properties: {
    description: { type: "string", minLength: 1 },
    agents: ROLE_ASSIGNMENTS_SCHEMA,
  },
};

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
  minLength: 1,
  description:
    "Provider API key. Either a literal value or ${VAR} placeholders resolved from the OpenCode process environment at startup.",
};

const WEB_CONFIG_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    search: {
      type: "object",
      additionalProperties: false,
      properties: {
        provider: { type: "string", enum: [...WEB_SEARCH_PROVIDERS] },
        region: { type: "string", enum: [...WEB_REGIONS] },
        apiKey: WEB_API_KEY_SCHEMA,
      },
      allOf: [ZAI_REGION_REQUIREMENT],
    },
    fetch: {
      type: "object",
      additionalProperties: false,
      properties: {
        provider: { type: "string", enum: [...WEB_FETCH_PROVIDERS] },
        region: { type: "string", enum: [...WEB_REGIONS] },
        apiKey: WEB_API_KEY_SCHEMA,
      },
      allOf: [ZAI_REGION_REQUIREMENT],
    },
  },
};

export const VVOC_CONFIG_SCHEMA = {
  $schema: JSON_SCHEMA_DRAFT_2020_12,
  $id: VVOC_CONFIG_SCHEMA_URL,
  title: "vvoc config",
  description: "Canonical vvoc configuration document.",
  type: "object",
  additionalProperties: false,
  required: ["$schema", "version", "roles", "guardian", "secretsRedaction", "presets", "plugins"],
  properties: {
    $schema: {
      type: "string",
      minLength: 1,
      description: "Hosted JSON Schema URL for vvoc.json.",
    },
    version: {
      type: "integer",
      const: VVOC_CONFIG_VERSION,
    },
    roles: {
      type: "object",
      propertyNames: { minLength: 1, pattern: "^[a-z][a-z0-9-]*$" },
      minProperties: BUILTIN_ROLE_NAMES.length,
      additionalProperties: { type: "string", minLength: 1 },
    },
    guardian: GUARDIAN_CONFIG_SCHEMA,
    secretsRedaction: SECRETS_REDACTION_CONFIG_SCHEMA,
    presets: {
      type: "object",
      propertyNames: { minLength: 1 },
      additionalProperties: VVOC_PRESET_SCHEMA,
    },
    plugins: {
      type: "object",
      not: { required: ["edit-routing", "hashline-edit"] },
      propertyNames: { minLength: 1, not: { const: "spec-guard" } },
      properties: {
        "context-management": {
          anyOf: [
            { type: "boolean" },
            {
              type: "object",
              properties: {
                enabled: { type: "boolean" },
                idleCompaction: { type: "boolean" },
                compactSkillDiscovery: { type: "boolean" },
                cacheTtl: {
                  type: "object",
                  propertyNames: {
                    pattern: "^[A-Za-z0-9][A-Za-z0-9._-]*(/[A-Za-z0-9][A-Za-z0-9._:-]*)?$",
                    maxLength: 256,
                  },
                  additionalProperties: {
                    anyOf: [
                      { const: false },
                      {
                        type: "string",
                        pattern: "^([5-9]s|[1-5][0-9]s|[1-9]m|[1-5][0-9]m|[1-9]h|1[0-9]h|2[0-4]h)$",
                      },
                    ],
                  },
                },
                resumeProbability: { type: "number", minimum: 0, maximum: 1 },
                decisionModel: GUARDIAN_CONFIG_SCHEMA.properties.decisionModel,
              },
              additionalProperties: false,
            },
          ],
        },
      },
      additionalProperties: {
        anyOf: [
          { type: "boolean" },
          {
            type: "object",
            description:
              "Preserve generic plugin mode settings without activating any VVOC feature.",
            properties: {
              enabled: { type: "boolean" },
              mode: { type: "string", enum: ["warn", "enforce"] },
            },
            additionalProperties: false,
          },
          {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
              routing: {
                type: "object",
                properties: {
                  default: {
                    type: "string",
                    enum: [
                      "apply_patch",
                      "edit",
                      "str_replace_editor",
                      "hashline_edit",
                      "native",
                      "dsh",
                      "hashline",
                      "replace",
                      "passthrough",
                    ],
                  },
                  rules: {
                    type: "object",
                    propertyNames: { not: { pattern: "^=?\\s*$" } },
                    additionalProperties: {
                      type: "string",
                      enum: [
                        "apply_patch",
                        "edit",
                        "str_replace_editor",
                        "hashline_edit",
                        "native",
                        "dsh",
                        "hashline",
                        "replace",
                        "passthrough",
                      ],
                    },
                  },
                },
                additionalProperties: false,
              },
            },
            additionalProperties: false,
          },
          {
            type: "object",
            properties: {
              enabled: { type: "boolean" },
              protectLastCalls: { type: "integer", minimum: 0 },
              protectRecentMessages: { type: "integer", minimum: 0 },
              savePrunedOutput: { type: "boolean" },
              minSavingsChars: { type: "integer", minimum: 0 },
              outputMaxChars: { type: "integer", minimum: 0 },
              headChars: { type: "integer", minimum: 0 },
              tailChars: { type: "integer", minimum: 0 },
              readSlim: { type: "boolean" },
              retainTools: {
                type: "array",
                items: { type: "string", minLength: 1 },
              },
            },
            additionalProperties: false,
          },
          {
            type: "object",
            description:
              "peak-hours plugin entry: enabled, mode, graceActiveSessions, and provider peak-window schedules.",
            properties: {
              enabled: { type: "boolean" },
              mode: { type: "string", enum: ["soft", "hard"] },
              graceActiveSessions: { type: "boolean" },
              schedules: {
                type: "object",
                propertyNames: { minLength: 1 },
                additionalProperties: {
                  type: "object",
                  properties: {
                    mode: { type: "string", enum: ["soft", "hard"] },
                    windows: {
                      type: "array",
                      minItems: 1,
                      items: {
                        type: "object",
                        properties: {
                          start: { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" },
                          end: { type: "string", pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" },
                          tz: { type: "string", minLength: 1 },
                          days: {
                            type: "array",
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
    },
    web: WEB_CONFIG_SCHEMA,
    systemone: SYSTEMONE_CONFIG_SCHEMA,
    telegram: TELEGRAM_CONFIG_SCHEMA,
  },
};

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateWithSchema = ajv.compile(VVOC_CONFIG_SCHEMA);

// START_BLOCK_DEFAULT_CONFIG_BUILDERS
export function createGuardianConfig(overrides: GuardianConfigOverrides = {}): GuardianConfig {
  const timeoutMs = overrides.timeoutMs ?? DEFAULT_GUARDIAN_TIMEOUT_MS;

  return compactObject({
    model: normalizeOptionalString(overrides.model),
    timeoutMs,
    approvalRiskThreshold:
      overrides.approvalRiskThreshold ?? DEFAULT_GUARDIAN_APPROVAL_RISK_THRESHOLD,
    reviewToastDurationMs: overrides.reviewToastDurationMs ?? timeoutMs,
    decisionBackend: normalizeGuardianDecisionBackend(overrides.decisionBackend),
    decisionModel: overrides.decisionModel,
    systemone:
      overrides.systemone === undefined
        ? undefined
        : createGuardianSystemOneConfig(overrides.systemone),
  });
}

export function createGuardianSystemOneConfig(
  overrides: Partial<GuardianSystemOneConfig> = {},
): GuardianSystemOneConfig {
  return {
    lowRiskThreshold: overrides.lowRiskThreshold ?? DEFAULT_GUARDIAN_SYSTEMONE_LOW_RISK_THRESHOLD,
  };
}

/** Normalize the optional top-level systemone section, returning undefined when absent. */
export function createSystemOneConfig(value: unknown): SystemOneConfig | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  assertAllowedKeys(
    value,
    ["enabled", "baseUrl", "model", "apiKey", "timeoutMs", "maxRetries"],
    "systemone",
  );
  const timeoutMs =
    value.timeoutMs === undefined
      ? DEFAULT_SYSTEMONE_TIMEOUT_MS
      : readPositiveInteger(value.timeoutMs, "systemone: timeoutMs");
  const maxRetries =
    value.maxRetries === undefined
      ? DEFAULT_SYSTEMONE_MAX_RETRIES
      : readNonNegativeInteger(value.maxRetries, "systemone: maxRetries");
  return compactObject({
    enabled: typeof value.enabled === "boolean" ? value.enabled : true,
    baseUrl: readNonEmptyString(value.baseUrl, "systemone: baseUrl"),
    model: readNonEmptyString(value.model, "systemone: model"),
    apiKey: normalizeOptionalString(typeof value.apiKey === "string" ? value.apiKey : undefined),
    timeoutMs,
    maxRetries,
  });
}

function normalizeGuardianDecisionBackend(
  value: GuardianDecisionBackend | undefined,
): GuardianDecisionBackend | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === "fast" || value === "systemone" || value === "native") {
    return value;
  }
  throw new Error(`guardian: decisionBackend must be "fast", "native" or legacy "systemone"`);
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

export function createDefaultVvocPresets(): VvocPresets {
  return createBuiltinVvocPresets();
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

function createBuiltinVvocPresets(): VvocPresets {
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
// END_BLOCK_DEFAULT_CONFIG_BUILDERS

// START_BLOCK_SECTION_PARSE_AND_RENDER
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
      "decisionModel",
      "systemone",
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
  if (Object.hasOwn(value, "decisionModel")) {
    const model = readNonEmptyString(value.decisionModel, `${label}: decisionModel`);
    if (!new RegExp(GUARDIAN_CONFIG_SCHEMA.properties.decisionModel.pattern).test(model)) {
      throw new Error(`${label}: expected provider/model`);
    }
    overrides.decisionModel = model;
  }
  if (Object.hasOwn(value, "decisionBackend")) {
    overrides.decisionBackend = normalizeGuardianDecisionBackend(
      value.decisionBackend as GuardianDecisionBackend,
    );
  }
  if (Object.hasOwn(value, "systemone")) {
    overrides.systemone = parseGuardianSystemOneConfigText(value.systemone, `${label}: systemone`);
  }

  return overrides;
}

function parseGuardianSystemOneConfigText(value: unknown, label: string): GuardianSystemOneConfig {
  if (!isPlainObject(value)) {
    throw new Error(`${label}: expected a top-level object`);
  }
  assertAllowedKeys(value, ["lowRiskThreshold"], label);
  return {
    lowRiskThreshold: readUnitInterval(value.lowRiskThreshold, `${label}: lowRiskThreshold`),
  };
}

export function parseSystemOneConfigText(text: string, label: string): SystemOneConfig {
  const value = parseStrictJson(text, label);
  const config = createSystemOneConfig(value);
  if (config === undefined) {
    throw new Error(`${label}: expected a top-level object`);
  }
  return config;
}

export function renderSystemOneConfig(overrides: Partial<SystemOneConfig> = {}): string {
  const config = createSystemOneConfig({ enabled: true, ...overrides });
  if (config === undefined) {
    throw new Error("systemone: baseUrl and model are required");
  }
  return renderJson(config);
}

export function renderGuardianConfig(overrides: GuardianConfigOverrides = {}): string {
  return renderJson(createGuardianConfig(overrides));
}

// END_BLOCK_SECTION_PARSE_AND_RENDER

// START_CONTRACT: createTelegramConfig
//   PURPOSE: Normalize an optional telegram section from a validated document or in-memory config.
//   INPUTS: { value: unknown - candidate telegram section }
//   OUTPUTS: { VvocTelegramConfig | undefined - normalized section, or undefined when absent }
//   SIDE_EFFECTS: none; the botToken value is preserved exactly and never logged
//   LINKS: M-TELEGRAM-CONFIG, M-ENV-SUBSTITUTION
// END_CONTRACT: createTelegramConfig

// START_BLOCK_CANONICAL_CONFIG_PARSE_RENDER
export function parseVersionedVvocConfigText(text: string, label: string): ParsedVvocConfig {
  const value = parseStrictJson(text, label);
  const errors = validateVvocConfigDocument(value);

  if (errors.length > 0) {
    throw new Error(`${label}: ${errors.join("; ")}`);
  }

  return normalizeStrictVvocConfig(value as JsonObject);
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
  const systemone = createSystemOneConfig(config.systemone);
  const telegram = createTelegramConfig(config.telegram);
  return renderJson({
    $schema: VVOC_CONFIG_SCHEMA_URL,
    version: VVOC_CONFIG_VERSION,
    roles: createDefaultRoleAssignments(config.roles),
    guardian: createGuardianConfig(config.guardian),
    secretsRedaction: createSecretsRedactionConfig(config.secretsRedaction),
    presets: createVvocPresets(config.presets),
    plugins: config.plugins,
    ...(web ? { web } : {}),
    ...(systemone ? { systemone } : {}),
    ...(telegram ? { telegram } : {}),
  });
}
// END_BLOCK_CANONICAL_CONFIG_PARSE_RENDER

// START_BLOCK_SCHEMA_VALIDATION
export function retiredPluginError(document: unknown): string | undefined {
  if (
    isPlainObject(document) &&
    isPlainObject(document.plugins) &&
    Object.hasOwn(document.plugins, "spec-guard")
  ) {
    return "plugins.spec-guard is obsolete; run vvoc sync to back up and migrate the configuration.";
  }
  return undefined;
}

export function validateVvocConfigDocument(document: unknown): string[] {
  if (
    isPlainObject(document) &&
    isPlainObject(document.plugins) &&
    Object.hasOwn(document.plugins, "edit-routing") &&
    Object.hasOwn(document.plugins, "hashline-edit")
  ) {
    return ["plugins: choose either edit-routing or its legacy name hashline-edit, not both."];
  }
  const retired = retiredPluginError(document);
  if (retired) return [retired];
  if (!validateWithSchema(document)) {
    return (validateWithSchema.errors ?? []).map(formatSchemaError);
  }

  if (isPlainObject(document) && document.version === VVOC_CONFIG_VERSION) {
    return validatePresetSemantics(document);
  }

  return [];
}
// END_BLOCK_SCHEMA_VALIDATION

function normalizeStrictVvocConfig(value: JsonObject): ParsedVvocConfig {
  const sourceVersion = readSupportedVersion(value.version, "version");
  return {
    sourceSchema: readNonEmptyString(value.$schema, "$schema"),
    sourceVersion,
    config: {
      $schema: VVOC_CONFIG_SCHEMA_URL,
      version: VVOC_CONFIG_VERSION,
      roles: createDefaultRoleAssignments(value.roles as VvocRoleAssignments),
      guardian: createGuardianConfig(value.guardian as GuardianConfig),
      secretsRedaction: createSecretsRedactionConfig(
        value.secretsRedaction as SecretsRedactionConfig,
      ),
      presets: createVvocPresets(value.presets as VvocPresets),
      plugins: createPluginToggleConfig(value.plugins),
      web: createWebConfig(value.web),
      systemone: createSystemOneConfig(value.systemone),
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

// START_CONTRACT: createWebConfig
//   PURPOSE: Normalize an optional web section from a validated document or in-memory config.
//   INPUTS: { value: unknown - candidate web section }
//   OUTPUTS: { VvocWebConfig | undefined - normalized section, or undefined when empty }
//   SIDE_EFFECTS: none; region is preserved and apiKey values are preserved exactly and never logged
//   LINKS: M-PLUGIN-WEB-TOOLS
// END_CONTRACT: createWebConfig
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
  const presets = createBuiltinVvocPresets();

  for (const [presetName, preset] of Object.entries(overrides)) {
    // Managed built-ins are always rewritten from vvoc defaults.
    if (isBuiltinVvocPresetName(presetName)) {
      continue;
    }
    presets[presetName] = createVvocPreset(preset);
  }

  return presets;
}

function createPluginToggleConfig(overrides: unknown = {}): VvocPluginToggleConfig {
  const config = createDefaultPluginToggleConfig();
  if (!isPlainObject(overrides)) {
    return config;
  }
  if (Object.hasOwn(overrides, "hashline-edit")) delete config["edit-routing"];

  for (const [pluginName, pluginValue] of Object.entries(overrides)) {
    if (typeof pluginValue === "boolean") {
      config[pluginName] = pluginValue;
      continue;
    }
    if (isPlainObject(pluginValue)) {
      // Schema validation already ran; preserve every validated key (enabled,
      // routing, and plugin-owned config such as tool-history-compaction budgets).
      const entry: VvocPluginEntryConfig = { ...pluginValue };
      if (entry.enabled !== undefined && typeof entry.enabled !== "boolean") {
        throw new Error(`plugins["${pluginName}"].enabled must be a boolean`);
      }
      if (entry.routing !== undefined && !isPlainObject(entry.routing)) {
        throw new Error(`plugins["${pluginName}"].routing must be an object`);
      }
      config[pluginName] = entry;
      continue;
    }
    throw new Error(`plugins["${pluginName}"] must be a boolean or an object`);
  }

  return config;
}

function isBuiltinVvocPresetName(name: string): boolean {
  return isManagedBuiltinVvocPresetName(name);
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
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(
      `${label}: failed to parse JSON (${error instanceof Error ? error.message : String(error)})`,
    );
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

function readNonNegativeInteger(value: unknown, label: string): number {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) {
    return value;
  }

  throw new Error(`${label}: expected a non-negative integer`);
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
    for (const builtInRoleName of BUILTIN_ROLE_NAMES) {
      if (!Object.hasOwn(rolesValue, builtInRoleName)) {
        errors.push(`/roles missing required property "${builtInRoleName}"`);
      }
    }

    for (const [roleId, modelValue] of Object.entries(rolesValue)) {
      const location = `/roles/${roleId}`;
      try {
        normalizeRoleId(roleId, location);
        normalizeRoleModelSelection(modelValue, location);
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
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
        errors.push(error instanceof Error ? error.message : String(error));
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
  if (!/^[a-z][a-z0-9-]*$/.test(roleId)) {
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
