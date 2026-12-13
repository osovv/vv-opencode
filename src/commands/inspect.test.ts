// FILE: src/commands/inspect.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Reject ambiguous requests and grouping outside tree mode before discovery.
//   PURPOSE: Verify metadata-only CLI inspection, current session routing, location checks, partial reports and safe errors.
//   SCOPE: Scripted client and the command's raw option parser; installed stdout and failure exits covered by isolated host parity.
//   DEPENDS: [bun:test, @opencode/client, ./inspect.ts]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   fixture - Recording client with hostile extra fields.
//   [test scenarios] - CLI projection and failure behavior.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-WORKFLOW-EVIDENCE T-002 - Check explicit analytics opt-in.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import type { OpenCodeClient } from "@opencode/client";
import { inspectSession, parseInspect } from "./inspect.js";
import { readInspectUsage } from "../lib/context-inspect.js";

function fixture() {
  const calls: unknown[] = [];
  const session = {
    id: "ses_selected",
    projectID: "p",
    location: { directory: "/other" },
    title: "CANARY",
    model: { providerID: "local", id: "next" },
  };
  const usage = {
    sessionID: session.id,
    window: {
      measured: 200,
      limit: 999,
      compactionTrigger: 800,
      model: { providerID: "local", id: "previous" },
    },
    estimatedTotal: 251,
    buckets: [{ id: "chat", tokens: 4, items: [{ label: "CANARY" }] }],
    steps: [{ prompt: 200, cacheRead: 0, delta: 200, label: "CANARY" }],
    prompt: {
      source: "live",
      system: [
        { source: "core/instructions", label: "/CANARY/AGENTS.md", text: "CANARY", tokens: 20 },
      ],
      tools: [{ tokens: 12, text: "CANARY" }],
    },
  };
  const rpc = {
    version: 1,
    status: "complete",
    observedAt: 100,
    location: { directory: "/other", projectID: "p" },
    warnings: ["CANARY"],
    policy: {
      status: "available",
      scope: "family",
      contextEnabled: true,
      analyticsEnabled: false,
      peakHours: { enabled: false, mode: "soft", graceActiveSessions: false, schedules: {} },
      provenance: {
        familyId: "family",
        snapshotId: "secret",
        capturedAt: 100,
        location: { directory: "/old" },
      },
    },
    catalog: {
      status: "complete",
      tools: [
        {
          name: "edit",
          effectiveID: "edit",
          description: "CANARY",
          codeMode: false,
          status: "registered",
        },
      ],
      warnings: [],
    },
    request: {
      observedAt: 9,
      model: "local/previous",
      systemChars: 12,
      toolChars: 90,
      tools: ["edit"],
      duplicates: 0,
      changes: { model: true, tools: true, system: false, added: ["edit"], removed: ["patch"] },
    },
  };
  const client = {
    session: {
      get: async (input: unknown) => {
        calls.push(input);
        return session;
      },
    },
    experimental: {
      session: {
        contextUsage: async (input: unknown) => {
          calls.push(input);
          return usage;
        },
      },
    },
    rpc: () => ({
      inspect: async (input: unknown, options: { location: unknown }) => {
        calls.push([input, options.location]);
        return rpc;
      },
    }),
  } as unknown as OpenCodeClient;
  return { client, calls, session, usage, rpc };
}

test("inspects the selected session at its actual location, not the family birth location", async () => {
  const { client, calls } = fixture();
  const r = await inspectSession(client, "ses_selected");
  expect(calls).toEqual([
    { sessionID: "ses_selected" },
    { sessionID: "ses_selected", topItems: 1, includeText: false },
    [{ sessionID: "ses_selected", includeCatalog: true }, { directory: "/other" }],
  ]);
  expect(r).toMatchObject({
    version: 1,
    model: "local/next",
    context: {
      windowModel: "local/previous",
      measuredPromptTokens: 200,
      estimatedTokens: 251,
      limit: 999,
      compactionTrigger: 800,
    },
    system: {
      estimatedSources: [{ label: "core/instructions: AGENTS.md", tokens: 20 }],
      duplicateBlocks: 0,
    },
    tools: { observed: ["edit"], registered: 1, estimatedTokens: 12 },
    cache: [{ prompt: 200, delta: null, read: 0, write: null }],
    changes: { added: ["edit"], removed: ["patch"] },
  });
  expect(JSON.stringify(r)).not.toContain("CANARY");
  expect(JSON.stringify(r)).not.toContain("secret");
});

