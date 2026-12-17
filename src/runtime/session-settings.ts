import { withFamilyLock } from "./coordination.js";
import { createHash } from "node:crypto";
import { isPluginEnabled, PLUGIN_TOGGLE_NAMES } from "../lib/plugin-toggle-config.js";
import type { VvocConfig } from "../lib/vvoc-config.js";
import type { NativeSessionView } from "./types.js";

/** Native session metadata key holding the family settings record. */
export const SESSION_SETTINGS_METADATA_KEY = "vvoc:settings";

/** Record schema version this module reads and writes. */
export const FAMILY_SETTINGS_VERSION = 1 as const;

/** Bound on host-verified parent/fork lineage traversal. */
export const MAX_LINEAGE_HOPS = 64;

/**
 * Host-internal primary agents whose sessions exist only to serve host
 * housekeeping. Their context work never births or resolves family settings;
 * they are never family members with their own behavior.
 */
export const INTERNAL_PRIMARY_AGENTS: ReadonlySet<string> = new Set([
  "title",
  "summary",
  "compaction",
]);

/** Narrow resolved settings record persisted on a family root session. */
export interface FamilySettings {
  readonly version: typeof FAMILY_SETTINGS_VERSION;
  /** Name of the preset explicitly applied to this family, when one was. */
  readonly preset?: string | undefined;
  /** Resolved role-id to canonical model-selection strings. */
  readonly roles: Readonly<Record<string, string>>;
  /** Resolved plugin toggle booleans keyed by canonical plugin name. */
  readonly plugins: Readonly<Record<string, boolean>>;
}

/** Whether a resolution came from root metadata or fell back to the live configuration. */
export type FamilySettingsSource = "metadata" | "config";

/** Consumer-facing resolution for one session's family. */
export interface FamilySettingsView {
  /** Family root session id; also the metadata holder. */
  readonly familyId: string;
  /** Directory of the family root session. */
  readonly locationDirectory: string | undefined;
  /** Native model of the family root session, when known. */
  readonly rootModel?: import("./types.js").ModelSelection | undefined;
  /** The resolved narrow settings record. */
  readonly settings: FamilySettings;
  /** Family settings projected over the live effective configuration (credentials only from live). */
  readonly vvoc: VvocConfig;
  /** Concrete selections parsed from the settings roles. */
  readonly roleModels: Readonly<Record<string, import("./types.js").ModelSelection>>;
  /** Where the settings came from. */
  readonly source: FamilySettingsSource;
  /** Deterministic short content identity of the settings record. */
  readonly settingsId: string;
}

/** Lineage could not be resolved safely, so no settings were resolved. */
export class SessionLineageError extends Error {
  readonly code = "SESSION_LINEAGE_INVALID";

  constructor(message: string) {
    super(message);
    this.name = "SessionLineageError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRoleMap(value: unknown): value is Record<string, string> {
  if (!isRecord(value)) return false;
  for (const [key, entry] of Object.entries(value)) {
    if (key.length === 0 || typeof entry !== "string" || entry.trim().length === 0) return false;
  }
  return true;
}

function isToggleMap(value: unknown): value is Record<string, boolean> {
  if (!isRecord(value)) return false;
  for (const [key, entry] of Object.entries(value)) {
    if (key.length === 0 || typeof entry !== "boolean") return false;
  }
  return true;
}

/**
 * Strictly decode an unknown metadata value into a settings record. Shape
 * mismatches, unknown versions and invalid maps yield undefined so callers can
 * fail soft to the live configuration; the reason is returned for bounded
 * diagnostics.
 *
 * Fields retired from the record format - notably the recorded orchestration
 * `profile` - are ignored rather than rejected, so an older record that still
 * carries one keeps its recorded roles and toggles instead of falling back to
 * live defaults.
 */
export function decodeFamilySettings(value: unknown):
  | { readonly settings: FamilySettings; readonly error?: undefined }
  | {
      readonly settings?: undefined;
      readonly error: string;
    } {
  if (!isRecord(value)) return { error: "settings record is not an object" };
  if (value.version !== FAMILY_SETTINGS_VERSION) {
    return { error: `unsupported settings version ${String(value.version)}` };
  }
  if (!isRoleMap(value.roles)) return { error: "roles are not a nonempty-string map" };
  if (!isToggleMap(value.plugins)) return { error: "plugins are not a boolean map" };
  const stored = value.plugins;
  const plugins = Object.fromEntries(
    PLUGIN_TOGGLE_NAMES.filter((name) => Object.hasOwn(stored, name)).map((name) => [
      name,
      stored[name],
    ]),
  );
  // OpenCode's existing v1 family records used this wire key, even when
  // the user selected edit-routing. Reading a record never rewrites it.
  if (!Object.hasOwn(plugins, "edit-routing") && Object.hasOwn(stored, "hashline-edit")) {
    plugins["edit-routing"] = stored["hashline-edit"];
  }
  const preset = value.preset;
  if (preset !== undefined && (typeof preset !== "string" || preset.trim().length === 0)) {
    return { error: "preset is present but not a nonempty string" };
  }
  return {
    settings: {
      version: FAMILY_SETTINGS_VERSION,
      roles: { ...value.roles },
      plugins,
      ...(preset === undefined ? {} : { preset: preset.trim() }),
    },
  };
}

/** Resolve the current effective configuration into a settings record. */
export function settingsFromConfig(config: VvocConfig): FamilySettings {
  return {
    version: FAMILY_SETTINGS_VERSION,
    roles: { ...config.roles },
    plugins: Object.fromEntries(
      PLUGIN_TOGGLE_NAMES.map((name) => [name, isPluginEnabled(config, name)]),
    ),
  };
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value === null || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).sort()) sorted[key] = sortJson(record[key]);
  return sorted;
}

