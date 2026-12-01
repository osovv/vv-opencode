#!/usr/bin/env bun
// FILE: scripts/prune-merged-branches.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Prune remote branches whose pull requests are merged, driven by a vetted manifest, without losing commits: dry-run planning by default, exact-SHA preflight, merge-commit ancestry guard, guarded deletions, and an exact-diff postflight.
//   SCOPE: Manifest parsing and validation, remote head parsing, prune planning with idempotent already-pruned handling and vetted-SHA drift blockers, local merge-commit ancestry and parentage verification, guarded per-ref deletion behind --execute, and a postflight diff that fails on any unexpected remote ref change. Without --execute the tool is read-only; without a passing plan it refuses to delete anything.
//   DEPENDS: [node:child_process, node:fs, node:util, git CLI]
//   LINKS: [M-BRANCH-HYGIENE, V-M-BRANCH-HYGIENE]
//   ROLE: SCRIPT
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   MANIFEST_VERSION - Only manifest schema version this tool accepts.
//   PruneEntry - One vetted remote ref to delete with its expected head and merge commit.
//   KeepEntry - One vetted remote ref that must stay untouched.
//   Manifest - Vetted deletion manifest: remote, main ref, delete set, keep set.
//   GitRunner - Injectable git command runner returning exit code and streams.
//   PruneBlocker - One ref plus the reason the plan refused it.
//   PrunePlan - Ready, already-pruned, and blocked classifications of the delete set.
//   PrunedRefResult - Per-ref deletion outcome of the execute phase.
//   Postflight - Exact-diff verdict between the before and after remote states.
//   SHA_PATTERN - Full lowercase 40-hex commit SHA shape.
//   REF_PATTERN - Exact refs/heads/<safe-name> shape.
//   validBranchRef - Whether a string is an exact refs/heads/<name> path.
//   validSha - Whether a string is a full lowercase hexadecimal commit SHA.
//   asArray - Require a manifest field to be an array.
//   requireObject - Require a manifest position to hold a plain object.
//   readString - Require one non-empty string field inside a manifest object.
//   readPruneEntry - Validate and normalize one delete entry.
//   readKeepEntry - Validate and normalize one keep entry.
//   parseManifest - Parse and validate a vetted manifest document.
//   readRemoteHeads - Parse git ls-remote --heads output into a ref-to-SHA map.
//   planPrune - Classify the delete and keep sets against live remote heads.
//   verifyAncestry - Check every ready entry against local main ancestry and parentage.
//   executePrune - Delete the planned refs one by one, never aborting the batch.
//   diffRemote - Compare the before and after remote states against the plan.
//   entryLine - Render one plan line with its status label.
//   printUsage - Print the CLI usage banner.
//   runPruneBranches - CLI orchestration over the real git binary.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [DIRECT-FIX - Added a manifest-driven merged-branch pruning tool with exact-SHA preflight, ancestry guard, dry-run default, and exact-diff postflight.]
// END_CHANGE_SUMMARY

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";

/** Only manifest schema version this tool accepts. */
export const MANIFEST_VERSION = 1;

/** One vetted remote ref to delete with its expected head and merge commit. */
export type PruneEntry = {
  readonly ref: string;
  readonly headSha: string;
  readonly mergeCommit: string;
  readonly label?: string;
};

/** One vetted remote ref that must stay untouched. */
export type KeepEntry = {
  readonly ref: string;
  readonly headSha: string;
};

/** Vetted deletion manifest: remote, main ref, delete set, keep set. */
export type Manifest = {
  readonly version: number;
  readonly remote: string;
  readonly mainRef: string;
  readonly delete: readonly PruneEntry[];
  readonly keep: readonly KeepEntry[];
};

/** Injectable git command runner returning exit code and streams. */
export type GitRunner = (
  args: string[],
) => Promise<{ code: number; stdout: string; stderr: string }>;

/** One ref plus the reason the plan refused it. */
export type PruneBlocker = {
  readonly ref: string;
  readonly reason: string;
};

/** Ready, already-pruned, and blocked classifications of the delete set. */
export type PrunePlan = {
  readonly ready: readonly PruneEntry[];
  readonly alreadyPruned: readonly PruneEntry[];
  readonly blockers: readonly PruneBlocker[];
};

/** Per-ref deletion outcome of the execute phase. */
export type PrunedRefResult = {
  readonly ref: string;
  readonly ok: boolean;
  readonly detail: string;
};

/** Exact-diff verdict between the before and after remote states. */
export type Postflight = {
  readonly ok: boolean;
  readonly problems: readonly string[];
};

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const REF_PATTERN = /^refs\/heads\/[^\s~^:?*[\]\\]+$/;

