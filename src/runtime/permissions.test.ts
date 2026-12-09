// FILE: src/runtime/permissions.test.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify that resource permissions are awaited before side effects through both service implementations - the in-process permission domain lifecycle and the authenticated client transport - and that denied, rejected, disconnected, or cancelled permissions never run the guarded effect.
//   SCOPE: Deterministic in-process assert/list/reply domain modeling with live-host-pinned failure shapes (wrapped and raw policy denial, plain and feedback rejections), caller and lifetime abort with source-identity pending rejection and late-reply tolerance, and the client-backed create/get/reply plus server.connected/reply event modeling with the feature-detecting selector; no real host, network, or V1 client.
//   DEPENDS: [bun:test, src/runtime/permissions.js, src/runtime/types.js]
//   LINKS: [M-NATIVE-RUNTIME, V-M-NATIVE-RUNTIME]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   SESSION_ID - Stable session id fixture.
//   SECRET - Permission secret sentinel value.
//   Subscriber - Event subscriber callback fixture shape.
//   FakeNativeEventStream - Asynchronous SSE-like event double with delayed handshake, emit, and disconnect.
//   FakePermissionHost - Native session permission lifecycle double used by the permission assertions.
//   FakePermissionDomain - In-process permission domain double with live-host-pinned failure shapes.
//   DomainVerdict - Verdict selector type for the in-process domain double.
//   PendingEntry - Deferred pending-request entry inside the in-process domain double.
//   taggedError - Build a tagged error optionally wrapping an inner tagged error.
//   domainRequestInput - Builds an in-process domain assert input.
//   requestInput - Builds a native permission create input.
//   waitForPending - Waits until the host records a pending request.
//   flushMacrotasks - Flushes pending macrotasks.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-INPROCESS-PERMISSIONS T-002 - Added the in-process domain double and coverage for allow, wrapped/raw denial, plain and feedback rejections, unknown-failure propagation, abort with source-identity pending rejection, lifetime abort, late-reply tolerance, and the selector's both branches.]
//   PREVIOUS: [C-OPENCODE-V2-NATIVE T-001 - Modeled asynchronous handshake, instant reply, disconnect, bounded readiness, and late cancellation.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import type { PermissionEffect, PermissionGetOutput, PermissionReplyInput } from "@opencode/client";
import { Session } from "@opencode/schema/session";
import {
  PermissionAbortedError,
  PermissionDeniedError,
  createInProcessPermissionService,
  createPermissionService,
  resolvePermissionService,
} from "./permissions.js";
import type {
  PermissionCreateInput,
  RuntimeClient,
  RuntimeEvent,
  RuntimePermissionDomain,
} from "./types.js";

const SESSION_ID = Session.ID.make("ses_test0000000000000000000000");
const SECRET = "permission-secret-value";

type Subscriber = {
  push(event: RuntimeEvent): void;
  finish(): void;
};

// START_BLOCK_FAKE_EVENT_STREAM
class FakeNativeEventStream {
  private readonly subscribers = new Set<Subscriber>();
  private connecting = false;
  private isConnected = false;
  private isBroken = false;
  /** Macrotask ticks required before the server.connected handshake is broadcast. */
  connectDelayTicks = 1;

  connected(): boolean {
    return this.isConnected;
  }

  emit(event: RuntimeEvent): void {
    if (this.isBroken) return;
    for (const subscriber of this.subscribers) subscriber.push(event);
  }

  /** Model a transport drop: current subscriptions end without a terminal reply. */
  disconnect(): void {
    this.isBroken = true;
    for (const subscriber of this.subscribers) subscriber.finish();
    this.subscribers.clear();
  }

  private ensureConnecting(): void {
    if (this.isConnected || this.connecting || this.isBroken) return;
    this.connecting = true;
    let ticks = this.connectDelayTicks;
    const step = () => {
      if (this.isBroken) {
        this.connecting = false;
        return;
      }
      if (ticks > 0) {
        ticks -= 1;
        setTimeout(step, 0);
        return;
      }
      this.connecting = false;
      this.isConnected = true;
      this.emit({ type: "server.connected" });
    };
    setTimeout(step, 0);
  }

