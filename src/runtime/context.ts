// FILE: src/runtime/context.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Assemble native resources, family policy and hooks. Drain every registration before releasing the lease, even on failure. Verify the requester and require a readable family root. Never migrate foreign roots or target foreign auxiliary sessions. Invalidate local request observations on moves, deletion and teardown.
//   PURPOSE: Acquire, share by exact plugin-context identity, and release the lifecycle-managed native runtime and the centralized native runtime (permission service selected between the in-process permission domain and the authenticated client, client, settings, config/model/auxiliary) consumed by every later native plugin, resolving session-owned family settings from the family root's metadata only for sessions owned by this runtime's location. Select the worker role from that family and preserve explicit worker and reviewer models.
//   SCOPE: Invalidate owned session state on native deletion. Context-identity reference-counted registries, per-acquisition idempotent leases, lazy authenticated-client caching, permission-service selection (the host's in-process permission domain when the context exposes a callable assert, the client-backed service otherwise), permission-service exposure, native model/agent overlay capture, default-model transform, config.updated reconfiguration, location-owned family-settings birth and resolution through host-verified lineage with read-modify-write metadata writes, one-shot creation reconciliation for host-created location-owned children that preserves an explicitly chosen creation-time model, session-deletion cache hygiene, cross-context coordination, the read-only context-inspection RPC, and idempotent teardown without stopping the host. No candidate staging, no dispatch guard, no family snapshot store, no service discovery until a client is requested, no location-only sharing, no global configuration singleton, and no V1 compatibility facade.
//   DEPENDS: [node:crypto, @opencode/plugin, src/lib/config-layers.ts, src/runtime/client.ts, src/runtime/coordination.ts, src/runtime/dispose.ts, src/runtime/family-policy.ts, src/runtime/context-inspection.ts, src/runtime/model-registry.ts, src/runtime/permissions.ts, src/runtime/session-settings.ts, src/runtime/snapshot-config.ts, src/runtime/types.ts]
//   LINKS: [M-NATIVE-RUNTIME, V-M-NATIVE-RUNTIME]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   acquireRuntime - Return a per-acquisition release lease for the runtime shared by one exact plugin context.
//   NativeSessionInfoLike - Structural native session info used for lineage and provenance.
//   NativeHookEvents - Structural native hook event map used by the shared runtime.
//   NativeSnapshotContext - Narrow structural native Plugin.Context used to acquire the shared runtime.
//   NativeRegistration - Releasable native registration handle.
//   NativeImportClient - Native client seam for parented imports.
//   NativeSnapshotRuntimeOptions - Optional injectable native boundaries for the shared runtime.
//   NativeSnapshotRuntime - Documented shared native runtime: client, permissions, family settings, auxiliary work, effective config, role override, refresh.
//   acquireNativeSnapshotRuntime - Acquire the shared native runtime for an actual Plugin.Context.
//   rebuildAgentBindings - Recompute agent bindings from a freshly read policy without trusting a cached vvoc-applied selection.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-003 - Initialize policy on real context or generate work, never inspection. Drain every owned registration.]
//   PREVIOUS: [C-SESSION-MOVE T-001 - Verify ownership from the live requesting session on every policy lookup; cache only stable lineage.]
//   PREVIOUS: [C-AGENT-SIMPLIFICATION T-002 - Resolve inherited worker bindings against family roles while respecting explicit worker and reviewer models.]
//   PREVIOUS: [Direct fix - Creation reconciliation now preserves an explicitly chosen creation-time model: a child whose model matches neither the recomputed policy binding nor the last captured native binding is skipped as an explicit choice (the subagent tool's model parameter), while children still carrying an agent policy selection keep adopting the family role model.]
//   PREVIOUS: [C-INPROCESS-PERMISSIONS T-003 - The managed runtime now selects its permission service between the context's in-process permission domain and the authenticated client, so permission work never requires client acquisition on hosts that expose the domain.]
//   PREVIOUS: [Direct fix - Session mutation, settings birth, and auxiliary work are now limited to sessions whose location matches this runtime; family roots stay native, and creation reconciliation compares the freshly read session model.]
//   PREVIOUS: [C-SESSION-OWNED-SETTINGS T-002 - Replaced the family-binding snapshot service and dispatch guard with session-owned settings: lazy root birth, lineage resolution, RMW metadata writes, one-shot creation reconciliation, and the legacy-binding migration.]
// END_CHANGE_SUMMARY

