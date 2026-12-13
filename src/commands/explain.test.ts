// FILE: src/commands/explain.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Explanation never requests usage or history, and reuses the selected session read.
//   PURPOSE: Verify explain projection including canonical editor naming, targeting, filtering and safe degradation.
//   SCOPE: Scripted client only; no local config, live service or inference.
//   DEPENDS: [bun:test, @opencode/client, ./explain.ts]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   fixture - Supply hostile session and family records with read tracking.
//   [test scenarios] - Assert report evidence and failures.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-002 - Verify canonical editor output in both formats.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import type { OpenCodeClient } from "@opencode/client";
import { explain } from "./explain.js";

function fixture() {
  const reads: string[] = [];
  const session = {
    id: "ses_child",
    parentID: "ses_root",
    agent: "vv-implementer",
    location: { directory: "/CANARY" },
    projectID: "project",
    title: "CANARY",
    model: { providerID: "local", id: "selected", variant: "default" },
    permissions: [{ action: "CANARY", resource: "/CANARY", effect: "ask" }],
  };
  const settings = {
    version: 1,
    preset: "CANARY",
    plugins: { "model-roles": false, guardian: true, "hashline-edit": false, CANARY: true },
    roles: { default: "local/selected", CANARY: "local/CANARY" } as Record<string, string>,
    apiKey: "CANARY",
  };
  const root = { id: "ses_root", metadata: { "vvoc:settings": settings } };
  const request = {
    observedAt: 123,
    model: "local/previous",
    tools: ["edit"],
    systemChars: 42,
    toolChars: 90,
    duplicates: 0,
  };
  const client = {
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        reads.push(sessionID);
        if (sessionID === "ses_child") return session;
        if (sessionID === "ses_root") return root;
        throw new Error("CANARY");
      },
    },
    get experimental() {
      reads.push("unexpected usage");
      throw new Error("CANARY");
    },
    rpc: () => ({
      inspect: async () => ({
        version: 1,
        status: "complete",
        observedAt: 1000,
        warnings: ["CANARY"],
        location: { directory: "/CANARY", projectID: "project" },
        policy: {
          status: "available",
          scope: "family",
          contextEnabled: true,
          analyticsEnabled: false,
          peakHours: { enabled: false, mode: "soft", graceActiveSessions: false, schedules: {} },
          provenance: {
            familyId: "CANARY",
            snapshotId: "CANARY",
            capturedAt: 100,
            location: { directory: "/old" },
          },
        },
        catalog: { status: "complete", tools: [], warnings: [] },
        request,
      }),
    }),
  };
  const run = async (...args: string[]) => {
    const result = await explain(
      args,
      "ses_child",
      async () => client as unknown as OpenCodeClient,
    );
    if ("error" in result) throw new Error(result.error);
    expect(result.output).not.toContain("CANARY");
    return result.output;
  };
  return { session, root, settings, request, client, reads, run };
}

test("separates selected, built-in fallback, recorded toggles, last hook and static rules", async () => {
  const { run, settings } = fixture();
  const report = JSON.parse(await run("--json"));
  expect(report.config.recordedFamilyPlugins["edit-routing"]).toBe(false);
  expect(report.config.recordedFamilyPlugins).not.toHaveProperty("hashline-edit");
  expect(report).toMatchObject({
    version: 1,
    sessionID: "ses_child",
    agent: { selected: "vv-implementer", builtInRole: "default" },
    model: {
      selected: "local/selected",
      recordedCandidate: "local/selected",
      matchesCandidate: true,
      selectionCause: null,
      recordedOverrideEnabled: false,
      lastHook: { model: "local/previous", observedAt: 123 },
    },
    config: { recordedFamilyPlugins: { "model-roles": false, guardian: true }, liveConfig: null },
    tools: { catalogStatus: "complete", registered: 0, direct: ["edit"] },
    permissions: { sessionRuleCounts: { allow: 0, ask: 1, deny: 0 }, effectiveDecision: null },
  });
  settings.roles.implementer = "local/worker#high";
  expect(JSON.parse(await run("model", "--json")).model).toMatchObject({
    builtInRole: "implementer",
    recordedCandidate: "local/worker#high",
    matchesCandidate: false,
  });
  const text = await run();
  expect(text).toContain("edit-routing");
  expect(text).not.toContain("hashline-edit");
  expect(text).toContain("manual switches");
  expect(text).toContain("local/worker#high");
  expect(text).toContain("Direct tools at last hook  edit");
});

