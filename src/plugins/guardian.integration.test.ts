import { afterEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createGuardianEvaluateHandler,
  createGuardianPlugin,
  type GuardianPermissionEvaluation,
  type GuardianReviewDependencies,
  type GuardianReviewPolicy,
  type GuardianRuntimeConfig,
} from "./guardian/index.js";
const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

function makeEvent(
  overrides: Partial<GuardianPermissionEvaluation> = {},
): GuardianPermissionEvaluation {
  return {
    sessionID: "s1",
    agent: "vv-build",
    action: "bash",
    resources: ["rm -rf /tmp/x"],
    metadata: { tool: "bash" },
    source: { type: "tool", messageID: "m1", id: "c1" },
    effect: "ask",
    ...overrides,
  };
}

function policy(
  threshold: number,
  familyId = "fam-1",
  overrides: Partial<GuardianRuntimeConfig> = {},
): GuardianReviewPolicy {
  return {
    familyId,
    config: {
      timeoutMs: 5_000,
      approvalRiskThreshold: threshold,
      reviewToastDurationMs: 4_000,
      decisionBackend: "fast",
      lowRiskThreshold: 0.95,
      sources: [],
      warnings: [],
      ...overrides,
    },
    prompt: "Guardian policy prompt.",
  };
}

function nativeAnswers(low_risk: number, risk: number) {
  return async () => ({ low_risk, risk });
}

interface Harness {
  deps: GuardianReviewDependencies;
  readonly inferCalls: Array<{
    sessionID: string;
    prompt: string;
    role: string;
    timeoutMs: number;
  }>;
  readonly logs: Array<{ level: string; message: string }>;
  setVerdict(text: string | undefined): void;
  setPolicy(p: GuardianReviewPolicy | undefined): void;
  setPolicyError(error: Error | undefined): void;
  setInferError(error: Error | undefined): void;
  setTransport(transport: GuardianReviewDependencies["decisions"] | undefined): void;
}

function createHarness(initial?: GuardianReviewPolicy): Harness {
  const inferCalls: Harness["inferCalls"] = [];
  const logs: Harness["logs"] = [];
  let currentPolicy = initial;
  let policyError: Error | undefined;
  let verdict: string | undefined = undefined;
  let inferError: Error | undefined;
  let transport: GuardianReviewDependencies["decisions"] | undefined;

  const deps: GuardianReviewDependencies = {
    async policyFor() {
      if (policyError) throw policyError;
      return currentPolicy;
    },
    async history() {
      return { lines: ["[1] user: do a thing", "[2] tool: bash echoed hello"] };
    },
    async infer(input) {
      inferCalls.push(input);
      if (inferError) throw inferError;
      return verdict;
    },
    get decisions() {
      return transport;
    },
    log(event) {
      logs.push({ level: event.level, message: event.message });
    },
  };

  return {
    deps,
    inferCalls,
    logs,
    setVerdict(text) {
      verdict = text;
    },
    setPolicy(p) {
      currentPolicy = p;
    },
    setPolicyError(error) {
      policyError = error;
    },
    setInferError(error) {
      inferError = error;
    },
    setTransport(next) {
      transport = next;
    },
  };
}

function verdict(riskLevel: string, riskScore: number): string {
  return JSON.stringify({ risk_level: riskLevel, risk_score: riskScore, rationale: "assessed" });
}