/** Whether a string is an exact refs/heads/<name> path. */
export function validBranchRef(value: unknown): value is string {
  if (typeof value !== "string" || !REF_PATTERN.test(value)) return false;
  const name = value.slice("refs/heads/".length);
  return !(
    name.includes("..") ||
    name.includes("//") ||
    name.includes("@{") ||
    name.endsWith(".") ||
    name.endsWith("/") ||
    name.endsWith(".lock")
  );
}

/** Whether a string is a full lowercase hexadecimal commit SHA. */
export function validSha(value: unknown): value is string {
  return typeof value === "string" && SHA_PATTERN.test(value);
}

function asArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`manifest field "${field}" must be an array`);
  }
  return value;
}

function requireObject(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`manifest ${field} entry must be an object`);
  }
  return value;
}

function readString(record: Record<string, unknown>, field: string, where: string): string {
  const value = record[field];
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`manifest ${where} requires a non-empty string "${field}"`);
  }
  return value;
}

function readPruneEntry(value: unknown, index: number): PruneEntry {
  const where = `delete[${index}]`;
  const record = requireObject(value, where);
  const ref = readString(record, "ref", where);
  const headSha = readString(record, "headSha", where).toLowerCase();
  const mergeCommit = readString(record, "mergeCommit", where).toLowerCase();
  if (!validBranchRef(ref)) {
    throw new Error(`manifest ${where} has an invalid "ref" (expected refs/heads/<name>): ${ref}`);
  }
  if (!validSha(headSha)) {
    throw new Error(`manifest ${where} has an invalid "headSha" (expected 40 hex chars)`);
  }
  if (!validSha(mergeCommit)) {
    throw new Error(`manifest ${where} has an invalid "mergeCommit" (expected 40 hex chars)`);
  }
  const label = record.label;
  if (label !== undefined && typeof label !== "string") {
    throw new Error(`manifest ${where} "label" must be a string when present`);
  }
  return label === undefined ? { ref, headSha, mergeCommit } : { ref, headSha, mergeCommit, label };
}

function readKeepEntry(value: unknown, index: number): KeepEntry {
  const where = `keep[${index}]`;
  const record = requireObject(value, where);
  const ref = readString(record, "ref", where);
  const headSha = readString(record, "headSha", where).toLowerCase();
  if (!validBranchRef(ref)) {
    throw new Error(`manifest ${where} has an invalid "ref" (expected refs/heads/<name>): ${ref}`);
  }
  if (!validSha(headSha)) {
    throw new Error(`manifest ${where} has an invalid "headSha" (expected 40 hex chars)`);
  }
  return { ref, headSha };
}

/** Parse and validate a vetted manifest document. */
export function parseManifest(text: string): Manifest {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    throw new Error(`manifest is not valid JSON: ${(error as Error).message}`);
  }
  const root = requireObject(document, "root");
  if (root.version !== MANIFEST_VERSION) {
    throw new Error(`manifest "version" must be ${MANIFEST_VERSION}, got ${String(root.version)}`);
  }
  const remote = readString(root, "remote", "root");
  if (/\s/.test(remote)) {
    throw new Error('manifest "remote" must not contain whitespace');
  }
  const mainRef = readString(root, "mainRef", "root");
  if (!validBranchRef(mainRef)) {
    throw new Error(`manifest "mainRef" is invalid (expected refs/heads/<name>): ${mainRef}`);
  }
  const deleteEntries = asArray(root.delete, "delete").map(readPruneEntry);
  const keepEntries = asArray(root.keep, "keep").map(readKeepEntry);
  const seen = new Set<string>();
  for (const entry of [...deleteEntries, ...keepEntries]) {
    if (seen.has(entry.ref)) {
      throw new Error(`manifest lists "${entry.ref}" more than once`);
    }
    seen.add(entry.ref);
    if (entry.ref === mainRef) {
      throw new Error(`manifest must not list the main ref "${mainRef}" for deletion or keeping`);
    }
  }
  return { version: MANIFEST_VERSION, remote, mainRef, delete: deleteEntries, keep: keepEntries };
}

/** Parse git ls-remote --heads output into a ref-to-SHA map. */
export function readRemoteHeads(lsRemoteOutput: string): Map<string, string> {
  const heads = new Map<string, string>();
  for (const line of lsRemoteOutput.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith("^")) continue;
    const [sha, ref] = trimmed.split(/\s+/, 2);
    if (sha === undefined || ref === undefined || !validSha(sha.toLowerCase())) continue;
    heads.set(ref, sha.toLowerCase());
  }
  return heads;
}