import { randomBytes } from "node:crypto";
import type { OpenCodeClient } from "@opencode/client";
import type { Plugin } from "@opencode/plugin";
import { loadEffectiveVvocConfig, readRawOpenCodeModelIntent } from "../lib/config-layers.js";
import {
  getBuiltInRoleBindings,
  isRoleReference,
  parseModelSelectionWithVariant,
  ROLE_REFERENCE_PREFIX,
} from "../lib/model-roles.js";
import { acquireNativeClient, nativeRuntimeDeps, type NativeClientAcquisition } from "./client.js";
import { nativeObjectId } from "./coordination.js";
import { createFamilyPolicy } from "./family-policy.js";
import { disposeAll } from "./dispose.js";
import { applyAgentPolicies } from "./model-registry.js";
import { resolvePermissionService } from "./permissions.js";
import {
  canonicalModelVariant,
  decodeSessionCreatedEvent,
  effectiveRuntimeConfig,
  isConfigUpdateEvent,
  parseRoleSelections,
} from "./snapshot-config.js";
import { registerContextInspectionRpc } from "./context-inspection.js";
import { RequestObservations } from "./request-observation.js";
import {
  INTERNAL_PRIMARY_AGENTS,
  isFamilyRootView,
  type FamilySettingsService,
  decodeClientSession,
  resolveSessionFamily,
} from "./session-settings.js";
import { createAuxiliaryService } from "./auxiliary.js";
import {
  RuntimeDisposedError,
  decodeAuxiliaryMetadata,
  decodeImportedSessionID,
  type AgentEditorLike,
  type AgentPolicyBinding,
  type AuxiliaryService,
  type EffectiveRuntimeConfig,
  type ModelEditorLike,
  type ModelSelection,
  type NativeRuntime,
  type NativeSessionImportPayload,
  type PermissionService,
  type RuntimeClient,
  type RuntimeContext,
  type RuntimeDeps,
  type RuntimeEvent,
  type RuntimeLease,
  type RuntimeLocation,
} from "./types.js";

// START_BLOCK_RUNTIME_REGISTRY
const runtimes = new Map<string, ManagedNativeRuntime<RuntimeContext, RuntimeClient>>();
/**
 * Registry key scopes sharing to one dependency instance and one exact plugin
 * context object. Same location is not the same plugin instance, so distinct
 * contexts never reuse another context's registrations; root aggregation shares
 * naturally because it passes the same context object.
 */
function registryKey(context: RuntimeContext, deps: object): string {
  return `${nativeObjectId(context)}:${nativeObjectId(deps)}`;
}
// END_BLOCK_RUNTIME_REGISTRY

// START_BLOCK_MANAGED_RUNTIME
class ManagedNativeRuntime<
  Context extends RuntimeContext,
  Client extends RuntimeClient,
> implements NativeRuntime<Context, Client> {
  readonly context: Context;
  readonly location: RuntimeLocation;
  readonly instanceId: string;
  readonly permissions: PermissionService;

  private readonly deps: RuntimeDeps<Client>;
  private readonly key: string;
  private readonly lifetime = new AbortController();
  private refs = 0;
  private disposed = false;
  private clientPromise: Promise<Client> | undefined;
  private clientHandle: NativeClientAcquisition<Client> | undefined;

  constructor(context: Context, deps: RuntimeDeps<Client>, key: string) {
    this.context = context;
    this.location = context.location;
    this.instanceId = randomBytes(16).toString("hex");
    this.deps = deps;
    this.key = key;
    // Hosts exposing the in-process permission domain (OpenCode >= 2.0.30)
    // evaluate permissions without any client acquisition, so private one-off
    // servers where the client cannot exist still guard effects; older hosts
    // keep the authenticated client-backed permission service.
    this.permissions = resolvePermissionService(
      context.permission,
      () => this.client(),
      this.lifetime.signal,
    );
  }

  client(): Promise<Client> {
    if (this.disposed) return Promise.reject(new RuntimeDisposedError());
    this.clientPromise ??= this.acquireClient();
    return this.clientPromise;
  }

  private async acquireClient(): Promise<Client> {
    try {
      const handle = await acquireNativeClient<Client>({
        context: this.context,
        deps: this.deps,
        instanceId: this.instanceId,
        lifetimeSignal: this.lifetime.signal,
      });
      if (this.disposed) {
        await handle.dispose();
        throw new RuntimeDisposedError();
      }
      this.clientHandle = handle;
      return handle.client;
    } catch (error) {
      this.clientPromise = undefined;
      throw error;
    }
  }

  retainRef(): void {
    if (this.disposed) throw new RuntimeDisposedError();
    this.refs += 1;
  }

  async releaseRef(): Promise<void> {
    if (this.disposed) return;
    this.refs -= 1;
    if (this.refs <= 0) await this.dispose();
  }

  async dispose(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    runtimes.delete(this.key);
    // Abort in-flight permission waits and the challenge before releasing registrations.
    this.lifetime.abort();
    const handle = this.clientHandle;
    this.clientHandle = undefined;
    this.clientPromise = undefined;
    if (handle !== undefined) await handle.dispose();
  }
}
// END_BLOCK_MANAGED_RUNTIME

