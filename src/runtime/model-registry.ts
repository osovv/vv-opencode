import { Model } from "@opencode/schema/model";
import { Provider } from "@opencode/schema/provider";
import {
  getBuiltInRoleBindings,
  isRoleReference,
  parseModelSelectionWithVariant,
  ROLE_REFERENCE_PREFIX,
} from "../lib/model-roles.js";
import { canonicalModelVariant, parseRoleSelections } from "./snapshot-config.js";
import { INTERNAL_PRIMARY_AGENTS, isFamilyRootView } from "./session-settings.js";
import {
  decodeAuxiliaryMetadata,
  type AgentEditorLike,
  type AgentPolicyBinding,
  type EffectiveRuntimeConfig,
  type ModelSelection,
  type NativeSessionView,
} from "./types.js";

export function toSelection(ref: unknown): ModelSelection | undefined {
  if (ref === undefined || ref === null) return undefined;
  if (typeof ref !== "object") return undefined;
  const record = ref as { id?: unknown; providerID?: unknown; variant?: unknown };
  if (record.id === undefined || record.providerID === undefined) return undefined;
  const variant =
    record.variant === undefined || record.variant === null ? undefined : String(record.variant);
  return {
    providerID: String(record.providerID),
    modelID: String(record.id),
    ...(variant === undefined ? {} : { variant: canonicalModelVariant(variant) }),
  };
}

function sameModelSelection(
  left: ModelSelection | undefined,
  right: ModelSelection | undefined,
): boolean {
  if (left === undefined || right === undefined) return left === right;
  return (
    left.providerID === right.providerID &&
    left.modelID === right.modelID &&
    canonicalModelVariant(left.variant) === canonicalModelVariant(right.variant)
  );
}

/** Resolve one raw OpenCode model string (role reference or literal) to a selection. */
function resolveRawIntent(
  raw: string,
  roleModels: Readonly<Record<string, ModelSelection>>,
): { role?: string; selection?: ModelSelection } {
  const trimmed = raw.trim();
  if (isRoleReference(trimmed)) {
    const role = trimmed.slice(ROLE_REFERENCE_PREFIX.length);
    const selection = roleModels[role];
    return { role, ...(selection === undefined ? {} : { selection }) };
  }
  try {
    const parsed = parseModelSelectionWithVariant(trimmed);
    return {
      selection: {
        providerID: parsed.provider,
        modelID: parsed.model,
        ...(parsed.variant === undefined ? {} : { variant: parsed.variant }),
      },
    };
  } catch {
    return {};
  }
}

/** Build one binding, omitting absent role and selection so key presence stays exact. */
function toBinding(
  agentID: string,
  role: string | undefined,
  selection: ModelSelection | undefined,
): AgentPolicyBinding {
  return {
    agentID,
    ...(role === undefined ? {} : { role }),
    ...(selection === undefined ? {} : { selection }),
  };
}

/**
 * Raw OpenCode intent survives host normalization and overrides the native view.
 * An agent already known keeps its position; an agent known only from raw intent
 * is appended.
 */
function overlayRawIntent(
  bindings: Map<string, AgentPolicyBinding>,
  rawAgents: Readonly<Record<string, string>>,
  roleModels: Readonly<Record<string, ModelSelection>>,
): void {
  for (const [agentID, raw] of Object.entries(rawAgents)) {
    const resolved = resolveRawIntent(raw, roleModels);
    const current = bindings.get(agentID);
    bindings.set(
      agentID,
      toBinding(agentID, resolved.role ?? current?.role, resolved.selection ?? current?.selection),
    );
  }
}

export function captureAgentBindings(
  editor: AgentEditorLike,
  config: EffectiveRuntimeConfig,
  previous: readonly AgentPolicyBinding[],
): AgentPolicyBinding[] {
  const roleModels = parseRoleSelections(config.roles);
  const bindings = new Map<string, AgentPolicyBinding>();

  for (const agent of editor.list()) {
    const agentID = String(agent.id);
    const role = config.agentRoles[agentID];
    const literal = toSelection(agent.model);
    if (literal && (agentID === "vv-implementer" || agentID === "vv-reviewer")) {
      // Repeated transforms can see our own earlier selection. A native
      // literal not supplied by that policy is not an inherited role.
      const prior = previous.find((binding) => binding.agentID === agentID);
      if (!prior?.role || !sameModelSelection(literal, prior.selection)) {
        bindings.set(agentID, toBinding(agentID, undefined, literal));
        continue;
      }
    }
    const selection = literal ?? (role === undefined ? undefined : roleModels[role]);
    bindings.set(agentID, toBinding(agentID, role, selection));
  }
  overlayRawIntent(bindings, config.rawIntent?.agents ?? {}, roleModels);
  return [...bindings.values()];
}