/** Classify the delete and keep sets against live remote heads. */
export function planPrune(manifest: Manifest, heads: Map<string, string>): PrunePlan {
  const ready: PruneEntry[] = [];
  const alreadyPruned: PruneEntry[] = [];
  const blockers: PruneBlocker[] = [];
  for (const entry of manifest.delete) {
    const live = heads.get(entry.ref);
    if (live === undefined) {
      alreadyPruned.push(entry);
    } else if (live === entry.headSha) {
      ready.push(entry);
    } else {
      blockers.push({
        ref: entry.ref,
        reason: `moved since vetting (vetted ${entry.headSha.slice(0, 9)}, live ${live.slice(0, 9)})`,
      });
    }
  }
  for (const entry of manifest.keep) {
    const live = heads.get(entry.ref);
    if (live === undefined) {
      blockers.push({ ref: entry.ref, reason: "keep ref is missing on the remote" });
    } else if (live !== entry.headSha) {
      blockers.push({
        ref: entry.ref,
        reason: `keep ref moved since vetting (vetted ${entry.headSha.slice(0, 9)}, live ${live.slice(0, 9)})`,
      });
    }
  }
  return { ready, alreadyPruned, blockers };
}

/** Check every ready entry against local main ancestry and parentage. */
export async function verifyAncestry(
  git: GitRunner,
  entries: readonly PruneEntry[],
  mainSha: string,
  fetchHint: string,
): Promise<PruneBlocker[]> {
  const blockers: PruneBlocker[] = [];
  const mainObject = await git(["cat-file", "-e", `${mainSha}^{commit}`]);
  if (mainObject.code !== 0) {
    return [
      {
        ref: mainSha,
        reason: `main commit is not present locally; fetch it first: ${fetchHint}`,
      },
    ];
  }
  for (const entry of entries) {
    const mergeObject = await git(["cat-file", "-e", `${entry.mergeCommit}^{commit}`]);
    if (mergeObject.code !== 0) {
      blockers.push({
        ref: entry.ref,
        reason: `merge commit ${entry.mergeCommit.slice(0, 9)} is not present locally; fetch it first: ${fetchHint}`,
      });
      continue;
    }
    const ancestor = await git(["merge-base", "--is-ancestor", entry.mergeCommit, mainSha]);
    if (ancestor.code !== 0) {
      blockers.push({
        ref: entry.ref,
        reason: `merge commit ${entry.mergeCommit.slice(0, 9)} is not an ancestor of main ${mainSha.slice(0, 9)}`,
      });
      continue;
    }
    const parents = await git(["show", "-s", "--format=%P", entry.mergeCommit]);
    if (!parents.stdout.trim().split(/\s+/).includes(entry.headSha)) {
      blockers.push({
        ref: entry.ref,
        reason: `head ${entry.headSha.slice(0, 9)} is not a parent of merge commit ${entry.mergeCommit.slice(0, 9)}; pruning would not be commit-neutral`,
      });
    }
  }
  return blockers;
}

/** Delete the planned refs one by one, never aborting the batch. */
export async function executePrune(
  git: GitRunner,
  remote: string,
  entries: readonly PruneEntry[],
): Promise<PrunedRefResult[]> {
  const results: PrunedRefResult[] = [];
  for (const entry of entries) {
    const push = await git(["push", remote, "--delete", entry.ref]);
    results.push({
      ref: entry.ref,
      ok: push.code === 0,
      detail: push.code === 0 ? "deleted" : push.stderr.trim() || `git push exited ${push.code}`,
    });
  }
  return results;
}

/** Compare the before and after remote states against the plan. */
export function diffRemote(
  before: Map<string, string>,
  after: Map<string, string>,
  prunedRefs: readonly string[],
): Postflight {
  const problems: string[] = [];
  const pruned = new Set(prunedRefs);
  for (const ref of prunedRefs) {
    if (after.has(ref)) problems.push(`planned ref is still present after pruning: ${ref}`);
  }
  for (const [ref, sha] of after) {
    const previous = before.get(ref);
    if (previous === undefined) {
      problems.push(`unexpected new ref after pruning: ${ref} @ ${sha.slice(0, 9)}`);
    } else if (previous !== sha) {
      problems.push(
        `unexpected SHA change after pruning: ${ref} (${previous.slice(0, 9)} -> ${sha.slice(0, 9)})`,
      );
    }
  }
  for (const ref of before.keys()) {
    if (!after.has(ref) && !pruned.has(ref)) {
      problems.push(`unexpected ref deletion after pruning: ${ref}`);
    }
  }
  return { ok: problems.length === 0, problems };
}