  api(): RuntimeClient["event"] {
    return {
      subscribe: (options) => ({
        [Symbol.asyncIterator]: (): AsyncIterator<RuntimeEvent> => {
          const queue: RuntimeEvent[] = [];
          let settle: ((result: IteratorResult<RuntimeEvent>) => void) | undefined;
          let finished = false;
          let started = false;
          const subscriber: Subscriber = {
            push(event) {
              if (finished) return;
              if (settle === undefined) queue.push(event);
              else {
                const resume = settle;
                settle = undefined;
                resume({ done: false, value: event });
              }
            },
            finish() {
              if (finished) return;
              finished = true;
              const resume = settle;
              settle = undefined;
              resume?.({ done: true, value: undefined });
            },
          };
          const onAbort = () => {
            this.subscribers.delete(subscriber);
            subscriber.finish();
          };
          const start = () => {
            if (started) return;
            started = true;
            this.subscribers.add(subscriber);
            options?.signal?.addEventListener("abort", onAbort, { once: true });
            if (this.isConnected) queue.push({ type: "server.connected" });
            else this.ensureConnecting();
          };
          return {
            next: () => {
              const queued = queue.shift();
              if (queued !== undefined) return Promise.resolve({ done: false, value: queued });
              if (finished || options?.signal?.aborted) {
                onAbort();
                return Promise.resolve({ done: true, value: undefined });
              }
              start();
              const immediate = queue.shift();
              if (immediate !== undefined) {
                return Promise.resolve({ done: false, value: immediate });
              }
              if (finished) return Promise.resolve({ done: true, value: undefined });
              return new Promise<IteratorResult<RuntimeEvent>>((resolve) => {
                settle = resolve;
              });
            },
            return: () => {
              this.subscribers.delete(subscriber);
              options?.signal?.removeEventListener("abort", onAbort);
              subscriber.finish();
              return Promise.resolve({ done: true, value: undefined });
            },
          };
        },
      }),
    };
  }
}
// END_BLOCK_FAKE_EVENT_STREAM

// START_BLOCK_FIXTURE_HOST
class FakePermissionHost {
  effectFor: (input: PermissionCreateInput) => PermissionEffect = () => "ask";
  /** When set, the host replies immediately after creating an ask request. */
  autoReply: "once" | "always" | "reject" | undefined;
  /** Runs synchronously after an auto reply, used to model late cancellation. */
  afterAutoReply: (() => void) | undefined;
  readonly pending = new Map<string, PermissionGetOutput>();
  readonly stream = new FakeNativeEventStream();
  readonly client: RuntimeClient;
  createCalls = 0;
  createdBeforeConnected = false;
  private counter = 0;

  constructor(defaultEffect: PermissionEffect = "ask") {
    this.effectFor = () => defaultEffect;
    this.client = {
      rpc: (() => {
        throw new Error("RPC is not used by the permission service");
      }) as RuntimeClient["rpc"],
      permission: {
        create: async (input) => {
          this.createCalls += 1;
          if (!this.stream.connected()) this.createdBeforeConnected = true;
          this.counter += 1;
          const id = `per_${String(this.counter).padStart(4, "0")}`;
          const effect = this.effectFor(input);
          if (effect === "ask") {
            this.pending.set(id, {
              id,
              sessionID: input.sessionID,
              action: input.action,
              resources: [...input.resources],
              ...(input.save === undefined ? {} : { save: [...input.save] }),
              ...(input.metadata === undefined
                ? {}
                : { metadata: input.metadata as PermissionGetOutput["metadata"] }),
              ...(input.source === undefined ? {} : { source: input.source }),
            });
            if (this.autoReply !== undefined) {
              this.pending.delete(id);
              this.stream.emit({
                type: "permission.replied",
                data: { sessionID: input.sessionID, requestID: id, reply: this.autoReply },
              });
              this.afterAutoReply?.();
            }
          }
          return { id, effect };
        },
        get: async (input) => {
          const request = this.pending.get(input.requestID);
          if (request === undefined) throw new Error("not found");
          return request;
        },
        reply: async (input: PermissionReplyInput) => {
          const request = this.pending.get(input.requestID);
          if (request === undefined) throw new Error("not found");
          this.pending.delete(input.requestID);
          this.stream.emit({
            type: "permission.replied",
            data: { sessionID: request.sessionID, requestID: request.id, reply: input.decision },
          });
        },
      },
      event: this.stream.api(),
    };
  }

