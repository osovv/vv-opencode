import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workspaceDirForSession } from "./workspace.js";
import type { Plugin } from "@opencode/plugin";
import { type VvocConfig } from "../../lib/vvoc-config.js";
import type { NativeSnapshotRuntime } from "../../runtime/context.js";
import { DEFAULT_WARM_PROMPT } from "./warming.js";
import { registerIdle, type IdleOutcome } from "./idle.js";

const SESSION_ID = "ses_idle";
const MODEL_REF = { providerID: "provider-a", id: "model-a" };

type HookCallback = (event: unknown) => Promise<void> | void;

function liveConfig(
  options: {
    readonly idleCompaction?: boolean;
    readonly decisionModel?: string | false;
    readonly resumeProbability?: number;
    readonly enabled?: boolean;
  } = {},
): VvocConfig {
  return {
    decisionModel: options.decisionModel,
    plugins: {
      "context-management": {
        enabled: options.enabled ?? true,
        idleCompaction: options.idleCompaction ?? true,
        ...(options.resumeProbability === undefined
          ? {}
          : { resumeProbability: options.resumeProbability }),
      },
    },
  } as unknown as VvocConfig;
}

function modelInfo(
  options: {
    readonly ttl?: string | null;
    readonly warming?: unknown;
    readonly compaction?: unknown;
    readonly cost?: unknown;
  } = {},
): Record<string, unknown> {
  const cache: Record<string, unknown> = {};
  if (options.ttl !== null) cache.ttl = options.ttl ?? "5m";
  if (options.warming !== undefined) cache.warming = options.warming;
  return {
    id: MODEL_REF.id,
    enabled: true,
    modelID: MODEL_REF.id,
    providerID: MODEL_REF.providerID,
    settings: {
      cache,
      ...(options.compaction === undefined ? {} : { compaction: options.compaction }),
    },
    cost: options.cost ?? [
      {
        input: 3,
        output: 15,
        cache: { read: 0.3, write: 3.75 },
      },
    ],
    limit: { context: 200_000, output: 32_000 },
  };
}

function usageInfo(
  options: {
    readonly measured?: number | null;
    readonly cacheRead?: number;
    readonly cacheWrite?: number;
    readonly model?: unknown;
  } = {},
): Record<string, unknown> {
  return {
    sessionID: SESSION_ID,
    throughSeq: 1,
    compacted: false,
    compactionCount: 0,
    estimatedTotal: 100_000,
    window: {
      ...(options.measured === null ? {} : { measured: options.measured ?? 100_000 }),
      limit: 200_000,
      lastOutput: 1_000,
      lastReasoning: 0,
      model: options.model ?? MODEL_REF,
    },
    cache: {
      last: {
        input: 0,
        cacheRead: options.cacheRead ?? 100_000,
        cacheWrite: options.cacheWrite ?? 0,
      },
      session: { input: 0, cacheRead: 100_000, cacheWrite: 0 },
      misses: 0,
    },
  };
}

interface SessionFixture {
  id: string;
  projectID: string;
  model?: unknown;
  parentID?: string;
  fork?: unknown;
  time: { created: number; updated: number; idle?: number };
}

function sessionInfo(
  options: {
    readonly parentID?: string;
    readonly fork?: unknown;
    readonly model?: unknown;
  } = {},
): SessionFixture {
  return {
    id: SESSION_ID,
    projectID: "project",
    model: options.model ?? MODEL_REF,
    time: { created: 0, updated: 0 },
    ...(options.parentID === undefined ? {} : { parentID: options.parentID }),
    ...(options.fork === undefined ? {} : { fork: options.fork }),
  };
}

function familyView(
  options: {
    readonly familyId?: string;
    readonly source?: "metadata" | "config";
    readonly plugins?: Record<string, boolean>;
  } = {},
): Record<string, unknown> {
  return {
    familyId: options.familyId ?? SESSION_ID,
    locationDirectory: "/repo",
    settings: {
      version: 1,
      roles: {},
      plugins: options.plugins ?? { "context-management": true },
    },
    vvoc: liveConfig(),
    roleModels: {},
    source: options.source ?? "metadata",
    settingsId: "fixture",
  };
}

class FakeClock {
  current = 1_700_000_000_000;
  private nextHandle = 1;
  private readonly timers = new Map<
    number,
    { readonly at: number; readonly callback: () => void | Promise<void> }
  >();
  lastDelay: number | undefined;

  readonly now = (): number => this.current;

  readonly setTimer = (callback: () => void | Promise<void>, delayMs: number): unknown => {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.lastDelay = delayMs;
    this.timers.set(handle, { at: this.current + delayMs, callback });
    return handle;
  };

  readonly clearTimer = (handle: unknown): void => {
    this.timers.delete(Number(handle));
  };

  pending(): number {
    return this.timers.size;
  }

  jump(milliseconds: number): void {
    this.current += milliseconds;
  }

  async runNext(): Promise<boolean> {
    const next = [...this.timers.entries()].sort((left, right) => left[1].at - right[1].at)[0];
    if (next === undefined) return false;
    this.timers.delete(next[0]);
    this.current = Math.max(this.current, next[1].at);
    await next[1].callback();
    return true;
  }
}

