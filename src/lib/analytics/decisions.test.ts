import { expect, test, afterEach } from "bun:test";
import { OpenCode } from "@opencode/client";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { protection } from "../../commands/history.js";
import { createDefaultVvocConfig } from "../vvoc-config.js";
import { decisions } from "./decisions.js";
import type { Candidate } from "./history.js";

const original = {
  VVOC_CONFIG: process.env.VVOC_CONFIG,
  OPENCODE_SESSION_ID: process.env.OPENCODE_SESSION_ID,
};
let root: string;
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  for (const [key, v] of Object.entries(original))
    if (v === undefined) delete process.env[key];
    else process.env[key] = v;
});

function answer(probability: number) {
  return {
    answers: [{ name: "user-decision", type: "predicate", probability }],
    cost: 0,
    tokens: { input: 3 },
  };
}
const samples = ["Нужно решение", "Done", "选择一个", "お任せします", "Bạn chọn gì", "…"];
function fixture() {
  root = mkdtempSync(join(tmpdir(), "vvoc-score-"));
  const path = join(root, "config.json");
  process.env.VVOC_CONFIG = path;
  delete process.env.OPENCODE_SESSION_ID;
  const config = createDefaultVvocConfig();
  config.plugins["secrets-redaction"] = false;
  config.secretsRedaction.patterns.keywords.push({
    value: "SENSITIVE",
    category: "PRIVATE",
    caseSensitive: true,
  });
  const calls: Request[] = [];
  const outputs: unknown[] = samples.map((_, i) => answer([0, 1, 0.5, 0.5, 0.9, 0.2][i]));
  const client = OpenCode.make({
    baseUrl: "http://fixture.invalid",
    fetch: (async (a, b) => {
      const request = new Request(a as Request, b);
      calls.push(request);
      const url = new URL(request.url);
      if (request.method === "POST") return Response.json({ data: outputs.shift() });
      if (url.pathname === "/api/model")
        return Response.json({
          data: ["first", "preferred"].map((providerID) => ({
            id: "model",
            providerID,
            enabled: true,
          })),
        });
      return Response.json({ data: { model: { providerID: "preferred" } } });
    }) as typeof fetch,
  });
  const candidates: Candidate[] = samples.map((assistant, i) => ({
    anchor: {
      sessionID: "ses_source",
      seq: i,
      atMs: 123,
      ordinal: -1,
      messageID: `msg_${i}`,
      kind: "assistant",
      provenance: "child",
    },
    assistant,
    user: i ? "SENSITIVE msg_local ses_source" : "",
    ambiguous: false,
  }));
  candidates[0].user = undefined;
  const history = {
    candidates,
    items: candidates.map((c) => c.anchor),
    report: {
      checkout: root,
      project: "p",
      sessions: [],
      schemaVersion: 1,
      source: "OpenCode V2",
      since: "2020-01-01",
      beforeMs: 1,
      status: "ok",
      reason: null,
      coverage: {
        candidates: samples.length,
        uncertainReviewBoundary: false,
        gaps: 0,
        splitParts: true,
      },
    },
  };
  let count = 0;
  const run = (override: Partial<Parameters<typeof decisions>[1]> = {}) => {
    writeFileSync(path, JSON.stringify(config));
    return decisions(history, {
      acquire: async () => {
        count++;
        return client;
      },
      protection,
      ...override,
    });
  };
  return { config, run, client, calls, outputs, candidates, count: () => count };
}

test("SDK shape, default selection, Unicode and stable zero-inclusive ranking", async () => {
  const f = fixture();
  const result = await f.run();
  expect(result.reason).toBeNull();
  expect(result.coverage.scored).toBe(6);
  expect(result.items.map((x) => x.seq)).toEqual([1, 4, 2, 3, 5, 0]);
  expect(result.knownCost).toBe(0);
  expect(result.unknownCharges).toBe(0);
  expect(result.items.at(-1)?.score).toBe(0);
  expect(f.calls.length).toBe(7);
  const url = new URL(f.calls[0].url);
  expect(url.pathname).toBe("/api/model");
  expect(url.searchParams.get("location[directory]")).toBe(root);
  for (const [i, call] of f.calls.slice(1).entries()) {
    expect(new URL(call.url).pathname).toBe("/api/experimental/generate/decisions");
    const body = (await call.json()) as { model: unknown; input: { text: string }[] };
    expect(Object.keys(body).sort()).toEqual(["input", "model", "questions"]);
    expect(body.model).toEqual({ providerID: "first", id: "model" });
    const text = body.input[0].text;
    expect(text).toContain(samples[i]);
    expect(text).not.toMatch(/SENSITIVE|msg_|ses_/);
    expect(JSON.parse(text).missingUser).toBe(i === 0);
  }
  expect(JSON.stringify(result)).not.toMatch(/SENSITIVE|Done/);
  f.config.decisionAnalytics = true;
  process.env.OPENCODE_SESSION_ID = "ses_caller";
  f.outputs.push(answer(1));
  expect((await f.run()).requestedModel?.providerID).toBe("preferred");
  expect(f.calls[8].url).toContain("ses_caller");
});

