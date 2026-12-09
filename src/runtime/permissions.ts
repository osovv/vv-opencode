// FILE: src/runtime/permissions.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Gate resource-specific side effects on the host's native permission lifecycle, awaiting a terminal allow before the caller's effect runs: in-process through the plugin-context permission domain (assert driving the same lifecycle the native tools use) whenever the host exposes it, and over the authenticated client's session permission create/get/reply API with a live event transport otherwise.
//   SCOPE: In-process permission request construction and await over the structural permission domain, host failure envelope unwrapping with typed denial mapping (policy denial, plain rejection, rejection with feedback), caller and runtime-lifetime cancellation racing with best-effort pending-request rejection matched by tool-call source identity, late cancellation recheck before the guarded effect, plus the client-backed flow (native request construction after the live event transport reports server.connected, same-session pending reconciliation, live terminal-reply decoding with bounded readiness, rejection/abort/disconnect semantics, and best-effort pending-request cleanup) and the feature-detecting service selector. Never implements a no-op ask or unconditional allow, never reads credentials, and never starts or stops the host.
//   DEPENDS: [src/runtime/types.ts]
//   LINKS: [M-NATIVE-RUNTIME, V-M-NATIVE-RUNTIME]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   DEFAULT_PERMISSION_READINESS_TIMEOUT_MS - Default bound for waiting on the native event transport handshake.
//   PermissionDeniedError - Terminal rejection or identity mismatch stopped the effect.
//   PermissionAbortedError - The permission request ended without a terminal reply or was cancelled, so the effect did not run.
//   createPermissionService - Build the awaited resource permission service for an authenticated runtime client.
//   createInProcessPermissionService - Build the awaited permission service over the in-process permission domain.
//   resolvePermissionService - Feature-detect the in-process domain and select the matching service.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-INPROCESS-PERMISSIONS T-002 - Added the in-process permission service over the plugin-context domain (typed denial mapping, abort racing with source-identity pending rejection) and the feature-detecting selector; the client-backed service is unchanged for hosts without the domain.]
//   PREVIOUS: [C-OPENCODE-V2-NATIVE T-001 - Wait for genuine server.connected before creating the request and recheck cancellation immediately before the guarded effect.]
// END_CHANGE_SUMMARY

import {
  PERMISSION_REPLIED_EVENT,
  SERVER_CONNECTED_EVENT,
  type PermissionCreateInput,
  type PermissionDecision,
  type PermissionRequestOptions,
  type PermissionService,
  type ResourcePermissionRequest,
  type RuntimeClient,
  type RuntimeEvent,
  type RuntimePermissionAssertInput,
  type RuntimePermissionDomain,
} from "./types.js";

/** Default bound for waiting on the native event transport handshake. */
export const DEFAULT_PERMISSION_READINESS_TIMEOUT_MS = 15_000;

/** Terminal rejection or identity mismatch stopped the effect. */
export class PermissionDeniedError extends Error {
  readonly code = "PERMISSION_DENIED";

  constructor(action: string, reason = "denied") {
    super(`Permission ${reason} for action ${action}.`);
    this.name = "PermissionDeniedError";
  }
}

/** The permission request ended without a terminal reply or was cancelled, so the effect did not run. */
export class PermissionAbortedError extends Error {
  readonly code = "PERMISSION_ABORTED";

  constructor(reason: string) {
    super(`Permission request did not resolve: ${reason}.`);
    this.name = "PermissionAbortedError";
  }
}

// START_BLOCK_SIGNAL_LINKING
/** Link cancellation sources to one per-request controller and return a listener cleanup. */
function linkAbort(
  sources: ReadonlyArray<AbortSignal | undefined>,
  controller: AbortController,
): () => void {
  const onAbort = () => controller.abort();
  const attached: Array<AbortSignal> = [];
  for (const source of sources) {
    if (source === undefined) continue;
    if (source.aborted) {
      controller.abort();
      break;
    }
    source.addEventListener("abort", onAbort, { once: true });
    attached.push(source);
  }
  return () => {
    for (const source of attached) source.removeEventListener("abort", onAbort);
  };
}

/** True when any cancellation source already fired. */
function isAborted(sources: ReadonlyArray<AbortSignal | undefined>): boolean {
  return sources.some((source) => source?.aborted === true);
}
// END_BLOCK_SIGNAL_LINKING

// START_BLOCK_INPROCESS_INPUT
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Project a resource permission request onto the in-process domain's encoded input shape. */
function toAssertInput(input: ResourcePermissionRequest): RuntimePermissionAssertInput {
  return {
    sessionID: input.sessionID,
    action: input.action,
    resources: input.resources,
    ...(input.save === undefined ? {} : { save: input.save }),
    ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
    ...(input.source === undefined ? {} : { source: input.source }),
    ...(input.agent === undefined ? {} : { agent: input.agent }),
  };
}

