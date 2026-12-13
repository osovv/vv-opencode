// FILE: src/lib/session-tree.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify native tree membership, opt-in database reads and reconciliation without private text.
//   SCOPE: Deterministic session and native usage fixtures, per-step switching, isolation, unknown groups, mismatched totals and safe defaults.
//   DEPENDS: [bun:test, @opencode/client, ./session-tree.ts]
//   LINKS: [M-CLI-COMMANDS, V-M-CLI-COMMANDS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   usage - Step fixture with independent agent, model and project.
//   row - Synthetic host counters and hostile payloads.
//   fixture - Script get and cursor-filtered list calls.
//   [test scenarios] - Verify selection, bounds, disclosure and arithmetic.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-USAGE T-003 - Check session filters and unavailable database behavior.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import type { OpenCodeClient, SessionListInput } from "@opencode/client";
import { formatSessionTree, readSessionTree } from "./session-tree.js";

function row(id: string, parentID?: string) {
  return {
    id,
    projectID: "p",
    parentID,
    agent: "vv-worker",
    model: { providerID: "host", id: "org/test", extra: "PRIVATE" },
    title: "PRIVATE",
    metadata: { credential: "PRIVATE" },
    tokens: { input: 5, output: 2, reasoning: 1, cache: { read: 4, write: 1 }, extra: "PRIVATE" },
    cost: 0.125,
  };
}

function fixture(
  root: unknown,
  list: (query: SessionListInput) => unknown = () => ({ data: [], cursor: {} }),
) {
  const calls: SessionListInput[] = [];
  const client = {
    session: {
      get: async () => root,
      list: async (query: SessionListInput) => {
        calls.push(query);
        return list(query);
      },
    },
  } as unknown as OpenCodeClient;
  return { calls, client, read: () => readSessionTree(client, "ses_root") };
}

function usage(messageID: string) {
  return {
    kind: "usage" as const,
    sessionID: "ses_root",
    messageID,
    projectID: "p",
    agent: "reviewer",
    modelID: "one",
    providerID: "local",
    cost: 0.125,
    tokens: { input: 5, output: 2, cacheRead: 4, cacheWrite: 1, reasoning: 1 },
    projectDirectory: "PRIVATE",
    vvocVersion: "test",
    opencodeVersion: "test",
    ts: "PRIVATE",
  };
}

test("tree grouping uses native messages and excludes unrelated projects and sessions", async () => {
  const { client } = fixture({
    ...row("ses_root"),
    tokens: { input: 10, output: 4, reasoning: 2, cache: { read: 8, write: 2 } },
    cost: 0.25,
  });
  let reads = 0;
  const load = async (options?: { sessionIDs?: readonly string[] | undefined }) => {
    expect(options?.sessionIDs).toEqual(["ses_root"]);
    reads++;
    return [
      usage("a"),
      { ...usage("b"), modelID: "two", agent: "" },
      { ...usage("c"), projectID: "other", agent: "PRIVATE" },
      { ...usage("d"), sessionID: "ses_other", agent: "PRIVATE" },
    ];
  };
  expect(await readSessionTree(client, "ses_root", undefined, load)).not.toHaveProperty("grouping");
  expect(reads).toBe(0);
  const models = (await readSessionTree(client, "ses_root", "model", load))!;
  expect(models.grouping).toMatchObject({
    source: "opencode-db",
    reconciled: true,
    recordedSteps: 2,
    recordedSessions: 1,
    matchedSessions: 1,
    totals: { reportedUSD: 0.25 },
    groups: [{ label: "local/one", sessions: 1, shareOfRecordedUSD: 0.5 }, { label: "local/two" }],
  });
  const agents = (await readSessionTree(client, "ses_root", "agent", load))!;
  expect(agents.grouping).toMatchObject({
    unknownSteps: 1,
    groups: [{ label: "reviewer" }, { label: null }],
  });
  expect(formatSessionTree(agents) + JSON.stringify(agents)).not.toContain("PRIVATE");
  expect(
    (await readSessionTree(client, "ses_root", "provider", load))?.grouping?.groups,
  ).toMatchObject([{ label: "local", steps: 2, sessions: 1 }]);
});

