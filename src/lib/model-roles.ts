// FILE: src/lib/model-roles.ts
// VERSION: 0.2.1
// START_MODULE_CONTRACT
//   PURPOSE: Define built-in role IDs, role-reference parsing, concrete model-selection parsing, and deterministic built-in role bindings.
//   SCOPE: Role ID validation, vv-role reference detection/resolution, provider/model parsing, and bundled bindings with an optional implementer role.
//   DEPENDS: [none]
//   LINKS: M-MODEL-ROLES
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   BUILTIN_ROLE_NAMES - Built-in role IDs in deterministic order.
//   REFLECTOR_ROLE_NAME - Dedicated seeded role id for the vv-reflector agent.
//   SEEDED_ROLE_NAMES - Built-in plus seeded role ids that cannot be unset.
//   ROLE_REFERENCE_PREFIX - Stable role-reference prefix.
//   isRoleReference - Checks whether a value is a vv-role reference.
//   parseModelSelection - Parses provider/model into normalized parts.
//   parseModelSelectionWithVariant - Parses canonical provider/model#variant into normalized parts.
//   resolveRoleReference - Resolves vv-role references through a canonical role map.
//   getBuiltInRoleBindings - Returns OpenCode and bundled bindings for the supplied role set.
//   BuiltInRoleName - Union type for built-in role IDs.
//   ModelRolesErrorCode - Error code string literals.
//   ModelRolesError - Custom error class for role errors.
//   ParsedModelSelection - Parsed provider/model[:variant] result.
//   ResolvedRoleSelection - Resolved role reference result.
//   BuiltInRoleBindings - Hard-coded built-in role mapping.
//   ParsedVariantSelection - Parsed provider/model with an optional canonical variant.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-AGENT-SIMPLIFICATION T-002 - Bind one reviewer and select the optional implementer role without seeding a model.]
// END_CHANGE_SUMMARY

export const BUILTIN_ROLE_NAMES = ["default", "smart", "fast", "reviewer"] as const;
export type BuiltInRoleName = (typeof BUILTIN_ROLE_NAMES)[number];

/**
 * Dedicated role for the bundled read-only vv-reflector agent. Seeded with a
 * default so it always resolves, and overridable with `vvoc role set`.
 */
export const REFLECTOR_ROLE_NAME = "reflector";

/** Roles seeded from defaults on every parse/render and therefore not removable. */
export const SEEDED_ROLE_NAMES = [...BUILTIN_ROLE_NAMES, REFLECTOR_ROLE_NAME] as const;

export const ROLE_REFERENCE_PREFIX = "vv-role:";

export type ModelRolesErrorCode =
  | "INVALID_ROLE_ID"
  | "INVALID_ROLE_REFERENCE"
  | "INVALID_MODEL_SELECTION"
  | "UNKNOWN_ROLE";

export type ModelRolesError = Error & {
  code: ModelRolesErrorCode;
  field: "roleId" | "roleRef" | "modelSelection";
  value: string;
};

export type ParsedModelSelection = {
  provider: string;
  model: string;
  normalized: string;
};

export type ResolvedRoleSelection = ParsedModelSelection & {
  roleId: string;
  roleRef: string;
};

/** Parsed provider/model with an optional canonical `#variant` suffix. */
export type ParsedVariantSelection = ParsedModelSelection & {
  variant?: string;
};

export type BuiltInRoleBindings = {
  opencodeDefaults: {
    model: BuiltInRoleName;
    smallModel: BuiltInRoleName;
  };
  opencodeAgents: {
    build: BuiltInRoleName;
    plan: BuiltInRoleName;
    general: BuiltInRoleName;
    explore: BuiltInRoleName;
  };
  managedAgents: {
    guardian: BuiltInRoleName;
    "vv-controller": BuiltInRoleName;
    "vv-implementer": "default" | "implementer";
    "vv-reviewer": "reviewer";
    "vv-reflector": "reflector";
  };
};

const ROLE_ID_PATTERN = /^[a-z][a-z0-9-]*$/;
const MODEL_SELECTION_PATTERN = /^([^\s/]+)\/([^\s]+)$/;

const BUILTIN_ROLE_BINDINGS: BuiltInRoleBindings = {
  opencodeDefaults: {
    model: "default",
    smallModel: "fast",
  },
  opencodeAgents: {
    build: "default",
    plan: "smart",
    general: "default",
    explore: "fast",
  },
  managedAgents: {
    guardian: "fast",
    "vv-controller": "smart",
    "vv-implementer": "default",
    "vv-reviewer": "reviewer",
    "vv-reflector": "reflector",
  },
};

// START_CONTRACT: isRoleReference
//   PURPOSE: Check whether a model-like value is a vv-role:* reference.
//   INPUTS: { value: string - Candidate model-like string. }
//   OUTPUTS: { boolean - True only when the value starts with the vv-role prefix and has a non-empty suffix. }
//   SIDE_EFFECTS: none
//   LINKS: [fn-isRoleReference, fn-resolveRoleReference]
// END_CONTRACT: isRoleReference
export function isRoleReference(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith(ROLE_REFERENCE_PREFIX) && trimmed.length > ROLE_REFERENCE_PREFIX.length;
}

// START_CONTRACT: parseModelSelection
//   PURPOSE: Parse provider/model syntax into normalized model-selection parts.
//   INPUTS: { modelSelection: string - Concrete model-selection input. }
//   OUTPUTS: { ParsedModelSelection - Normalized provider/model values. }
//   SIDE_EFFECTS: none
//   LINKS: [fn-parseModelSelection]
// END_CONTRACT: parseModelSelection
export function parseModelSelection(modelSelection: string): ParsedModelSelection {
  const trimmed = modelSelection.trim();
  const match = MODEL_SELECTION_PATTERN.exec(trimmed);

  if (!match) {
    throw createModelRolesError(
      "INVALID_MODEL_SELECTION",
      "modelSelection",
      modelSelection,
      "expected provider/model",
    );
  }

  const [, provider, model] = match;
  const normalized = `${provider}/${model}`;
  return { provider, model, normalized };
}