/**
 * Recompute agent bindings from a freshly read config without trusting a cached
 * selection that vvoc itself may have applied under a previous role set. A
 * vvoc-role-managed agent's selection is recomputed from the current role model,
 * raw OpenCode intent still wins, and an agent with no role keeps its genuine
 * native literal. This is what makes `vvoc.json` role changes take effect for
 * newly created sessions even when the host emits no `config.updated`.
 */
export function rebuildAgentBindings(
  cached: ReadonlyArray<AgentPolicyBinding>,
  config: EffectiveRuntimeConfig,
): AgentPolicyBinding[] {
  const roleModels = parseRoleSelections(config.roles);
  const bindings = new Map(cached.map((binding) => [binding.agentID, binding]));
  for (const agentID of Object.keys(config.agentRoles)) {
    if (!bindings.has(agentID)) bindings.set(agentID, { agentID });
  }
  for (const [agentID, binding] of bindings) {
    const role = config.agentRoles[agentID] ?? binding.role;
    const roleSelection = role === undefined ? undefined : roleModels[role];
    // A role-managed agent's authority is the current role model; the cached
    // selection may already carry a vvoc-applied model from an older role set.
    bindings.set(agentID, toBinding(agentID, role, roleSelection ?? binding.selection));
  }
  overlayRawIntent(bindings, config.rawIntent?.agents ?? {}, roleModels);
  return [...bindings.values()];
}

/** Native literals, including their variants, belong to the host. */
export function defaultRoleSelection(config: EffectiveRuntimeConfig): ModelSelection | undefined {
  const raw = config.rawIntent?.model;
  if (raw !== undefined && !isRoleReference(raw)) return;
  const roles = parseRoleSelections(config.roles);
  return raw === undefined
    ? roles.default
    : (resolveRawIntent(raw, roles).selection ?? roles.default);
}

/** Exclude roots, auxiliary work and configured overrides before any family lookup. */
export function childPolicy(
  view: NativeSessionView,
  config: EffectiveRuntimeConfig,
  captured: readonly AgentPolicyBinding[],
) {
  const agent = view.agent;
  if (!agent || INTERNAL_PRIMARY_AGENTS.has(agent) || isFamilyRootView(view)) return;
  if (decodeAuxiliaryMetadata(view.metadata) || config.rawIntent?.agents[agent] !== undefined)
    return;
  const role = config.agentRoles[agent];
  if (role === undefined) return;
  const native = captured.find((binding) => binding.agentID === agent);
  if (native?.selection && native.role === undefined) return;

  // The host applies explicit subagent choices before session.created. Only
  // models attributable to a live or previously captured policy are inherited.
  const configured = config.agentBindings?.find((binding) => binding.agentID === agent);
  const inherited =
    sameModelSelection(view.model, configured?.selection) ||
    sameModelSelection(view.model, native?.selection);
  return { agent, role, inherited };
}

export function familyChildSelection(
  policy: NonNullable<ReturnType<typeof childPolicy>>,
  roles: Readonly<Record<string, ModelSelection>>,
  current: ModelSelection | undefined,
): ModelSelection | undefined {
  // The family may have a dedicated implementer role even if the live config does not.
  const role =
    policy.agent === "vv-implementer"
      ? getBuiltInRoleBindings(roles).managedAgents["vv-implementer"]
      : policy.role;
  const expected = roles[role];
  return sameModelSelection(current, expected) ? undefined : expected;
}

export function unchangedChild(before: NativeSessionView, after: NativeSessionView): boolean {
  return (
    after.id === before.id &&
    after.agent === before.agent &&
    after.parentID === before.parentID &&
    after.forkSessionID === before.forkSessionID &&
    sameModelSelection(after.model, before.model) &&
    !decodeAuxiliaryMetadata(after.metadata)
  );
}

/** Apply role-policy agent selections without overwriting explicit literal models. */
export function applyAgentPolicies(
  editor: AgentEditorLike,
  bindings: readonly AgentPolicyBinding[],
): number {
  let applied = 0;
  for (const binding of bindings) {
    const selection: ModelSelection | undefined = binding.selection;
    if (selection === undefined) continue;
    const target = editor.get(binding.agentID);
    // A user-supplied literal model wins; only unset agents adopt the policy.
    if (target === undefined || target.model !== undefined) continue;
    editor.update(binding.agentID, (agent) => {
      if (agent.model !== undefined) return;
      agent.model = {
        id: Model.ID.make(selection.modelID),
        providerID: Provider.ID.make(selection.providerID),
        ...(selection.variant === undefined
          ? {}
          : { variant: Model.VariantID.make(selection.variant) }),
      };
      applied += 1;
    });
  }
  return applied;
}
