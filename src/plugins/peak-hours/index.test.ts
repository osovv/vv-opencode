// FILE: src/plugins/peak-hours/index.test.ts
// VERSION: 2.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify native peak-hours plugin policy gating, hard blocks, grace, kind/agent exemptions, suggestions, soft pass-through, fail-open behavior, and an optional isolated real-host smoke that loads the built plugins with native usage and no telemetry files on the pinned OpenCode binary.
//   SCOPE: Check current family policy on every primary request, including after a toggle or move. Unconditional hook registration, per-family captured policy, native model.request hard blocking with dynamic suggestions and all-peak degradation, session-age and parentID grace, internal-kind/internal-agent/subagent exemptions, per-provider mode overrides, default production session/provider/agent registry adapters, lookup-failure fail-open, and a loopback-only real-host smoke using the exact user turn to prove primary dispatch, native usage telemetry, and hard-block zero-dispatch with a soft negative control.
//   INVARIANT: Share the pinned plugin smoke owner; keep scenario-specific behavior and assertions local.
//   DEPENDS: [bun:test, node:fs, node:path, src/plugins/peak-hours/index.ts, src/lib/peak-hours.ts, src/lib/vvoc-config.ts, src/lib/analytics/store.ts, scripts/e2e-v2/plugin-smoke.ts]
//   LINKS: [M-PLUGIN-PEAK-HOURS, V-M-PLUGIN-PEAK-HOURS, M-E2E-V2-HARNESS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   NOW - Fixed Friday 07:00 UTC evaluation instant used by default fixtures.
//   deepseekSchedules - Schedule fixture with the deepseek peak windows active at NOW.
//   baseEntry - Fully seeded entry fixture.
//   configFor - Build a vvoc config with the peak-hours plugin entry.
//   NativeModelRequest - Native model request shape used by smoke assertions.
//   makePlugin - Builds the native plugin with an injected captured policy and deps.
//   REAL_T006_HOST - Pinned host binary path enabling the real T-006 smoke suite.
//   t006SmokeDescribe - describe or describe.skip bound to whether the real host is configured.
//   PeakSmokeMode - Soft or hard peak-hours smoke mode.
//   withPeakPolicy - Build a vvoc config with a soft/hard/off peak policy active at now.
//   smokePluginSource - Generate the plugin module composing the built T-006 plugins.
//   isPrimaryTurn - Distinguish the primary request from a title quoting its user prompt.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-PLUGIN-SMOKE T-001 - Share pinned service ownership and check fresh native turns.]
//   PREVIOUS: [C-NATIVE-USAGE T-004 - Assert native usage without a VVOC log on the soft path.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { pluginSmoke, smokeTurn } from "../../../scripts/e2e-v2/plugin-smoke.js";
import { readAnalyticsRecords } from "../../lib/analytics/store.js";
import { mkdirSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildHardBlockMessage,
  createPeakHoursPlugin,
  type PeakHoursPluginDependencies,
} from "./index.js";
import {
  createDefaultVvocConfig,
  renderVvocConfig,
  type VvocConfig,
} from "../../lib/vvoc-config.js";
import type { PeakHoursEntryConfig, PeakSchedules } from "../../lib/peak-hours.js";

// Friday 2026-08-21T07:00:00Z: inside the deepseek 06:00-10:00 UTC window.
const NOW = new Date("2026-08-21T07:00:00.000Z");

const deepseekSchedules: PeakSchedules = {
  deepseek: {
    windows: [
      { start: "01:00", end: "04:00", tz: "UTC" },
      { start: "06:00", end: "10:00", tz: "UTC" },
    ],
  },
};

function baseEntry(overrides: Partial<PeakHoursEntryConfig> = {}): PeakHoursEntryConfig {
  return {
    enabled: true,
    mode: "hard",
    graceActiveSessions: true,
    schedules: deepseekSchedules,
    ...overrides,
  };
}

function configFor(entry: unknown): VvocConfig {
  const config = createDefaultVvocConfig();
  config.plugins = { ...config.plugins, "peak-hours": entry as never };
  return config;
}

interface NativeModelRequest {
  sessionID: string;
  agent: string;
  model: { providerID: string; id: string };
  kind: string;
}

