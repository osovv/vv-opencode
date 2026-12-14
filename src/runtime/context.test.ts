import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "@opencode/plugin";
import { Session } from "@opencode/schema/session";
import {
  acquireNativeSnapshotRuntime,
  type NativeImportClient,
  type NativeSnapshotContext,
} from "./context.js";
import { rebuildAgentBindings } from "./model-registry.js";
import { PermissionDeniedError } from "./permissions.js";
import { createDefaultVvocConfig, renderVvocConfig } from "../lib/vvoc-config.js";
import type { EffectiveRuntimeConfig } from "./types.js";
import {
  RuntimeDisposedError,
  type RuntimeClient,
  type RuntimeContext,
  type RuntimeDeps,
  type RuntimeEndpoint,
  type RuntimeLocation,
  type RuntimePermissionDomain,
  type RuntimeRpcCallOptions,
  type RuntimeRpcMethods,
} from "./types.js";

const ENDPOINT: RuntimeEndpoint = {
  url: "http://127.0.0.1:41234",
  auth: { type: "basic", username: "opencode", password: "runtime-secret" },
};

let fixtureDir: string | undefined;
const previousVvocConfig = process.env.VVOC_CONFIG;

beforeAll(async () => {
  fixtureDir = await mkdtemp(join(tmpdir(), "vvoc-context-"));
  const configPath = join(fixtureDir, "vvoc.json");
  await writeFile(configPath, renderVvocConfig(createDefaultVvocConfig()), "utf8");
  process.env.VVOC_CONFIG = configPath;
});

afterAll(async () => {
  if (previousVvocConfig === undefined) delete process.env.VVOC_CONFIG;
  else process.env.VVOC_CONFIG = previousVvocConfig;
  if (fixtureDir !== undefined) await rm(fixtureDir, { recursive: true, force: true });
});

function makeLocation(directory: string): RuntimeLocation {
  return { directory, project: { id: "project-1", directory, canonical: directory } };
}

type NativeHandler = (input: unknown, context: unknown) => Promise<unknown>;

class FakeNativeHost {
  readonly handlers = new Map<string, Record<string, NativeHandler>>();
  readonly activeRegistrations = new Set<symbol>();
  discoverCalls = 0;
  makeClientCalls = 0;
  readonly serviceVersion = "2.0.18";
  readonly endpoint = ENDPOINT;

  createContext(
    location: RuntimeLocation,
    permission?: RuntimePermissionDomain,
  ): NativeSnapshotContext {
    return {
      location,
      rpc: {
        register: async (definition, handlers) => {
          const registered = handlers as unknown as Record<string, NativeHandler>;
          this.handlers.set(definition.id, registered);
          return this.registration(() => {
            if (this.handlers.get(definition.id) === registered) {
              this.handlers.delete(definition.id);
            }
          });
        },
      },
      ...(permission === undefined ? {} : { permission }),
      agent: {
        transform: async () => this.registration(),
        reload: async () => undefined,
      },
      model: {
        transform: async () => this.registration(),
        reload: async () => undefined,
      },
      session: {
        get: async () => {
          throw new Error("unexpected session read");
        },
        switchModel: async () => undefined,
        update: async () => undefined,
        generate: async () => ({ text: "" }),
        hook: async () => this.registration(),
      },
      event: {
        subscribe: async function* () {},
      },
    };
  }

  createDeps(): RuntimeDeps<NativeImportClient> {
    return {
      serviceVersion: this.serviceVersion,
      discoverService: async () => {
        this.discoverCalls += 1;
        return this.endpoint;
      },
      serviceHeaders: () => {
        return { authorization: "Basic b3BlbmNvZGU6cnVudGltZS1zZWNyZXQ=" };
      },
      makeClient: () => {
        this.makeClientCalls += 1;
        return createFakeClient(this);
      },
    };
  }

  private registration(onDispose?: () => void) {
    const token = Symbol();
    this.activeRegistrations.add(token);
    return {
      dispose: async () => {
        if (!this.activeRegistrations.delete(token)) return;
        onDispose?.();
      },
    };
  }
}