test("absent or malformed analytics never replace native counters or disclose unsafe labels", async () => {
  const { client } = fixture(row("ses_root"));
  const absent = (await readSessionTree(client, "ses_root", "agent", async () => []))!;
  expect(absent.grouping).toMatchObject({ totals: null, recordedSteps: 0, reconciled: false });
  expect(formatSessionTree(absent)).toContain("attribution unavailable");
  const unreadable = await readSessionTree(client, "ses_root", "model", async () => {
    throw Error("PRIVATE");
  });
  expect(unreadable?.totals.reportedUSD).toBe(0.125);
  expect(unreadable?.grouping).toMatchObject({ reconciled: false, totals: null });
  expect(JSON.stringify(unreadable)).not.toContain("PRIVATE");
  const broken = (await readSessionTree(client, "ses_root", "model", async () => [
    { ...usage("a"), modelID: "org/../../PRIVATE", cost: -1 },
    { ...usage("b"), modelID: "glpat-PRIVATE", tokens: { ...usage("b").tokens, input: NaN } },
  ]))!;
  expect(broken.totals.reportedUSD).toBe(0.125);
  expect(broken.grouping).toMatchObject({
    reconciled: false,
    unknownSteps: 2,
    totals: { reportedUSD: null, input: null },
    groups: [{ label: null, shareOfRecordedUSD: null }],
  });
  expect(JSON.stringify(broken) + formatSessionTree(broken)).not.toContain("PRIVATE");
});

test("offsetting session discrepancies do not reconcile and rankings stay bounded", async () => {
  const { client } = fixture(row("ses_root"), ({ parentID }) =>
    parentID === "ses_root"
      ? { data: [row("ses_child", parentID)], cursor: { next: "end" } }
      : { data: [], cursor: {} },
  );
  const report = await readSessionTree(client, "ses_root", "agent", async () => [
    { ...usage("a"), cost: 0.25 },
    { ...usage("b"), sessionID: "ses_child", cost: 0 },
  ]);
  expect(report?.grouping).toMatchObject({
    matchedSessions: 0,
    recordedSessions: 2,
    reconciled: false,
    totals: { reportedUSD: 0.25 },
  });
  const rounded = await readSessionTree(client, "ses_root", "provider", async () => [
    { ...usage("a"), cost: 0.1250009 },
    { ...usage("b"), sessionID: "ses_child", cost: 0.1250009 },
  ]);
  expect(rounded?.grouping).toMatchObject({ matchedSessions: 2, reconciled: false });
  const many = await readSessionTree(client, "ses_root", "agent", async () =>
    Array.from({ length: 54 }, (_, i) => ({ ...usage(String(i)), agent: `a${i}` })),
  );
  expect(many?.grouping?.groups).toHaveLength(50);
  expect(many?.grouping?.omittedGroups).toBe(4);
});

test("selected child stays root; follow opaque cursors through empty page and include archived descendants", async () => {
  const { calls, read } = fixture(row("ses_root", "ses_outer"), ({ parentID, cursor }) => {
    if (parentID === "ses_root")
      return { data: [row("ses_a", parentID)], cursor: { next: "PRIVATE" } };
    if (cursor === "PRIVATE")
      return {
        data: [{ ...row("ses_b", "ses_root"), time: { archived: 1 }, cost: 0 }],
        cursor: { next: "end" },
      };
    if (parentID === "ses_b") return { data: [row("ses_c", parentID)], cursor: { next: "end" } };
    return { data: [], cursor: {} };
  });
  const report = (await read())!;
  expect(calls.map(({ parentID, cursor }) => parentID ?? cursor)).toEqual([
    "ses_root",
    "PRIVATE",
    "end",
    "ses_a",
    "ses_b",
    "end",
    "ses_c",
  ]);
  expect(calls.every((query) => !("archived" in query))).toBe(true);
  expect(report.partial).toBe(false);
  expect(report.sessions[0]).toMatchObject({ parentID: "ses_outer", model: "host/org/test" });
  expect(report.totals).toEqual({
    input: 20,
    output: 8,
    reasoning: 4,
    cacheRead: 16,
    cacheWrite: 4,
    reportedUSD: 0.375,
  });
  expect(report.cacheReadRatio).toBe(0.4);
  expect(report.sessions[1]?.cacheReadRatio).toBe(0.4);
  const text = formatSessionTree(report);
  expect(text).toContain("40.0%");
  expect(text).toContain("not a bill");
  expect(text + JSON.stringify(report)).not.toContain("PRIVATE");
});