  service(lifetimeSignal: AbortSignal = new AbortController().signal) {
    return createPermissionService(() => Promise.resolve(this.client), lifetimeSignal);
  }
}
// END_BLOCK_FIXTURE_HOST

function requestInput(metadata?: Record<string, unknown>) {
  return {
    sessionID: SESSION_ID,
    action: "web_fetch",
    resources: ["http://127.0.0.1:9/probe"],
    ...(metadata === undefined ? {} : { metadata }),
  };
}

async function waitForPending(host: FakePermissionHost): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (host.pending.size > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error("permission request was not created");
}

async function flushMacrotasks(count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe("createPermissionService", () => {
  test("waits for the transport handshake before creating a native request", async () => {
    const host = new FakePermissionHost("ask");
    host.stream.connectDelayTicks = 3;
    const guarded = host.service().guard(requestInput(), () => "ran");

    await flushMacrotasks(1);
    expect(host.createCalls).toBe(0);
    expect(host.stream.connected()).toBe(false);

    await waitForPending(host);
    expect(host.stream.connected()).toBe(true);
    expect(host.createdBeforeConnected).toBe(false);

    const [requestID, pending] = [...host.pending.entries()][0]!;
    await host.client.permission.reply({
      sessionID: pending.sessionID,
      requestID,
      decision: "once",
    });
    expect(await guarded).toBe("ran");
  });

  test("runs the effect immediately on a native allow decision", async () => {
    const host = new FakePermissionHost("allow");
    let ran = false;
    const result = await host.service().guard(requestInput(), async () => {
      ran = true;
      return "done";
    });

    expect(result).toBe("done");
    expect(ran).toBe(true);
    expect(host.pending.size).toBe(0);
  });

  test("blocks the effect on a native deny decision", async () => {
    const host = new FakePermissionHost("deny");
    let ran = false;
    await expect(
      host.service().guard(requestInput(), () => {
        ran = true;
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);

    expect(ran).toBe(false);
    expect(host.pending.size).toBe(0);
  });

  test("runs an asked effect only after a terminal reply and a ready transport", async () => {
    const host = new FakePermissionHost("ask");
    let ran = false;
    const guarded = host.service().guard(requestInput(), () => {
      ran = true;
      return "ran";
    });

    await waitForPending(host);
    expect(ran).toBe(false);
    expect(host.createdBeforeConnected).toBe(false);
    const [requestID, pending] = [...host.pending.entries()][0]!;
    await host.client.permission.reply({
      sessionID: pending.sessionID,
      requestID,
      decision: "once",
    });

    expect(await guarded).toBe("ran");
    expect(ran).toBe(true);
    expect(host.pending.size).toBe(0);
  });

  test("an instant auto-review reply is received after the handshake and allows the effect", async () => {
    const host = new FakePermissionHost("ask");
    host.autoReply = "once";
    let ran = false;
    const result = await host.service().guard(requestInput(), () => {
      ran = true;
      return "auto";
    });

    expect(result).toBe("auto");
    expect(ran).toBe(true);
    expect(host.createdBeforeConnected).toBe(false);
  });

  test("a rejected reply denies the effect with zero side effects", async () => {
    const host = new FakePermissionHost("ask");
    let ran = false;
    const guarded = host.service().guard(requestInput(), () => {
      ran = true;
    });

    await waitForPending(host);
    const [requestID, pending] = [...host.pending.entries()][0]!;
    await host.client.permission.reply({
      sessionID: pending.sessionID,
      requestID,
      decision: "reject",
    });

    await expect(guarded).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(ran).toBe(false);
    expect(host.pending.size).toBe(0);
  });

  test("skips unrelated events while awaiting the matching terminal reply", async () => {
    const host = new FakePermissionHost("ask");
    let ran = false;
    const guarded = host.service().guard(requestInput(), () => {
      ran = true;
      return "ok";
    });

    await waitForPending(host);
    const [requestID, pending] = [...host.pending.entries()][0]!;
    host.stream.emit({ type: "session.created", data: { id: "ses_other" } });
    host.stream.emit({
      type: "permission.replied",
      data: { sessionID: "ses_other", requestID: "per_other", reply: "once" },
    });
    host.stream.emit({
      type: "permission.replied",
      data: { sessionID: pending.sessionID, requestID, reply: "once" },
    });

    expect(await guarded).toBe("ok");
    expect(ran).toBe(true);
  });

  test("a transport disconnect before a reply fails closed", async () => {
    const host = new FakePermissionHost("ask");
    let ran = false;
    const guarded = host.service().guard(requestInput(), () => {
      ran = true;
    });

    await waitForPending(host);
    host.stream.disconnect();

    await expect(guarded).rejects.toBeInstanceOf(PermissionAbortedError);
    expect(ran).toBe(false);
    expect(host.pending.size).toBe(1);
  });

  test("bounded readiness times out when the handshake never completes", async () => {
    const host = new FakePermissionHost("ask");
    host.stream.connectDelayTicks = 50;
    let ran = false;

    await expect(
      host.service().guard(
        requestInput(),
        () => {
          ran = true;
        },
        { readinessTimeoutMs: 5 },
      ),
    ).rejects.toBeInstanceOf(PermissionAbortedError);

    expect(ran).toBe(false);
    expect(host.createCalls).toBe(0);
  });

  test("cancellation immediately after the allow reply prevents the effect", async () => {
    const host = new FakePermissionHost("ask");
    const controller = new AbortController();
    host.autoReply = "once";
    host.afterAutoReply = () => controller.abort();
    let ran = false;

    await expect(
      host.service().guard(
        requestInput(),
        () => {
          ran = true;
        },
        { signal: controller.signal },
      ),
    ).rejects.toBeInstanceOf(PermissionAbortedError);

    expect(ran).toBe(false);
  });

  test("cancellation before creation aborts and creates nothing", async () => {
    const host = new FakePermissionHost("ask");
    const controller = new AbortController();
    controller.abort();
    let ran = false;

    await expect(
      host.service().guard(
        requestInput(),
        () => {
          ran = true;
        },
        { signal: controller.signal },
      ),
    ).rejects.toBeInstanceOf(PermissionAbortedError);

    expect(ran).toBe(false);
    expect(host.createCalls).toBe(0);
    expect(host.pending.size).toBe(0);
  });

  test("permission diagnostics never echo request metadata secrets", async () => {
    const host = new FakePermissionHost("deny");
    const error = await host
      .service()
      .guard(requestInput({ token: SECRET }), () => undefined)
      .then(
        () => undefined,
        (cause: unknown) => cause as Error,
      );

    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect(error?.message).not.toContain(SECRET);
  });
});

// START_BLOCK_FAKE_PERMISSION_DOMAIN
type DomainVerdict = "allow" | "deny-wrapped" | "deny-raw" | "fail-unknown" | "ask";

interface PendingEntry {
  readonly id: string;
  readonly view: {
    readonly id: string;
    readonly sessionID: string;
    readonly action: string;
    readonly resources: ReadonlyArray<string>;
    readonly source?:
      | { readonly type: "tool"; readonly messageID: string; readonly id: string }
      | undefined;
  };
  settle: (outcome: "allow" | { readonly reject: unknown }) => void;
}

/**
 * In-process permission domain double whose failure shapes were pinned against
 * a live host: policy denial arrives as a Tool.Error wrapping
 * Permission.BlockedError, a plain user rejection as a raw
 * Permission.DeclinedError, and a rejection with feedback as a Tool.Error
 * wrapping Permission.CorrectedError.
 */
class FakePermissionDomain {
  verdictFor: (input: { readonly action: string }) => DomainVerdict = () => "ask";
  readonly asserts: Array<{
    readonly sessionID: string;
    readonly action: string;
    readonly resources: ReadonlyArray<string>;
    readonly source?:
      | { readonly type: "tool"; readonly messageID: string; readonly id: string }
      | undefined;
  }> = [];
  readonly replies: Array<{
    readonly requestID: string;
    readonly decision: string;
    readonly message?: string;
  }> = [];
  readonly pending = new Map<string, PendingEntry>();
  private counter = 0;

  assert(input: {
    readonly sessionID: string;
    readonly action: string;
    readonly resources: ReadonlyArray<string>;
    readonly source?:
      | { readonly type: "tool"; readonly messageID: string; readonly id: string }
      | undefined;
  }): Promise<void> {
    this.asserts.push(input);
    const verdict = this.verdictFor(input);
    if (verdict === "allow") return Promise.resolve();
    if (verdict === "deny-wrapped") {
      return Promise.reject(
        taggedError("Tool.Error", `Permission denied: ${input.action}`, {
          _tag: "Permission.BlockedError",
          permission: input.action,
          resources: [...input.resources],
        }),
      );
    }
    if (verdict === "deny-raw") {
      return Promise.reject(
        taggedError("Permission.BlockedError", `Permission denied: ${input.action}`),
      );
    }
    if (verdict === "fail-unknown") return Promise.reject(new Error("UNKNOWN_HOST_FAILURE"));
    this.counter += 1;
    const id = `per_${String(this.counter).padStart(4, "0")}`;
    return new Promise<void>((resolve, reject) => {
      this.pending.set(id, {
        id,
        view: {
          id,
          sessionID: input.sessionID,
          action: input.action,
          resources: [...input.resources],
          ...(input.source === undefined ? {} : { source: input.source }),
        },
        settle: (outcome) => {
          this.pending.delete(id);
          if (outcome === "allow") resolve();
          else reject((outcome as { readonly reject: unknown }).reject);
        },
      });
    });
  }

  list(input: { readonly sessionID: string }): Promise<ReadonlyArray<PendingEntry["view"]>> {
    return Promise.resolve(
      [...this.pending.values()]
        .filter((entry) => entry.view.sessionID === input.sessionID)
        .map((e) => e.view),
    );
  }

  reply(input: {
    readonly sessionID: string;
    readonly requestID: string;
    readonly decision: "once" | "always" | "reject";
    readonly message?: string;
  }): Promise<void> {
    this.replies.push({
      requestID: input.requestID,
      decision: input.decision,
      ...(input.message === undefined ? {} : { message: input.message }),
    });
    const entry = this.pending.get(input.requestID);
    if (entry === undefined) return Promise.resolve();
    if (input.decision === "reject") {
      entry.settle({
        reject:
          input.message === undefined
            ? taggedError("Permission.DeclinedError", "")
            : taggedError("Tool.Error", input.message, {
                _tag: "Permission.CorrectedError",
                feedback: input.message,
              }),
      });
    } else {
      entry.settle("allow");
    }
    return Promise.resolve();
  }

  /** Simulate the user replying outside the service under test. */
  userReply(requestID: string, decision: "once" | "always" | "reject", message?: string): void {
    const entry = this.pending.get(requestID);
    if (entry === undefined) throw new Error(`no pending request ${requestID}`);
    if (decision === "reject") {
      entry.settle({
        reject:
          message === undefined
            ? taggedError("Permission.DeclinedError", "")
            : taggedError("Tool.Error", message, {
                _tag: "Permission.CorrectedError",
                feedback: message,
              }),
      });
    } else {
      entry.settle("allow");
    }
  }
}

function taggedError(
  tag: string,
  message: string,
  inner?: Record<string, unknown>,
): Error & { _tag: string } {
  const error = new Error(message) as Error & { _tag: string; error?: unknown };
  error._tag = tag;
  if (inner !== undefined) {
    const wrapped = new Error(message) as Error & Record<string, unknown>;
    wrapped._tag = String(inner._tag);
    for (const [key, value] of Object.entries(inner)) {
      if (key === "_tag") continue;
      (wrapped as Record<string, unknown>)[key] = value;
    }
    error.error = wrapped;
  }
  return error;
}

function domainRequestInput(sourceId?: string) {
  return {
    sessionID: SESSION_ID,
    action: "web_fetch",
    resources: ["http://127.0.0.1:9/probe"],
    ...(sourceId === undefined
      ? {}
      : { source: { type: "tool" as const, messageID: "msg_1", id: sourceId } }),
  };
}
// END_BLOCK_FAKE_PERMISSION_DOMAIN

describe("createInProcessPermissionService", () => {
  test("resolves an allowed assert and runs the guarded effect", async () => {
    const domain = new FakePermissionDomain();
    domain.verdictFor = () => "allow";
    let ran = false;
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const result = await service.guard(domainRequestInput(), () => {
      ran = true;
      return "ran";
    });
    expect(result).toBe("ran");
    expect(ran).toBe(true);
    expect(domain.asserts).toHaveLength(1);
  });

  test("a wrapped policy denial blocks the effect with the host reason", async () => {
    const domain = new FakePermissionDomain();
    domain.verdictFor = () => "deny-wrapped";
    let ran = false;
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const error = await service
      .guard(domainRequestInput(), () => {
        ran = true;
      })
      .then(
        () => undefined,
        (cause: unknown) => cause as Error,
      );
    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect(error?.message).toContain("web_fetch");
    expect(ran).toBe(false);
  });

  test("a raw policy denial maps to the same typed denial", async () => {
    const domain = new FakePermissionDomain();
    domain.verdictFor = () => "deny-raw";
    let ran = false;
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    await expect(
      service.guard(domainRequestInput(), () => {
        ran = true;
      }),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(ran).toBe(false);
  });

  test("a plain user rejection denies with zero side effects", async () => {
    const domain = new FakePermissionDomain();
    let ran = false;
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const guarded = service.guard(domainRequestInput(), () => {
      ran = true;
    });
    await flushMacrotasks(2);
    const [[requestID]] = [...domain.pending.entries()];
    domain.userReply(requestID!, "reject");
    await expect(guarded).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(ran).toBe(false);
    expect(domain.pending.size).toBe(0);
  });

  test("a rejection with feedback carries the correction text", async () => {
    const domain = new FakePermissionDomain();
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const guarded = service.guard(domainRequestInput(), () => undefined);
    await flushMacrotasks(2);
    const [[requestID]] = [...domain.pending.entries()];
    domain.userReply(requestID!, "reject", "use grep instead");
    const error = await guarded.then(
      () => undefined,
      (cause: unknown) => cause as Error,
    );
    expect(error).toBeInstanceOf(PermissionDeniedError);
    expect(error?.message).toContain("use grep instead");
  });

  test("an unknown assert failure propagates unchanged without running the effect", async () => {
    const domain = new FakePermissionDomain();
    domain.verdictFor = () => "fail-unknown";
    let ran = false;
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const error = await service
      .guard(domainRequestInput(), () => {
        ran = true;
      })
      .then(
        () => undefined,
        (cause: unknown) => cause as Error,
      );
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toBe("UNKNOWN_HOST_FAILURE");
    expect(error).not.toBeInstanceOf(PermissionDeniedError);
    expect(ran).toBe(false);
  });

  test("caller abort during the awaited reply rejects the matching pending request", async () => {
    const domain = new FakePermissionDomain();
    const controller = new AbortController();
    let ran = false;
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const guarded = service.guard(
      domainRequestInput("call_abort"),
      () => {
        ran = true;
      },
      { signal: controller.signal },
    );
    await flushMacrotasks(2);
    expect(domain.pending.size).toBe(1);
    controller.abort();
    await expect(guarded).rejects.toBeInstanceOf(PermissionAbortedError);
    await flushMacrotasks(3);
    expect(domain.replies).toEqual([{ requestID: "per_0001", decision: "reject" }]);
    expect(domain.pending.size).toBe(0);
    expect(ran).toBe(false);
  });

  test("abort rejects only this call's request when several are pending", async () => {
    const domain = new FakePermissionDomain();
    const controller = new AbortController();
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const first = service.guard(domainRequestInput("call_first"), () => "first", {
      signal: controller.signal,
    });
    const second = service.guard(domainRequestInput("call_second"), () => "second");
    await flushMacrotasks(2);
    expect(domain.pending.size).toBe(2);
    controller.abort();
    await expect(first).rejects.toBeInstanceOf(PermissionAbortedError);
    await flushMacrotasks(3);
    expect(domain.replies).toEqual([{ requestID: "per_0001", decision: "reject" }]);
    expect(domain.pending.size).toBe(1);
    const remaining = [...domain.pending.values()][0]!;
    expect(remaining.view.source?.id).toBe("call_second");
    // The untouched request still settles normally.
    domain.userReply(remaining.id, "once");
    expect(await second).toBe("second");
  });

  test("a sourceless abort matches the pending request by action and resources", async () => {
    const domain = new FakePermissionDomain();
    const controller = new AbortController();
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const guarded = service.guard(domainRequestInput(), () => undefined, {
      signal: controller.signal,
    });
    await flushMacrotasks(2);
    controller.abort();
    await expect(guarded).rejects.toBeInstanceOf(PermissionAbortedError);
    await flushMacrotasks(3);
    expect(domain.replies).toHaveLength(1);
    expect(domain.pending.size).toBe(0);
  });

  test("runtime-lifetime abort during the awaited reply fails closed", async () => {
    const domain = new FakePermissionDomain();
    const lifetime = new AbortController();
    let ran = false;
    const service = createInProcessPermissionService(domain, lifetime.signal);
    const guarded = service.guard(domainRequestInput(), () => {
      ran = true;
    });
    await flushMacrotasks(2);
    lifetime.abort();
    await expect(guarded).rejects.toBeInstanceOf(PermissionAbortedError);
    await flushMacrotasks(3);
    expect(domain.replies).toEqual([{ requestID: "per_0001", decision: "reject" }]);
    expect(ran).toBe(false);
  });

  test("cancellation before creation aborts without calling assert", async () => {
    const domain = new FakePermissionDomain();
    const controller = new AbortController();
    controller.abort();
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    await expect(
      service.guard(domainRequestInput(), () => undefined, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(PermissionAbortedError);
    expect(domain.asserts).toHaveLength(0);
    expect(domain.pending.size).toBe(0);
  });

  test("cancellation immediately after the allow resolution prevents the effect", async () => {
    const domain = new FakePermissionDomain();
    const controller = new AbortController();
    let ran = false;
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    const guarded = service.guard(
      domainRequestInput(),
      () => {
        ran = true;
      },
      { signal: controller.signal },
    );
    await flushMacrotasks(2);
    domain.userReply([...domain.pending.keys()][0]!, "once");
    controller.abort();
    await expect(guarded).rejects.toBeInstanceOf(PermissionAbortedError);
    expect(ran).toBe(false);
  });

  test("a late allow after abort is ignored without an unhandled rejection", async () => {
    const domain = new FakePermissionDomain();
    const controller = new AbortController();
    const service = createInProcessPermissionService(domain, new AbortController().signal);
    let ran = false;
    const guarded = service.guard(
      domainRequestInput("call_late"),
      () => {
        ran = true;
        return "ran";
      },
      { signal: controller.signal },
    );
    await flushMacrotasks(2);
    const entry = [...domain.pending.values()][0]!;
    controller.abort();
    await expect(guarded).rejects.toBeInstanceOf(PermissionAbortedError);
    // The abort cleanup already rejected the host request, so the assert
    // promise has settled; a late allow settle on the same entry is a no-op
    // that must neither run the effect nor surface an unhandled rejection.
    entry.settle("allow");
    await flushMacrotasks(3);
    expect(ran).toBe(false);
  });
});

describe("resolvePermissionService", () => {
  test("selects the in-process service when the domain exposes a callable assert", async () => {
    const domain = new FakePermissionDomain();
    domain.verdictFor = () => "allow";
    let clientCalls = 0;
    const service = resolvePermissionService(
      domain,
      () => {
        clientCalls += 1;
        throw new Error("client must not be acquired");
      },
      new AbortController().signal,
    );
    const result = await service.guard(domainRequestInput(), () => "ran");
    expect(result).toBe("ran");
    expect(clientCalls).toBe(0);
    expect(domain.asserts).toHaveLength(1);
  });

  test("falls back to the client-backed service without a domain", async () => {
    const host = new FakePermissionHost("allow");
    let resolved = false;
    const getClient = () => {
      resolved = true;
      return Promise.resolve(host.client);
    };
    const service = resolvePermissionService(undefined, getClient, new AbortController().signal);
    const result = await service.guard(requestInput(), () => "ran");
    expect(result).toBe("ran");
    expect(resolved).toBe(true);
    expect(host.createCalls).toBe(1);
  });

  test("falls back when the domain lacks a callable assert", () => {
    const broken = {} as unknown as RuntimePermissionDomain;
    const host = new FakePermissionHost("ask");
    const service = resolvePermissionService(
      broken,
      () => Promise.resolve(host.client),
      new AbortController().signal,
    );
    const guarded = service.guard(requestInput(), () => "ran");
    return waitForPending(host).then(() => {
      const [requestID, pending] = [...host.pending.entries()][0]!;
      return host.client.permission
        .reply({ sessionID: pending.sessionID, requestID, decision: "once" })
        .then(() => expect(guarded).resolves.toBe("ran"));
    });
  });
});