function createFakeClient(host: FakeNativeHost): NativeImportClient {
  const rpc = ((definition) => {
    const methods: Record<
      string,
      (input: unknown, options?: RuntimeRpcCallOptions) => Promise<unknown>
    > = {};
    for (const name of Object.keys(definition.methods)) {
      methods[name] = async (input) => {
        const handler = host.handlers.get(definition.id)?.[name];
        if (handler === undefined) throw new Error(`Unknown RPC handler: ${definition.id}.${name}`);
        return handler(input, {});
      };
    }
    return methods as unknown as RuntimeRpcMethods<typeof definition>;
  }) as RuntimeClient["rpc"];

  return {
    rpc,
    permission: {
      async create() {
        return { id: "per_unused", effect: "deny" as const };
      },
      async get() {
        throw new Error("unused");
      },
      async reply() {},
    },
    event: {
      subscribe() {
        return {
          async *[Symbol.asyncIterator]() {
            // One handshake event so the client-backed permission flow reaches
            // its create call against this fixture.
            yield { type: "server.connected" };
          },
        };
      },
    },
    session: {
      async import() {
        throw new Error("unexpected session import");
      },
    },
  };
}

/** In-memory permission domain double that records asserts and always allows. */
class FakePermissionDomain {
  asserts = 0;

  readonly domain: RuntimePermissionDomain = {
    assert: async (input) => {
      this.asserts += 1;
      void input;
    },
    list: async () => [],
    reply: async () => undefined,
  };
}

function challengeHandlers(host: FakeNativeHost): string[] {
  return [...host.handlers.keys()].filter((id) => id.startsWith("vvoc.native-runtime."));
}