async function makePlugin(
  options: {
    entry?: PeakHoursEntryConfig;
    policy?: "enabled" | "unknown" | "disabled";
    deps?: Partial<PeakHoursPluginDependencies>;
    /** Override the default registry adapter (defaults to a real envelope-shaped list). */
    agentList?: () => Promise<unknown>;
    /** Provide the default session adapter a real encoded session.get envelope. */
    sessionGet?: (input: { sessionID: string }) => Promise<unknown>;
    /** Provide the default provider adapter a real encoded provider.list envelope. */
    providerList?: () => Promise<unknown>;
    /** Use the production default session adapter backed by `sessionGet`. */
    useDefaultSession?: boolean;
    /** Use the production default provider adapter backed by `providerList`. */
    useDefaultProviders?: boolean;
  } = {},
) {
  const policy = options.policy ?? "enabled";
  const logs: Array<{ level: string; message: string; extra?: Record<string, unknown> }> = [];
  const hooks = new Map<string, (event: NativeModelRequest) => Promise<void> | void>();
  let released = false;
  const entry = options.entry ?? baseEntry();
  const config = configFor(policy === "disabled" ? false : entry);
  const fakeRuntime = {
    settings: {
      configFor: async () =>
        policy === "unknown" ? undefined : { familyId: "fam-1", vvoc: config },
    },
    release: async () => {
      released = true;
    },
  };
  const defaultAgentList = async () => ({
    location: { directory: "/project" },
    data: [
      { id: "build", name: "Build", mode: "primary" },
      { id: "general", name: "General", mode: "subagent" },
      { id: "explore", name: "Explore", mode: "subagent" },
      { id: "guardian", name: "Guardian", mode: "subagent" },
      { id: "vv-implementer", name: "Implementer", mode: "subagent" },
    ],
  });
  const fakeContext = {
    location: {
      directory: "/project",
      project: { id: "proj", directory: "/project", canonical: "/project" },
    },
    agent: {
      list: options.agentList ?? defaultAgentList,
    },
    session: {
      get: options.sessionGet ?? (async () => ({ time: { created: NOW.getTime() } })),
      hook: async (name: string, callback: (event: NativeModelRequest) => Promise<void> | void) => {
        hooks.set(name, callback);
        return { dispose: async () => undefined };
      },
    },
    provider: {
      list:
        options.providerList ??
        (async () => ({
          location: { directory: "/project" },
          data: [
            { id: "deepseek", name: "DeepSeek" },
            { id: "z-ai", name: "Z.ai" },
            { id: "qwen", name: "Qwen" },
            { id: "openai", name: "OpenAI" },
          ],
        })),
    },
  };
  const sessionDep = options.useDefaultSession
    ? undefined
    : (options.deps?.session ?? (async () => ({ createdMs: NOW.getTime(), parentID: undefined })));
  const providersDep = options.useDefaultProviders
    ? undefined
    : (options.deps?.connectedProviders ?? (async () => ["deepseek", "z-ai", "qwen", "openai"]));
  const plugin = createPeakHoursPlugin({
    acquireRuntime: async () => fakeRuntime as never,
    now: () => NOW,
    ...(sessionDep === undefined ? {} : { session: sessionDep }),
    ...(providersDep === undefined ? {} : { connectedProviders: providersDep }),
    log: (level, message, extra) => logs.push({ level, message, extra }),
    ...options.deps,
  });
  const cleanup = (await plugin.setup(fakeContext as never)) as () => Promise<void>;
  const modelRequest = async (request: Partial<NativeModelRequest> = {}) => {
    const handler = hooks.get("model.request");
    if (handler === undefined) throw new Error("no model.request hook registered");
    await handler({
      sessionID: "ses_1",
      agent: "build",
      model: { providerID: "deepseek", id: "deepseek-chat" },
      kind: "primary",
      ...request,
    });
  };
  return { config, hooks, modelRequest, logs, cleanup, isReleased: () => released };
}

describe("PeakHoursPlugin gating", () => {
  test("registers the model.request hook unconditionally", async () => {
    const enabled = await makePlugin();
    expect(enabled.hooks.has("model.request")).toBe(true);
    const disabled = await makePlugin({ policy: "disabled" });
    expect(disabled.hooks.has("model.request")).toBe(true);
  });

  test("cleanup disposes the hook and releases the runtime", async () => {
    const harness = await makePlugin();
    expect(harness.isReleased()).toBe(false);
    await harness.cleanup();
    expect(harness.isReleased()).toBe(true);
  });
});

