// FILE: src/plugins/context-management/pressure.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Inspection through redaction and tool execution uses read-only family policy. Only active primary hooks update session observations.
//   PURPOSE: Verify pressure projection and the registered context_management runtime: measured/estimated/unknown separation, destination-window recalculation, one-shot tail notices, control-only suppression, enabled/permission gates, host-admitted checkpoints and duplicate/active compaction protection.
//   SCOPE: Prefer an explicit session or available agent model to the reported window, never an unrelated server default. Invalidate owned session state on native deletion. Native-boundary fixtures covering multi-location fan-out, optional skill formatting, fresh request copies, replay from stored metadata, tool registration, permissions and steered compaction lifecycle.
//   DEPENDS: [bun:test, @opencode/plugin, @opencode/plugin/promise/tool, ./pressure.ts, ./pressure-contract.ts, src/runtime/permissions.ts, ../secrets-redaction/index.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   HarnessOptions - Script usage and permissions.
//   PressureEvent - Simulated checkpoint events.
//   SESSION_ID - Fixture session identifier.
//   defaultPolicy - Enabled family without skill formatting.
//   ToolInfo - Registered tool fixture.
//   createEventQueue - Controllable event stream.
//   measuredUsage - Host usage fixture.
//   toolContext - Tool invocation context.
//   Harness - Recording fake plugin context, runtime client and event stream.
//   createHarness - Build the fake native boundary with controllable usage/model/permission outcomes.
//   executeTool - Invoke the registered tool through its real validate/execute path.
//   userMessages - Build a two-turn provider copy used by notice assertions.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-CONTEXT-READINGS T-001 - Share fresh model and usage reads, not admission policy.]
//   PREVIOUS: [C-INSPECT T-001 - Verify ownership and primary-only observation.]
//   PREVIOUS: [C-STEER T-001 - Require step-boundary delivery.]
// END_CHANGE_SUMMARY

import { createSecretsRedactionPlugin } from "../secrets-redaction/index.js";
import { describe, expect, test } from "bun:test";
import type { Plugin } from "@opencode/plugin";
import type { ToolContext as NativeToolContext } from "@opencode/plugin/promise/tool";
import type { NativeSnapshotRuntime } from "../../runtime/context.js";
import { RequestObservations } from "../../runtime/request-observation.js";
import { PermissionDeniedError } from "../../runtime/permissions.js";
import {
  CONTEXT_MANAGEMENT_TOOL_ID,
  contextManagementContract,
  contextManagementResultSchema,
} from "./pressure-contract.js";
import {
  PRESSURE_NOTICE_MARKER,
  projectPressure,
  registerPressure,
  type ContextPressureSnapshot,
} from "./pressure.js";

type PressureEvent = { readonly type: string; readonly data?: unknown };

interface HarnessOptions {
  readonly usage?: unknown;
  readonly usageError?: Error;
  readonly sessionModel?: unknown;
  readonly agentModel?: unknown;
  readonly useDefaultAgent?: boolean;
  readonly defaultModel?: unknown;
  readonly models?: readonly unknown[];
  readonly permissionError?: Error;
}

interface Harness {
  readonly ctx: Plugin.Context;
  readonly runtime: NativeSnapshotRuntime;
  readonly tools: Map<string, ToolInfo>;
  readonly hooks: Map<string, (event: unknown) => Promise<void> | void>;
  readonly usageCalls: () => number;
  readonly compactCalls: () => readonly unknown[];
  readonly guardCalls: () => readonly unknown[];
  readonly pushEvent: (event: PressureEvent) => void;
  readonly setUsage: (usage: unknown) => void;
  readonly setUsageError: (error: Error | undefined) => void;
}

type ToolInfo = {
  readonly name: string;
  readonly description: string;
  readonly execute: (args: unknown, context: NativeToolContext) => Promise<unknown>;
  readonly input: unknown;
  readonly output: unknown;
};

const SESSION_ID = "ses_pressure";
const defaultPolicy = async () => ({ enabled: true, compactSkillDiscovery: false });

