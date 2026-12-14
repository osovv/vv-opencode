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

export const ROLE_ID_PATTERN = /^[a-z][a-z0-9-]*$/;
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

export function isRoleReference(value: string): boolean {
  const trimmed = value.trim();
  return trimmed.startsWith(ROLE_REFERENCE_PREFIX) && trimmed.length > ROLE_REFERENCE_PREFIX.length;
}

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

export function resolveRoleReference(
  roleRef: string,
  roleMap: Record<string, string>,
): ResolvedRoleSelection {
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
}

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

export function parseRoleReference(roleRef: string): string {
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