describe("PeakHoursPlugin hard mode", () => {
  test("a family toggle takes effect on the next request in the same session", async () => {
    const harness = await makePlugin();
    try {
      await expect(harness.modelRequest()).rejects.toThrow(/PEAK_HOURS_BLOCK/);
      harness.config.plugins["peak-hours"] = false;
      await harness.modelRequest();
    } finally {
      await harness.cleanup();
    }
  });
  test("blocks a non-grace primary request before dispatch with dynamic off-peak suggestions", async () => {
    const harness = await makePlugin();
    await expect(harness.modelRequest()).rejects.toThrow(
      /PEAK_HOURS_BLOCK: provider "deepseek" is in peak hours until 10:00 UTC \(about 3 h\).*z-ai, qwen, openai/s,
    );
    expect(harness.logs.some((entry) => entry.message.includes("hard block applied"))).toBe(true);
  });

  test("degrades to an all-peak message when every connected provider is peak-active", async () => {
    const schedules: PeakSchedules = {
      deepseek: { windows: [{ start: "06:00", end: "10:00" }] },
      "z-ai": { windows: [{ start: "06:00", end: "10:00", days: [1, 2, 3, 4, 5] }] },
      qwen: { windows: [{ start: "00:00", end: "14:00" }] },
    };
    const harness = await makePlugin({
      entry: baseEntry({ schedules }),
      deps: { connectedProviders: async () => ["deepseek", "z-ai", "qwen"] },
    });
    await expect(harness.modelRequest()).rejects.toThrow(/Every connected provider/);
  });

  test("honors a per-provider soft override over the global hard mode", async () => {
    const harness = await makePlugin({
      entry: baseEntry({
        schedules: { deepseek: { mode: "soft", windows: [{ start: "06:00", end: "10:00" }] } },
      }),
    });
    await expect(harness.modelRequest()).resolves.toBeUndefined();
  });
});