// START_BLOCK_ACQUIRE_RUNTIME
/** Return a per-acquisition release lease for the runtime shared by one exact plugin context. */
export function acquireRuntime<Context extends RuntimeContext>(
  context: Context,
): RuntimeLease<Context, OpenCodeClient>;
export function acquireRuntime<Context extends RuntimeContext, Client extends RuntimeClient>(
  context: Context,
  deps: RuntimeDeps<Client>,
): RuntimeLease<Context, Client>;
export function acquireRuntime<Context extends RuntimeContext, Client extends RuntimeClient>(
  context: Context,
  deps?: RuntimeDeps<Client>,
): RuntimeLease<Context, Client> {
  // The no-dependency overload pins Client to the full native client; the cast bridges only that default.
  const resolvedDeps = (deps ?? nativeRuntimeDeps) as RuntimeDeps<Client>;
  const key = registryKey(context, resolvedDeps);

  let existing = runtimes.get(key);
  if (existing === undefined) {
    existing = new ManagedNativeRuntime(
      context,
      resolvedDeps,
      key,
    ) as unknown as ManagedNativeRuntime<RuntimeContext, RuntimeClient>;
    runtimes.set(key, existing);
  }
  const runtime = existing;
  runtime.retainRef();

  let released = false;
  const lease: RuntimeLease<Context, Client> = {
    // Same key implies the same context object and dependency instance, so the stored runtime matches the requested client type.
    runtime: runtime as unknown as NativeRuntime<Context, Client>,
    release: async () => {
      if (released) return;
      released = true;
      await runtime.releaseRef();
    },
  };
  return lease;
}
// END_BLOCK_ACQUIRE_RUNTIME

// START_BLOCK_NATIVE_RUNTIME
/** Structural native session info used for lineage and provenance. */
export interface NativeSessionInfoLike {
  readonly id: string;
  readonly parentID?: unknown;
  readonly fork?: { readonly sessionID: unknown } | undefined;
  readonly projectID?: unknown;
  readonly location?: { readonly directory: unknown } | undefined;
  readonly model?:
    | { readonly id: unknown; readonly providerID: unknown; readonly variant?: unknown }
    | undefined;
  readonly agent?: unknown;
  /** Host-persisted metadata; auxiliary children record their intended role here. */
  readonly metadata?: unknown;
}

/** Structural native hook events used by the shared runtime. */
export interface NativeHookEvents {
  generate: { readonly sessionID: string };
  context: { readonly sessionID: string; readonly agent?: string | undefined };
  title: { readonly sessionID: string; result?: string | undefined; messages?: unknown };
}

/**
 * Narrow structural native `Plugin.Context` used to acquire the shared
 * runtime. A real `Plugin.Context` satisfies it, so the runtime is keyed by the
 * actual context object and later plugins share one instance.
 */
export interface NativeSnapshotContext extends RuntimeContext {
  readonly agent: {
    transform(callback: (editor: AgentEditorLike) => void): Promise<NativeRegistration>;
    reload(): Promise<void>;
  };
  readonly model: {
    transform(callback: (editor: ModelEditorLike) => void): Promise<NativeRegistration>;
    reload(): Promise<void>;
  };
  readonly session: {
    get(input: { readonly sessionID: string }): Promise<NativeSessionInfoLike>;
    switchModel(input: {
      readonly sessionID: string;
      readonly model: {
        readonly id: string;
        readonly providerID: string;
        readonly variant?: string;
      };
    }): Promise<void>;
    /**
     * Host-persisted session update. Metadata is REPLACE of the whole map, so
     * callers must merge through the settings read-modify-write helper.
     */
    update(input: {
      readonly sessionID: string;
      readonly title?: string | undefined;
      readonly metadata?: Record<string, unknown> | undefined;
    }): Promise<void>;
    generate(input: {
      readonly sessionID: string;
      readonly prompt: string;
    }): Promise<{ readonly text: string }>;
    hook<Name extends keyof NativeHookEvents>(
      name: Name,
      callback: (event: NativeHookEvents[Name]) => void | Promise<void>,
    ): Promise<NativeRegistration>;
  };
  readonly event: {
    subscribe(options?: { readonly signal?: AbortSignal | undefined }): AsyncIterable<RuntimeEvent>;
  };
  /**
   * Native registered-tool domain, when the host exposes one. The read-only
   * context-inspection RPC uses `list()` to snapshot the registered catalog; it
   * never executes a tool. Optional so a context without a tool domain still
   * acquires a runtime and reports its catalog as unavailable.
   */
  readonly tool?: { list(): Promise<readonly unknown[]> } | undefined;
}

/** Releasable native registration. */
export interface NativeRegistration {
  dispose(): Promise<void> | void;
}

// Compile-time proof the pinned native Plugin.Context satisfies this seam.
type PluginContextSatisfiesNativeSnapshotContext = Plugin.Context extends NativeSnapshotContext
  ? true
  : never;
const pluginContextSeam: PluginContextSatisfiesNativeSnapshotContext = true;
void pluginContextSeam;

/** Only parented import requires the authenticated session client here. */
export interface NativeImportClient extends RuntimeClient {
  readonly session: {
    /** Import a parented session; returns the created native session info. */
    import(input: unknown, options?: unknown): Promise<unknown>;
  };
}

/** Optional injectable native boundaries for the shared runtime (tests only). */
export interface NativeSnapshotRuntimeOptions<Client extends NativeImportClient = OpenCodeClient> {
  readonly runtimeDeps?: RuntimeDeps<Client> | undefined;
  readonly now?: (() => number) | undefined;
}