/** Deterministic short content identity of a settings record. */
export function settingsId(settings: FamilySettings): string {
  return createHash("sha256")
    .update(JSON.stringify(sortJson(settings)))
    .digest("hex")
    .slice(0, 16);
}

/** Read and decode the settings record from one metadata map. */
export function readSettingsFromMetadata(
  metadata: Readonly<Record<string, unknown>> | undefined,
): ReturnType<typeof decodeFamilySettings> | undefined {
  if (metadata === undefined) return undefined;
  const raw = metadata[SESSION_SETTINGS_METADATA_KEY];
  if (raw === undefined) return undefined;
  return decodeFamilySettings(raw);
}

/**
 * Copy a metadata map and set only the settings key, leaving every foreign key
 * untouched. This is the merge half of every read-modify-write: callers read
 * the host's full metadata map, merge through here, and write the result back
 * because the native write replaces the whole map.
 */
export function mergeSettingsIntoMetadata(
  metadata: Readonly<Record<string, unknown>> | undefined,
  settings: FamilySettings,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...metadata };
  merged[SESSION_SETTINGS_METADATA_KEY] = settings;
  return merged;
}

/**
 * Project family settings over the live effective configuration for plugin
 * consumers. The live document is deep-cloned and only the family-governed
 * fields are overridden: roles and plugin toggle booleans. Detail inside
 * object-valued plugin entries (schedules, modes, budgets) and every credential
 * keep coming from the live configuration.
 */
export function projectFamilyConfig(settings: FamilySettings, live: VvocConfig): VvocConfig {
  const projected = structuredClone(live);
  projected.roles = { ...settings.roles };
  const livePlugins: Record<string, unknown> = isRecord(projected.plugins)
    ? { ...projected.plugins }
    : {};
  if (!Object.hasOwn(settings.plugins, "context-management")) {
    livePlugins["context-management"] = false;
  }
  for (const [name, enabled] of Object.entries(settings.plugins)) {
    const liveEntry = livePlugins[name];
    if (enabled === false && name !== "edit-routing") {
      livePlugins[name] = false;
      continue;
    }
    // Resolved enabled wins over a later live disable while preserving live detail.
    if (liveEntry === undefined || typeof liveEntry === "boolean") {
      livePlugins[name] = enabled;
    } else if (isRecord(liveEntry)) {
      livePlugins[name] = { ...liveEntry, enabled };
    }
  }
  projected.plugins = livePlugins as VvocConfig["plugins"];
  return projected;
}

/** Resolve a session's family root through host-verified lineage. */
export async function resolveSessionFamily(input: {
  readonly sessionID: string;
  readSession(sessionID: string): Promise<NativeSessionView | undefined>;
}): Promise<NativeSessionView> {
  const seen = new Set<string>();
  let current = input.sessionID;
  for (let hop = 0; hop < MAX_LINEAGE_HOPS; hop += 1) {
    if (seen.has(current)) {
      throw new SessionLineageError("Session lineage contains a cycle; refusing to resolve.");
    }
    seen.add(current);
    const view = await input.readSession(current);
    if (view?.id !== current) {
      throw new SessionLineageError(`Session ${current} could not be read from the host.`);
    }
    const parent =
      typeof view.parentID === "string" && view.parentID.length > 0
        ? view.parentID
        : typeof view.forkSessionID === "string" && view.forkSessionID.length > 0
          ? view.forkSessionID
          : undefined;
    if (parent === undefined) return view;
    current = parent;
  }
  throw new SessionLineageError("Session lineage exceeds the supported depth.");
}

/**
 * True when a session view is a birthable family root: no parent, no fork
 * source, and not a host-internal primary agent session.
 */
export function isFamilyRootView(view: NativeSessionView): boolean {
  const hasParent =
    (view.parentID !== undefined && view.parentID.length > 0) ||
    (view.forkSessionID !== undefined && view.forkSessionID.length > 0);
  if (hasParent) return false;
  return !(view.agent !== undefined && INTERNAL_PRIMARY_AGENTS.has(view.agent));
}