test("inspecting an unborn family cannot invoke work admission", async () => {
  const harness = createHarness();
  let writes = 0;
  let before!: (input: unknown) => Promise<void>;
  const plugin = createSecretsRedactionPlugin({
    acquireRuntime: async () => ({
      ...harness.runtime,
      onSessionDeleted: () => ({ dispose() {} }),
      release: async () => {},
      settings: {
        ...harness.runtime.settings,
        configFor: async () => {
          writes++;
          return undefined;
        },
        readOnly: async () => undefined,
      },
    }),
  });
  const release = await plugin.setup({
    ...harness.ctx,
    tool: {
      ...harness.ctx.tool,
      hook: async (_name: string, handler: typeof before) => {
        before = handler;
        return { dispose() {} };
      },
    },
  } as unknown as Plugin.Context);
  const close = await registerPressure(
    harness.ctx,
    async (_, readOnly) => {
      if (!readOnly) writes++;
      throw Error("not initialized");
    },
    harness.runtime,
  );
  try {
    await before({
      tool: CONTEXT_MANAGEMENT_TOOL_ID,
      input: { action: "inspect" },
      sessionID: SESSION_ID,
    });
    await expect(executeTool(harness, "inspect")).rejects.toThrow(/disabled/);
    expect(writes).toBe(0);
  } finally {
    await close();
    if (release) await release();
  }
});

function createEventQueue(): {
  push(event: PressureEvent): void;
  stream(signal?: AbortSignal): AsyncIterable<PressureEvent>;
} {
  const pending: PressureEvent[] = [];
  let wake: (() => void) | undefined;
  return {
    push(event) {
      pending.push(event);
      const resume = wake;
      wake = undefined;
      resume?.();
    },
    async *stream(signal?: AbortSignal) {
      while (signal?.aborted !== true) {
        if (pending.length > 0) {
          yield pending.shift()!;
          continue;
        }
        await new Promise<void>((resolve) => {
          wake = resolve;
          signal?.addEventListener("abort", () => resolve(), { once: true });
        });
      }
    },
  };
}

function createHarness(options: HarnessOptions = {}): Harness {
  let usageCalls = 0;
  let usage = options.usage;
  let usageError = options.usageError;
  const compactCalls: unknown[] = [];
  const guardCalls: unknown[] = [];
  const tools = new Map<string, ToolInfo>();
  const hooks = new Map<string, (event: unknown) => Promise<void> | void>();
  const events = createEventQueue();
  const sessionModel =
    "sessionModel" in options
      ? options.sessionModel
      : {
          id: "model-small",
          providerID: "provider-a",
        };

  const client = {
    experimental: {
      session: {
        async contextUsage(input: { topItems: number; includeText: boolean }) {
          if (input.topItems < 1 || input.topItems > 50 || input.includeText !== false)
            throw Error("unsafe or unsupported usage query");
          usageCalls += 1;
          if (usageError !== undefined) throw usageError;
          return usage;
        },
      },
    },
    model: {
      async list() {
        return { data: [...(options.models ?? [])] };
      },
    },
  };

  const runtime = {
    observations: new RequestObservations(),
    client: async () => client,
    permissions: {
      async request() {
        return "allow";
      },
      async guard(input: unknown, effect: () => Promise<unknown> | unknown): Promise<unknown> {
        guardCalls.push(input);
        if (options.permissionError !== undefined) throw options.permissionError;
        return effect();
      },
    },
  } as unknown as NativeSnapshotRuntime;

  const ctx = {
    location: { directory: "/repo" },
    agent: {
      get: async () => ({ data: { model: options.agentModel } }),
      list: async () => ({
        data: [{ id: "custom", mode: "primary", hidden: false, model: options.agentModel }],
      }),
    },
    model: { default: async () => ({ data: options.defaultModel }) },
    session: {
      async compact(input: unknown) {
        compactCalls.push(input);
        return { id: `inbox_${compactCalls.length}` };
      },
      async get() {
        return {
          id: SESSION_ID,
          agent: options.useDefaultAgent ? undefined : "build",
          model: sessionModel,
        };
      },
      async hook(name: string, callback: (event: unknown) => Promise<void> | void) {
        hooks.set(name, callback);
        return {
          async dispose() {
            hooks.delete(name);
          },
        };
      },
    },
    tool: {
      async transform(callback: (editor: unknown) => void) {
        const editor = {
          add(tool: ToolInfo) {
            tools.set(tool.name, tool);
          },
          get(id: string) {
            return tools.get(id);
          },
          remove(id: string) {
            tools.delete(id);
          },
          list() {
            return [...tools.values()];
          },
          namespace() {
            return undefined;
          },
        };
        await callback(editor);
        return {
          async dispose() {
            tools.clear();
          },
        };
      },
    },
    event: {
      subscribe(options?: { signal?: AbortSignal }) {
        return events.stream(options?.signal);
      },
    },
  } as unknown as Plugin.Context;

  return {
    ctx,
    runtime,
    tools,
    hooks,
    usageCalls: () => usageCalls,
    compactCalls: () => compactCalls,
    guardCalls: () => guardCalls,
    pushEvent: (event) => events.push(event),
    setUsage: (next) => {
      usage = next;
    },
    setUsageError: (next) => {
      usageError = next;
    },
  };
}