function createEventQueue(): {
  push(event: unknown): void;
  stream(signal?: AbortSignal): AsyncIterable<unknown>;
} {
  const pending: unknown[] = [];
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
          yield pending.shift();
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

interface HarnessState {
  managed?: Set<string>;
  onUsage?: () => void;
  parents?: Record<string, string | undefined>;
  config: VvocConfig;
  session: SessionFixture;
  family: Record<string, unknown>;
  models: unknown[];
  usage: unknown;
  active: Record<string, unknown>;
  inbox: unknown[];
  jobs: unknown[];
  configEntries: unknown[];
  errors: {
    modelList?: Error;
    configGet?: Error;
    active?: Error;
    inbox?: Error;
    jobs?: Error;
    usage?: Error;
    family?: Error;
    compact?: Error;
    sessionGet?: Error;
    idleHook?: Error;
  };
}

interface Harness {
  readonly ctx: Plugin.Context;
  readonly runtime: NativeSnapshotRuntime;
  readonly clock: FakeClock;
  readonly hooks: Map<string, HookCallback>;
  readonly reports: IdleOutcome[];
  readonly calls: { readonly compact: unknown[] };
  readonly state: HarnessState;
  readonly events: ReturnType<typeof createEventQueue>;
  setup(): Promise<void>;
  cleanup(): Promise<void>;
  idle(background?: readonly unknown[]): Promise<void>;
  runNextTimer(): Promise<boolean>;
  flushEvents(): Promise<void>;
  skipReasons(): string[];
}

function createHarness(overrides: Partial<HarnessState> = {}): Harness {
  const clock = new FakeClock();
  const hooks = new Map<string, HookCallback>();
  const reports: IdleOutcome[] = [];
  const compactCalls: unknown[] = [];
  const events = createEventQueue();
  const state: HarnessState = {
    config: overrides.config ?? liveConfig({ resumeProbability: 1 }),
    session: overrides.session ?? sessionInfo(),
    family: overrides.family ?? familyView(),
    models: overrides.models ?? [modelInfo()],
    usage: overrides.usage ?? usageInfo(),
    active: overrides.active ?? {},
    inbox: overrides.inbox ?? [],
    jobs: overrides.jobs ?? [],
    configEntries: overrides.configEntries ?? [],
    errors: overrides.errors ?? {},
  };

  const client = {
    model: {
      async list() {
        if (state.errors.modelList !== undefined) throw state.errors.modelList;
        return { data: state.models };
      },
    },
    config: {
      async get() {
        if (state.errors.configGet !== undefined) throw state.errors.configGet;
        return state.configEntries;
      },
    },
    session: {
      async get({ sessionID }: { sessionID: string }) {
        if (!state.parents || !Object.hasOwn(state.parents, sessionID))
          throw Error("unknown session");
        return { id: sessionID, parentID: state.parents[sessionID] };
      },
      async active() {
        if (state.errors.active !== undefined) throw state.errors.active;
        return state.active;
      },
      inbox: {
        async list() {
          if (state.errors.inbox !== undefined) throw state.errors.inbox;
          return state.inbox;
        },
      },
      async compact(input: unknown) {
        compactCalls.push(input);
        if (state.errors.compact !== undefined) throw state.errors.compact;
        return { id: "inbox_1" };
      },
    },
    experimental: {
      job: {
        async list() {
          if (state.errors.jobs !== undefined) throw state.errors.jobs;
          return state.jobs;
        },
      },
      session: {
        async contextUsage(input: { topItems: number; includeText: boolean }) {
          state.onUsage?.();
          if (input.topItems !== 1 || input.includeText !== false)
            throw Error("invalid usage query");
          if (state.errors.usage !== undefined) throw state.errors.usage;
          return state.usage;
        },
      },
    },
  };

  const runtime = {
    client: async () => client,
    settings: {
      async readOnly() {
        return state.family;
      },
      async configFor() {
        if (state.errors.family !== undefined) throw state.errors.family;
        return state.family;
      },
    },
  } as unknown as NativeSnapshotRuntime;

  const ctx = {
    app: { version: "2.5.1" },
    location: {
      directory: "/repo",
      project: { id: "project", directory: "/repo", canonical: "/repo" },
    },
    session: {
      async hook(name: string, callback: HookCallback) {
        if (name === "experimental.idle" && state.errors.idleHook !== undefined) {
          throw state.errors.idleHook;
        }
        hooks.set(name, callback);
        return {
          async dispose() {
            hooks.delete(name);
          },
        };
      },
      async get() {
        if (state.errors.sessionGet !== undefined) throw state.errors.sessionGet;
        return { ...state.session, tokens: { cache: { read: 100_000, write: 0 } } };
      },
      async compact(input: unknown) {
        return client.session.compact(input);
      },
    },
    event: {
      subscribe(options?: { readonly signal?: AbortSignal }) {
        return events.stream(options?.signal);
      },
    },
  } as unknown as Plugin.Context;

  let cleanup: (() => Promise<void>) | undefined;
  return {
    ctx,
    runtime,
    clock,
    hooks,
    reports,
    calls: { compact: compactCalls },
    state,
    events,
    async setup() {
      cleanup = await registerIdle(ctx, runtime, {
        managed: state.managed,
        now: clock.now,
        setTimer: clock.setTimer,
        clearTimer: clock.clearTimer,
        loadConfig: async () => state.config,
        report: (outcome) => {
          reports.push(outcome);
        },
      });
    },
    async cleanup() {
      if (cleanup === undefined) return;
      const dispose = cleanup;
      cleanup = undefined;
      await dispose();
    },
    async idle(background: readonly unknown[] = []) {
      const hook = hooks.get("experimental.idle");
      if (hook === undefined) throw new Error("experimental.idle hook not registered");
      if (state.session.time.idle === undefined) {
        await hooks.get("context")?.({ sessionID: SESSION_ID, agent: "build" });
      }
      await hook({ sessionID: SESSION_ID, background });
      if (state.session.time.idle === undefined) {
        state.session.time.idle = clock.now();
      }
    },
    async runNextTimer() {
      return clock.runNext();
    },
    async flushEvents() {
      for (let turn = 0; turn < 8; turn += 1) {
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 0);
        });
      }
    },
    skipReasons() {
      return reports
        .filter((outcome) => outcome.stage === "skipped")
        .map((outcome) => outcome.reason);
    },
  };
}

async function scheduleAndRun(harness: Harness): Promise<void> {
  await harness.idle();
  await harness.runNextTimer();
}