/**
 * Unwrap the Tool.Error envelope a host may wrap permission failures in. Plain
 * declines and unknown failures pass through unchanged.
 */
function permissionFailure(error: unknown): unknown {
  if (!isRecord(error)) return error;
  if (error._tag === "Tool.Error" && isRecord(error.error)) return error.error;
  return error;
}

/**
 * Classify an in-process assert failure as a typed denial, or undefined when
 * the shape is not a known denial so the failure propagates unchanged.
 * Shapes were pinned against a live host: policy denial arrives as a Tool.Error
 * wrapping Permission.BlockedError, a plain user rejection as a raw
 * Permission.DeclinedError, and a rejection with feedback as a Tool.Error
 * wrapping Permission.CorrectedError.
 */
function denialFor(error: unknown, action: string): PermissionDeniedError | undefined {
  const failure = permissionFailure(error);
  if (!isRecord(failure)) return undefined;
  const tag = typeof failure._tag === "string" ? failure._tag : undefined;
  if (tag === "Permission.BlockedError") {
    const reason =
      typeof failure.reason === "string" && failure.reason.length > 0
        ? failure.reason
        : typeof failure.message === "string" && failure.message.length > 0
          ? failure.message
          : undefined;
    return new PermissionDeniedError(action, reason);
  }
  if (tag === "Permission.DeclinedError") return new PermissionDeniedError(action, "rejected");
  if (tag === "Permission.CorrectedError") {
    const feedback =
      typeof failure.feedback === "string" && failure.feedback.length > 0
        ? failure.feedback
        : typeof failure.message === "string" && failure.message.length > 0
          ? failure.message
          : undefined;
    return new PermissionDeniedError(
      action,
      feedback === undefined ? "rejected" : `rejected: ${feedback}`,
    );
  }
  return undefined;
}
// END_BLOCK_INPROCESS_INPUT

// START_BLOCK_INPROCESS_ABORT
/** Promise that settles when the per-request linked signal aborts. */
function abortWaiter(signal: AbortSignal): Promise<"aborted"> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve("aborted");
      return;
    }
    const onAbort = () => resolve("aborted");
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function sameResources(left: ReadonlyArray<string>, right: ReadonlyArray<string>): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/**
 * Best-effort reject of this request's still-pending host request: list the
 * session's pending requests, match by the tool-call source identity when the
 * request carries one (falling back to sourceless action and resource
 * equality), and reply with a reject. Any failure is swallowed: the abort
 * semantics already hold and the host settles orphaned requests itself.
 */
async function rejectPendingRequest(
  domain: RuntimePermissionDomain,
  input: ResourcePermissionRequest,
): Promise<void> {
  try {
    const pending = await domain.list({ sessionID: input.sessionID });
    const match = pending.find((request) =>
      input.source === undefined
        ? request.source === undefined &&
          request.action === input.action &&
          sameResources(request.resources, input.resources)
        : request.source?.id === input.source.id,
    );
    if (match === undefined) return;
    await domain.reply({ sessionID: input.sessionID, requestID: match.id, decision: "reject" });
  } catch {
    // Best-effort cleanup only; never mask the acquisition or abort outcome.
  }
}
// END_BLOCK_INPROCESS_ABORT

// START_BLOCK_INPROCESS_SERVICE
/**
 * Build the awaited resource permission service over the in-process
 * permission domain. The host's assert drives the native lifecycle (rules,
 * saved approvals, the permission.evaluate plugin hook, and a real awaited
 * user prompt), so this works in every host process shape, including private
 * one-off servers the authenticated client can never reach. Denials reject
 * with `PermissionDeniedError`; unknown failures propagate unchanged; caller
 * or runtime-lifetime abort races the await, rejects the still-pending host
 * request best-effort, and never runs the guarded effect.
 */
