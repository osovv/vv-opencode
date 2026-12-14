#!/usr/bin/env bun

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultEvidencePath, runCore, requireHostBinary, type CoreRunSummary } from "./core.js";
import {
  buildParityEvidence,
  evaluateParityRows,
  mandatoryRowFailures,
  writeParityEvidence,
  type ParityRow,
  type RowResult,
} from "./full-cases.js";
import { sha256File, PINNED_SOURCE_COMMIT, PINNED_HOST_VERSION } from "./host.js";
import { runTuiAcceptance, type TuiAcceptanceResult } from "./tui.js";

/** Inputs controlling one full installed-artifact run. */
export interface FullRunOptions {
  readonly workspaceRoot: string;
  readonly hostBinary: string;
  readonly scratchBase: string;
  readonly evidencePath: string;
  readonly keepScratch?: boolean;
  readonly caseTimeoutMs?: number;
}

/** Machine-readable outcome of one full run. */
export interface FullRunSummary {
  readonly ok: boolean;
  readonly rows: readonly RowResult[];
  readonly failures: readonly string[];
  readonly evidencePath?: string;
  readonly error?: string;
}

/** Injectable tier runners and evidence writer. */
export interface FullRunDeps {
  readonly runCore?: (options: {
    readonly workspaceRoot: string;
    readonly hostBinary: string;
    readonly scratchBase: string;
    readonly evidencePath: string;
    readonly keepScratch?: boolean;
    readonly caseTimeoutMs?: number;
  }) => Promise<CoreRunSummary>;
  readonly runTui?: (options: {
    readonly workspaceRoot: string;
    readonly hostBinary: string;
    readonly scratchBase: string;
    readonly keepScratch?: boolean;
  }) => Promise<TuiAcceptanceResult>;
  readonly writeEvidence?: typeof writeParityEvidence;
  readonly hostSha256?: (path: string) => Promise<string>;
}

/** Read the versioned parity inventory from the workspace. */
export function readParityInventory(workspaceRoot: string): ParityRow[] {
  const path = join(workspaceRoot, "scripts", "e2e-v2", "parity.json");
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { rows?: ParityRow[] };
  return parsed.rows ?? [];
}

const RUNTIME_DEPENDENCIES = ["@opencode/plugin", "effect", "zod"] as const;

/** Exact content hashes of the installed runtime dependencies under test. */
export async function dependencyHashes(
  workspaceRoot: string,
  hostSha256: (path: string) => Promise<string> = sha256File,
): Promise<Record<string, string>> {
  const hashes: Record<string, string> = {};
  for (const name of RUNTIME_DEPENDENCIES) {
    const manifest = join(workspaceRoot, "node_modules", name, "package.json");
    try {
      hashes[name] = await hostSha256(manifest);
    } catch {
      hashes[name] = "unavailable";
    }
  }
  return hashes;
}

/**
 * Run every installed tier, resolve rows, write evidence, and fail on unverified
 * mandatory rows. Evidence is written whenever a pinned host is available, even
 * on failure, so the recorded limits match the observed run.
 */