describe("idle workspace turn", () => {
  let old: string | undefined;
  let root: string;
  let note: string;
  let h: Harness;
  const calls: Array<{ text: string; metadata: Record<string, string> }> = [];
  beforeEach(async () => {
    old = process.env.XDG_DATA_HOME;
    root = mkdtempSync(join(tmpdir(), "vvoc-prepare-"));
    process.env.XDG_DATA_HOME = root;
    const directory = workspaceDirForSession(SESSION_ID)!;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    note = join(directory, "state.md");
    h = createHarness();
    calls.length = 0;
    const domain = { hook: h.ctx.session.hook };
    Object.assign(h.ctx, { permission: domain, tool: domain });
    Object.assign(h.ctx.session, {
      synthetic: (input: (typeof calls)[number]) => calls.push(input),
    });
    await h.setup();
  });
  afterEach(async () => {
    await h.cleanup();
    if (old === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = old;
    rmSync(root, { recursive: true, force: true });
  });

  function context() {
    const { text, metadata } = calls[0]!;
    return {
      sessionID: SESSION_ID,
      agent: "build",
      messages: [{ role: "user", metadata, content: [{ type: "text", text }] }],
      tools: { shell: {}, write: {}, skill: {}, read: {}, context_management: {} },
      options: { maxTokens: 32000 },
    };
  }
  async function prepare() {
    await scheduleAndRun(h);
    expect(calls).toHaveLength(1);
    expect(h.calls.compact).toHaveLength(0);
    h.events.push({
      type: "session.inbox.enqueued",
      data: { sessionID: SESSION_ID, item: { type: "synthetic", payload: calls[0] } },
    });
    h.events.push({ type: "session.execution.started", data: { sessionID: SESSION_ID } });
    await h.flushEvents();
    const event = context();
    await h.hooks.get("context")!(event);
    return event;
  }
  async function finish() {
    await h.idle();
    h.state.session.time.idle = h.clock.now();
    await h.runNextTimer();
    expect(calls).toHaveLength(1);
  }

  test("disabling idle compaction also disables preparation", async () => {
    h.state.config = liveConfig({ idleCompaction: false });
    await scheduleAndRun(h);
    expect(calls).toHaveLength(0);
    expect(h.calls.compact).toHaveLength(0);
  });
  for (const reason of ["recent notes", "short cache window"])
    test(`compact directly with ${reason}`, async () => {
      if (reason === "recent notes") writeFileSync(note, "ready");
      else h.state.models = [modelInfo({ ttl: "8s" })];
      await scheduleAndRun(h);
      expect(calls).toHaveLength(0);
      expect(h.calls.compact).toHaveLength(1);
    });
  test("failed admission falls back without a second attempt", async () => {
    Object.assign(h.ctx.session, {
      synthetic(input: (typeof calls)[number]) {
        calls.push(input);
        throw Error("offline");
      },
    });
    await scheduleAndRun(h);
    expect(h.calls.compact).toHaveLength(0);
    await h.runNextTimer();
    expect(calls).toHaveLength(1);
    expect(h.calls.compact).toHaveLength(1);
  });
  test("the default idle path limits execution without changing the catalog", async () => {
    const event = await prepare();
    expect(event.tools).toEqual(context().tools);
    expect(event.options.maxTokens).toBe(2048);
    expect(() =>
      h.hooks.get("execute.before")!({
        sessionID: SESSION_ID,
        tool: "shell",
        info: { name: "shell" },
        input: { command: "false" },
      }),
    ).toThrow("private Markdown");
    const permission = { sessionID: SESSION_ID, effect: "ask" };
    await h.hooks.get("evaluate")!(permission);
    expect(permission.effect).toBe("deny");
    await finish();
    expect(h.calls.compact).toHaveLength(1);
  });
  test("a move cancels preparation", async () => {
    await prepare();
    h.events.push({
      type: "session.inbox.enqueued",
      data: { sessionID: SESSION_ID, item: { type: "move" } },
    });
    await h.flushEvents();
    expect(h.clock.pending()).toBe(0);
  });
  test("live disable stops the next preparation step", async () => {
    await prepare();
    h.state.config = liveConfig({ idleCompaction: false });
    await expect(Promise.resolve(h.hooks.get("context")!(context()))).rejects.toThrow("cancelled");
    expect(h.clock.pending()).toBe(0);
  });
  test("expired work cannot resume from a stored notice", async () => {
    await prepare();
    await h.runNextTimer();
    await expect(Promise.resolve(h.hooks.get("context")!(context()))).rejects.toThrow(
      "no longer active",
    );
    expect(h.calls.compact).toHaveLength(0);
  });
  test("a new prompt cancels pending writes but not ordinary tools", async () => {
    await prepare();
    await h.hooks.get("prompt")!({ sessionID: SESSION_ID });
    const write = () =>
      h.hooks.get("execute.before")!({
        sessionID: SESSION_ID,
        tool: "write",
        info: { name: "write" },
        input: { path: note },
      });
    expect(write).toThrow("private Markdown");
    await h.hooks.get("context")!({
      ...context(),
      messages: [{ role: "user", content: [{ type: "text", text: "new task" }] }],
    });
    expect(write).not.toThrow();
    expect(h.clock.pending()).toBe(0);
    expect(h.calls.compact).toHaveLength(0);
  });
  test("idle rechecks policy after the last preparation step", async () => {
    await prepare();
    h.state.config = liveConfig({ idleCompaction: false });
    await finish();
    expect(h.calls.compact).toHaveLength(0);
  });
  for (const cacheRead of [0, 100_000])
    test(`after original expiry: ${cacheRead} cached tokens`, async () => {
      await prepare();
      h.clock.jump(35_000);
      h.state.usage = usageInfo({ cacheRead });
      await finish();
      expect(h.calls.compact).toHaveLength(cacheRead ? 1 : 0);
    });
});

async function decisionHarness(signals: Record<string, number>, managed = false) {
  const h = createHarness({
    config: liveConfig({ resumeProbability: 1 }),
  });
  const requests: string[] = [];
  if (managed) {
    h.state.managed = new Set(["provider-a/model-a"]);
    h.state.models = [modelInfo({ warming: { interval: "270s", duration: "600s" } })];
  }
  const client = await h.runtime.client();
  Object.assign(client.session, {
    context: async () => [
      { type: "user", text: "Visible question", files: [{ data: "SECRET" }] },
      { type: "synthetic", text: "SECRET" },
      {
        type: "assistant",
        content: [
          { type: "reasoning", text: "SECRET" },
          { type: "tool", text: "SECRET" },
          { type: "text", synthetic: true, text: "SECRET" },
          { type: "text", text: "SECRET" + "a".repeat(900) + "ending" },
        ],
      },
    ],
  });
  Object.assign(h.ctx, {
    model: {
      list: async () => ({ data: [{ providerID: "test", id: "decision", enabled: true }] }),
    },
    experimental: {
      generate: {
        decisions: async ({
          input,
          questions,
        }: {
          input: { text: string }[];
          questions: { name: string }[];
        }) => {
          requests.push(input[0]!.text);
          return {
            answers: questions.map(({ name }) => ({
              type: "predicate",
              name,
              probability: signals[name] ?? 0,
            })),
          };
        },
      },
    },
  });
  await h.setup();
  const ping = async (text = DEFAULT_WARM_PROMPT) =>
    h.hooks.get("generate")?.({
      sessionID: SESSION_ID,
      model: MODEL_REF,
      messages: [{ role: "user", content: [{ type: "text", text }] }],
    });
  return { h, requests, ping };
}

describe("native idle decisions", () => {
  test("preserve visible dialogue including split parts within the excerpt limit", async () => {
    const marker = `syn_${"x".repeat(32)}`;
    const messages = [
      { type: "user", text: `visible ${marker}` },
      {
        type: "assistant",
        content: [
          { type: "text", text: 'LEFT"' },
          { type: "text", text: "PROTECTED" + "x".repeat(790) },
        ],
      },
    ];
    const { h, requests } = await decisionHarness({ closure: 1 });
    Object.assign((await h.runtime.client()).session, { context: async () => messages });
    await scheduleAndRun(h);
    await h.runNextTimer();
    expect(requests).toHaveLength(1);
    expect(JSON.parse(requests[0]!)).toEqual([
      { role: "user", text: `visible ${marker}` },
      { role: "assistant", text: '"PROTECTED' + "x".repeat(790) },
    ]);
    expect(messages[0]!.text).toContain(marker);
    await h.cleanup();
  });
  test("short window uses half the remaining time; false avoids decision discovery", async () => {
    for (const enabled of [true, false]) {
      const { h, requests } = await decisionHarness({ closure: 1 });
      h.state.models = [modelInfo({ ttl: "10s" })];
      h.state.config = liveConfig({
        decisionModel: enabled ? "auto" : false,
        resumeProbability: 1,
      });
      await h.idle();
      expect(h.clock.lastDelay).toBe(enabled ? 4500 : 9000);
      if (enabled) await h.runNextTimer();
      await h.runNextTimer();
      expect(requests.length).toBe(enabled ? 1 : 0);
      expect(h.calls.compact.length).toBe(enabled ? 0 : 1);
      await h.cleanup();
    }
  });
  test("unresolved classification does not delay a profitable checkpoint", async () => {
    const { h } = await decisionHarness({});
    const started = Promise.withResolvers<void>();
    Object.assign(h.ctx.experimental.generate, {
      decisions: async () => {
        started.resolve();
        return new Promise(() => {});
      },
    });
    await h.idle();
    const forecast = h.runNextTimer();
    await started.promise;
    await h.runNextTimer();
    expect(h.calls.compact).toHaveLength(1);
    await forecast;
    await h.cleanup();
  });
  test("billing failure keeps baseline, next idle can recover on the same route", async () => {
    const { h, requests } = await decisionHarness({ closure: 1 });
    const generate = h.ctx.experimental.generate;
    const decisions = generate.decisions;
    let attempts = 0;
    Object.assign(generate, {
      decisions: async () => {
        attempts++;
        throw Error("402 insufficient funds");
      },
    });
    await scheduleAndRun(h);
    await h.runNextTimer();
    expect(h.calls.compact).toHaveLength(1);
    expect(attempts).toBe(1);
    await h.hooks.get("prompt")?.({ sessionID: SESSION_ID });
    h.state.session = sessionInfo();
    Object.assign(generate, { decisions });
    await scheduleAndRun(h);
    await h.runNextTimer();
    expect(requests).toHaveLength(1);
    expect(h.skipReasons()).toContain("thread_closed");
    expect(h.calls.compact).toHaveLength(1);
    await h.cleanup();
  });
  test("closed thread and handoff veto; ambiguity and malformed probabilities keep baseline", async () => {
    for (const [signals, expected] of [
      [{ closure: 1 }, 0],
      [{ handoff: 0.99 }, 0],
      [{ closure: 1, pending: 1 }, 1],
      [{ closure: 2 }, 1],
      [{ closure: 0.7 }, 1],
    ] as const) {
      const { h, requests } = await decisionHarness(signals);
      await scheduleAndRun(h);
      await h.runNextTimer();
      expect(h.calls.compact.length).toBe(expected);
      expect(requests).toHaveLength(1);
      expect(requests[0]).toContain("Visible question");
      expect(requests[0]).toContain("ending");
      expect(requests[0]).not.toContain("SECRET");
      await h.cleanup();
    }
  });
  test("pending feedback raises reuse, but cannot overcome unprofitable full reuse", async () => {
    for (const measured of [200_000, 100_000, 10_000]) {
      const { h, requests } = await decisionHarness({ pending: 1 });
      h.state.config = liveConfig({ decisionModel: "test/decision", resumeProbability: 0.1 });
      h.state.usage = usageInfo({ measured, cacheRead: measured });
      await scheduleAndRun(h);
      await h.runNextTimer();
      expect(requests.length).toBe(measured >= 100_000 ? 1 : 0);
      expect(h.calls.compact.length).toBe(measured === 200_000 ? 1 : 0);
      await h.cleanup();
    }
  });
  test("managed warming and summary share one assessment without extending a suppressed ping", async () => {
    for (const signal of ["closure", "later"]) {
      const { h, requests, ping } = await decisionHarness({ [signal]: 1 }, true);
      const start = h.clock.now();
      await h.idle();
      await h.runNextTimer();
      expect(requests).toHaveLength(1);
      expect(h.clock.now() - start).toBe(210000);
      h.clock.jump(60000);
      await expect(ping()).rejects.toThrow("declined automatic warming");
      await h.runNextTimer();
      expect(h.calls.compact.length).toBe(signal === "later" ? 1 : 0);
      if (signal === "later") {
        h.events.push({ type: "session.compaction.ended", data: { sessionID: SESSION_ID } });
        await h.flushEvents();
        // The native compaction hook starts a fresh warming window.
        h.clock.jump(540000);
        h.state.session.time.idle = h.clock.now() - 540000;
        await expect(ping()).rejects.toThrow("declined automatic warming");
        await h.hooks.get("prompt")?.({ sessionID: SESSION_ID });
        await ping();
      }
      expect(requests).toHaveLength(1);
      await h.cleanup();
      expect(h.clock.pending()).toBe(0);
    }
  });
  test("5s TTL: later uses the 4s economic deadline even when a ping is missing, late or stuck", async () => {
    for (const mode of ["missing", "late", "slow", "resume", "revoked"]) {
      const { h, requests, ping } = await decisionHarness({ later: 1 }, true);
      h.state.models = [
        modelInfo({ ttl: "5s", warming: { interval: "4500 millis", duration: "6750 millis" } }),
      ];
      const start = h.clock.now();
      await scheduleAndRun(h);
      expect(h.clock.now() - start).toBe(2250);
      expect(requests).toHaveLength(1);
      if (mode === "resume") await h.hooks.get("prompt")?.({ sessionID: SESSION_ID });
      if (mode === "revoked")
        h.state.config = liveConfig({ decisionModel: false, resumeProbability: 1 });
      if (mode === "slow") {
        // Simulate a delayed event loop: both deadlines have elapsed, and
        // the ping hook's policy read stalls before the checkpoint runs.
        h.clock.jump(2250);
        const get = h.ctx.session.get;
        const started = Promise.withResolvers<void>();
        const release = Promise.withResolvers<void>();
        Object.assign(h.ctx.session, {
          get: async () => {
            Object.assign(h.ctx.session, { get });
            started.resolve();
            await release.promise;
            return get({ sessionID: SESSION_ID });
          },
        });
        const pending = ping();
        await started.promise;
        await h.runNextTimer();
        expect(h.calls.compact).toHaveLength(1);
        release.resolve();
        await expect(pending).rejects.toThrow("declined automatic warming");
      } else {
        await h.runNextTimer();
        if (mode !== "resume") expect(h.clock.now() - start).toBe(4000);
        if (mode === "late") {
          h.clock.jump(1100);
          await expect(ping()).rejects.toThrow("declined automatic warming");
        }
      }
      await h.runNextTimer();
      expect(h.calls.compact.length).toBe(mode === "resume" || mode === "revoked" ? 0 : 1);
      expect(requests).toHaveLength(1);
      await h.cleanup();
      expect(h.clock.pending()).toBe(0);
    }
  });
  test("an actual prompt cancels a veto even when its text exactly matches the keep-alive", async () => {
    const { h, ping } = await decisionHarness({ closure: 1 }, true);
    await scheduleAndRun(h);
    h.clock.jump(60000);
    // OpenCode 2.5.1 provides no marker for an otherwise identical generate.
    await expect(ping(DEFAULT_WARM_PROMPT)).rejects.toThrow("declined automatic warming");
    await h.hooks.get("prompt")?.({ sessionID: SESSION_ID, text: DEFAULT_WARM_PROMPT });
    await ping(DEFAULT_WARM_PROMPT);
    expect(h.clock.pending()).toBe(0);
    await h.cleanup();
  });
  test("disabled route does not read the tail; inactive family does not classify", async () => {
    for (const disabled of ["route", "family"]) {
      const { h, requests } = await decisionHarness({ closure: 1 }, true);
      let reads = 0;
      Object.assign((await h.runtime.client()).session, {
        context: async () => {
          reads++;
          return [];
        },
      });
      if (disabled === "route") Object.assign(h.ctx.model, { list: async () => ({ data: [] }) });
      else h.state.family = familyView({ plugins: { "context-management": false } });
      await scheduleAndRun(h);
      expect(reads).toBe(0);
      expect(requests).toHaveLength(0);
      await h.cleanup();
    }
  });
  test("explicit schedules, ordinary requests and revoked selectors are never vetoed", async () => {
    for (const scenario of ["explicit", "ordinary", "revoked"]) {
      const { h, requests, ping } = await decisionHarness({ closure: 1 }, true);
      if (scenario === "explicit") h.state.managed?.clear();
      await h.idle();
      if (scenario !== "explicit") await h.runNextTimer();
      h.clock.jump(scenario === "explicit" ? 270000 : 60000);
      if (scenario === "revoked") h.state.config = liveConfig({ decisionModel: false });
      await ping(scenario === "ordinary" ? "ordinary request" : DEFAULT_WARM_PROMPT);
      expect(requests.length).toBe(scenario === "explicit" ? 0 : 1);
      await h.cleanup();
    }
  });
  test("resume cancels in-flight decisions and prevents late admission", async () => {
    const { h } = await decisionHarness({});
    const started = Promise.withResolvers<void>();
    Object.assign(h.ctx.experimental.generate, {
      decisions: async () => {
        started.resolve();
        return new Promise(() => {});
      },
    });
    await h.idle();
    const pending = h.runNextTimer();
    await started.promise;
    await h.hooks.get("prompt")?.({ sessionID: SESSION_ID });
    await pending;
    expect(h.calls.compact).toHaveLength(0);
    await h.cleanup();
  });
});

describe("idle scheduling and dispatch", () => {
  test("an unverified host cannot schedule paid summaries", async () => {
    const h = createHarness();
    Object.assign(h.ctx.app, { version: "2.5.99" });
    await h.setup();
    expect(h.hooks.size).toBe(0);
    await h.cleanup();
  });
  test("a disabled route cannot schedule or dispatch after a late revoke", async () => {
    for (const late of [false, true]) {
      const h = createHarness();
      await h.setup();
      if (late) await h.idle();
      h.state.models = [{ ...modelInfo(), enabled: false }];
      if (!late) await h.idle();
      expect(h.clock.pending()).toBe(late ? 1 : 0);
      await h.runNextTimer();
      expect(h.calls.compact).toHaveLength(0);
      await h.cleanup();
    }
  });
  test("unmodified RC.4 config and Astra Fast: rearm at minute 30 for minute 54, cancel on resume", async () => {
    for (const resume of [true, false]) {
      const model = { providerID: "openai", id: "gpt-6.3-astra-fast" };
      const config = liveConfig();
      config.plugins["context-management"] = true;
      const h = createHarness({
        config,
        session: sessionInfo({ model }),
        models: [
          {
            ...modelInfo({
              ttl: null,
              warming: { interval: "27 minutes", duration: "30 minutes" },
            }),
            ...model,
          },
        ],
        usage: usageInfo({ model, measured: 200000, cacheRead: 199000 }),
      });
      await h.setup();
      await h.idle();
      expect(h.clock.lastDelay).toBe(30 * 60000);
      h.clock.jump(27 * 60000);
      await h.hooks.get("generate")?.({
        sessionID: SESSION_ID,
        model,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: "This is a keep-alive request. Do not perform any work or use tools. Reply with exactly: OK",
              },
            ],
          },
        ],
      });
      h.events.push({
        type: "session.usage.updated",
        created: h.clock.now(),
        data: { sessionID: SESSION_ID, tokens: { cache: { read: 299000, write: 0 } } },
      });
      await h.flushEvents();
      await h.runNextTimer();
      expect(h.calls.compact).toHaveLength(0);
      expect(h.clock.pending()).toBe(1);
      expect(h.clock.lastDelay).toBe(24 * 60000);
      if (resume) await h.hooks.get("prompt")?.({ sessionID: SESSION_ID });
      await h.runNextTimer();
      expect(h.calls.compact).toHaveLength(resume ? 0 : 1);
      await h.cleanup();
    }
  });
  test("sparse lifetime override supports a custom model, then false revokes it", async () => {
    const h = createHarness({ models: [modelInfo({ ttl: null })] });
    h.state.config.plugins["context-management"] = { cacheTtl: { "provider-a": "30m" } };
    await h.setup();
    await h.idle();
    expect(h.clock.lastDelay).toBe(27 * 60000);
    h.state.config.plugins["context-management"] = { cacheTtl: { "provider-a": false } };
    await h.runNextTimer();
    expect(h.calls.compact).toHaveLength(0);
    expect(h.skipReasons()).toContain("cache_ttl_unknown");
    await h.cleanup();
  });
  test("family revocation during measurement wins over the earlier approval", async () => {
    const h = createHarness();
    h.state.onUsage = () => {
      h.state.family = familyView({ plugins: { "context-management": false } });
    };
    await h.setup();
    await scheduleAndRun(h);
    expect(h.calls.compact).toHaveLength(0);
    await h.cleanup();
  });
  test("live disable, activity or idle change during inspection prevents final admission", async () => {
    for (const [mutate, reason] of [
      [
        (state: HarnessState) => {
          state.config = liveConfig({ idleCompaction: false });
        },
        "idle_disabled",
      ],
      [
        (state: HarnessState) => {
          state.active = { [SESSION_ID]: { type: "running" } };
        },
        "activity_detected",
      ],
      [
        (state: HarnessState) => {
          state.session.time.idle = state.session.time.idle! - 1;
        },
        "activity_detected",
      ],
    ] as const) {
      const h = createHarness();
      h.state.onUsage = () => mutate(h.state);
      await h.setup();
      await scheduleAndRun(h);
      expect(h.calls.compact).toHaveLength(0);
      expect(h.skipReasons()).toContain(reason);
      await h.cleanup();
    }
  });
  test("a replacement model record with a shorter lifetime invalidates the estimate", async () => {
    const h = createHarness();
    h.state.onUsage = () => {
      h.state.models = [modelInfo({ ttl: "10s" })];
    };
    await h.setup();
    await scheduleAndRun(h);
    expect(h.calls.compact).toHaveLength(0);
    expect(h.skipReasons()).toContain("activity_detected");
    await h.cleanup();
  });
  test("final confirmation cannot recreate a family removed during measurement", async () => {
    const h = createHarness();
    let births = 0;
    h.state.onUsage = () => {
      Object.assign(h.runtime.settings, {
        readOnly: async () => undefined,
        configFor: async () => {
          births++;
          return familyView();
        },
      });
    };
    await h.setup();
    await scheduleAndRun(h);
    expect(births).toBe(0);
    expect(h.calls.compact).toHaveLength(0);
    expect(h.skipReasons()).toContain("recorded_family_disabled");
    await h.cleanup();
  });
  test("final activity wait cannot leave stale session, family or live policy", async () => {
    for (const [mutate, reason] of [
      [
        (state: HarnessState) => {
          state.session.time.idle = state.session.time.idle! - 1;
        },
        "activity_detected",
      ],
      [
        (state: HarnessState) => {
          state.session.model = { providerID: "provider-a", id: "model-b" };
        },
        "activity_detected",
      ],
      [
        (state: HarnessState) => {
          state.family = familyView({ plugins: { "context-management": false } });
        },
        "recorded_family_disabled",
      ],
      [
        (state: HarnessState) => {
          state.config = liveConfig({ idleCompaction: false });
        },
        "idle_disabled",
      ],
    ] as const) {
      const h = createHarness();
      const client = await h.runtime.client();
      h.state.onUsage = () => {
        // Inspection has already read activity and usage; arm the next
        // activity check so the change happens while final admission waits.
        const readActive = client.session.active;
        Object.assign(client.session, {
          active: async () => {
            const active = await readActive();
            mutate(h.state);
            return active;
          },
        });
      };
      await h.setup();
      await scheduleAndRun(h);
      expect(h.calls.compact).toHaveLength(0);
      expect(h.skipReasons()).toContain(reason);
      await h.cleanup();
    }
  });
  test("cancellation during final activity wait prevents admission", async () => {
    const h = createHarness();
    const client = await h.runtime.client();
    h.state.onUsage = () => {
      const readActive = client.session.active;
      Object.assign(client.session, {
        active: async () => {
          const active = await readActive();
          await h.hooks.get("prompt")?.({ sessionID: SESSION_ID });
          return active;
        },
      });
    };
    await h.setup();
    await scheduleAndRun(h);
    expect(h.calls.compact).toHaveLength(0);
    await h.cleanup();
  });
  test("recorded-family disable while the timer waits skips without admission", async () => {
    const h = createHarness();
    await h.setup();
    await h.idle();
    expect(h.clock.pending()).toBe(1);
    h.state.family = familyView({ plugins: { "context-management": false } });
    await h.runNextTimer();
    expect(h.calls.compact).toHaveLength(0);
    expect(h.skipReasons()).toContain("recorded_family_disabled");
    await h.cleanup();
  });
  test("active descendants without jobs and unresolved ancestors block idle dispatch; unrelated roots do not", async () => {
    for (const [parents, count] of [
      [{ child: SESSION_ID }, 0],
      [{ child: "middle", middle: SESSION_ID }, 0],
      [{}, 0],
      [{ child: undefined }, 1],
    ] as const) {
      const h = createHarness({ active: { child: { type: "running" } } });
      h.state.parents = parents;
      await h.setup();
      await scheduleAndRun(h);
      expect(h.calls.compact).toHaveLength(count);
      await h.cleanup();
    }
  });
  test("a changed warming horizon invalidates an already scheduled dispatch", async () => {
    const h = createHarness();
    await h.setup();
    await h.idle();
    h.state.configEntries = [{ type: "document", info: { warming: true } }];
    await h.runNextTimer();
    expect(h.calls.compact).toHaveLength(0);
    await h.cleanup();
  });
  test("a native or unknown selected variant cannot be priced as a text summary", async () => {
    for (const variant of ["opaque", "missing"]) {
      const model = { ...MODEL_REF, variant };
      const h = createHarness({
        session: sessionInfo({ model }),
        usage: usageInfo({ model }),
        models: [
          {
            ...modelInfo(),
            variants: [{ id: "opaque", settings: { compaction: { type: "native" } } }],
          },
        ],
      });
      await h.setup();
      await scheduleAndRun(h);
      expect(h.calls.compact).toHaveLength(0);
      await h.cleanup();
    }
  });
  test("does not price another summary model as a cache hit on the working model", async () => {
    const harness = createHarness({
      configEntries: [
        { type: "document", info: { agents: { compaction: { model: "other/summary" } } } },
      ],
    });
    await harness.setup();
    await scheduleAndRun(harness);
    expect(harness.calls.compact).toHaveLength(0);
    expect(harness.skipReasons()).toContain("cost_unknown");
    await harness.cleanup();
  });
  test("the idle hook schedules only; compact is called after the timer and never inside the hook", async () => {
    const harness = createHarness();
    await harness.setup();
    await harness.idle();

    expect(harness.calls.compact).toHaveLength(0);
    expect(harness.clock.pending()).toBe(1);
    expect(harness.clock.lastDelay).toBeGreaterThan(0);
    expect(harness.clock.lastDelay).toBeLessThan(300_000);

    await harness.runNextTimer();
    expect(harness.calls.compact).toEqual([{ sessionID: SESSION_ID, delivery: "queue" }]);
    expect(harness.reports).toContainEqual({
      stage: "admission",
      reason: "admitted",
      sessionID: SESSION_ID,
      estimatedSavingsUsd: expect.any(Number),
      contextTokens: 100_000,
      cacheTtlMs: 300_000,
    });
    await harness.cleanup();
  });

  test("the live config is re-read before admission and an explicit disable wins", async () => {
    const harness = createHarness();
    await harness.setup();
    await harness.idle();
    harness.state.config = liveConfig({ idleCompaction: false });
    await harness.runNextTimer();
    expect(harness.calls.compact).toHaveLength(0);
    expect(harness.skipReasons()).toContain("idle_disabled");
    await harness.cleanup();
  });

  test("a recorded family disable, non-recorded family, missing family and child session skip", async () => {
    for (const [family, reason] of [
      [familyView({ plugins: { "context-management": false } }), "recorded_family_disabled"],
      [familyView({ source: "config" }), "family_not_recorded"],
      [undefined, "family_unavailable"],
      [familyView({ familyId: "ses_other" }), "not_family_root"],
    ] as const) {
      const harness = createHarness();
      if (family === undefined) harness.state.errors.family = new Error("missing");
      else harness.state.family = family;
      await harness.setup();
      await scheduleAndRun(harness);
      expect(harness.calls.compact).toHaveLength(0);
      expect(harness.skipReasons()).toContain(reason);
      await harness.cleanup();
    }

    const child = createHarness({ session: sessionInfo({ parentID: "ses_parent" }) });
    await child.setup();
    await child.idle();
    expect(child.clock.pending()).toBe(0);
    await child.cleanup();

    const fork = createHarness({ session: sessionInfo({ fork: { sessionID: "ses_parent" } }) });
    await fork.setup();
    await fork.idle();
    expect(fork.clock.pending()).toBe(0);
    await fork.cleanup();
  });

  test("background work at idle and active, inbox or descendant work at dispatch skip", async () => {
    const background = createHarness();
    await background.setup();
    await background.idle([{ kind: "shell" }]);
    expect(background.clock.pending()).toBe(0);
    await background.cleanup();

    for (const [mutate, reason] of [
      [
        (state: HarnessState) => (state.active = { [SESSION_ID]: { type: "running" } }),
        "session_active",
      ],
      [(state: HarnessState) => (state.inbox = [{ type: "user" }]), "pending_inbox"],
      [(state: HarnessState) => (state.jobs = [{ kind: "subagent" }]), "descendant_work"],
    ] as const) {
      const harness = createHarness();
      await harness.setup();
      await harness.idle();
      mutate(harness.state);
      await harness.runNextTimer();
      expect(harness.calls.compact).toHaveLength(0);
      expect(harness.skipReasons()).toContain(reason);
      await harness.cleanup();
    }
  });

  test("a missing or stale idle timestamp is not treated as the scheduled idle period", async () => {
    const missing = createHarness();
    await missing.setup();
    await missing.idle();
    delete missing.state.session.time.idle;
    await missing.runNextTimer();
    expect(missing.calls.compact).toHaveLength(0);
    expect(missing.skipReasons()).toContain("not_idle");
    await missing.cleanup();

    const stale = createHarness();
    await stale.setup();
    await stale.idle();
    stale.state.session.time.idle = stale.clock.now() + 120_000;
    await stale.runNextTimer();
    expect(stale.calls.compact).toHaveLength(0);
    expect(stale.skipReasons()).toContain("not_idle");
    await stale.cleanup();
  });

  test("a host-derived request variant is not mistaken for a model switch", async () => {
    const harness = createHarness();
    harness.state.models = [
      {
        ...modelInfo(),
        variants: [{ id: "host-derived-variant", settings: { compaction: { type: "summary" } } }],
      },
    ];
    harness.state.usage = usageInfo({
      model: { ...MODEL_REF, variant: "host-derived-variant" },
    });
    await harness.setup();
    await scheduleAndRun(harness);
    expect(harness.calls.compact).toHaveLength(1);
    await harness.cleanup();
  });

  test("a default model switch during usage collection prevents admission", async () => {
    const h = createHarness();
    delete h.state.session.model;
    let selected = MODEL_REF;
    Object.assign(h.ctx, {
      agent: { list: async () => ({ data: [] }) },
      model: { default: async () => ({ data: selected }) },
    });
    h.state.onUsage = () => {
      selected = { ...MODEL_REF, id: "other" };
    };
    await h.setup();
    try {
      await scheduleAndRun(h);
      expect(h.calls.compact).toHaveLength(0);
      expect(h.skipReasons()).toContain("activity_detected");
    } finally {
      await h.cleanup();
    }
  });

  test("a model switch after scheduling skips admission", async () => {
    const harness = createHarness();
    await harness.setup();
    await harness.idle();
    harness.state.session.model = { providerID: "provider-a", id: "model-b" };
    await harness.runNextTimer();
    expect(harness.calls.compact).toHaveLength(0);
    expect(harness.skipReasons()).toContain("model_changed");
    await harness.cleanup();
  });

  test("native summary mode is never overridden", async () => {
    const harness = createHarness();
    harness.state.models = [modelInfo({ compaction: { type: "native" } })];
    harness.state.configEntries = [
      {
        type: "document",
        info: {
          providers: {
            "provider-a": { settings: { compaction: { type: "native" } } },
          },
        },
      },
    ];
    await harness.setup();
    await scheduleAndRun(harness);
    expect(harness.calls.compact).toHaveLength(0);
    expect(harness.skipReasons()).toContain("native_compaction_mode");
    await harness.cleanup();
  });

  test("unknown, too-short and expired cache timing skips without paid work", async () => {
    const missingTtl = createHarness();
    missingTtl.state.models = [modelInfo({ ttl: null })];
    await missingTtl.setup();
    await missingTtl.idle();
    expect(missingTtl.clock.pending()).toBe(0);
    expect(missingTtl.skipReasons()).toContain("cache_ttl_unknown");
    await missingTtl.cleanup();

    const tooShort = createHarness();
    tooShort.state.models = [modelInfo({ ttl: "1s" })];
    await tooShort.setup();
    await tooShort.idle();
    expect(tooShort.clock.pending()).toBe(0);
    expect(tooShort.skipReasons()).toContain("cache_ttl_too_short");
    await tooShort.cleanup();

    const expired = createHarness();
    await expired.setup();
    await expired.idle();
    expired.clock.jump(400_000);
    await expired.runNextTimer();
    expect(expired.calls.compact).toHaveLength(0);
    expect(expired.skipReasons()).toContain("cache_expired");
    await expired.cleanup();
  });

  test("the host compaction keep budget is used as the retained-tail estimate", async () => {
    const harness = createHarness();
    harness.state.configEntries = [
      { type: "document", info: { compaction: { keep: { tokens: 90_000 } } } },
    ];
    await harness.setup();
    await scheduleAndRun(harness);
    expect(harness.calls.compact).toHaveLength(0);
    expect(harness.skipReasons()).toContain("not_beneficial");
    await harness.cleanup();
  });

  test("missing cost, measured usage and cache evidence skip instead of estimating silently", async () => {
    for (const [mutate, reason] of [
      [(state: HarnessState) => (state.models = [modelInfo({ cost: [] })]), "cost_unknown"],
      [(state: HarnessState) => (state.usage = usageInfo({ measured: null })), "usage_unknown"],
      [
        (state: HarnessState) => (state.usage = { data: usageInfo({ measured: 0 }) }),
        "usage_unknown",
      ],
      [
        (state: HarnessState) => (state.usage = usageInfo({ cacheRead: 0, cacheWrite: 0 })),
        "cache_evidence_missing",
      ],
    ] as const) {
      const harness = createHarness();
      await harness.setup();
      await harness.idle();
      mutate(harness.state);
      await harness.runNextTimer();
      expect(harness.calls.compact).toHaveLength(0);
      expect(harness.skipReasons()).toContain(reason);
      await harness.cleanup();
    }

    const unavailable = createHarness();
    unavailable.state.errors.configGet = new Error("host config unavailable");
    await unavailable.setup();
    await scheduleAndRun(unavailable);
    expect(unavailable.calls.compact).toHaveLength(0);
    expect(unavailable.skipReasons()).toContain("host_config_unavailable");
    await unavailable.cleanup();
  });

  test("model warming overrides the document and an unknown horizon skips", async () => {
    const invalidWarming = createHarness();
    invalidWarming.state.models = [modelInfo({ warming: { duration: "soon" } })];
    await invalidWarming.setup();
    await scheduleAndRun(invalidWarming);
    expect(invalidWarming.calls.compact).toHaveLength(0);
    expect(invalidWarming.skipReasons()).toContain("warming_horizon_unknown");
    await invalidWarming.cleanup();

    const documentWarming = createHarness();
    documentWarming.state.configEntries = [
      { type: "document", info: { warming: { interval: "1m", duration: "30m" } } },
    ];
    await documentWarming.setup();
    await scheduleAndRun(documentWarming);
    expect(documentWarming.clock.lastDelay).toBe(1_800_000);
    expect(documentWarming.calls.compact).toHaveLength(0);
    expect(documentWarming.skipReasons()).toContain("cache_expired");
    await documentWarming.cleanup();

    const observed = createHarness();
    observed.state.configEntries = [
      { type: "document", info: { warming: { interval: "1m", duration: "30m", prompt: "warm" } } },
    ];
    await observed.setup();
    await observed.idle();
    observed.clock.jump(29 * 60_000);
    await observed.hooks.get("generate")?.({
      sessionID: SESSION_ID,
      model: MODEL_REF,
      messages: [{ role: "user", content: [{ type: "text", text: "warm" }] }],
    });
    observed.events.push({
      type: "session.usage.updated",
      created: observed.clock.now(),
      data: {
        sessionID: SESSION_ID,
        tokens: { cache: { read: 199000, write: 0 } },
      },
    });
    await observed.flushEvents();
    await observed.runNextTimer();
    expect(observed.calls.compact).toHaveLength(0);
    await observed.runNextTimer();
    expect(observed.calls.compact).toHaveLength(1);
    await observed.cleanup();

    const failed = createHarness({ configEntries: observed.state.configEntries });
    await failed.setup();
    await failed.idle();
    failed.clock.jump(29 * 60_000);
    await failed.hooks.get("generate")?.({
      sessionID: SESSION_ID,
      model: MODEL_REF,
      messages: [{ role: "user", content: [{ type: "text", text: "warm" }] }],
    });
    await failed.runNextTimer();
    expect(failed.calls.compact).toHaveLength(0);
    await failed.cleanup();

    const modelDisable = createHarness();
    modelDisable.state.models = [modelInfo({ warming: false })];
    modelDisable.state.configEntries = [
      { type: "document", info: { warming: { duration: "soon" } } },
    ];
    await modelDisable.setup();
    await scheduleAndRun(modelDisable);
    expect(modelDisable.calls.compact).toHaveLength(1);
    await modelDisable.cleanup();
  });
});

