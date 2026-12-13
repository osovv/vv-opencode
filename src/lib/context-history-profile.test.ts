// FILE: src/lib/context-history-profile.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify tool and shell-family accounting, bounded rankings and disclosure limits.
//   SCOPE: Scripted raw metadata only, including hostile and incomplete responses.
//   DEPENDS: [bun:test, @opencode/client, ./context-history.ts]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   call - Construct an indexed assistant tool call.
//   fixture - Stub metadata reader and capture request options.
//   [test scenarios] - Verify accounting, classification, privacy and failures.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-SESSION-DIAGNOSTICS T-001 - Test metadata-only tool history.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import type { OpenCodeClient } from "@opencode/client";
import { formatContextHistory, readContextHistory } from "./context-history.js";

function fixture(parts: unknown, sessionID = "ses_test") {
  const requests: unknown[] = [];
  const client = {
    experimental: {
      session: {
        async contextRaw(input: unknown, options: unknown) {
          requests.push([input, options]);
          if (parts instanceof Error) throw parts;
          return { sessionID, parts };
        },
      },
    },
  } as unknown as OpenCodeClient;
  return { requests, read: (top = 10) => readContextHistory(client, "ses_test", top) };
}

function call(toolName: string, partID: string, title = "CANARY", messageID = "CANARY") {
  return {
    slot: "messages",
    role: "assistant",
    title,
    tokens: 2,
    chars: 7,
    ref: { kind: "part", messageID, partID, toolName },
    text: "CANARY",
    meta: "CANARY",
  };
}

test("joins split results and media by both IDs; ranks against untruncated totals", async () => {
  const read = call("read", "a:b");
  const shell = call("shell", "b", "git diff /CANARY", "CANARY:a");
  const result = { ...shell, role: "tool", tokens: 6, chars: 21 };
  const { requests, read: load } = fixture([
    { ...read, slot: "tools" },
    { slot: "messages", role: "assistant", ref: { kind: "part" } },
    read,
    shell,
    result,
    { ...result, category: "media", chars: 0, tokens: 8, ref: { ...result.ref, index: 1 } },
    call("read", "a:b", "CANARY", "another"),
  ]);
  const report = (await load(1))!;
  expect(requests).toEqual([
    [{ sessionID: "ses_test", includePrompt: false }, { signal: expect.any(AbortSignal) }],
  ]);
  expect(report.totals).toEqual({
    calls: 3,
    resultParts: 2,
    callChars: 21,
    resultChars: 21,
    estimatedCallTokens: 6,
    estimatedResultTokens: 14,
    estimatedTokens: 20,
  });
  expect(report.partial).toBe(false);
  expect(report.omitted).toEqual({ tools: 1, calls: 2, shellFamilies: 0 });
  expect(report.topTools[0]).toMatchObject({ tool: "shell", toolTokenShare: 0.8, calls: 1 });
  expect(report.topCalls).toEqual([{ ...report.topTools[0], family: "git diff", ordinal: 2 }]);
  expect(report.shellFamilies[0]).toMatchObject({
    family: "git diff",
    calls: 1,
    estimatedResultTokens: 14,
    estimatedTokens: 16,
    toolTokenShare: 0.8,
  });
  expect(formatContextHistory(report)).toContain("#2 shell 80.0%");
});

test("only fixed prefixes and names survive; execute is never a nested shell", async () => {
  const labels = [
    "rg CANARY",
    "rg/CANARY",
    "bun test CANARY",
    "git diffX",
    "\x1bCANARY",
    "rg --CANARY",
  ];
  const { read } = fixture([
    ...labels.map((title, i) => call("bash", `CANARY${i}`, title)),
    { ...call("execute", "CANARY", "rg CANARY"), category: "shell" },
    call("CANARY", "__proto__"),
    call("constructor", "secret"),
    call("__proto__", "other"),
  ]);
  const report = (await read())!;
  expect(report.shellFamilies.map(({ family, calls }) => ({ family, calls }))).toEqual([
    { family: "other", calls: 3 },
    { family: "rg", calls: 2 },
    { family: "bun test", calls: 1 },
  ]);
  expect(report.topTools.map((t) => t.tool)).toEqual(["bash", "other", "execute"]);
  const output = JSON.stringify(report) + formatContextHistory(report);
  expect(output).not.toMatch(/CANARY|constructor|__proto__|secret|git diffX/);
  expect(output).not.toContain("\x1b");
  const limited = (await read(1))!;
  expect(limited.omitted.shellFamilies).toBe(2);
  expect(limited.topCalls[0]?.ordinal).toBe(1);
});

test("hosted results occupy the next assistant content slot, including split media", async () => {
  const base = { ...call("google_search", "a"), wire: "messages[2].content[3]" };
  const result = { ...base, wire: "messages[2].content[4]", tokens: 9 };
  const report = (await fixture([
    base,
    result,
    { ...result, category: "media", chars: 0 },
  ]).read())!;
  expect(report.partial).toBe(false);
  expect(report.totals).toMatchObject({ calls: 1, resultParts: 2, estimatedResultTokens: 18 });
  const missing = (await fixture([
    { slot: "messages", role: "assistant", category: "shell", ref: { kind: "part" } },
  ]).read())!;
  expect(missing.partial).toBe(true);
  const media = (await fixture([
    { slot: "messages", role: "assistant", category: "media", ref: { kind: "part" } },
  ]).read())!;
  expect(media.skippedParts).toBe(1);
});

test("invalid metadata, duplicate calls, orphan and conflicting results mark partial", async () => {
  const good = { ...call("read", "1"), tokens: 0 };
  const report = (await fixture([
    good,
    good,
    null,
    { ...good, chars: -1 },
    { ...good, tokens: Infinity },
    { ...call("shell", "1"), role: "tool" },
    { ...call("read", "2"), role: "tool" },
    { ...good, ref: { kind: "part", toolName: "read" } },
  ]).read())!;
  expect(report.skippedParts).toBe(7);
  expect(report.totals.calls).toBe(1);
  expect(report.topTools[0]?.toolTokenShare).toBeNull();
  expect(formatContextHistory(report)).toContain("partial");
});

test("empty history differs from unavailable, mismatched and failed reads", async () => {
  expect((await fixture([]).read())?.totals.calls).toBe(0);
  expect(await fixture(null).read()).toBeUndefined();
  expect(await fixture([], "ses_other").read()).toBeUndefined();
  expect(await fixture(new Error("CANARY")).read()).toBeUndefined();
});