test("ignores a foreign location, disabled policy and malformed observation", async () => {
  for (const mutate of [
    (r: ReturnType<typeof fixture>["rpc"]) => {
      r.location.projectID = "foreign";
    },
    (r: ReturnType<typeof fixture>["rpc"]) => {
      r.location.directory = "/former";
    },
    (r: ReturnType<typeof fixture>["rpc"]) => {
      r.policy.contextEnabled = false;
    },
    (r: ReturnType<typeof fixture>["rpc"]) => {
      r.request.tools = ["bad\n"];
    },
  ]) {
    const { client, rpc } = fixture();
    mutate(rpc);
    const r = await inspectSession(client, "ses_selected");
    expect(r?.observation).toBeNull();
    expect(r?.tools.registered).toBeNull();
    expect(r?.context?.limit).toBe(999);
  }
});

test("reports only available evidence, never another session's usage or default zero", async () => {
  const { client, usage, rpc, calls } = fixture();
  expect(await inspectSession(client, "ses_different")).toBeUndefined();
  expect(calls).toHaveLength(1);
  usage.window.measured = 0;
  usage.steps = [];
  const fresh = await inspectSession(client, "ses_selected");
  expect(fresh?.context?.measuredPromptTokens).toBeNull();
  expect(fresh?.cache).toBeNull();
  usage.sessionID = "ses_foreign";
  const r = await inspectSession(client, "ses_selected");
  expect(r?.context).toBeNull();
  expect(r?.tools.observed).toEqual(["edit"]);
  rpc.location.projectID = "foreign";
  expect(await inspectSession(client, "ses_selected")).toBeUndefined();
  for (const steps of [
    [null, {}],
    [{ prompt: 10 }, null],
  ]) {
    expect(
      await readInspectUsage("ses_selected", async () => ({ sessionID: "ses_selected", steps })),
    ).toBeUndefined();
  }
});

test("valid history limits, independent targeting and opt-in tree", () => {
  expect(parseInspect(["--tree", "--group-by", "agent"], "ses_env")).toMatchObject({
    tree: true,
    groupBy: "agent",
  });
  expect(parseInspect(["--group-by=model", "--tree", "ses_other"], "ses_env")).toMatchObject({
    sessionID: "ses_other",
    groupBy: "model",
  });
  expect(parseInspect(["diff", "ses_explicit", "--json"], "ses_env")).toMatchObject({
    diff: true,
    sessionID: "ses_explicit",
    json: true,
  });
  expect(parseInspect(["diff"], "ses_env")).toMatchObject({ diff: true, sessionID: "ses_env" });
  expect(
    parseInspect(["--section=history", "--top", "50", "ses_explicit"], "ses_env"),
  ).toMatchObject({ sessionID: "ses_explicit", section: "history", top: 50 });
  expect(parseInspect(["--section", "history"], "ses_env")).toMatchObject({
    sessionID: "ses_env",
    top: 10,
  });
  expect(parseInspect(["--tree", "--json"], "ses_env")).toMatchObject({ tree: true, json: true });
});

for (const args of [
  [],
  ["ses_invalid/../CANARY"],
  ["ses_glpat-CANARY"],
  ["--group-by", "agent"],
  ["--tree", "--group-by=CANARY"],
  ["--tree", "--group-by"],
  ["--tree", "--group-by=model", "--group-by", "provider"],
  ["diff", "--tree", "--group-by", "agent"],
  ["diff", "--tree"],
  ["diff", "--section=history"],
  ["diff", "diff"],
  ["ses_a", "diff"],
  ["--section", "CANARY"],
  ["ses_a", "ses_b"],
  ["--section", "ses_other", "--section=tools"],
  ["--section", "history", "--top", "0"],
  ["--section", "history", "--top=51"],
  ["--section", "history", "--top=1.5"],
  ["--section", "history", "--top=2", "--top", "5"],
  ["--top", "5", "ses_a"],
  ["--tree", "--section", "history"],
  ["--tree", "--tree", "ses_a"],
  ["--section=history", "--top"],
  ["--tree", "--json"],
]) {
  test(`invalid inspect arguments: ${args.join(" ") || "no ID"}`, () => {
    const result = parseInspect(["--json", ...args], args.length ? "ses_env" : undefined);
    expect(result).toHaveProperty("error");
    expect(JSON.stringify(result)).not.toContain("CANARY");
  });
}