describe("Guardian native permission evaluate", () => {
  test("never overrides an explicit deny or an existing allow", async () => {
    const harness = createHarness(policy(50));
    harness.setVerdict(verdict("low", 1));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const denied = makeEvent({ effect: "deny" });
    await handler(denied);
    expect(denied.effect).toBe("deny");

    const allowed = makeEvent({ effect: "allow" });
    await handler(allowed);
    expect(allowed.effect).toBe("allow");
    expect(harness.inferCalls).toEqual([]);
  });

  test("auto-approves only a bounded low-risk verdict below the captured threshold", async () => {
    const harness = createHarness(policy(50));
    harness.setVerdict(verdict("low", 10));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("allow");
    expect(harness.logs.some((entry) => entry.message.includes("auto-approved"))).toBe(true);
  });

  test("defers a high risk level even when the score is low", async () => {
    const harness = createHarness(policy(50));
    harness.setVerdict(verdict("high", 1));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("ask");
  });

  test("defers a low risk level whose score is at or above the threshold", async () => {
    const harness = createHarness(policy(50));
    harness.setVerdict(verdict("low", 75));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("ask");
  });

  test("defers invalid or incomplete verdicts; never allows", async () => {
    const harness = createHarness(policy(90));
    const handler = createGuardianEvaluateHandler(harness.deps);

    for (const invalid of [
      "not json at all",
      JSON.stringify({ risk_level: "low" }),
      JSON.stringify({ risk_score: 1, rationale: "" }),
      JSON.stringify({ risk_level: "low", risk_score: "1", rationale: "x" }),
    ]) {
      harness.setVerdict(invalid);
      const event = makeEvent();
      await handler(event);
      expect(event.effect).toBe("ask");
    }
  });

  test("defers when inference fails or produces no output", async () => {
    const harness = createHarness(policy(50));
    const handler = createGuardianEvaluateHandler(harness.deps);

    harness.setInferError(new Error("auxiliary unavailable"));
    const failing = makeEvent();
    await handler(failing);
    expect(failing.effect).toBe("ask");
    expect(harness.logs.some((entry) => entry.level === "error")).toBe(true);

    harness.setInferError(undefined);
    harness.setVerdict(undefined);
    const empty = makeEvent();
    await handler(empty);
    expect(empty.effect).toBe("ask");
  });

  test("defers when no family policy is bound and never infers", async () => {
    const harness = createHarness(undefined);
    harness.setVerdict(verdict("low", 1));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("ask");
    expect(harness.inferCalls).toEqual([]);
  });

  test("defers when policy resolution throws and never infers", async () => {
    const harness = createHarness(policy(50));
    harness.setVerdict(verdict("low", 1));
    harness.setPolicyError(new Error("settings unavailable"));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("ask");
    expect(harness.inferCalls).toEqual([]);
    expect(harness.logs.some((entry) => entry.level === "error")).toBe(true);
  });

  test("uses the captured fast role and actual action/resources/source in the payload", async () => {
    const harness = createHarness(policy(50));
    harness.setVerdict(verdict("low", 5));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent({
      action: "edit",
      resources: ["/repo/src/a.ts"],
      source: { type: "tool", messageID: "m9", id: "c9" },
    });
    await handler(event);

    expect(harness.inferCalls).toHaveLength(1);
    const call = harness.inferCalls[0]!;
    expect(call.role).toBe("fast");
    expect(call.sessionID).toBe("s1");
    expect(call.timeoutMs).toBe(5_000);
    expect(call.prompt).toContain("edit");
    expect(call.prompt).toContain("/repo/src/a.ts");
    expect(call.prompt).toContain("m9");
  });

  test("reviews the actual Code Mode API route and request preview, not just fetch", async () => {
    const harness = createHarness(policy(50));
    harness.setVerdict(verdict("high", 95));
    const event = makeEvent({
      action: "opencode_api",
      resources: ["POST /api/session/s2/prompt"],
      metadata: { input: { method: "POST", body: "synthetic-preview" } },
    });
    await createGuardianEvaluateHandler(harness.deps)(event);
    expect(event.effect).toBe("ask");
    const prompt = harness.inferCalls[0]!.prompt;
    expect(prompt).toContain("opencode_api");
    expect(prompt).toContain("POST /api/session/s2/prompt");
    expect(prompt).toContain("synthetic-preview");
  });

  test("applies each session's own captured threshold (policy switch old/new)", async () => {
    const harness = createHarness(policy(20, "old-family"));
    harness.setVerdict(verdict("low", 30));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const strict = makeEvent({ sessionID: "old" });
    await handler(strict);
    expect(strict.effect).toBe("ask");

    harness.setPolicy(policy(80, "new-family"));
    const relaxed = makeEvent({ sessionID: "new" });
    await handler(relaxed);
    expect(relaxed.effect).toBe("allow");
  });

  test("native backend derives the assessment and auto-approves a low-risk answer", async () => {
    const harness = createHarness(
      policy(80, "fam-s1", {
        decisionBackend: "native",
        lowRiskThreshold: 0.95,
        decisionModel: "p/m",
      }),
    );
    harness.setTransport(nativeAnswers(0.99, 0));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("allow");
    expect(harness.inferCalls).toEqual([]);
  });

  test("native backend defers when the low-risk probability misses the gate", async () => {
    const harness = createHarness(
      policy(80, "fam-s2", {
        decisionBackend: "native",
        lowRiskThreshold: 0.95,
        decisionModel: "p/m",
      }),
    );
    harness.setTransport(nativeAnswers(0.5, 0));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("ask");
  });

  test("native backend defers when the score reaches the approval threshold", async () => {
    const harness = createHarness(
      policy(80, "fam-s3", {
        decisionBackend: "native",
        lowRiskThreshold: 0.95,
        decisionModel: "p/m",
      }),
    );
    harness.setTransport(nativeAnswers(0.99, 4));
    const handler = createGuardianEvaluateHandler(harness.deps);

    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("ask");
  });

  test("native backend defers on provider failure or a malformed answer and never falls through to fast", async () => {
    const failing = createHarness(
      policy(80, "fam-s4", {
        decisionBackend: "native",
        decisionModel: "p/m",
      }),
    );
    failing.setTransport(async () => {
      throw new Error("provider down");
    });
    const handler = createGuardianEvaluateHandler(failing.deps);
    const event = makeEvent();
    await handler(event);
    expect(event.effect).toBe("ask");
    expect(failing.inferCalls).toEqual([]);

    const malformed = createHarness(
      policy(80, "fam-s5", {
        decisionBackend: "native",
        decisionModel: "p/m",
      }),
    );
    malformed.setTransport(async () => ({ low_risk: 0.99 }));
    const second = makeEvent();
    await createGuardianEvaluateHandler(malformed.deps)(second);
    expect(second.effect).toBe("ask");
  });

  test("evaluate retries client acquisition on the next review and releases on cleanup", async () => {
    const directory = await mkdtemp(join(tmpdir(), "vvoc-guardian-"));
    tempDirs.push(directory);
    let disposed = false;
    let released = false;
    let attempts = 0;
    let evaluate: ((event: GuardianPermissionEvaluation) => Promise<void>) | undefined;
    const fakeRuntime = {
      settings: {
        configFor: async () => ({
          familyId: "fam-retry",
          vvoc: { ...providerVvoc({ guardian: true }), guardian: { decisionBackend: "fast" } },
        }),
      },
      client: async () => {
        if (++attempts === 1) throw new Error("client unavailable");
        return { session: { context: async () => [] } };
      },
      auxiliary: { generate: async () => ({ text: verdict("low", 1) }) },
      permissions: {},
      effectiveConfig: () => ({ vvoc: {} }),
      release: async () => {
        released = true;
      },
    };
    const plugin = createGuardianPlugin({
      acquireRuntime: async () => fakeRuntime as never,
    });
    const cleanup = await plugin.setup({
      location: { directory, project: { id: "proj", directory, canonical: directory } },
      permission: {
        hook: async (
          name: string,
          callback: (event: GuardianPermissionEvaluation) => Promise<void>,
        ) => {
          expect(name).toBe("evaluate");
          evaluate = callback;
          return {
            dispose: async () => {
              disposed = true;
            },
          };
        },
      },
    } as never);

    expect(attempts).toBe(0);
    const first = makeEvent();
    await evaluate?.(first);
    expect(first.effect).toBe("ask");
    const second = makeEvent();
    await evaluate?.(second);
    expect(second.effect).toBe("allow");
    expect(attempts).toBe(2);
    await cleanup?.();
    expect(disposed).toBe(true);
    expect(released).toBe(true);
  });

  function providerVvoc(plugins: Record<string, unknown>): Record<string, unknown> {
    return {
      $schema: "test",
      version: 4,
      roles: {
        default: "openai/gpt-6-luna#low",
        smart: "openai/gpt-6-luna#low",
        fast: "openai/gpt-6-luna#low",
        reviewer: "openai/gpt-6-luna#low",
      },
      guardian: {
        timeoutMs: 1_000,
        approvalRiskThreshold: 80,
        reviewToastDurationMs: 1_000,
        decisionBackend: "fast",
      },
      presets: {},
      plugins,
    };
  }

  async function runProviderHook(
    vvoc: Record<string, unknown>,
    calls: string[] = [],
    probe?: { marker: string; inputs: string[]; failHistory?: boolean },
    options: { generate?: () => Promise<{ text?: string } | undefined> } = {},
  ): Promise<GuardianPermissionEvaluation> {
    const directory = await mkdtemp(join(tmpdir(), "vvoc-guardian-provider-"));
    tempDirs.push(directory);
    let evaluate: ((event: GuardianPermissionEvaluation) => Promise<void>) | undefined;
    const fakeRuntime = {
      settings: {
        configFor: async () => ({ familyId: "fam-provider", vvoc }),
      },
      client: async () => ({
        session: {
          context: async () => {
            if (probe?.failHistory) throw Error("unavailable");
            return probe ? [{ type: "user", text: `history ${probe.marker}` }] : [];
          },
        },
      }),
      auxiliary: {
        generate: options.generate ?? (async () => ({ text: verdict("low", 1) })),
      },
      permissions: {},
      effectiveConfig: () => ({ vvoc }),
      release: async () => {},
    };
    const plugin = createGuardianPlugin({ acquireRuntime: async () => fakeRuntime as never });
    await plugin.setup({
      location: { directory, project: { id: "p", directory, canonical: directory } },
      session: { get: async () => ({}) },
      model: {
        list: async () => ({ data: [{ providerID: "test", id: "decision", enabled: true }] }),
      },
      experimental: {
        generate: {
          decisions: async ({
            questions,
            input,
          }: {
            questions: { type: string }[];
            input: { text: string }[];
          }) => {
            probe?.inputs.push(input[0]!.text);
            calls.push(questions.map((q) => q.type).join(","));
            return {
              answers: [
                { type: "predicate", name: "low_risk", probability: 0.98 },
                { type: "score", name: "risk", score: 0.5 },
              ],
            };
          },
        },
      },
      permission: {
        hook: async (_name: string, cb: (event: GuardianPermissionEvaluation) => Promise<void>) => {
          evaluate = cb;
          return { dispose: async () => {} };
        },
      },
    } as never);
    const event = makeEvent(probe ? { resources: [`action ${probe.marker}`] } : {});
    await evaluate?.(event);
    if (probe) expect(event.resources).toEqual([`action ${probe.marker}`]);
    return event;
  }

  test("native decisions preserve history and action but defer on missing history", async () => {
    const marker = `PRIVATE"syn_${"x".repeat(32)}`;
    const inputs: string[] = [];
    const vvoc = providerVvoc({ guardian: true });
    vvoc.guardian = { decisionBackend: "native" };
    const event = await runProviderHook(vvoc, [], { marker, inputs, failHistory: true });
    expect(event.effect).toBe("ask");
    expect(inputs).toHaveLength(0);
    await runProviderHook(vvoc, [], { marker, inputs });
    expect(inputs).toHaveLength(1);
    expect(inputs[0]).toContain(JSON.stringify(`history ${marker}`));
    expect(inputs[0]).toContain(JSON.stringify(`action ${marker}`));
  });

  function withoutFastRole(vvoc: Record<string, unknown>): Record<string, unknown> {
    delete (vvoc.roles as Record<string, string>).fast;
    return vvoc;
  }

  test("registered hook defers an unsupported backend instead of consulting fast", async () => {
    let generated = 0;
    const vvoc = providerVvoc({ guardian: true });
    vvoc.guardian = { decisionBackend: "unsupported" };
    const event = await runProviderHook(vvoc, [], undefined, {
      generate: async () => {
        generated += 1;
        return { text: verdict("low", 1) };
      },
    });
    expect(event.effect).toBe("ask");
    expect(generated).toBe(0);
  });

  test("registered hook defers when config resolution fails and never reviews", async () => {
    let generated = 0;
    const calls: string[] = [];
    const vvoc = providerVvoc({ guardian: true });
    vvoc.guardian = { decisionBackend: "native", lowRiskThreshold: 2 };
    const event = await runProviderHook(vvoc, calls, undefined, {
      generate: async () => {
        generated += 1;
        return { text: verdict("low", 1) };
      },
    });
    expect(event.effect).toBe("ask");
    expect(generated).toBe(0);
    expect(calls).toEqual([]);
  });

  test("registered hook defers fast reviews when the fast role is missing", async () => {
    for (const backend of ["fast", undefined] as const) {
      let generated = 0;
      const vvoc = withoutFastRole(providerVvoc({ guardian: true }));
      vvoc.guardian = backend === undefined ? {} : { decisionBackend: backend };
      const event = await runProviderHook(vvoc, [], undefined, {
        generate: async () => {
          generated += 1;
          return { text: verdict("low", 1) };
        },
      });
      expect(event.effect).toBe("ask");
      expect(generated).toBe(0);
    }
  });

  test("registered hook allows a low-risk fast verdict", async () => {
    for (const guardian of [{ decisionBackend: "fast" }, {}]) {
      const vvoc = providerVvoc({ guardian: true });
      vvoc.guardian = guardian;
      const event = await runProviderHook(vvoc);
      expect(event.effect).toBe("allow");
    }
  });

  test("registered hook allows a native low-risk verdict without a fast role", async () => {
    const calls: string[] = [];
    const vvoc = withoutFastRole(providerVvoc({ guardian: true }));
    vvoc.guardian = { decisionBackend: "native", lowRiskThreshold: 0.95 };
    const event = await runProviderHook(vvoc, calls);
    expect(event.effect).toBe("allow");
    expect(calls).toEqual(["predicate,score"]);
  });

  test("registered hook defers native reviews without a fast role when native decisions are disabled", async () => {
    const calls: string[] = [];
    const vvoc = withoutFastRole(providerVvoc({ guardian: true }));
    vvoc.decisionModel = false;
    vvoc.guardian = { decisionBackend: "native", lowRiskThreshold: 0.95 };
    const event = await runProviderHook(vvoc, calls);
    expect(event.effect).toBe("ask");
    expect(calls).toEqual([]);
  });

  test("registered hook defers without reviewing when Guardian is disabled", async () => {
    let generated = 0;
    const calls: string[] = [];
    const event = await runProviderHook(providerVvoc({ guardian: false }), calls, undefined, {
      generate: async () => {
        generated += 1;
        return { text: verdict("low", 1) };
      },
    });
    expect(event.effect).toBe("ask");
    expect(generated).toBe(0);
    expect(calls).toEqual([]);
  });

  test("native hook honors global selection and the low-risk threshold; never falls back to fast", async () => {
    for (const [decisionModel, threshold, effect] of [
      ["test/decision", 0.95, "allow"],
      ["test/decision", 0.99, "ask"],
      ["other/model", 0.95, "ask"],
      [false, 0.95, "ask"],
      [undefined, 0.95, "allow"],
    ] as const) {
      const calls: string[] = [];
      const vvoc = providerVvoc({ guardian: true });
      vvoc.decisionModel = decisionModel;
      vvoc.guardian = {
        decisionBackend: "native",
        lowRiskThreshold: threshold,
      };
      expect((await runProviderHook(vvoc, calls)).effect).toBe(effect);
      expect(calls).toEqual(
        decisionModel === "test/decision" || decisionModel === undefined ? ["predicate,score"] : [],
      );
    }
  });
});