describe("PeakHoursPlugin grace and exemptions", () => {
  test("never hard-blocks a session created before the active window start", async () => {
    const harness = await makePlugin({
      deps: {
        session: async () => ({ createdMs: new Date("2026-08-21T05:00:00.000Z").getTime() }),
      },
    });
    await expect(harness.modelRequest()).resolves.toBeUndefined();
  });

  test("never hard-blocks a session with a parentID", async () => {
    const harness = await makePlugin({
      deps: { session: async () => ({ createdMs: NOW.getTime(), parentID: "ses_parent" }) },
    });
    await expect(harness.modelRequest()).resolves.toBeUndefined();
  });

  test("skips grace when graceActiveSessions is disabled", async () => {
    const harness = await makePlugin({
      entry: baseEntry({ graceActiveSessions: false }),
      deps: {
        session: async () => ({ createdMs: new Date("2026-08-21T05:00:00.000Z").getTime() }),
      },
    });
    await expect(harness.modelRequest()).rejects.toThrow(/PEAK_HOURS_BLOCK/);
  });

  test("fails open to soft when the session lookup fails", async () => {
    const harness = await makePlugin({ deps: { session: async () => undefined } });
    await expect(harness.modelRequest()).resolves.toBeUndefined();
  });

  test("ignores internal OpenCode agents entirely", async () => {
    const harness = await makePlugin();
    await expect(harness.modelRequest({ agent: "title" })).resolves.toBeUndefined();
    await expect(harness.modelRequest({ agent: "compaction" })).resolves.toBeUndefined();
  });

  test("exempts auxiliary request kinds (title, compaction, generate)", async () => {
    const harness = await makePlugin();
    for (const kind of ["title", "compaction", "generate"]) {
      await expect(harness.modelRequest({ kind })).resolves.toBeUndefined();
    }
  });

  test("treats managed subagent and guardian agents as soft", async () => {
    const harness = await makePlugin();
    for (const agent of ["vv-implementer", "guardian"]) {
      await expect(harness.modelRequest({ agent })).resolves.toBeUndefined();
    }
  });

  test("exempts a custom agent whose native registry mode is subagent", async () => {
    const harness = await makePlugin({
      deps: { agentMode: async (agent) => (agent === "reviewer" ? "subagent" : "primary") },
    });
    await expect(harness.modelRequest({ agent: "reviewer" })).resolves.toBeUndefined();
  });

  test("default registry adapter treats native subagent-mode agents as soft and recovers from a transient failure", async () => {
    let calls = 0;
    const harness = await makePlugin({
      agentList: async () => {
        calls += 1;
        if (calls === 1) throw new Error("registry unavailable");
        return {
          location: { directory: "/project" },
          data: [
            { id: "build", name: "Build", mode: "primary" },
            { id: "explore", name: "Explore", mode: "subagent" },
          ],
        };
      },
    });
    // The transient failure must not poison the request: unknown mode means the
    // agent is treated as non-subagent and the hard block still fires.
    await expect(harness.modelRequest({ agent: "build" })).rejects.toThrow(/PEAK_HOURS_BLOCK/);
    // Recovery: the real envelope mode marks explore as a subagent -> soft.
    await expect(harness.modelRequest({ agent: "explore" })).resolves.toBeUndefined();
    expect(calls).toBeGreaterThanOrEqual(2);
  });

  test("default registry adapter reflects a newly configured subagent without restart", async () => {
    const modes = new Map<string, "subagent" | "primary">([["build", "primary"]]);
    const harness = await makePlugin({
      agentList: async () => ({
        location: { directory: "/project" },
        data: [...modes.entries()].map(([id, mode]) => ({ id, mode })),
      }),
    });
    await expect(harness.modelRequest({ agent: "new-worker" })).rejects.toThrow(/PEAK_HOURS_BLOCK/);
    modes.set("new-worker", "subagent");
    await expect(harness.modelRequest({ agent: "new-worker" })).resolves.toBeUndefined();
  });

  test("production default session adapter reads encoded numeric time and parentID", async () => {
    const oldSession = await makePlugin({
      useDefaultSession: true,
      sessionGet: async () => ({
        time: { created: new Date("2026-08-21T05:00:00.000Z").getTime() },
      }),
    });
    await expect(oldSession.modelRequest()).resolves.toBeUndefined();

    const child = await makePlugin({
      useDefaultSession: true,
      sessionGet: async () => ({ time: { created: NOW.getTime() }, parentID: "ses_parent" }),
    });
    await expect(child.modelRequest()).resolves.toBeUndefined();

    const missing = await makePlugin({
      useDefaultSession: true,
      sessionGet: async () => {
        throw new Error("session lookup failed");
      },
    });
    await expect(missing.modelRequest()).resolves.toBeUndefined();
  });

  test("production default provider adapter reads the encoded provider envelope for suggestions", async () => {
    const harness = await makePlugin({
      useDefaultSession: true,
      useDefaultProviders: true,
      sessionGet: async () => ({ time: { created: NOW.getTime() } }),
      providerList: async () => ({
        location: { directory: "/project" },
        data: [
          { id: "deepseek", name: "DeepSeek" },
          { id: "z-ai", name: "Z.ai" },
          { id: "openai", name: "OpenAI" },
        ],
      }),
    });
    await expect(harness.modelRequest()).rejects.toThrow(/z-ai, openai/);
  });
});

describe("PeakHoursPlugin no-op paths", () => {
  test("ignores providers without schedules", async () => {
    const harness = await makePlugin();
    await expect(
      harness.modelRequest({ model: { providerID: "openai", id: "gpt" } }),
    ).resolves.toBeUndefined();
  });

  test("ignores providers outside their windows", async () => {
    const harness = await makePlugin({ deps: { now: () => new Date("2026-08-21T12:00:00.000Z") } });
    await expect(harness.modelRequest()).resolves.toBeUndefined();
  });

  test("an unknown family policy never blocks", async () => {
    const harness = await makePlugin({ policy: "unknown" });
    await expect(harness.modelRequest()).resolves.toBeUndefined();
  });
});

describe("PeakHoursPlugin soft mode", () => {
  test("lets a peak-provider request through in soft mode without throwing", async () => {
    const harness = await makePlugin({ entry: baseEntry({ mode: "soft" }) });
    await expect(harness.modelRequest()).resolves.toBeUndefined();
  });
});