/** Documented shared native runtime consumed by every later plugin. */
export interface NativeSnapshotRuntime<Client extends NativeImportClient = OpenCodeClient> {
  /** Forget session-local data without registering another host event pump. */
  onSessionDeleted(forget: (sessionID: string) => void): NativeRegistration;
  readonly observations: RequestObservations;
  /** Native runtime with lazy authenticated full client and resource permissions. */
  readonly runtime: NativeRuntime<NativeSnapshotContext, Client>;
  /** Session-owned family settings service (lazy birth, lineage resolution, projections). */
  readonly settings: FamilySettingsService;
  /** Family-settings-bound auxiliary generation (titles, compaction, Guardian). */
  readonly auxiliary: AuxiliaryService;
  /** Lazily authenticated same-instance full native client (genuine OpenCodeClient by default). */
  client(): Promise<Client>;
  /** Resource permission service bound to this runtime's client. */
  readonly permissions: PermissionService;
  /** Current effective vvoc configuration (live, never family-frozen). */
  effectiveConfig(): EffectiveRuntimeConfig;
  /** Enable or disable role overriding for newly created sessions without affecting resolution. */
  setRoleOverride(enabled: boolean): Promise<void>;
  /** Reload native transforms after role-override or config changes. */
  refresh(): Promise<void>;
  /** Last contained runtime failure, surfaced instead of being silently swallowed. */
  lastConfigError(): string | undefined;
  /** Idempotent per-lease release; disposes shared state only for the last lease. */
  release(): Promise<void>;
}

interface NativeRuntimeEntry {
  refs: number;
  disposed: boolean;
  readonly init: Promise<NativeSnapshotRuntime<NativeImportClient>>;
}

const nativeRuntimes = new Map<string, NativeRuntimeEntry>();