describe("shared native snapshot runtime", () => {
  test("accepts a real native Plugin.Context as the runtime seam", () => {
    // Compiles only while the pinned native Plugin.Context remains assignable to RuntimeContext.
    const seam = (context: Plugin.Context): RuntimeContext => context;
    expect(typeof seam).toBe("function");
  });

  test("acquires lazily without discovering or authenticating a client", async () => {
    const host = new FakeNativeHost();
    const runtime = await acquireNativeSnapshotRuntime(
      host.createContext(makeLocation("/workspace/lazy")),
      { runtimeDeps: host.createDeps() },
    );

    expect(runtime.runtime.location.directory).toBe("/workspace/lazy");
    expect(runtime.runtime.location.project.id).toBe("project-1");
    expect(runtime.runtime.instanceId).toMatch(/^[0-9a-f]{32}$/);
    expect(host.discoverCalls).toBe(0);
    expect(host.makeClientCalls).toBe(0);
    expect(challengeHandlers(host)).toEqual([]);
    expect(host.handlers.has("vvoc.context-inspection.v1")).toBe(true);
    await runtime.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("guards permissions in-process without any client acquisition on a domain host", async () => {
    const host = new FakeNativeHost();
    const permission = new FakePermissionDomain();
    const runtime = await acquireNativeSnapshotRuntime(
      host.createContext(makeLocation("/workspace/in-process"), permission.domain),
      { runtimeDeps: host.createDeps() },
    );

    let ran = false;
    const result = await runtime.permissions.guard(
      {
        sessionID: Session.ID.make("ses_inprocess00000000000000000"),
        action: "edit",
        resources: ["/workspace/in-process/file.ts"],
        source: { type: "tool", messageID: "msg_1", id: "call_1" },
      },
      () => {
        ran = true;
        return "ran";
      },
    );

    expect(result).toBe("ran");
    expect(ran).toBe(true);
    expect(permission.asserts).toBe(1);
    // The hard permission path never needs the client: no discovery, no
    // challenge registration, no client construction.
    expect(host.discoverCalls).toBe(0);
    expect(host.makeClientCalls).toBe(0);
    expect(challengeHandlers(host)).toEqual([]);

    await runtime.release();
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("keeps the client-backed permission service without a domain", async () => {
    const host = new FakeNativeHost();
    const runtime = await acquireNativeSnapshotRuntime(
      host.createContext(makeLocation("/workspace/client-backed")),
      { runtimeDeps: host.createDeps() },
    );

    // The fake client's permission.create denies, so the client-backed branch
    // must surface a typed denial through the runtime's permission service.
    await expect(
      runtime.permissions.guard(
        {
          sessionID: Session.ID.make("ses_clientbacked000000000000000"),
          action: "edit",
          resources: ["/workspace/client-backed/file.ts"],
        },
        () => "ran",
      ),
    ).rejects.toBeInstanceOf(PermissionDeniedError);
    expect(host.discoverCalls).toBe(1);
    expect(host.makeClientCalls).toBe(1);

    await runtime.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("shares one runtime for the same context and releases idempotently per acquisition", async () => {
    const host = new FakeNativeHost();
    const context = host.createContext(makeLocation("/workspace/shared"));
    const deps = host.createDeps();

    const first = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    const second = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    expect(second.runtime).toBe(first.runtime);
    expect(second.settings).toBe(first.settings);

    const client = await first.runtime.client();
    expect(await second.runtime.client()).toBe(client);
    expect(challengeHandlers(host)).toHaveLength(1);
    expect(host.discoverCalls).toBe(1);
    expect(host.makeClientCalls).toBe(1);

    // Double cleanup from one consumer must not dispose another consumer's live runtime.
    await first.release();
    await first.release();
    expect(host.handlers.has("vvoc.context-inspection.v1")).toBe(true);
    expect(await second.runtime.client()).toBe(client);

    await second.release();
    await second.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("isolates distinct contexts that share one location", async () => {
    const host = new FakeNativeHost();
    const deps = host.createDeps();
    const location = makeLocation("/workspace/same-location");
    const left = await acquireNativeSnapshotRuntime(host.createContext(location), {
      runtimeDeps: deps,
    });
    const right = await acquireNativeSnapshotRuntime(host.createContext(location), {
      runtimeDeps: deps,
    });

    expect(right.runtime).not.toBe(left.runtime);
    expect(right.runtime.instanceId).not.toBe(left.runtime.instanceId);

    // Separate challenge ids let both contexts authenticate in the same host without collision.
    await left.runtime.client();
    await right.runtime.client();
    const challenges = challengeHandlers(host);
    expect(challenges).toHaveLength(2);
    expect(new Set(challenges).size).toBe(2);

    await left.release();
    expect(challengeHandlers(host)).toHaveLength(1);
    expect(await right.runtime.client()).toBeDefined();
    await right.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("tears down registrations and re-acquires a fresh runtime", async () => {
    const host = new FakeNativeHost();
    const context = host.createContext(makeLocation("/workspace/reacquire"));
    const deps = host.createDeps();

    const first = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    const firstClient = await first.runtime.client();
    await first.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);

    const second = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    expect(second.runtime).not.toBe(first.runtime);
    expect(second.runtime.instanceId).not.toBe(first.runtime.instanceId);
    const secondClient = await second.runtime.client();
    expect(secondClient).not.toBe(firstClient);
    expect(host.discoverCalls).toBe(2);
    expect(host.makeClientCalls).toBe(2);
    await second.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("isolates one context acquired with distinct dependencies", async () => {
    const host = new FakeNativeHost();
    const context = host.createContext(makeLocation("/workspace/deps"));
    const one = await acquireNativeSnapshotRuntime(context, { runtimeDeps: host.createDeps() });
    const two = await acquireNativeSnapshotRuntime(context, { runtimeDeps: host.createDeps() });

    expect(two.runtime).not.toBe(one.runtime);
    await one.release();
    await two.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("rejects client after release", async () => {
    const host = new FakeNativeHost();
    const runtime = await acquireNativeSnapshotRuntime(
      host.createContext(makeLocation("/workspace/disposed")),
      { runtimeDeps: host.createDeps() },
    );
    await runtime.runtime.client();
    await runtime.release();

    await expect(runtime.runtime.client()).rejects.toBeInstanceOf(RuntimeDisposedError);
    await expect(runtime.client()).rejects.toBeInstanceOf(RuntimeDisposedError);
    await runtime.release();
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("release without awaiting disposal and immediate reacquire starts a new generation", async () => {
    const host = new FakeNativeHost();
    const context = host.createContext(makeLocation("/workspace/overlap"));
    const deps = host.createDeps();

    const first = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    const peer = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    const firstClient = await first.runtime.client();
    const firstInstanceId = first.runtime.instanceId;
    await first.release();
    expect(await peer.client()).toBe(firstClient);
    const released = peer.release();
    const second = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    try {
      const secondClient = await second.runtime.client();
      await released;
      expect(second.runtime.instanceId).not.toBe(firstInstanceId);
      expect(secondClient).not.toBe(firstClient);
      await peer.release();
      const current = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
      expect(current.runtime).toBe(second.runtime);
      await current.release();
      expect(await second.runtime.client()).toBe(secondClient);
      expect(host.handlers.has("vvoc.context-inspection.v1")).toBe(true);
    } finally {
      await second.release();
    }
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });

  test("failed concurrent initialization unwinds registrations and permits a clean retry", async () => {
    const host = new FakeNativeHost();
    const context = host.createContext(makeLocation("/workspace/retry"));
    const deps = host.createDeps();
    const originalReload = context.model.reload;
    let fail = true;
    context.model.reload = async () => {
      if (fail) {
        fail = false;
        throw new Error("initialization failed");
      }
      await originalReload();
    };

    const attempts = await Promise.allSettled([
      acquireNativeSnapshotRuntime(context, { runtimeDeps: deps }),
      acquireNativeSnapshotRuntime(context, { runtimeDeps: deps }),
    ]);
    for (const attempt of attempts) {
      expect(attempt.status).toBe("rejected");
      if (attempt.status === "rejected") {
        expect(String(attempt.reason)).toContain("initialization failed");
      }
    }
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);

    const retry = await acquireNativeSnapshotRuntime(context, { runtimeDeps: deps });
    try {
      expect(host.handlers.has("vvoc.context-inspection.v1")).toBe(true);
      expect(await retry.runtime.client()).toBeDefined();
    } finally {
      await retry.release();
    }
    expect(host.handlers.size).toBe(0);
    expect(host.activeRegistrations.size).toBe(0);
  });
});

describe("coherent admission bindings", () => {
  const vvoc = createDefaultVvocConfig();

  test("recomputes a role-managed agent from the fresh role over a stale vvoc-applied literal", () => {
    const cached = [
      { agentID: "build", role: "smart", selection: { providerID: "prov", modelID: "m1" } },
    ];
    const fresh: EffectiveRuntimeConfig = {
      roles: { smart: "prov/m2" },
      agentRoles: { build: "smart" },
      vvoc,
    };
    expect(rebuildAgentBindings(cached, fresh)).toEqual([
      { agentID: "build", role: "smart", selection: { providerID: "prov", modelID: "m2" } },
    ]);
  });

  test("preserves genuine raw OpenCode intent over the fresh role", () => {
    const cached = [
      { agentID: "build", role: "smart", selection: { providerID: "prov", modelID: "m1" } },
    ];
    const fresh: EffectiveRuntimeConfig = {
      roles: { smart: "prov/m2" },
      agentRoles: { build: "smart" },
      vvoc,
      rawIntent: { agents: { build: "prov/m9" }, commands: {} },
    };
    const binding = rebuildAgentBindings(cached, fresh).find((entry) => entry.agentID === "build");
    expect(binding?.selection).toEqual({ providerID: "prov", modelID: "m9" });
  });

  test("resolves raw role overrides alongside uncached roles and native literals", () => {
    const cached = [
      { agentID: "build", role: "smart", selection: { providerID: "prov", modelID: "m1" } },
    ];
    const fresh: EffectiveRuntimeConfig = {
      roles: { smart: "prov/m2", review: "prov/r" },
      agentRoles: { build: "smart", "vv-reviewer": "review" },
      vvoc,
      rawIntent: {
        agents: { plan: "prov/m9", build: "vv-role:review" },
        commands: {},
      },
    };
    expect(rebuildAgentBindings(cached, fresh)).toEqual(
      expect.arrayContaining([
        { agentID: "build", role: "review", selection: { providerID: "prov", modelID: "r" } },
        { agentID: "vv-reviewer", role: "review", selection: { providerID: "prov", modelID: "r" } },
        { agentID: "plan", selection: { providerID: "prov", modelID: "m9" } },
      ]),
    );
  });

  test("keeps a genuine native literal for an agent vvoc does not role-manage", () => {
    const cached = [{ agentID: "custom", selection: { providerID: "prov", modelID: "m3" } }];
    const fresh: EffectiveRuntimeConfig = { roles: { smart: "prov/m2" }, agentRoles: {}, vvoc };
    expect(rebuildAgentBindings(cached, fresh)).toEqual([
      { agentID: "custom", selection: { providerID: "prov", modelID: "m3" } },
    ]);
  });
});
