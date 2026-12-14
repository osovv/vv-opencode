import type { VvocConfigSnapshot } from "../lib/config-layers.js";
import { getBuiltInRoleBindings, parseModelSelectionWithVariant } from "../lib/model-roles.js";
import type { EffectiveRuntimeConfig, ModelSelection, RuntimeEvent } from "./types.js";

/** Extract the effective runtime policy (roles, agent bindings, full vvoc) from a loaded vvoc snapshot. */
export function effectiveRuntimeConfig(snapshot: VvocConfigSnapshot): EffectiveRuntimeConfig {
  const builtIn = getBuiltInRoleBindings(snapshot.config.roles);
  const agentRoles: Record<string, string> = {
    ...builtIn.opencodeAgents,
    ...builtIn.managedAgents,
  };
  return {
    roles: { ...snapshot.config.roles },
    agentRoles,
    vvoc: structuredClone(snapshot.config),
    ...(snapshot.source.path === undefined ? {} : { sourcePath: snapshot.source.path }),
  };
}

/** Parse a role map into concrete selections, failing loudly on an invalid binding. */
export function parseRoleSelections(
  roles: Readonly<Record<string, string>>,
): Record<string, ModelSelection> {
  const roleModels: Record<string, ModelSelection> = {};
  for (const [role, raw] of Object.entries(roles)) {
    let parsed;
    try {
      parsed = parseModelSelectionWithVariant(raw);
    } catch (cause) {
      throw new Error(`Role ${role} has an invalid model binding (${raw}).`, { cause });
    }
    roleModels[role] = {
      providerID: parsed.provider,
      modelID: parsed.model,
      ...(parsed.variant === undefined ? {} : { variant: parsed.variant }),
    };
  }
  return roleModels;
}

/**
 * Collapse the native `default` variant to undefined. Native session rows store
 * `variant ?? "default"` (core/session/info.ts), while `Model.Resolver.withVariant`
 * treats `"default"` as absent and resolution omits it, so the two are the same
 * logical selection.
 */
export function canonicalModelVariant(variant: string | undefined): string | undefined {
  return variant === undefined || variant === "default" ? undefined : variant;
}

/** Decode a native `session.created` payload carrying the session's location. */
export function decodeSessionCreatedEvent(
  event: RuntimeEvent,
): { readonly sessionID: string; readonly locationDirectory?: string | undefined } | undefined {
  if (event.type !== "session.created") return undefined;
  const data = event.data;
  if (typeof data !== "object" || data === null) return undefined;
  const record = data as Record<string, unknown>;
  const sessionID = record.sessionID;
  if (typeof sessionID !== "string") return undefined;
  const locationDirectory =
    decodeLocationDirectory(event.location) ?? decodeLocationDirectory(record.location);
  return { sessionID, ...(locationDirectory === undefined ? {} : { locationDirectory }) };
}

function decodeLocationDirectory(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  const directory = record.directory;
  return typeof directory === "string" && directory.length > 0 ? directory : undefined;
}

/**
 * True when the event invalidates the cached effective configuration through a
 * native config change. Never `model.updated`/`agent.updated`: those are emitted
 * by the runtime's own `model.reload()`/`agent.reload()` and would make the
 * refresh re-trigger itself in an unbounded loop.
 */
export function isConfigUpdateEvent(event: RuntimeEvent): boolean {
  return event.type === "config.updated";
}