function toolContext(sessionID = SESSION_ID): NativeToolContext {
  return {
    sessionID,
    agent: "build",
    messageID: "msg_current",
    id: "call_current",
    signal: new AbortController().signal,
    progress: async () => undefined,
  } as unknown as NativeToolContext;
}

async function executeTool(harness: Harness, action: unknown): Promise<Record<string, any>> {
  const tool = harness.tools.get(CONTEXT_MANAGEMENT_TOOL_ID);
  if (tool === undefined) throw new Error("context_management tool was not registered");
  const result = (await tool.execute({ action }, toolContext())) as { output?: string };
  if (typeof result.output !== "string") throw new Error("tool result has no text output");
  return JSON.parse(result.output) as Record<string, any>;
}

function userMessages(): Array<Record<string, any>> {
  return [
    { role: "user", content: [{ type: "text", text: "older requirement" }] },
    { role: "assistant", content: [{ type: "text", text: "older decision" }] },
    { role: "user", content: [{ type: "text", text: "current request" }] },
  ];
}

function measuredUsage(input: {
  readonly measured: number;
  readonly limit: number;
  readonly model?: { readonly id: string; readonly providerID: string };
}): unknown {
  return {
    estimatedTotal: Math.round(input.measured * 1.1),
    window: {
      measured: input.measured,
      limit: input.limit,
      ...(input.model === undefined ? {} : { model: input.model }),
    },
  };
}

describe("pressure projection", () => {
  test("keeps measured and estimated values separate and records an upward transition", () => {
    const snapshot = projectPressure({
      sessionID: SESSION_ID,
      model: { providerID: "provider-a", modelID: "model-small" },
      usage: {
        estimatedTotal: 90_000,
        window: { measured: 82_000, limit: 100_000 },
      },
      previousBand: "normal",
    });
    expect(snapshot.source).toBe("measured");
    expect(snapshot.band).toBe("elevated");
    expect(snapshot.measuredTokens).toBe(82_000);
    expect(snapshot.estimatedTokens).toBe(90_000);
    expect(snapshot.limitTokens).toBe(100_000);
    expect(snapshot.percentUsed).toBe(82);
    expect(snapshot.transition).toEqual({ from: "normal", to: "elevated" });
  });

  test("a smaller destination window wins over a window reported for the old model", () => {
    const snapshot = projectPressure({
      sessionID: SESSION_ID,
      model: { providerID: "provider-a", modelID: "model-small" },
      usage: {
        window: {
          measured: 45_000,
          limit: 200_000,
          model: { providerID: "provider-a", modelID: "model-large" },
        },
      },
      resolvedLimit: 50_000,
    });
    expect(snapshot.source).toBe("measured");
    expect(snapshot.limitTokens).toBe(50_000);
    expect(snapshot.band).toBe("critical");
    expect(snapshot.percentUsed).toBe(90);
    expect(snapshot.warnings.some((warning) => warning.startsWith("usage_model_mismatch"))).toBe(
      true,
    );
  });

  test("missing usage and missing limits stay unknown rather than zero", () => {
    const noUsage = projectPressure({ sessionID: SESSION_ID });
    expect(noUsage.source).toBe("unknown");
    expect(noUsage.band).toBe("unknown");
    expect(noUsage.percentUsed).toBeUndefined();
    expect(noUsage.warnings.some((warning) => warning.startsWith("usage_unavailable"))).toBe(true);

    const noLimit = projectPressure({
      sessionID: SESSION_ID,
      usage: { window: { measured: 50_000, limit: 0 } },
    });
    expect(noLimit.source).toBe("unknown");
    expect(noLimit.band).toBe("unknown");
    expect(noLimit.measuredTokens).toBe(50_000);
    expect(noLimit.warnings.some((warning) => warning.startsWith("context_limit_missing"))).toBe(
      true,
    );
  });
});