export function createInProcessPermissionService(
  domain: RuntimePermissionDomain,
  lifetimeSignal: AbortSignal,
): PermissionService {
  type AssertOutcome =
    | { readonly kind: "allowed" }
    | { readonly kind: "denied"; readonly error: PermissionDeniedError }
    | { readonly kind: "failed"; readonly error: unknown };

  const settleAssert = (assertPromise: Promise<void>, action: string): Promise<AssertOutcome> =>
    assertPromise.then(
      () => ({ kind: "allowed" as const }),
      (error: unknown) => {
        const denied = denialFor(error, action);
        return denied === undefined
          ? { kind: "failed" as const, error }
          : { kind: "denied" as const, error: denied };
      },
    );

  const request = async (
    input: ResourcePermissionRequest,
    options?: PermissionRequestOptions,
  ): Promise<PermissionDecision> => {
    const controller = new AbortController();
    const unlink = linkAbort([options?.signal, lifetimeSignal], controller);
    try {
      if (controller.signal.aborted)
        throw new PermissionAbortedError("aborted before the request was created");
      const outcome = await Promise.race([
        settleAssert(domain.assert(toAssertInput(input)), input.action),
        abortWaiter(controller.signal),
      ]);
      if (outcome === "aborted") {
        await rejectPendingRequest(domain, input);
        throw new PermissionAbortedError("aborted");
      }
      if (outcome.kind === "allowed") {
        // Cancellation may have landed between the terminal allow and the return.
        if (controller.signal.aborted) {
          throw new PermissionAbortedError("aborted after the permission was granted");
        }
        return "allow";
      }
      throw outcome.error;
    } finally {
      unlink();
    }
  };

  const guard = async <T>(
    input: ResourcePermissionRequest,
    effect: () => Promise<T> | T,
    options?: PermissionRequestOptions,
  ): Promise<T> => {
    await request(input, options);
    // A denial rejects inside request; a terminal allow rechecks cancellation before the effect.
    if (isAborted([options?.signal, lifetimeSignal])) {
      throw new PermissionAbortedError("aborted after the permission was granted");
    }
    return await effect();
  };

  return { request, guard };
}
// END_BLOCK_INPROCESS_SERVICE

// START_BLOCK_SERVICE_SELECTION
/**
 * Select the permission service for one runtime: the in-process lifecycle when
 * the plugin context exposes a callable permission domain `assert` (OpenCode
 * >= 2.0.30, every host shape including private one-off servers), and the
 * unchanged authenticated-client service otherwise.
 */
export function resolvePermissionService(
  permission: RuntimePermissionDomain | undefined,
  getClient: () => Promise<RuntimeClient>,
  lifetimeSignal: AbortSignal,
): PermissionService {
  if (permission !== undefined && typeof permission.assert === "function") {
    return createInProcessPermissionService(permission, lifetimeSignal);
  }
  return createPermissionService(getClient, lifetimeSignal);
}
// END_BLOCK_SERVICE_SELECTION

// START_BLOCK_EVENT_READING
type EventReadOutcome =
  | { readonly kind: "value"; readonly value: IteratorResult<RuntimeEvent> }
  | { readonly kind: "error"; readonly error: unknown };

function readEvent(iterator: AsyncIterator<RuntimeEvent>): Promise<EventReadOutcome> {
  return iterator.next().then(
    (value) => ({ kind: "value" as const, value }),
    (error: unknown) => ({ kind: "error" as const, error }),
  );
}

type AsyncEventIterator = AsyncIterator<RuntimeEvent>;