function toSelection(ref: unknown): ModelSelection | undefined {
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

function toRef(selection: ModelSelection): {
  id: string;
  providerID: string;
  variant?: string;
} {
  return {
    id: selection.modelID,
    providerID: selection.providerID,
    ...(selection.variant === undefined ? {} : { variant: selection.variant }),
  };
}

function toSessionView(info: NativeSessionInfoLike): import("./types.js").NativeSessionView {
  const model = toSelection(info.model);
  const parentID = info.parentID === undefined ? undefined : String(info.parentID);
  const forkSessionID = info.fork === undefined ? undefined : String(info.fork.sessionID);
  const locationDirectory =
    info.location === undefined ? undefined : String(info.location.directory);
  const agent = info.agent === undefined ? undefined : String(info.agent);
  const metadata = isRecord(info.metadata) ? info.metadata : undefined;
  return {
    id: info.id,
    ...(parentID === undefined ? {} : { parentID }),
    ...(forkSessionID === undefined ? {} : { forkSessionID }),
    ...(locationDirectory === undefined ? {} : { locationDirectory }),
    ...(agent === undefined ? {} : { agent }),
    ...(metadata === undefined ? {} : { metadata }),
    ...(model === undefined ? {} : { model }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

const PUMP_ERROR_MAX_CHARS = 500;
const PLACEHOLDER_TOKEN_RE = /__VVOC_SECRET_[A-Z_]+_[0-9a-f]{12}(?:_\d+)?__/g;

/**
 * Bounded, credential-safe diagnostic for one contained event-pump failure. The
 * raw thrown value is never stored verbatim: placeholder tokens are redacted and
 * the result is capped so an error carrying configuration text cannot leak or
 * grow without bound.
 */
function describePumpError(error: unknown): string {
  const raw =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === "string"
        ? error
        : "unknown error";
  const redacted = raw.replace(PLACEHOLDER_TOKEN_RE, "[redacted]");
  return redacted.length > PUMP_ERROR_MAX_CHARS
    ? `${redacted.slice(0, PUMP_ERROR_MAX_CHARS)}…`
    : redacted;
}

function extractTitleMessages(messages: unknown): ReadonlyArray<{ role: string; text: string }> {
  const extracted: Array<{ role: string; text: string }> = [];
  if (!Array.isArray(messages)) return extracted;
  for (const message of messages) {
    if (!isRecord(message)) continue;
    const role = typeof message.role === "string" ? message.role : "unknown";
    const text = extractMessageText(message.content);
    if (text.length > 0) extracted.push({ role, text });
  }
  return extracted;
}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const part of content) {
    if (typeof part === "string") {
      parts.push(part);
      continue;
    }
    if (!isRecord(part)) continue;
    if (typeof part.text === "string") parts.push(part.text);
  }
  return parts.join("\n");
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

function captureAgentBindings(
  editor: AgentEditorLike,
  config: EffectiveRuntimeConfig,
  previous: readonly AgentPolicyBinding[],
): AgentPolicyBinding[] {
  const roleModels = parseRoleSelections(config.roles);
  const rawAgents = config.rawIntent?.agents ?? {};
  const bindings = new Map<string, AgentPolicyBinding>();

  const record = (
    agentID: string,
    role: string | undefined,
    selection: ModelSelection | undefined,
  ): void => {
    bindings.set(agentID, {
      agentID,
      ...(role === undefined ? {} : { role }),
      ...(selection === undefined ? {} : { selection }),
    });
  };

  for (const agent of editor.list()) {
    const agentID = String(agent.id);
    const role = config.agentRoles[agentID];
    const literal = toSelection(agent.model);
    if (literal && (agentID === "vv-implementer" || agentID === "vv-reviewer")) {
      // Repeated transforms can see our own earlier selection. A native
      // literal not supplied by that policy is not an inherited role.
      const prior = previous.find((binding) => binding.agentID === agentID);
      if (!prior?.role || !sameModelSelection(literal, prior.selection)) {
        record(agentID, undefined, literal);
        continue;
      }
    }
    const selection = literal ?? (role === undefined ? undefined : roleModels[role]);
    record(agentID, role, selection);
  }
  // Raw OpenCode intent survives host normalization and overrides the native view.
  for (const [agentID, raw] of Object.entries(rawAgents)) {
    const resolved = resolveRawIntent(raw, roleModels);
    const native = bindings.get(agentID);
    record(agentID, resolved.role ?? native?.role, resolved.selection ?? native?.selection);
  }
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
  const rawAgents = config.rawIntent?.agents ?? {};
  const byAgent = new Map<string, AgentPolicyBinding>();
  for (const binding of cached) byAgent.set(binding.agentID, binding);
  for (const agentID of Object.keys(config.agentRoles)) {
    if (!byAgent.has(agentID)) byAgent.set(agentID, { agentID });
  }
  const result = new Map<string, AgentPolicyBinding>();
  for (const [agentID, binding] of byAgent) {
    const role = config.agentRoles[agentID] ?? binding.role;
    const roleSelection = role === undefined ? undefined : roleModels[role];
    // A role-managed agent's authority is the current role model; the cached
    // selection may already carry a vvoc-applied model from an older role set.
    const selection = roleSelection ?? binding.selection;
    result.set(agentID, {
      agentID,
      ...(role === undefined ? {} : { role }),
      ...(selection === undefined ? {} : { selection }),
    });
  }
  for (const [agentID, raw] of Object.entries(rawAgents)) {
    const resolved = resolveRawIntent(raw, roleModels);
    const native = result.get(agentID) ?? byAgent.get(agentID);
    const role = resolved.role ?? native?.role;
    const selection = resolved.selection ?? native?.selection;
    result.set(agentID, {
      agentID,
      ...(role === undefined ? {} : { role }),
      ...(selection === undefined ? {} : { selection }),
    });
  }
  return [...result.values()];
}
// END_BLOCK_NATIVE_RUNTIME

// START_BLOCK_RUNTIME_INITIALIZATION
function initializeNativeSnapshotRuntime<Client extends NativeImportClient>(
  ctx: NativeSnapshotContext,
  options: NativeSnapshotRuntimeOptions<Client> | undefined,
): Promise<NativeSnapshotRuntime<Client>> {
  return (async () => {
    const runtimeLease =
      options?.runtimeDeps === undefined
        ? (acquireRuntime(ctx) as unknown as RuntimeLease<NativeSnapshotContext, Client>)
        : acquireRuntime(ctx, options.runtimeDeps);
    const runtime = runtimeLease.runtime;
    const observations = new RequestObservations();
    const onDelete = new Set<(id: string) => void>();
    const owned: NativeRegistration[] = [];
    const lifecycle = new AbortController();
    let runtimeReleased = false;
    const releaseRuntime = async (): Promise<void> => {
      if (runtimeReleased) return;
      runtimeReleased = true;
      lifecycle.abort();
      observations.clear();
      onDelete.clear();
      await disposeAll([
        () => runtimeLease.release(),
        ...owned.splice(0).map((registration) => () => registration.dispose()),
      ]);
    };

    try {
      /**
       * Structural host session read used by lineage resolution, birth, and
       * migration. Returns the checked session view shape.
       */
      const readSession = async (
        sessionID: string,
      ): Promise<import("./types.js").NativeSessionView> =>
        toSessionView(await ctx.session.get({ sessionID }));

      const ownsDirectory = (directory: string | undefined): boolean =>
        directory === undefined || directory === ctx.location.directory;

      const readConfig = async (
        directory: string,
        previous: AgentPolicyBinding[],
      ): Promise<EffectiveRuntimeConfig> => {
        const vvoc = effectiveRuntimeConfig(await loadEffectiveVvocConfig({ cwd: directory }));
        const rawIntent = await readRawOpenCodeModelIntent(directory);
        // Bindings are recomputed from THIS read's roles + raw intent + the cached
        // genuine native literals, so a fresh vvoc role is reflected without trusting
        // a selection vvoc previously applied to the native agent entry.
        const agentBindings = rebuildAgentBindings(previous, {
          ...vvoc,
          ...(rawIntent === undefined ? {} : { rawIntent }),
        });
        return {
          ...vvoc,
          ...(rawIntent === undefined ? {} : { rawIntent }),
          agentBindings,
        };
      };

      // Initialize the live config with raw OpenCode intent before any transform runs.
      const state = {
        config: await readConfig(ctx.location.directory, []),
        agentBindings: [] as AgentPolicyBinding[],
        roleOverride: false,
        configError: undefined as string | undefined,
      };

      /**
       * Create a real parented auxiliary child through the authenticated full
       * client's `session.import`. The child carries host-owned metadata naming
       * its intended workload role, so its selection is recoverable after restart
       * without an ephemeral in-process exemption.
       */
      const importAuxiliaryChild = async (input: {
        parentID: string;
        locationDirectory: string;
        title: string;
        kind: "title" | "compaction" | "generate";
        role?: string | undefined;
        model: ModelSelection;
        agent?: string | undefined;
      }): Promise<{ readonly sessionID: string }> => {
        const client = await runtime.client();
        const parent = await ctx.session.get({ sessionID: input.parentID });
        if (
          !ownsDirectory(toSessionView(parent).locationDirectory) ||
          !ownsDirectory(input.locationDirectory)
        ) {
          throw new Error("Auxiliary parent moved before import.");
        }
        const projectID = parent.projectID === undefined ? "" : String(parent.projectID);
        if (projectID.length === 0) {
          throw new Error("Auxiliary child import requires the parent session project id.");
        }
        const sessionID = `ses_${randomBytes(16).toString("hex")}`;
        const now = Date.now();
        const payload: NativeSessionImportPayload = {
          info: {
            id: sessionID,
            parentID: input.parentID,
            projectID,
            ...(input.agent === undefined ? {} : { agent: input.agent }),
            model: {
              id: input.model.modelID,
              providerID: input.model.providerID,
              ...(input.model.variant === undefined ? {} : { variant: input.model.variant }),
            },
            cost: 0,
            tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
            time: { created: now, updated: now },
            title: input.title,
            location: { directory: input.locationDirectory },
            metadata: {
              vvocAuxiliary: {
                kind: input.kind,
                ...(input.role === undefined ? {} : { role: input.role }),
              },
            },
            // Conservative: the auxiliary child needs generation, never tools.
            permissions: [{ action: "*", resource: "*", effect: "deny" }],
          },
          messages: [],
          location: { directory: input.locationDirectory },
        };
        const imported = await client.session.import(payload);
        const importedID = decodeImportedSessionID(imported);
        if (importedID === undefined || importedID !== sessionID) {
          throw new Error("Native session import did not return the expected auxiliary child id.");
        }
        // The parent binding must be durable before the child is used.
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const view = toSessionView(await ctx.session.get({ sessionID }));
          if (view.parentID === input.parentID) return { sessionID };
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        throw new Error("Imported auxiliary child did not persist its parent lineage.");
      };

      const { configFor, inspect, readOnly } = await createFamilyPolicy({
        projectID: ctx.location.project.id,
        readSession,
        ownsDirectory,
        config: () => state.config,
        freshConfig: () => readConfig(ctx.location.directory, state.agentBindings),
        update: (sessionID, metadata) => ctx.session.update({ sessionID, metadata }),
        diagnostic: (message) => {
          state.configError = message;
        },
      });
      const reconciledChildren = new Set<string>();

      /**
       * One-shot creation reconciliation: a host-created child of a role-managed
       * family adopts the family's role model exactly once at creation, but only
       * while it still carries its agent's current policy selection. Any other
       * model was chosen explicitly at creation (the host applies the subagent
       * tool's `model` parameter before this event fires), and an explicit
       * choice is never touched — at creation or after it.
       */
      const reconcileCreatedChild = async (created: {
        readonly sessionID: string;
        readonly locationDirectory?: string | undefined;
      }): Promise<void> => {
        if (!state.roleOverride) return;
        if (reconciledChildren.has(created.sessionID)) return;
        // The host delivers every location's creation event to every runtime.
        // Only the runtime that owns the session's directory may touch it.
        if (!ownsDirectory(created.locationDirectory)) return;
        const view = await readSession(created.sessionID).catch(() => undefined);
        if (view === undefined) return;
        if (!ownsDirectory(view.locationDirectory)) return;
        // A family root's model is native and is never switched or validated;
        // role application at creation targets host-created children only.
        if (isFamilyRootView(view)) return;
        const auxiliary = decodeAuxiliaryMetadata(view.metadata);
        if (auxiliary !== undefined) return;
        if (view.agent !== undefined && INTERNAL_PRIMARY_AGENTS.has(view.agent)) return;
        if (view.agent === undefined) return;
        const liveRole = state.config.agentRoles[view.agent];
        if (liveRole === undefined) return;
        if (view.agent === "vv-implementer" || view.agent === "vv-reviewer") {
          if (state.config.rawIntent?.agents[view.agent] !== undefined) return;
          const native = state.agentBindings.find((binding) => binding.agentID === view.agent);
          if (native?.selection && native.role === undefined) return;
        }
        const settings = await configFor(created.sessionID);
        if (settings === undefined) return;
        const role =
          view.agent === "vv-implementer"
            ? getBuiltInRoleBindings(settings.roleModels).managedAgents["vv-implementer"]
            : liveRole;
        const expected = settings.roleModels[role];
        if (expected === undefined) return;
        // Compare against the freshly read session, not the creation event:
        // another runtime may already have applied the expected selection.
        if (sameModelSelection(view.model, expected)) return;
        // Explicit-choice guard: reconcile only a child whose model is still
        // attributable to a vvoc-known agent policy — the binding recomputed
        // from the current config or the last captured native binding. A model
        // matching neither was selected explicitly by the caller at creation
        // (the host applies such choices before this event fires), and that
        // explicit choice wins over role reconciliation.
        const inherited = (bindings: ReadonlyArray<AgentPolicyBinding> | undefined): boolean => {
          const binding = bindings?.find((entry) => entry.agentID === view.agent);
          return sameModelSelection(view.model, binding?.selection);
        };
        if (!inherited(state.config.agentBindings) && !inherited(state.agentBindings)) {
          reconciledChildren.add(created.sessionID);
          return;
        }
        reconciledChildren.add(created.sessionID);
        // Resolving policy may have waited for a concurrent family writer.
        const latest = await readSession(created.sessionID);
        if (
          lifecycle.signal.aborted ||
          latest.id !== created.sessionID ||
          !ownsDirectory(latest.locationDirectory) ||
          latest.agent !== view.agent ||
          latest.parentID !== view.parentID ||
          latest.forkSessionID !== view.forkSessionID ||
          !sameModelSelection(latest.model, view.model) ||
          decodeAuxiliaryMetadata(latest.metadata)
        )
          return;
        await ctx.session.switchModel({ sessionID: created.sessionID, model: toRef(expected) });
      };

      const modelTransform = (editor: ModelEditorLike): void => {
        if (!state.roleOverride) return;
        const defaultRole = parseRoleSelections(state.config.roles).default;
        if (defaultRole !== undefined) {
          editor.default.set(defaultRole.providerID, defaultRole.modelID);
        }
      };
      // The agent transform applies role policies to agent definitions, so
      // newly created sessions resolve their role model natively at creation.
      const agentTransform = (editor: AgentEditorLike): void => {
        state.agentBindings = captureAgentBindings(editor, state.config, state.agentBindings);
        if (state.roleOverride) {
          applyAgentPolicies(editor, state.agentBindings);
        }
      };

      // Eager transforms support setup. Register a second pair after activation
      // so later plugins cannot inadvertently replace the selected role.
      const reload = async () => {
        await ctx.model.reload();
        await ctx.agent.reload();
      };
      const registerTransforms = async () => {
        for (const acquire of [
          () => ctx.model.transform(modelTransform),
          () => ctx.agent.transform(agentTransform),
        ]) {
          if (runtimeReleased) return;
          const registration = await acquire();
          if (runtimeReleased) {
            await registration.dispose();
            return;
          }
          owned.push(registration);
        }
        await reload();
      };
      let suffix: Promise<void> | undefined;

      const rawSmallModel = state.config.rawIntent?.smallModel;
      const smallModelRole =
        rawSmallModel !== undefined && isRoleReference(rawSmallModel)
          ? rawSmallModel.trim().slice(ROLE_REFERENCE_PREFIX.length)
          : getBuiltInRoleBindings().opencodeDefaults.smallModel;
      const auxiliary = createAuxiliaryService({
        policy: configFor,
        ownsChild: async (sessionID, familyId, kind) => {
          const child = await readSession(sessionID).catch(() => undefined);
          return (
            child?.parentID === familyId &&
            ownsDirectory(child.locationDirectory) &&
            decodeAuxiliaryMetadata(child.metadata)?.kind === kind
          );
        },
        session: {
          create: importAuxiliaryChild,
          switchModel: async ({ sessionID, model }) => {
            await ctx.session.switchModel({ sessionID, model: toRef(model) });
          },
          generate: (input) => ctx.session.generate(input),
        },
        fallbackDirectory: ctx.location.directory,
      });

      owned.push(
        await ctx.session.hook("title", async (event) => {
          const title = await auxiliary.title({
            sessionID: event.sessionID,
            result: event.result,
            messages: extractTitleMessages(event.messages),
            role: smallModelRole,
          });
          if (title !== undefined && event.result !== title) {
            event.result = title;
          }
        }),
      );

      // Native generate skips the normal context hook. It is work, not a probe.
      owned.push(
        await ctx.session.hook("generate", async ({ sessionID }) => {
          if (!runtimeReleased) await configFor(sessionID);
        }),
      );
      // Lazy settings birth on the first context hook of a session. The hook is
      // fail-soft: resolution problems never fail a model request, and plugin
      // consumers resolve independently anyway.
      owned.push(
        await ctx.session.hook("context", async (event) => {
          try {
            await (suffix ??= registerTransforms());
            if (!runtimeReleased) await configFor(event.sessionID);
          } catch {
            // Never fail a model request from settings work.
          }
        }),
      );

      // One native event pump: creation reconciliation and config refresh share a
      // single subscription. Failures are contained per event so later updates
      // still recover runtime health.
      const pump = (async () => {
        try {
          for await (const event of ctx.event.subscribe({ signal: lifecycle.signal })) {
            try {
              const created = decodeSessionCreatedEvent(event);
              if (created !== undefined) {
                await reconcileCreatedChild(created);
              }
              if (isConfigUpdateEvent(event)) {
                // Assign only after a fully successful read so a partially read
                // invalid config never becomes the mutable current config that
                // consumers consult; a successful read also clears the last
                // contained failure.
                state.config = await readConfig(ctx.location.directory, state.agentBindings);
                state.configError = undefined;
              }
              if (
                (event.type === "session.deleted" || event.type === "session.moved") &&
                isRecord(event.data) &&
                typeof event.data.sessionID === "string"
              ) {
                observations.delete(event.data.sessionID);
              }
              if (event.type === "session.deleted" && isRecord(event.data)) {
                const sessionID = event.data.sessionID;
                if (typeof sessionID === "string") {
                  reconciledChildren.delete(sessionID);
                  auxiliary.forgetFamily(sessionID);
                  for (const forget of onDelete) forget(sessionID);
                }
              }
            } catch (error) {
              // Contain one event's failure and keep observing later events.
              state.configError = describePumpError(error);
            }
          }
        } catch (error) {
          // A closed/failed native stream is recorded, never silently swallowed.
          // There is no reconnect loop: cleanup aborts the subscription.
          state.configError = describePumpError(error);
        }
      })();
      void pump;

      await registerTransforms();

      // Read-only native context-inspection RPC: projects the registered tool
      // catalog and an allowlisted family/current-runtime policy for the TUI.
      // Owned by this runtime's cleanup; it disposes only its own registration.
      owned.push(
        await registerContextInspectionRpc(
          {
            location: ctx.location,
            rpc: ctx.rpc,
            ...(ctx.tool === undefined ? {} : { tool: ctx.tool }),
            session: { get: (input) => ctx.session.get(input) },
          },
          {
            policy: async (sessionID, raw) => {
              const requester = decodeClientSession(raw);
              return requester?.id === sessionID ? inspect(requester) : undefined;
            },
            observation: (sessionID) => observations.get(sessionID),
            currentConfig: () => state.config,
            ...(options?.now === undefined ? {} : { now: options.now }),
          },
        ),
      );

      return {
        runtime,
        observations,
        onSessionDeleted(forget) {
          onDelete.add(forget);
          return {
            dispose() {
              onDelete.delete(forget);
            },
          };
        },
        settings: {
          configFor,
          readOnly,
          familyOf: async (sessionID) =>
            (await resolveSessionFamily({ sessionID, readSession })).id,
        },
        auxiliary,
        client: () => runtime.client(),
        permissions: runtime.permissions,
        effectiveConfig: () => state.config,
        async setRoleOverride(enabled) {
          state.roleOverride = enabled;
          await reload();
        },
        refresh: reload,
        lastConfigError: () => state.configError,
        release: releaseRuntime,
      };
    } catch (error) {
      // Initialization failure must unwind every acquired resource and permit retry.
      await releaseRuntime().catch(() => undefined);
      throw error;
    }
  })();
}

/** Acquire the shared native runtime for an actual `Plugin.Context`. */
export async function acquireNativeSnapshotRuntime<
  Client extends NativeImportClient = OpenCodeClient,
>(
  ctx: NativeSnapshotContext,
  options?: NativeSnapshotRuntimeOptions<Client>,
): Promise<NativeSnapshotRuntime<Client>> {
  const key = registryKey(ctx, options?.runtimeDeps ?? nativeRuntimeDeps);
  let entry = nativeRuntimes.get(key);
  if (entry === undefined) {
    const init = initializeNativeSnapshotRuntime(
      ctx,
      options as unknown as NativeSnapshotRuntimeOptions<NativeImportClient> | undefined,
    ) as Promise<NativeSnapshotRuntime<NativeImportClient>>;
    entry = { refs: 0, disposed: false, init };
    nativeRuntimes.set(key, entry);
    void init.catch(() => {
      // A failed initialization must not poison the registry; allow a clean retry.
      if (nativeRuntimes.get(key) === entry) nativeRuntimes.delete(key);
    });
  }
  entry.refs += 1;
  const owned = entry;
  const runtime = await owned.init;
  // The registry erases the client type; the key includes the injected dependency identity.
  const typed = runtime as unknown as NativeSnapshotRuntime<Client>;
  let released = false;
  return {
    ...typed,
    async release() {
      if (released) return;
      released = true;
      await releaseNativeSnapshotRuntime(key, owned);
    },
  };
}

async function releaseNativeSnapshotRuntime(key: string, entry: NativeRuntimeEntry): Promise<void> {
  if (entry.disposed) return;
  entry.refs -= 1;
  if (entry.refs > 0) return;
  entry.disposed = true;
  nativeRuntimes.delete(key);
  const runtime = await entry.init;
  await runtime.release();
}
// END_BLOCK_RUNTIME_INITIALIZATION