/**
 * Narrow settings resolution service consumed by native plugins. Resolution is
 * fail-soft: a session whose lineage cannot be resolved yields undefined
 * instead of failing the caller's request path.
 */
export interface FamilySettingsService {
  /** Identity only, without settings initialization. */
  familyOf(sessionID: string): Promise<string>;
  /** Only existing recorded policy; no migration or writes. */
  readOnly(sessionID: string): Promise<FamilySettingsView | undefined>;
  /** Resolve policy for actual work; may initialize a family. */
  configFor(sessionID: string): Promise<FamilySettingsView | undefined>;
}

/**
 * Structural client seam for out-of-process settings changes (CLI and TUI).
 * The real authenticated `OpenCodeClient` satisfies it; results are decoded at
 * the checked boundary because the generated parameter types are not faithful
 * wire shapes.
 */
export interface SessionSettingsClient {
  readonly session: {
    get(input: { readonly sessionID: string }): Promise<unknown>;
    update(input: {
      readonly sessionID: string;
      readonly title?: string | undefined;
      readonly metadata?: unknown;
    }): Promise<unknown>;
  };
}

export function decodeClientSession(value: unknown): NativeSessionView | undefined {
  if (!isRecord(value)) return undefined;
  const data = isRecord(value.data) ? value.data : value;
  const id = data.id;
  if (typeof id !== "string" || id.length === 0) return undefined;
  const parentID = typeof data.parentID === "string" ? data.parentID : undefined;
  const forkRaw = data.fork;
  const forkSessionID =
    typeof data.forkSessionID === "string"
      ? data.forkSessionID
      : isRecord(forkRaw) && typeof forkRaw.sessionID === "string"
        ? forkRaw.sessionID
        : undefined;
  const modelRaw = data.model;
  const model =
    isRecord(modelRaw) && typeof modelRaw.id === "string" && typeof modelRaw.providerID === "string"
      ? {
          providerID: modelRaw.providerID,
          modelID: modelRaw.id,
          ...(typeof modelRaw.variant === "string" ? { variant: modelRaw.variant } : {}),
        }
      : undefined;
  const agent = typeof data.agent === "string" ? data.agent : undefined;
  const metadata = isRecord(data.metadata) ? data.metadata : undefined;
  return {
    id,
    ...(parentID === undefined ? {} : { parentID }),
    ...(forkSessionID === undefined ? {} : { forkSessionID }),
    ...(isRecord(data.location) && typeof data.location.directory === "string"
      ? { locationDirectory: data.location.directory }
      : {}),
    ...(agent === undefined ? {} : { agent }),
    ...(metadata === undefined ? {} : { metadata }),
    ...(model === undefined ? {} : { model }),
  };
}

/**
 * Walk a session's lineage to its family root through the client seam. The
 * walk mirrors the runtime resolver: parentID first, then fork source, with
 * the same cycle and depth guards.
 */
export async function resolveFamilyRootViaClient(
  client: SessionSettingsClient,
  sessionID: string,
): Promise<NativeSessionView> {
  return resolveSessionFamily({
    sessionID,
    readSession: async (id) => decodeClientSession(await client.session.get({ sessionID: id })),
  });
}

/**
 * Read-modify-write the settings key of one session's family root through the
 * client seam. The full metadata map is re-read immediately before the write
 * and merged through {@link mergeSettingsIntoMetadata}, so foreign keys survive
 * and only the named family's root is touched. `apply` receives the root's
 * current settings (or undefined) and returns the next record.
 */
export async function updateFamilySettingsViaClient(input: {
  readonly client: SessionSettingsClient;
  readonly sessionID: string;
  apply(current: FamilySettings | undefined): FamilySettings | Promise<FamilySettings>;
}): Promise<{ readonly rootID: string; readonly settings: FamilySettings }> {
  const { id } = await resolveFamilyRootViaClient(input.client, input.sessionID);
  return withFamilyLock(id, async () => {
    const root = await resolveFamilyRootViaClient(input.client, input.sessionID);
    if (root.id !== id) throw new SessionLineageError("Family changed before settings update.");
    const current = readSettingsFromMetadata(root.metadata);
    if (current?.error !== undefined)
      throw new Error(`Family settings for ${id} are invalid: ${current.error}`);
    const next = await input.apply(current?.settings);
    const fresh = decodeClientSession(await input.client.session.get({ sessionID: id }));
    if (fresh?.id !== id || fresh.parentID || fresh.forkSessionID)
      throw new SessionLineageError("Invalid family root before settings update.");
    const metadata = mergeSettingsIntoMetadata(fresh.metadata, next);
    await input.client.session.update({ sessionID: id, metadata });
    return { rootID: id, settings: next };
  });
}