function entryLine(entry: PruneEntry, status: string): string {
  const label = entry.label === undefined ? "" : ` (${entry.label})`;
  return `  ${status.padEnd(15)}${entry.ref} @ ${entry.headSha.slice(0, 9)}${label}`;
}

function printUsage(): void {
  console.error("usage: bun scripts/prune-merged-branches.ts <manifest.json> [--execute]");
  console.error("  without --execute the tool only prints the plan and changes nothing");
}

/** CLI orchestration over the real git binary. */
export async function runPruneBranches(cwd: string, argv: string[]): Promise<number> {
  const execute = argv.includes("--execute");
  const positional = argv.filter((arg) => !arg.startsWith("--"));
  if (positional.length !== 1) {
    printUsage();
    return 1;
  }
  const manifestPath = positional[0]!;
  let manifest: Manifest;
  try {
    manifest = parseManifest(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    console.error(`prune-merged-branches: ${(error as Error).message}`);
    return 1;
  }

  const execFileAsync = promisify(execFile);
  const git: GitRunner = async (args) => {
    try {
      const result = await execFileAsync("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 });
      return { code: 0, stdout: result.stdout, stderr: result.stderr };
    } catch (error) {
      const failure = error as { code?: number; stdout?: string; stderr?: string };
      return {
        code: typeof failure.code === "number" ? failure.code : 127,
        stdout: failure.stdout ?? "",
        stderr: failure.stderr ?? String(failure),
      };
    }
  };

  const lsHeads = await git(["ls-remote", "--heads", manifest.remote]);
  if (lsHeads.code !== 0) {
    console.error(`prune-merged-branches: git ls-remote failed: ${lsHeads.stderr.trim()}`);
    return 2;
  }
  const before = readRemoteHeads(lsHeads.stdout);
  const lsMain = await git(["ls-remote", manifest.remote, manifest.mainRef]);
  const liveMainSha = readRemoteHeads(lsMain.stdout).get(manifest.mainRef);

  const plan = planPrune(manifest, before);
  const blockers = [...plan.blockers];
  if (liveMainSha === undefined) {
    blockers.push({
      ref: manifest.mainRef,
      reason: "main ref is missing on the remote; refusing to verify or prune",
    });
  } else {
    const ancestryBlockers = await verifyAncestry(
      git,
      plan.ready,
      liveMainSha,
      `git fetch ${manifest.remote} "${manifest.mainRef}"`,
    );
    blockers.push(...ancestryBlockers);
  }

  console.log(
    `prune-merged-branches: remote=${manifest.remote} manifest=${manifestPath} execute=${execute}`,
  );
  for (const entry of plan.ready) console.log(entryLine(entry, "PRUNE"));
  for (const entry of plan.alreadyPruned) console.log(entryLine(entry, "ALREADY PRUNED"));
  for (const blocker of blockers) {
    console.log(`  BLOCKED        ${blocker.ref} — ${blocker.reason}`);
  }
  console.log(
    `plan: ${plan.ready.length} ready, ${plan.alreadyPruned.length} already pruned, ` +
      `${blockers.length} blocked, ${manifest.keep.length} keep refs verified`,
  );

  if (blockers.length > 0) {
    console.error("prune-merged-branches: refusing to act while blockers remain");
    return 2;
  }
  if (!execute) {
    console.log(`DRY RUN — nothing changed. Re-run with --execute to prune ${plan.ready.length} refs.`);
    return 0;
  }

  const results = await executePrune(git, manifest.remote, plan.ready);
  for (const result of results) {
    const suffix = result.ok ? "" : ` — ${result.detail}`;
    console.log(`  ${result.ok ? "DELETED" : "FAILED"}       ${result.ref}${suffix}`);
  }
  const lsAfter = await git(["ls-remote", "--heads", manifest.remote]);
  if (lsAfter.code !== 0) {
    console.error(
      `prune-merged-branches: postflight git ls-remote failed: ${lsAfter.stderr.trim()}`,
    );
    return 3;
  }
  const postflight = diffRemote(
    before,
    readRemoteHeads(lsAfter.stdout),
    plan.ready.map((entry) => entry.ref),
  );
  if (!postflight.ok) {
    for (const problem of postflight.problems) {
      console.error(`  POSTFLIGHT     ${problem}`);
    }
    console.error("prune-merged-branches: postflight diff deviates from the plan");
    return 3;
  }
  const deleted = results.filter((result) => result.ok).length;
  console.log(
    `postflight: exact diff — ${deleted} refs deleted, ` +
      `${readRemoteHeads(lsAfter.stdout).size} remote heads remain, nothing else changed. OK`,
  );
  return 0;
}

if (import.meta.main) {
  process.exitCode = await runPruneBranches(process.cwd(), process.argv.slice(2));
}
