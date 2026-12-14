#!/usr/bin/env bun

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultEvidencePath, runCore, requireHostBinary, type CoreRunSummary } from "./e2e-v2/core.js";
import { runFull, type FullRunSummary } from "./e2e-v2/full.js";
import { runTuiAcceptance, type TuiAcceptanceResult } from "./e2e-v2/tui.js";

/** Selected harness mode. */
export type HarnessMode = "list" | "core" | "full" | "tui";

/** Injectable runner dependencies used by tests and the real entry. */
export interface CliDeps {
  readonly workspaceRoot: string;
  readonly stdout: (line: string) => void;
  readonly runCore: (options: {
    readonly workspaceRoot: string;
    readonly hostBinary: string;
    readonly scratchBase: string;
    readonly evidencePath: string;
    readonly keepScratch?: boolean;
  }) => Promise<CoreRunSummary>;
  readonly runTui?: ((options: {
    readonly workspaceRoot: string;
    readonly hostBinary?: string | undefined;
    readonly scratchBase: string;
    readonly keepScratch?: boolean;
  }) => Promise<TuiAcceptanceResult>) | undefined;
  readonly runFull?: ((options: {
    readonly workspaceRoot: string;
    readonly hostBinary: string;
    readonly scratchBase: string;
    readonly evidencePath: string;
    readonly keepScratch?: boolean;
  }) => Promise<FullRunSummary>) | undefined;
  readonly hostBinary?: string | undefined;
  readonly requireHost?: (() => string) | undefined;
  readonly scratchBase?: string | undefined;
  readonly evidencePath?: string | undefined;
}

/** Parse harness arguments into a mode and output flag. */
export function parseArgs(argv: readonly string[]): {
  readonly mode: HarnessMode;
  readonly json: boolean;
  readonly keep: boolean;
} {
  let mode: HarnessMode = "full";
  let json = false;
  let keep = false;
  for (const arg of argv) {
    if (arg === "--core") mode = "core";
    else if (arg === "--tui") mode = "tui";
    else if (arg === "--list") mode = "list";
    else if (arg === "--full") mode = "full";
    else if (arg === "--json") json = true;
    else if (arg === "--keep") keep = true;
  }
  return { mode, json, keep };
}

interface ParityRow {
  readonly id: string;
  readonly surface: string;
  readonly phase: string;
  readonly status: string;
}

function readParity(workspaceRoot: string): ParityRow[] {
  const path = join(workspaceRoot, "scripts", "e2e-v2", "parity.json");
  const parsed = JSON.parse(readFileSync(path, "utf8")) as { rows?: ParityRow[] };
  return parsed.rows ?? [];
}

/** Execute one harness invocation and return its process-style status. */
export async function runCli(argv: readonly string[], deps: CliDeps): Promise<number> {
  const { mode, json, keep } = parseArgs(argv);
  if (mode === "list") {
    const rows = readParity(deps.workspaceRoot);
    if (json) {
      deps.stdout(JSON.stringify({ rows }, null, 2));
    } else {
      for (const row of rows) {
        deps.stdout(`${row.phase}\t${row.status}\t${row.id}\t${row.surface}`);
      }
      const counts = rows.reduce<Record<string, number>>((acc, row) => {
        acc[row.status] = (acc[row.status] ?? 0) + 1;
        return acc;
      }, {});
      deps.stdout(`parity rows: ${rows.length} ${JSON.stringify(counts)}`);
    }
    return 0;
  }
  if (mode === "tui") {
    const scratchBase = deps.scratchBase ?? process.env.VVOC_E2E_SCRATCH ?? "/tmp/opencode";
    const result = await (deps.runTui ?? runTuiAcceptance)({
      workspaceRoot: deps.workspaceRoot,
      hostBinary: deps.hostBinary,
      scratchBase,
      keepScratch: keep,
    });
    deps.stdout(JSON.stringify(result, null, 2));
    if (!result.ok) {
      deps.stdout(result.error ?? result.note);
      return 2;
    }
    deps.stdout(result.note);
    return 0;
  }
  if (mode === "full") {
    let hostBinary = deps.hostBinary;
    if (hostBinary === undefined) {
      try {
        hostBinary = (deps.requireHost ?? requireHostBinary)();
      } catch (error) {
        deps.stdout(error instanceof Error ? error.message : String(error));
        return 2;
      }
    }
    const scratchBase = deps.scratchBase ?? process.env.VVOC_E2E_SCRATCH ?? "/tmp/opencode";
    const evidencePath =
      deps.evidencePath ??
      defaultEvidencePath(scratchBase, "parity-evidence.json");
    const runner =
      deps.runFull ??
      ((options: Parameters<NonNullable<CliDeps["runFull"]>>[0]) => runFull(options));
    const summary = await runner({
      workspaceRoot: deps.workspaceRoot,
      hostBinary,
      scratchBase,
      evidencePath,
      keepScratch: keep,
    });
    if (json) {
      deps.stdout(JSON.stringify(summary, null, 2));
    } else {
      for (const row of summary.rows) {
        deps.stdout(`[${row.outcome.toUpperCase()}] ${row.id} — ${row.surface}`);
      }
      for (const failure of summary.failures) deps.stdout(`not verified: ${failure}`);
      if (summary.error !== undefined) deps.stdout(`harness error: ${summary.error}`);
      const verified = summary.rows.filter((row) => row.outcome === "pass").length;
      deps.stdout(`parity totals: ${verified} verified, ${summary.failures.length} not verified`);
      if (summary.evidencePath !== undefined) deps.stdout(`evidence: ${summary.evidencePath}`);
    }
    return summary.ok ? 0 : 1;
  }

  // core mode
  let hostBinary = deps.hostBinary;
  if (hostBinary === undefined) {
    try {
      hostBinary = (deps.requireHost ?? requireHostBinary)();
    } catch (error) {
      deps.stdout(error instanceof Error ? error.message : String(error));
      return 2;
    }
  }
  const scratchBase = deps.scratchBase ?? process.env.VVOC_E2E_SCRATCH ?? "/tmp/opencode";
  const evidencePath =
    deps.evidencePath ??
    defaultEvidencePath(scratchBase, "core-evidence.json");
  const summary = await deps.runCore({
    workspaceRoot: deps.workspaceRoot,
    hostBinary,
    scratchBase,
    evidencePath,
    keepScratch: keep,
  });
  if (json) {
    deps.stdout(JSON.stringify(summary, null, 2));
  } else {
    for (const entry of summary.cases) {
      deps.stdout(`[${entry.status.toUpperCase()}] ${entry.id} — ${entry.title}`);
      for (const failure of entry.failures) deps.stdout(`    failure: ${failure}`);
    }
    if (summary.error !== undefined) deps.stdout(`harness error: ${summary.error}`);
    const failed = summary.cases.filter((entry) => entry.status === "fail").length;
    deps.stdout(`core summary: ${summary.cases.length - failed} pass, ${failed} fail`);
    if (summary.evidencePath !== undefined) deps.stdout(`evidence: ${summary.evidencePath}`);
    deps.stdout(`packed tarball sha256: ${summary.tarballSha256 ?? "unavailable"}`);
  }
  if (summary.error !== undefined) return 2;
  return summary.ok ? 0 : 1;
}

/** Real entry that wires process arguments and exits. */
async function main(): Promise<void> {
  const workspaceRoot = fileURLToPath(new URL("..", import.meta.url));
  const status = await runCli(process.argv.slice(2), {
    workspaceRoot,
    stdout: (line) => console.log(line),
    runCore,
  });
  process.exit(status);
}

if (import.meta.main) {
  void main();
}