describe("message builders", () => {
  test("buildHardBlockMessage includes wait time and suggestions", () => {
    const message = buildHardBlockMessage(
      "deepseek",
      {
        providerKey: "deepseek",
        providerID: "deepseek",
        window: {
          startMinutes: 360,
          endMinutes: 600,
          crossMidnight: false,
          tz: "UTC",
          days: [0, 1, 2, 3, 4, 5, 6],
        },
        endsAt: new Date("2026-08-21T10:00:00.000Z"),
        startedAt: new Date("2026-08-21T06:00:00.000Z"),
        minutesRemaining: 125,
      },
      ["z-ai", "qwen"],
    );
    expect(message).toContain("until 10:00 UTC (about 2 h 5 min)");
    expect(message).toContain("z-ai, qwen");
  });
});

// START_BLOCK_REAL_HOST_SMOKE
/**
 * Optional isolated real-host smoke. Runs only when VVOC_E2E_V2_HOST points at
 * the pinned OpenCode binary; otherwise it is skipped. It loads the ACTUAL
 * built T-006 plugins plus ModelRoles on the same native context, drives real
 * primary prompts through a loopback-only provider, and proves: the primary
 * request carries the exact user turn, real native
 * usage remains in OpenCode without a separate log, and a hard peak policy
 * yields ZERO primary provider dispatches while the soft control does dispatch.
 *
 * The shared plugin smoke fixture owns service credentials, child processes and cleanup.
 */
const REAL_T006_HOST = process.env.VVOC_E2E_V2_HOST;
const t006SmokeDescribe = REAL_T006_HOST ? describe : describe.skip;

type PeakSmokeMode = "soft" | "hard";