test("explicit target wins; topics limit output and optional reads", async () => {
  const { run, reads } = fixture();
  const selected = JSON.parse(await run("--session", "ses_root", "config", "--json"));
  expect(selected.sessionID).toBe("ses_root");
  expect(Object.keys(selected)).toEqual(["version", "sessionID", "config"]);
  expect(reads).toEqual(["ses_root"]);
  for (const topic of ["tools", "permissions", "agent", "model"]) {
    const report = JSON.parse(await run("--json", topic, "--session=ses_child"));
    expect(Object.keys(report)).toEqual(["version", "sessionID", topic]);
  }
  expect(reads.filter((id) => id === "ses_root")).toHaveLength(3);
  expect(reads.filter((id) => id === "ses_child")).toHaveLength(4);
  expect(reads).not.toContain("unexpected usage");
});

test("missing inspection and invalid family remain unknown rather than defaults", async () => {
  const { run, client, settings, session } = fixture();
  client.rpc = () => {
    throw new Error("CANARY");
  };
  settings.version = 100;
  session.permissions[0].effect = "CANARY";
  const report = JSON.parse(await run("--json"));
  expect(report).toMatchObject({
    model: {
      selected: "local/selected",
      builtInRole: null,
      recordedCandidate: null,
      lastHook: null,
    },
    config: { recordedFamilyPlugins: null },
    tools: { registered: null, direct: null, catalogStatus: "unavailable" },
    permissions: { sessionRuleCounts: null },
  });
});

test("rejects unsafe IDs and metadata even when the host accepts them", async () => {
  const { run, session, settings, request, reads, root } = fixture();
  session.model.id = "sk-CANARY";
  settings.roles.implementer = "local/../../CANARY";
  request.tools = ["edit", "/CANARY"];
  request.model = "file:///CANARY";
  const report = JSON.parse(await run("--json"));
  expect(report.model).toMatchObject({
    selected: null,
    recordedCandidate: null,
    lastHook: { model: null },
  });
  expect(report.tools.direct).toBeNull();
  session.agent = "glpat-CANARY";
  session.model.id = "npm_CANARY";
  request.tools = ["npm_CANARY"];
  await run("--json");
  session.agent = "CANARY\nagent";
  root.id = "ses_other";
  expect(JSON.parse(await run("agent", "--json")).agent.selected).toBeNull();
  expect(JSON.parse(await run("config", "--json")).config.recordedFamilyPlugins).toBeNull();
  session.parentID = "../CANARY";
  await run();
  expect(reads).not.toContain("../CANARY");
});

test("rejects malformed, duplicate and unknown arguments before discovery; redacts failures", async () => {
  let calls = 0;
  const fail = async () => {
    calls++;
    throw new Error("CANARY");
  };
  for (const args of [
    ["CANARY"],
    ["model", "agent"],
    ["--json", "--json"],
    ["--json=false"],
    ["--unknown"],
    ["--session"],
    ["--session", "--json"],
    ["--session=../CANARY"],
    ["--session=ses_npm_CANARY"],
    ["--session=ses_ok", "--session", "ses_ok"],
  ])
    expect(await explain(args, "ses_ok", fail)).toEqual({
      error: expect.stringMatching(/^usage: vvoc explain [^A-Z]+$/),
    });
  expect(await explain([], "CANARY", fail)).toHaveProperty("error");
  expect(calls).toBe(0);
  expect(await explain([], "ses_ok", fail)).toEqual({
    error: "session unavailable. Check the ID and running service.",
  });
  const { session, client } = fixture();
  session.id = "ses_wrong";
  expect(
    await explain([], "ses_child", async () => client as unknown as OpenCodeClient),
  ).toHaveProperty("error");
});