export async function runFull(
  options: FullRunOptions,
  deps: FullRunDeps = {},
): Promise<FullRunSummary> {
  const rows = readParityInventory(options.workspaceRoot);
  if (rows.length === 0) {
    return { ok: false, rows: [], failures: [], error: "parity inventory is empty" };
  }
  const core = deps.runCore ?? runCore;
  const tui = deps.runTui ?? runTuiAcceptance;
  const hasher = deps.hostSha256 ?? sha256File;
  const writer = deps.writeEvidence ?? writeParityEvidence;

  let hostBinarySha256 = "unavailable";
  try {
    hostBinarySha256 = await hasher(options.hostBinary);
  } catch (error) {
    return {
      ok: false,
      rows: [],
      failures: [],
      error: `pinned host is unavailable: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const coreSummary = await core({
    workspaceRoot: options.workspaceRoot,
    hostBinary: options.hostBinary,
    scratchBase: options.scratchBase,
    evidencePath: defaultEvidencePath(options.scratchBase, "core-evidence.json"),
    keepScratch: options.keepScratch,
    caseTimeoutMs: options.caseTimeoutMs,
  });

  let tuiSummary: TuiAcceptanceResult | undefined;
  try {
    tuiSummary = await tui({
      workspaceRoot: options.workspaceRoot,
      hostBinary: options.hostBinary,
      scratchBase: options.scratchBase,
      keepScratch: options.keepScratch,
    });
  } catch (error) {
    tuiSummary = {
      ok: false,
      implemented: false,
      sourceCommit: PINNED_SOURCE_COMMIT,
      scenarios: [],
      error: error instanceof Error ? error.message : String(error),
      note: "TUI tier threw before producing a result",
    };
  }

  const installedSummary = coreSummary.installedSurface;
  // Never persist arbitrary exception text (paths, credentials or PTY output).
  const startupError = !tuiSummary.ok && tuiSummary.scenarios.length === 0
    ? (tuiSummary.startupCause
      ?? tuiSummary.error?.match(/\b(?:ENOENT|EACCES|EADDRINUSE|ETIMEDOUT|EMFILE|ENOSPC)\b/)?.[0]
      ?? "TUI startup failed without a recognized cause")
    : undefined;
  const installedCheck = new Map(
    (installedSummary?.checks ?? []).map((check) => [check.id, check.ok] as const),
  );
  const installedOutcomes: Record<string, boolean> = {};
  const installedRowChecks: Readonly<Record<string, readonly string[]>> = {
    "package.root-assembly": ["root-aggregate", "standalone-subpaths"],
    "contracts.tools": ["tool-catalog-census"],
    "presets.model-variants": ["presets-model-variants"],
    "managed.agents-skills": ["managed-agents-skills"],
    "cli.install-sync-init": ["cli.install-sync-init"],
    "cli.status-doctor-upgrade": ["cli.status-doctor-upgrade"],
    "cli.config-plugin-completions": ["cli.config-plugin-completions"],
  };
  for (const [rowId, checkIds] of Object.entries(installedRowChecks)) {
    if (checkIds.every((id) => installedCheck.has(id))) {
      installedOutcomes[rowId] = checkIds.every((id) => installedCheck.get(id) === true);
    }
  }
  const aggregateOutcomes: Record<string, boolean> = {};
  const aggregateDetails: Record<string, string> = {};
  // Rows whose command is the aggregate tier are keyed by their row id; map the
  // multi-check native-delivery observations onto their parity rows explicitly
  // so a blocked sub-check shows its precise blocker instead of "no tier covers".
  const aggregateRowChecks: Readonly<Record<string, readonly string[]>> = {
    "native-delivery": [
      "native.review.background-delivery",
      "native.review.schema-absence",
      "native.review.state-untouched",
    ],
    "native-delivery.cancellation": ["native.review.cancellation"],
  };
  for (const check of coreSummary.aggregateChecks ?? []) {
    aggregateOutcomes[check.id] = check.ok;
    aggregateDetails[check.id] = check.detail;
  }
  for (const [rowId, checkIds] of Object.entries(aggregateRowChecks)) {
    const observed = checkIds.map((id) => coreSummary.aggregateChecks?.find((check) => check.id === id));
    if (observed.some((check) => check !== undefined)) {
      aggregateOutcomes[rowId] = observed.every((check) => check?.ok === true);
      const firstFailed = observed.find((check) => check !== undefined && check.ok === false);
      if (firstFailed !== undefined) aggregateDetails[rowId] = firstFailed.detail;
    }
  }
  const coreOutcomes: Record<string, boolean> = {};
  for (const entry of coreSummary.cases) {
    for (const rowId of entry.parity) coreOutcomes[rowId] = entry.status !== "fail";
  }

  const results = evaluateParityRows(rows, {
    coreOk: coreSummary.ok,
    coreOutcomes,
    tuiOk: tuiSummary?.ok,
    installedOk: installedSummary?.ok,
    installedOutcomes,
    aggregateOutcomes,
    aggregateDetails,
  });
  const failures = mandatoryRowFailures(results);

  const packageManifest = JSON.parse(
    readFileSync(join(options.workspaceRoot, "package.json"), "utf8"),
  ) as { name: string; version: string };
  const coreFailed = coreSummary.cases.filter((entry) => entry.status === "fail").length;

  const document = buildParityEvidence({
    rows: results,
    hostBinary: options.hostBinary,
    hostBinarySha256,
    hostSourceCommit: PINNED_SOURCE_COMMIT,
    hostVersion: PINNED_HOST_VERSION,
    tarballSha256: coreSummary.tarballSha256,
    packageName: packageManifest.name,
    packageVersion: packageManifest.version,
    dependencyHashes: coreSummary.installed?.resolvedDependencies ?? {},
    installedPaths: coreSummary.installed?.loadedPaths,
    installedSurface: installedSummary?.checks,
    aggregateChecks: coreSummary.aggregateChecks,
    coreSummary: { cases: coreSummary.cases.length, failed: coreFailed },
    tuiSummary: tuiSummary
      ? {
          scenarios: tuiSummary.scenarios.length,
          failed: tuiSummary.scenarios.filter((scenario) => scenario.status === "fail").length,
          ...(startupError ? { startupError: startupError.slice(0, 180) } : {}),
        }
      : undefined,
    limits: [
      "Remote/paid provider effectiveness is explicitly unverified; only loopback providers are used.",
      "Same-model switchModel emits no native event and is not a parity criterion.",
      "A prompt-preparation failure after the prompt hook has no rejection notice; the harness records zero dispatch instead.",
      "Cross-session equal-time first-accept ordering remains a recorded engine-test limit, not forced on the host.",
      "Rows without an installed-artifact tier remain unverified until a scenario covers them; --full never promotes them.",
      "The anthropic-compatible cohort is declared but not exercised by the installed-surface tier.",
      "Native delivery requires a parent-visible finding. Cancellation requires a cancelled notification for the exact active child. HTTP success alone does not count.",
    ],
    generatedAt: new Date().toISOString(),
  });

  await writer(options.evidencePath, document);
  return { ok: failures.length === 0 && coreSummary.error === undefined, rows: results, failures, evidencePath: options.evidencePath, error: coreSummary.error };
}

/** Resolve the pinned host binary or throw the shared configuration error. */
export { requireHostBinary };