test("exclude fork edges, duplicates, cycles, malformed IDs and unrelated rows; never count a subtotal as complete", async () => {
  const { read, calls } = fixture(row("ses_root", "ses_outer"), ({ parentID }) =>
    parentID === "ses_root"
      ? {
          data: [
            row("ses_a", parentID),
            row("ses_a", parentID),
            row("ses_root", parentID),
            row("ses_outer", parentID),
            row("ses_PRIVATE", "ses_other"),
            { ...row("ses_PRIVATEfork", parentID), fork: { sessionID: parentID } },
            row("ses_PRIVATE\n", parentID),
            row("ses_glpat-PRIVATE", parentID),
            null,
          ],
          cursor: { next: "end" },
        }
      : { data: [], cursor: {} },
  );
  const report = (await read())!;
  expect(calls).toHaveLength(3);
  expect(report.sessions.map((r) => r.sessionID)).toEqual(["ses_root", "ses_a"]);
  expect(report.partial).toBe(true);
  expect(report.traversalComplete).toBe(false);
  expect(Object.values(report.totals).every((n) => n === null)).toBe(true);
  expect(JSON.stringify(report) + formatSessionTree(report)).not.toContain("PRIVATE");
});

test("fork itself may be selected; invalid evidence is unavailable, real zero survives", async () => {
  const report = (await fixture({
    ...row("ses_root"),
    fork: { sessionID: "ses_PRIVATE" },
    model: { providerID: "host", id: "sk-PRIVATE" },
    agent: "PRIVATE\u001b[0m",
    tokens: { input: 0, output: 0.5, reasoning: -1, cache: { read: 0 } },
    cost: Infinity,
  }).read())!;
  expect(report.partial).toBe(true);
  expect(report.traversalComplete).toBe(true);
  expect(report.totals).toEqual({
    input: 0,
    output: null,
    reasoning: null,
    cacheRead: 0,
    cacheWrite: null,
    reportedUSD: null,
  });
  expect(report.cacheReadRatio).toBeNull();
  expect(JSON.stringify(report) + formatSessionTree(report)).not.toContain("PRIVATE");
});

test("never print common credential shapes or path traversal in identifiers", async () => {
  for (const id of ["glpat-PRIVATE", "npm_PRIVATE", "eyJPRIVATE.a.b", "org/../../PRIVATE"]) {
    const report = (await fixture({
      ...row("ses_root"),
      agent: id,
      model: { providerID: "local", id },
    }).read())!;
    expect(JSON.stringify(report) + formatSessionTree(report)).not.toContain("PRIVATE");
  }
});

test("unverified roots fail closed; list failures leave a partial report without error payload", async () => {
  for (const root of [
    undefined,
    row("ses_other"),
    row("ses_root", "ses_root"),
    { ...row("ses_root"), parentID: {} },
  ]) {
    expect(await fixture(root).read()).toBeUndefined();
  }
  const report = (await fixture(row("ses_root"), () => {
    throw new Error("PRIVATE");
  }).read())!;
  expect(report.partial).toBe(true);
  expect(formatSessionTree(report)).toContain("Totals unavailable");
  expect(JSON.stringify(report)).not.toContain("PRIVATE");
});

test("stop repeated cursors and cap a never-ending chain", async () => {
  const repeated = fixture(row("ses_root"), ({ parentID }) =>
    parentID === "ses_a"
      ? { data: [], cursor: {} }
      : { data: [row("ses_a", "ses_root")], cursor: { next: "repeat" } },
  );
  expect((await repeated.read())?.partial).toBe(true);
  expect(repeated.calls).toHaveLength(3);
  let id = 0;
  const chain = fixture(row("ses_root"), ({ parentID }) =>
    parentID
      ? { data: [row(`ses_${++id}`, parentID)], cursor: { next: "end" } }
      : { data: [], cursor: {} },
  );
  const report = (await chain.read())!;
  expect(report.sessions).toHaveLength(128);
  expect(report.traversalComplete).toBe(false);
  expect(report.totals.input).toBeNull();
});

test("missing counters and unsafe totals never become zeros or rounded totals", async () => {
  const root = row("ses_root");
  const child = row("ses_a", root.id);
  const report = (await fixture(root, ({ parentID }) =>
    parentID === root.id
      ? {
          data: [
            {
              ...child,
              tokens: { ...child.tokens, input: Number.MAX_SAFE_INTEGER },
              cost: undefined,
            },
          ],
          cursor: { next: "end" },
        }
      : { data: [], cursor: {} },
  ).read())!;
  expect(report.partial).toBe(true);
  expect(report.totals).toMatchObject({ input: null, output: 4, reportedUSD: null });
  expect(report.cacheReadRatio).toBeNull();
});