describe("skill discovery request policy", () => {
  const source = `Intro.
<available_skills>
  <skill>
    <id>x</id>
    <name>x</name>
    <description>Example</description>
  </skill>
</available_skills>`;
  const compact = "Intro.\n<available_skills>\n- x: Example\n</available_skills>";

  for (const [kind, agent] of [
    ["context", "build"],
    ["generate", "title"],
    ["compaction", "compaction"],
  ] as const) {
    test(`${kind} shares one policy lookup and preserves native skill updates`, async () => {
      const harness = createHarness();
      const calls: string[] = [];
      const dispose = await registerPressure(
        harness.ctx,
        async (sessionID) => {
          calls.push(sessionID);
          if (sessionID === "foreign") throw Error("foreign");
          return {
            enabled: sessionID !== "disabled",
            compactSkillDiscovery: sessionID !== "default",
          };
        },
        harness.runtime,
      );
      try {
        for (const sessionID of ["opted-in", "default", "disabled", "foreign"]) {
          const instructions = [{ key: "core/skill-guidance", text: source }];
          const part = { text: source, metadata: { experimental: { instructions } } };
          const messages = [
            { role: "user", content: [{ type: "text", text: `Skill update: ${source}` }] },
          ];
          const event = {
            sessionID,
            agent,
            system: [structuredClone(part)],
            messages: structuredClone(messages),
            tools: { [CONTEXT_MANAGEMENT_TOOL_ID]: {}, skill: {} },
          };
          await harness.hooks.get(kind)!(event);
          expect(event.system).toEqual([
            { ...part, text: sessionID === "opted-in" ? compact : source },
          ]);
          expect(event.messages).toEqual(messages);
          expect(event.tools).toHaveProperty("skill");
          expect(Object.hasOwn(event.tools, CONTEXT_MANAGEMENT_TOOL_ID)).toBe(
            sessionID === "foreign" || (agent === "build" && sessionID !== "disabled"),
          );
        }
        expect(calls).toEqual(["opted-in", "default", "disabled", "foreign"]);
      } finally {
        await dispose();
      }
    });
  }

  test("unexpected system access errors do not bypass control tool suppression", async () => {
    const harness = createHarness();
    const dispose = await registerPressure(
      harness.ctx,
      async () => ({ enabled: true, compactSkillDiscovery: true }),
      harness.runtime,
    );
    try {
      const event = {
        sessionID: SESSION_ID,
        agent: "summary",
        get system() {
          throw Error("unavailable");
        },
        tools: { [CONTEXT_MANAGEMENT_TOOL_ID]: {} },
        messages: [],
      };
      await harness.hooks.get("generate")!(event);
      expect(event.tools).not.toHaveProperty(CONTEXT_MANAGEMENT_TOOL_ID);
    } finally {
      await dispose();
    }
  });
});

