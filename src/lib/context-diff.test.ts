// FILE: src/lib/context-diff.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Exercise step deltas and safe indexing under malformed and changing host data.
//   SCOPE: Scripted client, no service, credentials or inference.
//   DEPENDS: [bun:test, @opencode/client, ./context-diff.ts]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   fixture - Two steps with distinct wire boundaries and untrusted labels.
//   [test scenarios] - Missing and misaligned evidence, projection and arithmetic.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-INSPECT-DIFF T-001 - Check active-step comparison.]
// END_CHANGE_SUMMARY

import { test, expect } from "bun:test";
import type { OpenCodeClient } from "@opencode/client";
import { readContextDiff, formatContextDiff } from "./context-diff.js";

function fixture() {
  const reads: unknown[] = [];
  const common = { sessionID: "ses_ok", throughSeq: 20 };
  const usage = {
    ...common,
    estimatedTotal: 96,
    window: { measured: 100 },
    steps: [
      {
        messageID: "CANARY_A",
        seq: 10,
        prompt: 160,
        cacheRead: 140,
        cacheWrite: 0,
        label: "CANARY",
      },
      {
        messageID: "CANARY_B",
        seq: 15,
        prompt: 100,
        cacheRead: 80,
        cacheWrite: 10,
        label: "CANARY",
        delta: 999,
      },
    ],
  };
  const raw = {
    ...common,
    measuredPrompt: 100,
    parts: ["before", "CANARY_A", "CANARY_A", "user", "CANARY_B", "after"].map(
      (messageID, index) => ({
        index,
        slot: "messages",
        role: index === 2 ? "tool" : index === 3 ? "user" : "assistant",
        ref: { messageID },
        tokens: 10 + index,
        category: index === 3 ? "CANARY" : "shell",
        title: "CANARY",
      }),
    ),
  };
  const client = {
    experimental: {
      session: {
        contextUsage: async (i: unknown) => {
          reads.push(i);
          return usage;
        },
        contextRaw: async (i: unknown) => {
          reads.push(i);
          return raw;
        },
      },
    },
  } as unknown as OpenCodeClient;
  return {
    reads,
    usage,
    raw,
    client,
    run: () => readContextDiff(client, "ses_ok", { model: true, tools: false, system: true }),
  };
}

test("signed deltas ignore the raw label and exclude the latest assistant output", async () => {
  const f = fixture();
  const report = (await f.run())!;
  expect(report.delta).toEqual({ prompt: -60, cacheRead: -60, cacheWrite: 10 });
  expect(report.history).toEqual({
    estimatedTokens: 36,
    categories: [
      { category: "shell", tokens: 23 },
      { category: "other", tokens: 13 },
    ],
  });
  expect(report.hookChanges?.model).toBe(true);
  expect(f.reads).toEqual([
    { sessionID: "ses_ok", topItems: 1, includeText: false },
    { sessionID: "ses_ok", includePrompt: false },
  ]);
  const text = formatContextDiff(report);
  expect(text).toContain("160 → 100 (-60)");
  expect(text + JSON.stringify(report)).not.toContain("CANARY");
  f.usage.steps[0]!.prompt = 85;
  f.usage.steps[0]!.cacheRead = 32;
  expect((await f.run())?.delta?.prompt).toBe(15);
});

test("discontinuous output blocks cannot anchor a history interval", async () => {
  const f = fixture();
  const [tool, user] = f.raw.parts.slice(2, 4);
  f.raw.parts[2] = { ...user!, index: 2 };
  f.raw.parts[3] = { ...tool!, index: 3 };
  expect((await f.run())?.history).toBeNull();
});

test("an epoch start or invalid latest step is not a transition from zero", async () => {
  const f = fixture();
  f.usage.steps.shift();
  expect((await f.run())?.delta).toBeNull();
  expect(f.reads).toHaveLength(1);
  f.usage.steps[0]!.prompt = Infinity;
  expect((await f.run())?.latest).toBeNull();
  f.usage.sessionID = "ses_wrong";
  expect(await f.run()).toBeUndefined();
});

test("racing index, missing boundaries and malformed estimates preserve only the measured pair", async () => {
  for (const damage of [
    ({ raw }: ReturnType<typeof fixture>) => raw.throughSeq++,
    ({ raw }: ReturnType<typeof fixture>) => raw.measuredPrompt++,
    ({ raw }: ReturnType<typeof fixture>) => (raw.sessionID = "ses_other"),
    ({ raw }: ReturnType<typeof fixture>) => (raw.parts[4]!.ref.messageID = "unknown"),
    ({ raw }: ReturnType<typeof fixture>) => (raw.parts[5]!.ref.messageID = "CANARY_A"),
    ({ raw }: ReturnType<typeof fixture>) => (raw.parts[2]!.tokens = -1),
    ({ client }: ReturnType<typeof fixture>) =>
      (client.experimental.session.contextRaw = async () => {
        throw Error("CANARY");
      }),
  ]) {
    const f = fixture();
    damage(f);
    const r = (await f.run())!;
    expect(r.history).toBeNull();
    expect(r.delta?.prompt).toBe(-60);
    expect(JSON.stringify(r)).not.toContain("CANARY");
  }
});