/** Build a vvoc config with a soft/hard peak policy active around the current UTC hour. */
function withPeakPolicy(mode: PeakSmokeMode): string {
  const config: VvocConfig = createDefaultVvocConfig();
  config.roles = {
    default: "loopback/seam-smart#plain",
    smart: "loopback/seam-smart#plain",
    fast: "loopback/seam-smart#plain",
    reviewer: "loopback/seam-smart#plain",
  };
  const pad = (value: number): string => String(value).padStart(2, "0");
  const now = new Date();
  const before = new Date(now.getTime() - 60 * 60 * 1000);
  const after = new Date(now.getTime() + 60 * 60 * 1000);
  const hhmm = (date: Date): string => `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  config.plugins = {
    ...config.plugins,
    "peak-hours": {
      enabled: true,
      mode,
      graceActiveSessions: false,
      schedules: { loopback: { windows: [{ start: hhmm(before), end: hhmm(after), tz: "UTC" }] } },
    },
  };
  return renderVvocConfig(config);
}

/** Generated plugin module composing the built plugins with native usage and no telemetry files and ModelRoles on one context. */
function smokePluginSource(distRoot: string): string {
  const importLine = (name: string, local: string): string =>
    `import ${local} from ${JSON.stringify(join(distRoot, "plugins", name, "index.js"))};`;
  return [
    importLine("model-roles", "modelRoles"),
    importLine("system-context-injection", "systemContext"),
    importLine("tool-history-compaction", "toolHistory"),
    importLine("analytics", "analytics"),
    importLine("peak-hours", "peakHours"),
    `const plugins = [modelRoles, systemContext, toolHistory, analytics, peakHours];`,
    `export default {`,
    `  id: "vvoc.t006.smoke",`,
    `  async setup(ctx) {`,
    `    const cleanups = [];`,
    `    for (const plugin of plugins) {`,
    `      const cleanup = await plugin.setup(ctx);`,
    `      if (cleanup) cleanups.push(cleanup);`,
    `    }`,
    `    return async () => {`,
    `      for (const cleanup of cleanups.reverse()) await cleanup();`,
    `    };`,
    `  },`,
    `};`,
    ``,
  ].join("\n");
}

function isPrimaryTurn(body: unknown, text: string): boolean {
  const tail = (
    body as { messages?: Array<{ role: string; content: unknown }> } | undefined
  )?.messages?.at(-1);
  return tail?.role === "user" && tail.content === text;
}

t006SmokeDescribe("real OpenCode T-006 smoke (actual built plugins)", () => {
  async function startSmokeHost(
    fixture: Awaited<ReturnType<typeof pluginSmoke>>,
    options: { peak: PeakSmokeMode; promptText: string },
  ) {
    const { root } = fixture;
    const project = join(root, "project");
    const distRoot = join(import.meta.dir, "..", "..", "..", "dist");
    mkdirSync(join(project, ".vvoc"), { recursive: true });
    mkdirSync(join(root, "plugin"));
    const requests: unknown[] = [];
    const providerOrigin = fixture.listen(async (request) => {
      const path = new URL(request.url).pathname;
      const body = (await request.json().catch(() => ({}))) as { model?: string; stream?: boolean };
      const model = body?.model ?? "unknown";
      requests.push(body);
      if (path.endsWith("/models"))
        return Response.json({
          object: "list",
          data: [{ id: "seam-smart", object: "model", created: 1, owned_by: "loopback" }],
        });
      const usage = { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 };
      const message = { role: "assistant", content: "t006-smoke-ok" };
      const base = { id: "c", created: 1, model };
      if (!body?.stream)
        return Response.json({
          ...base,
          object: "chat.completion",
          choices: [{ index: 0, message, finish_reason: "stop" }],
          usage,
        });
      const event = (choices: unknown[], counts?: typeof usage) =>
        `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices, usage: counts })}\n\n`;
      const chunk = (delta: unknown, finish_reason: string | null = null) =>
        event([{ index: 0, delta, finish_reason }]);
      return new Response(
        chunk({ role: message.role }) +
          chunk({ content: message.content }) +
          chunk({}, "stop") +
          event([], usage) +
          "data: [DONE]\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    });
    writeFileSync(
      join(root, "plugin", "package.json"),
      JSON.stringify({ name: "vvoc-t006-smoke-plugin", private: true, version: "0.0.0" }),
      "utf8",
    );
    writeFileSync(join(root, "plugin", "index.ts"), smokePluginSource(distRoot), "utf8");
    writeFileSync(
      join(project, "opencode.json"),
      JSON.stringify(
        {
          model: "loopback/seam-smart",
          agents: {
            build: {
              model: "loopback/seam-smart",
              mode: "primary",
              permissions: [{ action: "*", resource: "*", effect: "allow" }],
            },
          },
          providers: {
            loopback: {
              name: "T006 Smoke Loopback",
              package: "@opencode/ai/providers/openai-compatible",
              env: ["LOOPBACK_API_KEY"],
              settings: { baseURL: `${providerOrigin}/v1`, provider: "loopback" },
              models: {
                "seam-smart": {
                  name: "Seam Smart",
                  variants: [{ id: "plain", settings: { reasoningEffort: "minimal" } }],
                },
              },
            },
          },
          plugins: [{ package: join(root, "plugin") }],
        },
        null,
        2,
      ),
      "utf8",
    );
    writeFileSync(join(project, ".vvoc", "vvoc.json"), withPeakPolicy(options.peak), "utf8");

    const apiFor = await fixture.start(project);
    const { sessionID, idle } = await smokeTurn(apiFor(project), project, options.promptText, {
      agent: "build",
    });
    return {
      sessionID,
      idle,
      primary: requests.filter((body) => isPrimaryTurn(body, options.promptText)),
      dataHome: join(root, "data"),
    };
  }

  test("soft peak control dispatches the primary payload and emits native usage", async () => {
    await using fixture = await pluginSmoke(REAL_T006_HOST!);
    const started = await startSmokeHost(fixture, {
      peak: "soft",
      promptText: "T006 soft control prompt",
    });
    expect(started.idle.outcome).toBe("succeeded");
    expect(started.primary.length).toBeGreaterThan(0);

    const records = await readAnalyticsRecords({
      dataHomeOverride: started.dataHome,
      sessionIDs: [started.sessionID],
      includeVersion: true,
    });
    const usage = records.find((r) => r.kind === "usage");
    expect(usage?.messageID).toMatch(/^msg_/);
    expect(usage?.tokens).toMatchObject({ input: 5, output: 3 });
    expect(usage?.vvocVersion).not.toBe("unknown");
    expect(existsSync(join(started.dataHome, "vvoc", "analytics"))).toBe(false);
  }, 180000);

  test("hard peak denies the primary before dispatch while the title/auxiliary path is distinct", async () => {
    await using fixture = await pluginSmoke(REAL_T006_HOST!);
    const started = await startSmokeHost(fixture, {
      peak: "hard",
      promptText: "T006 hard block prompt",
    });
    expect(started.idle.outcome).toBe("failed");
    expect(started.idle.error?.message).toContain('PEAK_HOURS_BLOCK: provider "loopback"');
    expect(started.primary).toHaveLength(0);
  }, 180000);
});
// END_BLOCK_REAL_HOST_SMOKE
