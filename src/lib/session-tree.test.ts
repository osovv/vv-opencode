// FILE: src/lib/session-tree.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify subtree selection, counter evidence, cache ratios, privacy and bounded failure.
//   SCOPE: Deterministic scripted session reads only; no service or model.
//   DEPENDS: [bun:test, @opencode/client, ./session-tree.ts]
//   LINKS: [M-CLI-COMMANDS, V-M-CLI-COMMANDS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   row - Synthetic host counters and hostile payloads.
//   fixture - Script get and cursor-filtered list calls.
//   [test scenarios] - Verify selection, bounds, disclosure and arithmetic.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-SESSION-DIAGNOSTICS T-003 - Verify session tree diagnostics.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import type { OpenCodeClient, SessionListInput } from "@opencode/client";
import { formatSessionTree, readSessionTree } from "./session-tree.js";

function row(id: string, parentID?: string) {
  return {
    id,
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
  return { calls, read: () => readSessionTree(client, "ses_root") };
}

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
