// FILE: scripts/prune-merged-branches.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Tests for the merged-branch pruning tool's pure planning, validation, ancestry, and postflight logic.
//   SCOPE: Manifest parsing and validation, remote head parsing, prune planning with drift and keep-set blockers, ancestry/parentage verification over a fake git runner, and the exact postflight diff. No network and no real git invocation.
//   DEPENDS: [bun:test, prune-merged-branches]
//   LINKS: [M-BRANCH-HYGIENE, V-M-BRANCH-HYGIENE]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   PRUNE_REF - Fixture ref standing in for a merged pull request head.
//   KEEP_REF - Fixture ref standing in for an untouched open pull request head.
//   MAIN_SHA - Fixture commit SHA standing in for the remote main head.
//   MERGE_SHA - Fixture merge commit SHA of a merged pull request.
//   HEAD_SHA - Fixture branch head SHA (parent of MERGE_SHA).
//   OTHER_SHA - Fixture unrelated commit SHA used as the keep head and drift probe.
//   manifestText - Build a valid manifest document from the fixture entries.
//   fakeGit - Git runner answering from a prefix-matched canned result table.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [DIRECT-FIX - Added deterministic coverage for manifest validation, prune planning, ancestry guarding, and the exact postflight diff without touching the network.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import {
  diffRemote,
  parseManifest,
  planPrune,
  readRemoteHeads,
  validBranchRef,
  validSha,
  verifyAncestry,
  type GitRunner,
} from "./prune-merged-branches.ts";

const MAIN_SHA = "1111111111111111111111111111111111111111";
const MERGE_SHA = "2222222222222222222222222222222222222222";
const HEAD_SHA = "3333333333333333333333333333333333333333";
const OTHER_SHA = "4444444444444444444444444444444444444444";

const PRUNE_REF = "refs/heads/feature/pr-12";
const KEEP_REF = "refs/heads/feature/pr-65-open";

function manifestText(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    remote: "origin",
    mainRef: "refs/heads/main",
    delete: [{ ref: PRUNE_REF, headSha: HEAD_SHA, mergeCommit: MERGE_SHA, label: "PR #12" }],
    keep: [{ ref: KEEP_REF, headSha: OTHER_SHA }],
    ...overrides,
  });
}

function fakeGit(
  table: Record<string, { code?: number; stdout?: string; stderr?: string }>,
): GitRunner {
  return async (args) => {
    const key = args.join(" ");
    const hit = Object.entries(table).find(([prefix]) => key.startsWith(prefix));
    if (hit === undefined) throw new Error(`unexpected git call: ${key}`);
    return {
      code: hit[1].code ?? 0,
      stdout: hit[1].stdout ?? "",
      stderr: hit[1].stderr ?? "",
    };
  };
}

