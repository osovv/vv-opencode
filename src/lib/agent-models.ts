import {
  MANAGED_OPENCODE_AGENTS,
  isManagedOpenCodeAgentName,
  type ManagedOpenCodeAgentName,
} from "./managed-agents.js";

export const SPECIAL_AGENT_NAMES = ["guardian"] as const;
export type SpecialAgentName = (typeof SPECIAL_AGENT_NAMES)[number];

export const OPENCODE_DEFAULT_MODEL_TARGETS = ["default", "small-model"] as const;
export type OpenCodeDefaultModelTargetName = (typeof OPENCODE_DEFAULT_MODEL_TARGETS)[number];

export const CONFIGURABLE_OPENCODE_PRIMARY_AGENTS = ["build", "plan"] as const;
export type ConfigurableOpenCodePrimaryAgentName =
  (typeof CONFIGURABLE_OPENCODE_PRIMARY_AGENTS)[number];

export const CONFIGURABLE_OPENCODE_SUBAGENTS = ["general", "explore"] as const;
export type ConfigurableOpenCodeSubagentName = (typeof CONFIGURABLE_OPENCODE_SUBAGENTS)[number];

export const CONFIGURABLE_OPENCODE_AGENTS = [
  ...CONFIGURABLE_OPENCODE_PRIMARY_AGENTS,
  ...CONFIGURABLE_OPENCODE_SUBAGENTS,
] as const;
export type ConfigurableOpenCodeAgentName = (typeof CONFIGURABLE_OPENCODE_AGENTS)[number];

export type SupportedModelTargetName =
  | SpecialAgentName
  | OpenCodeDefaultModelTargetName
  | ConfigurableOpenCodeAgentName
  | ManagedOpenCodeAgentName;

export const SUPPORTED_MODEL_TARGET_NAMES: readonly SupportedModelTargetName[] = [
  ...SPECIAL_AGENT_NAMES,
  ...OPENCODE_DEFAULT_MODEL_TARGETS,
  ...CONFIGURABLE_OPENCODE_AGENTS,
  ...MANAGED_OPENCODE_AGENTS.map((definition) => definition.name),
];

export const MODEL_TARGET_NAME_CHOICES = SUPPORTED_MODEL_TARGET_NAMES.join(", ");

export function isSpecialAgentName(value: string): value is SpecialAgentName {
  return SPECIAL_AGENT_NAMES.includes(value as SpecialAgentName);
}

export function isOpenCodeDefaultModelTargetName(
  value: string,
): value is OpenCodeDefaultModelTargetName {
  return OPENCODE_DEFAULT_MODEL_TARGETS.includes(value as OpenCodeDefaultModelTargetName);
}

export function isConfigurableOpenCodeSubagentName(
  value: string,
): value is ConfigurableOpenCodeSubagentName {
  return CONFIGURABLE_OPENCODE_SUBAGENTS.includes(value as ConfigurableOpenCodeSubagentName);
}

export function isConfigurableOpenCodeAgentName(
  value: string,
): value is ConfigurableOpenCodeAgentName {
  return CONFIGURABLE_OPENCODE_AGENTS.includes(value as ConfigurableOpenCodeAgentName);
}

export function parseModelTargetName(value: unknown, operation: string): SupportedModelTargetName {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`target argument required for ${operation}`);
  }

  const trimmed = value.trim();

  if (
    isSpecialAgentName(trimmed) ||
    isOpenCodeDefaultModelTargetName(trimmed) ||
    isConfigurableOpenCodeAgentName(trimmed) ||
    isManagedOpenCodeAgentName(trimmed)
  ) {
    return trimmed;
  }

  throw new Error(`unsupported target: ${trimmed}. Expected one of: ${MODEL_TARGET_NAME_CHOICES}`);
}

export function parseModelArg(value: unknown, operation: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`model argument required for ${operation}`);
  }

  const trimmed = value.trim();
  if (!trimmed.includes("/")) {
    throw new Error(`model must be in provider/model-id format, got: ${trimmed}`);
  }

  return trimmed;
}

export function normalizeModelTargetOverride(
  targetName: SupportedModelTargetName,
  value: unknown,
  operation: string,
): string {
  return parseModelArg(value, operation);
}

export function formatAgentModel(model?: string): string {
  if (!model) {
    return "default";
  }

  return model;
}