// START_CONTRACT: parseModelSelectionWithVariant
//   PURPOSE: Parse a canonical native provider/model#variant selection while keeping provider/model parsing rules.
//   INPUTS: { modelSelection: string - Concrete provider/model or provider/model#variant input. }
//   OUTPUTS: { ParsedVariantSelection - Normalized provider/model plus optional variant. }
//   SIDE_EFFECTS: none
//   LINKS: [fn-parseModelSelection]
// END_CONTRACT: parseModelSelectionWithVariant
export function parseModelSelectionWithVariant(modelSelection: string): ParsedVariantSelection {
  const trimmed = modelSelection.trim();
  const variantStart = trimmed.indexOf("#");
  if (variantStart === -1) return parseModelSelection(trimmed);

  const variant = trimmed.slice(variantStart + 1);
  if (!variant || variant.includes("#")) {
    throw createModelRolesError(
      "INVALID_MODEL_SELECTION",
      "modelSelection",
      modelSelection,
      "expected at most one #variant suffix",
    );
  }

  const parsed = parseModelSelection(trimmed.slice(0, variantStart));
  return { ...parsed, variant };
}

// START_CONTRACT: resolveRoleReference
//   PURPOSE: Resolve a vv-role:* reference to a concrete provider/model selection.
//   INPUTS: { roleRef: string - vv-role reference, roleMap: Record<string, string> - canonical role assignments. }
//   OUTPUTS: { ResolvedRoleSelection - Parsed concrete model selection plus normalized role information. }
//   SIDE_EFFECTS: none
//   LINKS: [fn-resolveRoleReference, fn-parseModelSelection]
// END_CONTRACT: resolveRoleReference
export function resolveRoleReference(
  roleRef: string,
  roleMap: Record<string, string>,
): ResolvedRoleSelection {
  // START_BLOCK_RESOLVE_ROLE_REFERENCE
  const roleId = parseRoleReference(roleRef);
  if (!Object.hasOwn(roleMap, roleId)) {
    throw createModelRolesError("UNKNOWN_ROLE", "roleRef", roleRef, `unknown role: ${roleId}`);
  }

  const rawModelSelection = roleMap[roleId];

  if (typeof rawModelSelection !== "string" || !rawModelSelection.trim()) {
    throw createModelRolesError(
      "INVALID_MODEL_SELECTION",
      "modelSelection",
      typeof rawModelSelection === "string" ? rawModelSelection : String(rawModelSelection),
      `configured role binding is blank or invalid for role: ${roleId}`,
    );
  }

  if (isRoleReference(rawModelSelection.trim())) {
    throw createModelRolesError(
      "INVALID_MODEL_SELECTION",
      "modelSelection",
      rawModelSelection,
      "role-to-role chaining is not allowed",
    );
  }

  const parsed = parseModelSelection(rawModelSelection);
  return {
    roleId,
    roleRef: `${ROLE_REFERENCE_PREFIX}${roleId}`,
    ...parsed,
  };
  // END_BLOCK_RESOLVE_ROLE_REFERENCE
}

// START_CONTRACT: getBuiltInRoleBindings
//   PURPOSE: Return deterministic built-in role bindings used by OpenCode defaults and bundled agents.
//   INPUTS: { roles: optional role map - Only the worker may select the custom implementer role. }
//   OUTPUTS: { BuiltInRoleBindings - Fresh bindings with default worker fallback. }
//   SIDE_EFFECTS: none
//   LINKS: [fn-getBuiltInRoleBindings, const-BUILTIN_ROLE_NAMES]
// END_CONTRACT: getBuiltInRoleBindings
export function getBuiltInRoleBindings(
  roles: Readonly<Record<string, unknown>> = {},
): BuiltInRoleBindings {
  return {
    opencodeDefaults: { ...BUILTIN_ROLE_BINDINGS.opencodeDefaults },
    opencodeAgents: { ...BUILTIN_ROLE_BINDINGS.opencodeAgents },
    managedAgents: {
      ...BUILTIN_ROLE_BINDINGS.managedAgents,
      ...(Object.hasOwn(roles, "implementer") ? { "vv-implementer": "implementer" } : {}),
    },
  };
}

function parseRoleReference(roleRef: string): string {
  const trimmed = roleRef.trim();

  if (!isRoleReference(trimmed)) {
    throw createModelRolesError(
      "INVALID_ROLE_REFERENCE",
      "roleRef",
      roleRef,
      `expected ${ROLE_REFERENCE_PREFIX}<role-id>`,
    );
  }

  const roleId = trimmed.slice(ROLE_REFERENCE_PREFIX.length);
  return normalizeRoleId(roleId);
}

function normalizeRoleId(roleId: string): string {
  const normalized = roleId.trim();
  if (!ROLE_ID_PATTERN.test(normalized)) {
    throw createModelRolesError(
      "INVALID_ROLE_ID",
      "roleId",
      roleId,
      "expected lowercase letters, digits, and hyphens",
    );
  }
  return normalized;
}

function createModelRolesError(
  code: ModelRolesErrorCode,
  field: "roleId" | "roleRef" | "modelSelection",
  value: string,
  detail: string,
): ModelRolesError {
  const error = new Error(`${code}: ${field} ${detail} (received: ${value})`) as ModelRolesError;
  error.code = code;
  error.field = field;
  error.value = value;
  return error;
}