/** Read one event, bounded by an absolute deadline; never leaves an unhandled rejection behind. */
async function readWithDeadline(
  iterator: AsyncEventIterator,
  expiresAt: number,
): Promise<EventReadOutcome | "timeout"> {
  const remaining = expiresAt - Date.now();
  if (remaining <= 0) return "timeout";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), remaining);
  });
  try {
    return await Promise.race([readEvent(iterator), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * Wait until the native event transport reports server.connected. The shared
 * SSE client connects lazily, so a terminal reply published before the
 * handshake completes would be lost forever. Unrelated pre-handshake events are
 * skipped; cancellation, disconnect, and a bounded deadline all fail closed.
 */
async function waitForTransportReady(
  iterator: AsyncEventIterator,
  signal: AbortSignal,
  readinessTimeoutMs: number,
): Promise<void> {
  const expiresAt = Date.now() + readinessTimeoutMs;
  for (;;) {
    const outcome = await readWithDeadline(iterator, expiresAt);
    if (outcome === "timeout") {
      if (signal.aborted) throw new PermissionAbortedError("aborted");
      throw new PermissionAbortedError("the native event transport was not ready in time");
    }
    if (outcome.kind === "error") {
      if (signal.aborted) throw new PermissionAbortedError("aborted");
      throw new PermissionAbortedError("the native event stream failed before it was ready");
    }
    if (outcome.value.done) {
      if (signal.aborted) throw new PermissionAbortedError("aborted");
      throw new PermissionAbortedError("the native event stream closed before it was ready");
    }
    if (outcome.value.value.type === SERVER_CONNECTED_EVENT) return;
  }
}
// END_BLOCK_EVENT_READING

// START_BLOCK_REQUEST_INPUT
function toCreateInput(input: ResourcePermissionRequest): PermissionCreateInput {
  return {
    sessionID: input.sessionID,
    action: input.action,
    resources: input.resources,
    ...(input.save === undefined ? {} : { save: input.save }),
    ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
    ...(input.source === undefined ? {} : { source: input.source }),
    ...(input.agent === undefined ? {} : { agent: input.agent }),
  };
}

function decodeReply(
  event: RuntimeEvent,
  sessionID: string,
  requestID: string,
): PermissionDecision | undefined {
  if (event.type !== PERMISSION_REPLIED_EVENT) return undefined;
  const data = event.data;
  if (typeof data !== "object" || data === null) return undefined;
  const record = data as Record<string, unknown>;
  if (record.sessionID !== sessionID || record.requestID !== requestID) return undefined;
  const reply = record.reply;
  if (reply === "once" || reply === "always") return "allow";
  if (reply === "reject") return "deny";
  return undefined;
}

async function reconcilePending(
  client: RuntimeClient,
  request: ResourcePermissionRequest,
  requestID: string,
  signal: AbortSignal,
): Promise<void> {
  let pending;
  try {
    pending = await client.permission.get({ sessionID: request.sessionID, requestID }, { signal });
  } catch {
    // The request may already be resolved or refused; the live reply stream stays authoritative.
    return;
  }
  if (pending.id !== requestID || pending.sessionID !== request.sessionID) {
    throw new PermissionDeniedError(request.action, "identity mismatch");
  }
}

async function rejectPending(
  client: RuntimeClient,
  sessionID: string,
  requestID: string,
): Promise<void> {
  try {
    await client.permission.reply({ sessionID, requestID, decision: "reject" });
  } catch {
    // The request may already be resolved; abort semantics still hold.
  }
}

async function requestDecision(
  client: RuntimeClient,
  request: ResourcePermissionRequest,
  signal: AbortSignal,
  readinessTimeoutMs: number,
): Promise<PermissionDecision> {
  if (signal.aborted) throw new PermissionAbortedError("aborted before the request was created");

  const iterator: AsyncEventIterator = client.event.subscribe({ signal })[Symbol.asyncIterator]();
  try {
    // Establish the live transport before creating the request, or an instant auto-review reply is lost.
    await waitForTransportReady(iterator, signal, readinessTimeoutMs);
    if (signal.aborted) throw new PermissionAbortedError("aborted before the request was created");

    let created;
    try {
      created = await client.permission.create(toCreateInput(request), { signal });
    } catch (cause) {
      if (signal.aborted) throw new PermissionAbortedError("aborted while creating the request");
      throw cause;
    }
    if (created.effect === "allow") {
      if (signal.aborted)
        throw new PermissionAbortedError("aborted after the permission was granted");
      return "allow";
    }
    if (created.effect === "deny") return "deny";

    await reconcilePending(client, request, created.id, signal);
    for (;;) {
      const outcome = await readEvent(iterator);
      if (outcome.kind === "error") {
        if (signal.aborted) {
          await rejectPending(client, request.sessionID, created.id);
          throw new PermissionAbortedError("aborted");
        }
        throw new PermissionAbortedError("the permission event stream failed");
      }
      if (outcome.value.done) {
        if (signal.aborted) {
          await rejectPending(client, request.sessionID, created.id);
          throw new PermissionAbortedError("aborted");
        }
        throw new PermissionAbortedError("the permission event stream ended before a reply");
      }
      const decision = decodeReply(outcome.value.value, request.sessionID, created.id);
      if (decision !== undefined) {
        if (decision === "allow" && signal.aborted) {
          throw new PermissionAbortedError("aborted after the permission was granted");
        }
        return decision;
      }
    }
  } finally {
    await iterator.return?.();
  }
}
// END_BLOCK_REQUEST_INPUT

/**
 * Build the awaited resource permission service for an authenticated runtime
 * client. `request` returns the terminal decision; `guard` throws without
 * running the effect unless the decision is a terminal allow, and rechecks
 * cancellation immediately before invoking the effect.
 */
export function createPermissionService(
  getClient: () => Promise<RuntimeClient>,
  lifetimeSignal: AbortSignal,
): PermissionService {
  const request = async (
    input: ResourcePermissionRequest,
    options?: PermissionRequestOptions,
  ): Promise<PermissionDecision> => {
    const client = await getClient();
    const controller = new AbortController();
    const unlink = linkAbort([options?.signal, lifetimeSignal], controller);
    try {
      return await requestDecision(
        client,
        input,
        controller.signal,
        options?.readinessTimeoutMs ?? DEFAULT_PERMISSION_READINESS_TIMEOUT_MS,
      );
    } finally {
      unlink();
    }
  };

  const guard = async <T>(
    input: ResourcePermissionRequest,
    effect: () => Promise<T> | T,
    options?: PermissionRequestOptions,
  ): Promise<T> => {
    const decision = await request(input, options);
    if (decision === "deny") throw new PermissionDeniedError(input.action);
    // Cancellation may have landed between the terminal allow and the effect.
    if (isAborted([options?.signal, lifetimeSignal])) {
      throw new PermissionAbortedError("aborted after the permission was granted");
    }
    return await effect();
  };

  return { request, guard };
}