describe("idle cancellation, duplicates and outcomes", () => {
  test("resume, generation, model, execution and inbox activity cancel the candidate", async () => {
    for (const activity of [
      async (harness: Harness) => {
        harness.events.push({ type: "session.metadata.updated", data: { sessionID: SESSION_ID } });
        await harness.flushEvents();
      },
      async (harness: Harness) => {
        await harness.hooks.get("prompt")?.({ sessionID: SESSION_ID });
      },
      async (harness: Harness) => {
        await harness.hooks.get("generate")?.({ sessionID: SESSION_ID });
      },
      async (harness: Harness) => {
        await harness.hooks.get("context")?.({ sessionID: SESSION_ID, agent: "build" });
      },
      async (harness: Harness) => {
        harness.events.push({
          type: "session.model.selected",
          data: { sessionID: SESSION_ID, model: MODEL_REF },
        });
        await harness.flushEvents();
      },
      async (harness: Harness) => {
        harness.events.push({
          type: "session.execution.started",
          data: { sessionID: SESSION_ID },
        });
        await harness.flushEvents();
      },
      async (harness: Harness) => {
        harness.events.push({
          type: "session.inbox.enqueued",
          data: { sessionID: SESSION_ID },
        });
        await harness.flushEvents();
      },
      async (harness: Harness) => {
        harness.events.push({
          type: "session.compaction.started",
          data: { sessionID: SESSION_ID, reason: "manual" },
        });
        await harness.flushEvents();
      },
      async (harness: Harness) => {
        harness.events.push({
          type: "session.status",
          data: { sessionID: SESSION_ID, status: { type: "busy" } },
        });
        await harness.flushEvents();
      },
    ]) {
      const harness = createHarness();
      await harness.setup();
      await harness.idle();
      expect(harness.clock.pending()).toBe(1);
      await activity(harness);
      expect(harness.clock.pending()).toBe(0);
      await harness.runNextTimer();
      expect(harness.calls.compact).toHaveLength(0);
      await harness.cleanup();
    }
  });

  test("control-only context work does not cancel the candidate", async () => {
    const harness = createHarness();
    await harness.setup();
    await harness.idle();
    await harness.hooks.get("context")?.({ sessionID: SESSION_ID, agent: "compaction" });
    expect(harness.clock.pending()).toBe(1);
    await harness.runNextTimer();
    expect(harness.calls.compact).toHaveLength(1);
    await harness.cleanup();
  });

  test("duplicate idle notifications schedule once and one idle period admits once", async () => {
    const harness = createHarness();
    await harness.setup();
    await harness.idle();
    await harness.idle();
    expect(harness.clock.pending()).toBe(1);
    await harness.runNextTimer();
    expect(harness.calls.compact).toHaveLength(1);

    await harness.idle();
    expect(harness.clock.pending()).toBe(0);
    expect(harness.calls.compact).toHaveLength(1);

    harness.events.push({
      type: "session.compaction.ended",
      data: { sessionID: SESSION_ID },
    });
    await harness.flushEvents();
    expect(harness.reports).toContainEqual({
      stage: "completed",
      reason: "compaction_completed",
      sessionID: SESSION_ID,
    });

    await harness.idle();
    expect(harness.clock.pending()).toBe(0);

    await harness.hooks.get("prompt")?.({ sessionID: SESSION_ID });
    await harness.hooks.get("context")?.({ sessionID: SESSION_ID, agent: "build" });
    await harness.idle();
    expect(harness.clock.pending()).toBe(1);
    await harness.cleanup();
  });

  test("a failed host admission reports a bounded failure and does not claim a checkpoint", async () => {
    const harness = createHarness();
    harness.state.errors.compact = new Error("host refused");
    await harness.setup();
    await scheduleAndRun(harness);
    expect(harness.reports).toContainEqual({
      stage: "failed",
      reason: "admission_failed",
      sessionID: SESSION_ID,
    });
    expect(
      harness.reports.some(
        (outcome) => outcome.stage === "admission" && outcome.reason === "admitted",
      ),
    ).toBe(false);
    await harness.cleanup();
  });

  test("the checkpoint's own inbox and execution events do not erase the admission", async () => {
    const harness = createHarness();
    await harness.setup();
    await scheduleAndRun(harness);

    for (const event of [
      {
        type: "session.compaction.started",
        data: { sessionID: SESSION_ID, reason: "auto" },
      },
      {
        type: "session.inbox.enqueued",
        data: {
          sessionID: SESSION_ID,
          inboxID: "inbox_1",
          item: { type: "compaction", payload: {}, delivery: "queue" },
        },
      },
      {
        type: "session.execution.started",
        data: { sessionID: SESSION_ID },
      },
      {
        type: "session.compaction.ended",
        data: { sessionID: SESSION_ID, reason: "auto", text: "summary" },
      },
    ]) {
      harness.events.push(event);
      await harness.flushEvents();
    }

    expect(harness.reports).toContainEqual({
      stage: "completed",
      reason: "compaction_completed",
      sessionID: SESSION_ID,
    });
    await harness.cleanup();
  });

  test("user activity after admission prevents a false completion report", async () => {
    const harness = createHarness();
    await harness.setup();
    await scheduleAndRun(harness);

    harness.events.push({
      type: "session.inbox.enqueued",
      data: {
        sessionID: SESSION_ID,
        inboxID: "inbox_user",
        item: { type: "user", payload: { text: "resume" }, delivery: "queue" },
      },
    });
    harness.events.push({
      type: "session.compaction.ended",
      data: { sessionID: SESSION_ID, reason: "auto", text: "summary" },
    });
    await harness.flushEvents();

    expect(
      harness.reports.some(
        (outcome) => outcome.stage === "completed" && outcome.reason === "compaction_completed",
      ),
    ).toBe(false);
    await harness.cleanup();
  });

  test("a failed compaction event is reported distinctly from admission", async () => {
    const harness = createHarness();
    await harness.setup();
    await scheduleAndRun(harness);
    harness.events.push({
      type: "session.compaction.failed",
      data: { sessionID: SESSION_ID },
    });
    await harness.flushEvents();
    expect(harness.reports).toContainEqual({
      stage: "failed",
      reason: "compaction_failed",
      sessionID: SESSION_ID,
    });
    await harness.cleanup();
  });

  test("an unsupported idle hook degrades to a no-op without failing setup", async () => {
    const harness = createHarness();
    harness.state.errors.idleHook = new Error("experimental.idle is unsupported");
    await harness.setup();
    expect(harness.hooks.size).toBe(0);
    await harness.cleanup();
  });

  test("disposal cancels a timer, removes hooks and is idempotent", async () => {
    const harness = createHarness();
    await harness.setup();
    await harness.idle();
    expect(harness.clock.pending()).toBe(1);
    await harness.cleanup();
    expect(harness.clock.pending()).toBe(0);
    expect(harness.hooks.size).toBe(0);
    await harness.cleanup();
    expect(await harness.runNextTimer()).toBe(false);
  });
});