describe("manifest validation", () => {
  test("parses a valid manifest and normalizes SHAs to lowercase", () => {
    const text = manifestText({
      delete: [{ ref: PRUNE_REF, headSha: HEAD_SHA.toUpperCase(), mergeCommit: MERGE_SHA }],
    });
    const manifest = parseManifest(text);
    expect(manifest.version).toBe(1);
    expect(manifest.remote).toBe("origin");
    expect(manifest.mainRef).toBe("refs/heads/main");
    expect(manifest.delete).toEqual([
      { ref: PRUNE_REF, headSha: HEAD_SHA, mergeCommit: MERGE_SHA },
    ]);
    expect(manifest.keep).toEqual([{ ref: KEEP_REF, headSha: OTHER_SHA }]);
  });

  test("rejects invalid JSON", () => {
    expect(() => parseManifest("{nope")).toThrow("not valid JSON");
  });

  test("rejects a wrong schema version", () => {
    expect(() => parseManifest(manifestText({ version: 2 }))).toThrow('must be 1');
  });

  test("rejects a remote with whitespace", () => {
    expect(() => parseManifest(manifestText({ remote: "my origin" }))).toThrow("whitespace");
  });

  test("rejects non-refs/heads refs and malformed SHAs", () => {
    const badRef = manifestText({
      delete: [{ ref: "refs/tags/v1", headSha: HEAD_SHA, mergeCommit: MERGE_SHA }],
    });
    expect(() => parseManifest(badRef)).toThrow("invalid \"ref\"");
    const badSha = manifestText({
      delete: [{ ref: PRUNE_REF, headSha: "deadbeef", mergeCommit: MERGE_SHA }],
    });
    expect(() => parseManifest(badSha)).toThrow("headSha");
    const badMerge = manifestText({
      delete: [{ ref: PRUNE_REF, headSha: HEAD_SHA, mergeCommit: "zz" }],
    });
    expect(() => parseManifest(badMerge)).toThrow("mergeCommit");
  });

  test("rejects duplicate refs across delete and keep", () => {
    const text = manifestText({
      keep: [{ ref: PRUNE_REF, headSha: OTHER_SHA }],
    });
    expect(() => parseManifest(text)).toThrow("more than once");
  });

  test("never allows pruning or keeping the main ref", () => {
    const deleteMain = manifestText({
      delete: [{ ref: "refs/heads/main", headSha: MAIN_SHA, mergeCommit: MAIN_SHA }],
      keep: [],
    });
    expect(() => parseManifest(deleteMain)).toThrow("main ref");
    const keepMain = manifestText({
      delete: [],
      keep: [{ ref: "refs/heads/main", headSha: MAIN_SHA }],
    });
    expect(() => parseManifest(keepMain)).toThrow("main ref");
  });

  test("rejects non-array sets and non-object entries", () => {
    expect(() => parseManifest(manifestText({ delete: "refs/heads/x" }))).toThrow("array");
    expect(() => parseManifest(manifestText({ keep: ["refs/heads/x"] }))).toThrow("object");
  });

  test("branch ref and SHA helpers reject malformed input", () => {
    expect(validBranchRef("refs/heads/feature/x")).toBe(true);
    expect(validBranchRef("refs/heads/a..b")).toBe(false);
    expect(validBranchRef("refs/heads/x.lock")).toBe(false);
    expect(validBranchRef("refs/heads/x/")).toBe(false);
    expect(validBranchRef("main")).toBe(false);
    expect(validSha(HEAD_SHA)).toBe(true);
    expect(validSha("HEAD")).toBe(false);
    expect(validSha(123)).toBe(false);
  });
});

describe("remote head parsing", () => {
  test("parses ls-remote output and skips peeled and malformed lines", () => {
    const output = [
      `${HEAD_SHA}\t${PRUNE_REF}`,
      `^${HEAD_SHA} peeled`,
      "garbage-without-tab",
      `${OTHER_SHA}\t${KEEP_REF}`,
      "",
    ].join("\n");
    const heads = readRemoteHeads(output);
    expect(heads.get(PRUNE_REF)).toBe(HEAD_SHA);
    expect(heads.get(KEEP_REF)).toBe(OTHER_SHA);
    expect(heads.size).toBe(2);
  });
});

describe("prune planning", () => {
  const manifest = parseManifest(manifestText());

  test("classifies exact-SHA matches as ready", () => {
    const heads = new Map([
      [PRUNE_REF, HEAD_SHA],
      [KEEP_REF, OTHER_SHA],
    ]);
    const plan = planPrune(manifest, heads);
    expect(plan.ready.map((entry) => entry.ref)).toEqual([PRUNE_REF]);
    expect(plan.alreadyPruned).toEqual([]);
    expect(plan.blockers).toEqual([]);
  });

  test("treats absent refs as already pruned (idempotent re-run)", () => {
    const plan = planPrune(manifest, new Map([[KEEP_REF, OTHER_SHA]]));
    expect(plan.ready).toEqual([]);
    expect(plan.alreadyPruned.map((entry) => entry.ref)).toEqual([PRUNE_REF]);
    expect(plan.blockers).toEqual([]);
  });

  test("blocks deletion when a ref moved since vetting", () => {
    const heads = new Map([
      [PRUNE_REF, OTHER_SHA],
      [KEEP_REF, OTHER_SHA],
    ]);
    const plan = planPrune(manifest, heads);
    expect(plan.ready).toEqual([]);
    expect(plan.blockers).toHaveLength(1);
    expect(plan.blockers[0]!.ref).toBe(PRUNE_REF);
    expect(plan.blockers[0]!.reason).toContain("moved since vetting");
  });

  test("blocks when a keep ref is missing or moved", () => {
    const missing = planPrune(manifest, new Map([[PRUNE_REF, HEAD_SHA]]));
    expect(missing.blockers[0]!.ref).toBe(KEEP_REF);
    expect(missing.blockers[0]!.reason).toContain("missing");
    const moved = planPrune(
      manifest,
      new Map([
        [PRUNE_REF, HEAD_SHA],
        [KEEP_REF, HEAD_SHA],
      ]),
    );
    expect(moved.blockers[0]!.ref).toBe(KEEP_REF);
    expect(moved.blockers[0]!.reason).toContain("moved since vetting");
  });
});