test("disabled, broken profile, absent protection and explicit routes never fall back", async () => {
  const f = fixture();
  f.config.decisionAnalytics = false;
  expect((await f.run()).reason).toBe("analytics-disabled");
  f.config.decisionAnalytics = true;
  f.config.decisionModel = false;
  expect((await f.run()).reason).toBe("decisions-disabled");
  f.config.decisionModel = "missing/model";
  f.config.decisionAnalytics = null as never;
  expect((await f.run()).reason).toBe("invalid-config");
  f.config.decisionAnalytics = true;
  const patterns = f.config.secretsRedaction.patterns;
  patterns.keywords = [];
  patterns.builtin = [];
  expect((await f.run()).reason).toBe("redaction-unavailable");
  patterns.regex = [{ pattern: "[", category: "INVALID" }];
  expect((await f.run()).reason).toBe("redaction-unavailable");
  expect(f.count()).toBe(0);
  f.config.secretsRedaction = createDefaultVvocConfig().secretsRedaction;
  process.env.OPENCODE_SESSION_ID = "ses_caller";
  expect((await f.run()).reason).toBe("model-unavailable");
  expect(f.calls).toHaveLength(1);
  f.config.decisionModel = "first/model";
  expect((await f.run()).requestedModel?.providerID).toBe("first");
  expect(f.calls[2].method).toBe("POST");
  expect(
    (
      await f.run({
        acquire: async () => {
          throw Error("PRIVATE");
        },
      })
    ).reason,
  ).toBe("service-unavailable");
});

test("charged malformed replies stop without losing results or retrying", async () => {
  const f = fixture();
  const valid = answer(1).answers[0];
  for (const answers of [
    [],
    [valid, valid],
    [{ ...valid, type: "score" }],
    [{ ...valid, name: "alien" }],
    ...[NaN, Infinity, -1, 2, "0"].map((probability) => [{ ...valid, probability }]),
  ]) {
    let n = 0;
    f.client.experimental.generate.decisions = async () =>
      (++n === 1
        ? { ...answer(0.5), native: { model: "actual", debug: "PRIVATE" } }
        : { answers, cost: 0.25 }) as never;
    const r = await f.run();
    expect(n).toBe(2);
    expect(r.coverage).toMatchObject({ scored: 1, failed: 1, remaining: 4, skipped: 0 });
    expect(r.reason).toBe("malformed-response");
    expect(r.items.find((i) => i.score === 0.5)?.reportedModel.id).toBe("actual");
    expect(r.knownCost).toBe(0.25);
    expect(JSON.stringify(r)).not.toContain("PRIVATE");
  }
});

test("ambiguous and failed masks skip just those candidates; bound Unicode after protection", async () => {
  const f = fixture();
  f.candidates[0].ambiguous = true;
  f.candidates[2].assistant = "🎯".repeat(2400) + " nonstandard-anchor";
  f.candidates[2].anchor.messageID = "nonstandard-anchor";
  const r = await f.run({
    protection: (loaded) => {
      const mask = protection(loaded);
      return (text) => {
        if (text === "Done") throw Error("private");
        return mask(text);
      };
    },
  });
  expect(r.coverage).toMatchObject({ skipped: 2, scored: 4 });
  expect(r.items.filter((i) => i.outcome === "skipped").map((i) => i.reason)).toEqual([
    "uncertain-boundary",
    "redaction-failed",
  ]);
  expect(f.calls).toHaveLength(5);
  const body = (await f.calls[1].json()) as { input: { text: string }[] };
  const text = JSON.parse(body.input[0].text).assistant;
  expect(Array.from(text)).toHaveLength(2049);
  expect(text).toStartWith("…🎯");
  expect(text).not.toContain("nonstandard-anchor");
});

test("timeout and cancellation stop stalled SDK, late completion cannot change results", async () => {
  const f = fixture();
  for (const cancel of [false, true]) {
    const controller = new AbortController();
    let release!: () => void;
    f.client.experimental.generate.decisions = () =>
      new Promise((resolve) => {
        release = () => resolve(answer(1) as never);
        if (cancel) controller.abort();
      });
    const r = await f.run({ timeoutMs: 50, signal: controller.signal });
    expect(r.reason).toBe(cancel ? "cancelled" : "timeout");
    expect(r.unknownCharges).toBe(1);
    const saved = JSON.stringify(r);
    release();
    await Promise.resolve();
    expect(JSON.stringify(r)).toBe(saved);
  }
});