describe("registered context_management tool", () => {
  test("observes only enabled primary preparations", async () => {
    const h = createHarness();
    let enabled = true;
    let inspect = true;
    let unavailable = false;
    const close = await registerPressure(
      h.ctx,
      async () => {
        if (unavailable) throw Error("unbound");
        return { enabled, inspect, compactSkillDiscovery: false };
      },
      h.runtime,
    );
    try {
      const event = {
        sessionID: SESSION_ID,
        agent: "build",
        model: { providerID: "local", id: "a" },
        messages: [],
        tools: { read: {} },
        system: [{ text: "ok" }],
      };
      await h.hooks.get("context")!(event);
      for (const kind of ["generate", "compaction"])
        await h.hooks.get(kind)!({ ...event, tools: {} });
      expect(h.runtime.observations.get(SESSION_ID)?.tools).toEqual(["read"]);
      unavailable = true;
      await h.hooks.get("context")!(event);
      expect(h.runtime.observations.get(SESSION_ID)).toBeUndefined();
      unavailable = false;
      inspect = false;
      await h.hooks.get("context")!(event);
      expect(h.runtime.observations.get(SESSION_ID)).toBeUndefined();
      inspect = true;
      await h.hooks.get("context")!(event);
      expect(h.runtime.observations.get(SESSION_ID)?.changes).toBeUndefined();
      enabled = false;
      await h.hooks.get("context")!(event);
      expect(h.runtime.observations.get(SESSION_ID)).toBeUndefined();
    } finally {
      await close();
    }
  });
  test("foreign location hooks never remove the owner's tool regardless of hook order", async () => {
    const owner = createHarness(),
      foreign = createHarness();
    const closeOwner = await registerPressure(owner.ctx, defaultPolicy, owner.runtime);
    const closeForeign = await registerPressure(
      foreign.ctx,
      async () => {
        throw Error("foreign");
      },
      foreign.runtime,
    );
    try {
      for (const order of [
        [owner, foreign],
        [foreign, owner],
      ]) {
        const event = {
          sessionID: SESSION_ID,
          agent: "build",
          messages: userMessages(),
          tools: { [CONTEXT_MANAGEMENT_TOOL_ID]: {} },
          system: [],
          model: { providerID: "local", id: "agent" },
        };
        for (const h of order) await h.hooks.get("context")!(event);
        expect(event.tools).toHaveProperty(CONTEXT_MANAGEMENT_TOOL_ID);
        expect(owner.runtime.observations.get(SESSION_ID)).toBeDefined();
        expect(foreign.runtime.observations.get(SESSION_ID)).toBeUndefined();
      }
    } finally {
      await closeOwner();
      await closeForeign();
    }
  });
  test("registers one stable owned tool and disposes it", async () => {
    const harness = createHarness({
      usage: measuredUsage({ measured: 10_000, limit: 100_000 }),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      const tool = harness.tools.get(CONTEXT_MANAGEMENT_TOOL_ID);
      expect(tool).toBeDefined();
      expect(tool?.name).toBe(CONTEXT_MANAGEMENT_TOOL_ID);
      expect(tool?.description).toBe(contextManagementContract.description);
      expect(harness.hooks.has("context")).toBe(true);
    } finally {
      await dispose();
    }
    expect(harness.tools.size).toBe(0);
    expect(harness.hooks.has("context")).toBe(false);
  });

  test("inspect reports measured pressure, the separate estimate and checkpoint state", async () => {
    const harness = createHarness({
      usage: measuredUsage({
        measured: 82_000,
        limit: 100_000,
        model: { id: "model-small", providerID: "provider-a" },
      }),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      const payload = await executeTool(harness, "inspect");
      expect(payload.tool).toBe(CONTEXT_MANAGEMENT_TOOL_ID);
      expect(payload.action).toBe("inspect");
      expect(payload.status).toBe("ok");
      const pressure = payload.pressure as ContextPressureSnapshot;
      expect(pressure.source).toBe("measured");
      expect(pressure.band).toBe("elevated");
      expect(pressure.measuredTokens).toBe(82_000);
      expect(pressure.estimatedTokens).toBe(90_200);
      expect(pressure.limitTokens).toBe(100_000);
      expect(pressure.percentUsed).toBe(82);
      expect(payload.checkpoint).toEqual({ state: "idle" });
      expect(harness.compactCalls()).toHaveLength(0);
      expect(harness.guardCalls()).toHaveLength(0);
    } finally {
      await dispose();
    }
  });

  test("inspect stays unknown when host usage or the destination limit is unavailable", async () => {
    const noUsage = createHarness({ usageError: new Error("usage unavailable") });
    const disposeNoUsage = await registerPressure(noUsage.ctx, defaultPolicy, noUsage.runtime);
    try {
      const pressure = (await executeTool(noUsage, "inspect")).pressure as ContextPressureSnapshot;
      expect(pressure.source).toBe("unknown");
      expect(pressure.band).toBe("unknown");
      expect(pressure.percentUsed).toBeUndefined();
      expect(pressure.warnings).toContain(
        "usage_unavailable: no measured or estimated context usage is available",
      );
    } finally {
      await disposeNoUsage();
    }

    const noLimit = createHarness({
      usage: { window: { measured: 50_000, limit: 0 } },
    });
    const disposeNoLimit = await registerPressure(noLimit.ctx, defaultPolicy, noLimit.runtime);
    try {
      const pressure = (await executeTool(noLimit, "inspect")).pressure as ContextPressureSnapshot;
      expect(pressure.source).toBe("unknown");
      expect(pressure.measuredTokens).toBe(50_000);
      expect(pressure.limitTokens).toBeUndefined();
      expect(pressure.warnings.some((warning) => warning.startsWith("context_limit_missing"))).toBe(
        true,
      );
    } finally {
      await disposeNoLimit();
    }
  });

  test("a fresh measured zero wins over an earlier estimate", async () => {
    const harness = createHarness({ usage: { estimatedTotal: 92, window: { limit: 100 } } });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      expect((await executeTool(harness, "inspect")).pressure).toMatchObject({
        source: "estimated",
        percentUsed: 92,
        band: "critical",
      });
      harness.setUsage({ data: { estimatedTotal: 92, window: { measured: 0, limit: 100 } } });
      expect((await executeTool(harness, "inspect")).pressure).toMatchObject({
        source: "measured",
        percentUsed: 0,
        band: "normal",
      });
      expect(harness.usageCalls()).toBe(2);
    } finally {
      await dispose();
    }
  });

  for (const route of ["named", "default", "unset", "disabled", "unavailable"] as const) {
    test(`agent selection without session override: ${route}`, async () => {
      const inherited = route === "named" || route === "default";
      const selected = { providerID: "p", id: "small" };
      const harness = createHarness({
        sessionModel: undefined,
        defaultModel: { providerID: "p", id: "unrelated" },
        useDefaultAgent: route === "default",
        agentModel: route === "unset" ? undefined : selected,
        models: [
          { providerID: "p", id: "large", enabled: true },
          ...(route === "unavailable"
            ? []
            : [
                {
                  ...selected,
                  enabled: route !== "disabled",
                  limit: { input: 50_000, context: 80_000 },
                },
              ]),
        ],
        usage: {
          data: {
            window: {
              measured: 45_000,
              limit: 200_000,
              model: { providerID: "p", modelID: "large" },
            },
          },
        },
      });
      const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
      try {
        const { pressure } = await executeTool(harness, "inspect");
        expect(pressure).toMatchObject({
          model: { providerID: "p", modelID: inherited ? "small" : "large" },
          band: inherited ? "critical" : "normal",
          limitTokens: inherited ? 50_000 : 200_000,
          percentUsed: inherited ? 90 : 22.5,
        });
        expect(harness.usageCalls()).toBe(1);
        expect(harness.compactCalls()).toHaveLength(0);
      } finally {
        await dispose();
      }
    });
  }

  test("a model switch to a smaller window recalculates pressure and band", async () => {
    const harness = createHarness({
      agentModel: { id: "model-large", providerID: "provider-a" },
      sessionModel: { id: "model-small", providerID: "provider-a" },
      usage: {
        estimatedTotal: 40_000,
        window: {
          measured: 45_000,
          limit: 200_000,
          model: { id: "model-large", providerID: "provider-a" },
        },
      },
      models: [
        { id: "model-small", providerID: "provider-a", limit: { context: 50_000 } },
        { id: "model-large", providerID: "provider-a", limit: { context: 200_000 } },
      ],
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      const pressure = (await executeTool(harness, "inspect")).pressure as ContextPressureSnapshot;
      expect(pressure.limitTokens).toBe(50_000);
      expect(pressure.percentUsed).toBe(90);
      expect(pressure.band).toBe("critical");
      expect(pressure.warnings.some((warning) => warning.startsWith("usage_model_mismatch"))).toBe(
        true,
      );
    } finally {
      await dispose();
    }
  });

  test("malformed actions are rejected before any host read", async () => {
    const harness = createHarness({
      usage: measuredUsage({ measured: 10_000, limit: 100_000 }),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      await expect(executeTool(harness, "verify")).rejects.toThrow(/INVALID_INPUT/);
      await expect(executeTool(harness, undefined)).rejects.toThrow(/INVALID_INPUT/);
      expect(harness.usageCalls()).toBe(0);
    } finally {
      await dispose();
    }
  });

  test("a disabled family hides the tool and refuses execution", async () => {
    const harness = createHarness({
      usage: measuredUsage({ measured: 95_000, limit: 100_000 }),
    });
    const dispose = await registerPressure(
      harness.ctx,
      async () => ({ enabled: false, compactSkillDiscovery: false }),
      harness.runtime,
    );
    try {
      const event = {
        sessionID: SESSION_ID,
        agent: "build",
        tools: { [CONTEXT_MANAGEMENT_TOOL_ID]: { description: "x", input: {} } },
        messages: userMessages(),
      };
      await harness.hooks.get("context")!(event);
      expect(event.tools).not.toHaveProperty(CONTEXT_MANAGEMENT_TOOL_ID);
      expect(harness.usageCalls()).toBe(0);
      await expect(executeTool(harness, "inspect")).rejects.toThrow(/disabled/);
    } finally {
      await dispose();
    }
  });
});

describe("transition notices", () => {
  test("appends one bounded notice per upward band crossing without rewriting earlier messages", async () => {
    const harness = createHarness({
      usage: measuredUsage({ measured: 95_000, limit: 100_000 }),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      const messages = userMessages();
      const older = structuredClone(messages.slice(0, 2));
      const admit = async (): Promise<Record<string, unknown>> => {
        const prompt = { sessionID: SESSION_ID, metadata: { foreign: true } };
        await harness.hooks.get("prompt")!(prompt);
        return prompt.metadata;
      };
      const metadata = await admit();
      expect(metadata).toEqual({ foreign: true, vvocPressure: "critical" });
      Object.assign(messages[2]!, { metadata });
      const original = structuredClone(messages);
      const event = () => ({
        sessionID: SESSION_ID,
        agent: "build",
        model: { id: "model-small", providerID: "provider-a" },
        messages,
      });
      await harness.hooks.get("context")!(event());
      const first = messages[2]!.content as Array<Record<string, unknown>>;
      expect(first.some((part) => String(part.text).includes(PRESSURE_NOTICE_MARKER))).toBe(true);
      expect(messages.slice(0, 2)).toEqual(older);
      for (const kind of ["context", "generate", "compaction"]) {
        const replay = structuredClone(original);
        await harness.hooks.get(kind)!({ ...event(), messages: replay });
        expect(replay).toEqual(messages);
      }
      expect(await admit()).toEqual({ foreign: true });

      await harness.hooks.get("context")!(event());
      const markerParts = () =>
        (messages[2]!.content as Array<Record<string, unknown>>).filter((part) =>
          String(part.text).includes(PRESSURE_NOTICE_MARKER),
        );
      expect(markerParts()).toHaveLength(1);

      harness.setUsage(measuredUsage({ measured: 10_000, limit: 100_000 }));
      expect(await admit()).toEqual({ foreign: true });
      await harness.hooks.get("context")!(event());
      expect(markerParts()).toHaveLength(1);

      // A later turn starts from the unchanged earlier history with a new user message.
      messages[2] = { role: "user", content: [{ type: "text", text: "next request" }] };
      harness.setUsage(measuredUsage({ measured: 95_000, limit: 100_000 }));
      Object.assign(messages[2]!, { metadata: await admit() });
      await harness.hooks.get("context")!(event());
      expect(markerParts()).toHaveLength(1);
      expect(messages.slice(0, 2)).toEqual(older);
    } finally {
      await dispose();
    }
  });

  test("does not read usage or inject during control-only work", async () => {
    const harness = createHarness({
      usage: measuredUsage({ measured: 99_000, limit: 100_000 }),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      const messages = userMessages();
      const before = structuredClone(messages);
      const tools = { [CONTEXT_MANAGEMENT_TOOL_ID]: { description: "x", input: {} } };
      await harness.hooks.get("context")!({
        sessionID: SESSION_ID,
        agent: "compaction",
        messages,
        tools,
      });
      expect(messages).toEqual(before);
      expect(tools).not.toHaveProperty(CONTEXT_MANAGEMENT_TOOL_ID);
      expect(harness.usageCalls()).toBe(0);
    } finally {
      await dispose();
    }
  });
});

describe("checkpoint admission", () => {
  test("invalid text and premature completion are not valid control results", () => {
    for (const text of [
      "ok",
      "{}",
      JSON.stringify({
        tool: "context_management",
        action: "checkpoint",
        status: "admitted",
        completion: "completed",
      }),
    ]) {
      expect(contextManagementResultSchema.safeParse(text).success).toBe(false);
    }
  });
  test("cancelling the queued checkpoint releases only the matching admission", async () => {
    const harness = createHarness();
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      await executeTool(harness, "checkpoint");
      for (const inboxID of ["other", "inbox_1"]) {
        harness.pushEvent({
          type: "session.inbox.cancelled",
          data: { sessionID: SESSION_ID, inboxID },
        });
        await Bun.sleep(0);
        expect((await executeTool(harness, "checkpoint")).status).toBe(
          inboxID === "other" ? "duplicate" : "admitted",
        );
      }
    } finally {
      await dispose();
    }
  });
  test("requests normal permission, steers one checkpoint, and never reports completion", async () => {
    const harness = createHarness({
      usage: measuredUsage({ measured: 85_000, limit: 100_000 }),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      const payload = await executeTool(harness, "checkpoint");
      expect(payload.status).toBe("admitted");
      expect(payload.completion).toBe("pending");
      expect(payload.inboxID).toBe("inbox_1");
      expect(JSON.stringify(payload)).not.toContain("completed");
      expect(harness.guardCalls()).toHaveLength(1);
      expect(harness.guardCalls()[0]).toMatchObject({
        sessionID: SESSION_ID,
        action: "context_management",
        resources: [SESSION_ID],
        metadata: { tool: CONTEXT_MANAGEMENT_TOOL_ID, operation: "checkpoint" },
      });
      expect(harness.compactCalls()).toEqual([{ sessionID: SESSION_ID, delivery: "steer" }]);
    } finally {
      await dispose();
    }
  });

  test("permission denial prevents host admission", async () => {
    const harness = createHarness({
      permissionError: new PermissionDeniedError("context_management"),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      const payload = await executeTool(harness, "checkpoint");
      expect(payload.status).toBe("denied");
      expect(payload.reason).toBe("permission_denied");
      expect(harness.compactCalls()).toHaveLength(0);
    } finally {
      await dispose();
    }
  });

  test("duplicate and active-compaction requests are rejected without a second host admission", async () => {
    const harness = createHarness({
      usage: measuredUsage({ measured: 85_000, limit: 100_000 }),
    });
    const dispose = await registerPressure(harness.ctx, defaultPolicy, harness.runtime);
    try {
      expect((await executeTool(harness, "checkpoint")).status).toBe("admitted");
      const duplicate = await executeTool(harness, "checkpoint");
      expect(duplicate.status).toBe("duplicate");
      expect(duplicate.reason).toBe("checkpoint_already_admitted");
      expect(harness.compactCalls()).toHaveLength(1);

      harness.pushEvent({ type: "session.compaction.started", data: { sessionID: SESSION_ID } });
      await Bun.sleep(0);
      const busy = await executeTool(harness, "checkpoint");
      expect(busy.status).toBe("busy");
      expect(busy.reason).toBe("compaction_in_progress");
      expect(harness.compactCalls()).toHaveLength(1);

      harness.pushEvent({ type: "session.compaction.ended", data: { sessionID: SESSION_ID } });
      await Bun.sleep(0);
      const after = await executeTool(harness, "checkpoint");
      expect(after.status).toBe("admitted");
      expect(harness.compactCalls()).toHaveLength(2);
    } finally {
      await dispose();
    }
  });
});