describe("ancestry verification", () => {
  const manifest = parseManifest(manifestText());
  const fetchHint = "git fetch origin \"refs/heads/main\"";

  test("passes when the merge commit is an ancestor and the head is its parent", async () => {
    const git = fakeGit({
      "cat-file -e": { code: 0 },
      "merge-base --is-ancestor": { code: 0 },
      "show -s --format=%P": { stdout: `${HEAD_SHA} ${OTHER_SHA}\n` },
    });
    const blockers = await verifyAncestry(git, manifest.delete, MAIN_SHA, fetchHint);
    expect(blockers).toEqual([]);
  });

  test("fails closed with a fetch hint when main is not present locally", async () => {
    const git = fakeGit({ "cat-file -e": { code: 1 } });
    const blockers = await verifyAncestry(git, manifest.delete, MAIN_SHA, fetchHint);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]!.reason).toContain("fetch it first");
  });

  test("blocks when the merge commit is missing locally", async () => {
    const git = fakeGit({
      [`cat-file -e ${MAIN_SHA}`]: { code: 0 },
      "cat-file -e": { code: 1 },
    });
    const blockers = await verifyAncestry(git, manifest.delete, MAIN_SHA, fetchHint);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]!.ref).toBe(PRUNE_REF);
    expect(blockers[0]!.reason).toContain("merge commit");
  });

  test("blocks when the merge commit is not an ancestor of main", async () => {
    const git = fakeGit({
      "cat-file -e": { code: 0 },
      "merge-base --is-ancestor": { code: 1 },
    });
    const blockers = await verifyAncestry(git, manifest.delete, MAIN_SHA, fetchHint);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]!.reason).toContain("not an ancestor");
  });

  test("blocks when the vetted head is not a parent of the merge commit", async () => {
    const git = fakeGit({
      "cat-file -e": { code: 0 },
      "merge-base --is-ancestor": { code: 0 },
      "show -s --format=%P": { stdout: `${OTHER_SHA}\n` },
    });
    const blockers = await verifyAncestry(git, manifest.delete, MAIN_SHA, fetchHint);
    expect(blockers).toHaveLength(1);
    expect(blockers[0]!.reason).toContain("not a parent");
  });
});

describe("postflight diff", () => {
  const before = new Map([
    [PRUNE_REF, HEAD_SHA],
    [KEEP_REF, OTHER_SHA],
    ["refs/heads/main", MAIN_SHA],
  ]);

  test("passes when exactly the planned refs are gone and nothing else changed", () => {
    const after = new Map([
      [KEEP_REF, OTHER_SHA],
      ["refs/heads/main", MAIN_SHA],
    ]);
    const postflight = diffRemote(before, after, [PRUNE_REF]);
    expect(postflight.ok).toBe(true);
    expect(postflight.problems).toEqual([]);
  });

  test("fails when a planned ref is still present", () => {
    const postflight = diffRemote(before, new Map(before), [PRUNE_REF]);
    expect(postflight.ok).toBe(false);
    expect(postflight.problems[0]).toContain("still present");
  });

  test("fails on unexpected additions, changes, and deletions", () => {
    const withNew = new Map([
      [KEEP_REF, OTHER_SHA],
      ["refs/heads/main", MAIN_SHA],
      ["refs/heads/brand-new", OTHER_SHA],
    ]);
    expect(diffRemote(before, withNew, [PRUNE_REF]).problems[0]).toContain("unexpected new ref");

    const withChange = new Map([
      [KEEP_REF, HEAD_SHA],
      ["refs/heads/main", MAIN_SHA],
    ]);
    expect(diffRemote(before, withChange, [PRUNE_REF]).problems[0]).toContain(
      "unexpected SHA change",
    );

    const withLoss = new Map([["refs/heads/main", MAIN_SHA]]);
    expect(diffRemote(before, withLoss, [PRUNE_REF]).problems[0]).toContain(
      "unexpected ref deletion",
    );
  });
});
