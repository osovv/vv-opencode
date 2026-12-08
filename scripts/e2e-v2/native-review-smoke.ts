#!/usr/bin/env bun
// FILE: scripts/e2e-v2/native-review-smoke.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Independently invokable narrow smoke for native background-review delivery on one exact host version (the observed 2.4.1 case plus the verified 2.2.5 gate).
//   SCOPE: Exact-version binary resolution and refusal on mismatch, packed-package install into an owned scratch, one managed background reviewer with no work-item header, plain-finding delivery to the parent session, reviewed-file immutability, retired-tool invisibility, and the absence of any new workflow state in a fresh data home. It never rewrites src/hosts.json, never substitutes a different binary, and never seeds or touches saved workflow history.
//   DEPENDS: [node:fs, node:path, scripts/e2e-v2/core.ts, scripts/e2e-v2/host.ts]
//   LINKS: [M-E2E-V2-HARNESS, V-M-E2E-V2-HARNESS]
//   ROLE: SCRIPT
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   VERSION_RE - First x.y.z token in a host version string.
//   SmokeCheck - One smoke observation with a stable id and detail.
//   SmokeSummary - Machine-readable smoke outcome: identities, versions, and checks.
//   resolveSmokeBinary - Resolve the smoke binary from --host, VVOC_REVIEW_SMOKE_HOST, or the seam path for the requested version.
//   reportedHostVersion - Run `--version` once and extract the reported semver.
//   runNativeReviewSmoke - Execute the narrow delivery smoke on the exact binary and return its summary.
//   parseArgs - Parse --host-version, --host, --scratch-base, --keep-scratch, --no-build, --timeout-ms.
//   printSummary - Render the human-readable smoke result.
//   main - Real entry that wires arguments, evidence, and the exit code.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-REMOVE-WORKFLOW-PLUGIN T-004 - Added the standalone native-review smoke that proves plain background-review delivery, reviewed-file immutability, retired-tool absence, and no new workflow state on an exact requested host version.]
// END_CHANGE_SUMMARY

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  NATIVE_FINDING_MARKER,
  RETIRED_WORKFLOW_TOOLS,
  bootAggregateHost,
  collectTypedParts,
  controlPrompt,
  pollFor,
  readWorkflowSentinelFiles,
} from "./core.js";
import { readProviderTrace } from "./provider.js";
import {
  InstalledArtifact,
  OwnedProcesses,
  OwnedScratch,
  createOwnedScratch,
  installPackedPackageWithDependencies,
  installedArtifactPathIssues,
  packWorkspace,
  removeOwnedScratch,
  runCommand,
  sha256File,
} from "./host.js";

/** First x.y.z token in a host version string. */
const VERSION_RE = /(\d+\.\d+\.\d+)/;

/** One smoke observation with a stable id and detail. */
export interface SmokeCheck {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** Machine-readable smoke outcome: identities, versions, and checks. */
export interface SmokeSummary {
  readonly ok: boolean;
  readonly requestedHostVersion: string;
  readonly reportedHostVersion: string;
  readonly hostBinary: string;
  readonly hostSha256: string;
  readonly packageName: string;
  readonly packageVersion: string;
  readonly workspaceRevision: string;
  readonly evidencePath: string | undefined;
  readonly checks: readonly SmokeCheck[];
}

/** Resolve the smoke binary: explicit --host, VVOC_REVIEW_SMOKE_HOST, then the seam path. */
export function resolveSmokeBinary(
  requestedVersion: string,
  explicit?: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return (
    explicit ??
    env.VVOC_REVIEW_SMOKE_HOST ??
    `/tmp/opencode/vvoc-seam-host-${requestedVersion}/opencode`
  );
}

/** Run `--version` once and extract the reported semver; throws with the raw output on failure. */
export async function reportedHostVersion(binary: string): Promise<string> {
  const result = await runCommand(binary, ["--version"], { timeoutMs: 30_000 });
  if (result.status !== 0) {
    throw new Error(
      `host ${binary} exited ${result.status} on --version: ${result.stderr || result.stdout}`,
    );
  }
  const combined = `${result.stdout}\n${result.stderr}`;
  const match = VERSION_RE.exec(combined);
  if (match === null) {
    throw new Error(`host ${binary} printed no x.y.z version: ${combined.slice(0, 200)}`);
  }
  return match[1];
}

/**
 * Execute the narrow native-review smoke: one managed background reviewer with
 * a plain assignment (no work-item header), the plain finding delivered to the
 * parent session, unchanged reviewed bytes, no retired tool visible in any
 * provider request, and no workflow state in the fresh data home.
 */
export async function runNativeReviewSmoke(input: {
  readonly workspaceRoot: string;
  readonly hostBinary: string;
  readonly requestedHostVersion: string;
  readonly scratchBase: string;
  readonly build?: boolean;
  readonly timeoutMs?: number;
  readonly keepScratch?: boolean;
  readonly evidencePath?: string | undefined;
}): Promise<SmokeSummary> {
  const timeoutMs = input.timeoutMs ?? 60_000;
  const checks: SmokeCheck[] = [];
  const owned = new OwnedProcesses();
  let scratch: OwnedScratch | undefined;
  let evidencePath: string | undefined;

  const reported = await reportedHostVersion(input.hostBinary);
  const requested = input.requestedHostVersion;
  if (reported !== requested) {
    throw new Error(
      `refusing host ${input.hostBinary}: reported version ${reported} does not match the requested ${requested}; point --host or VVOC_REVIEW_SMOKE_HOST at the exact binary`,
    );
  }
  const hostSha256 = await sha256File(input.hostBinary);
  const revision = await runCommand("git", ["rev-parse", "--short", "HEAD"], {
    cwd: input.workspaceRoot,
  });

  try {
    scratch = await createOwnedScratch(input.scratchBase);
    const scratchDir = scratch.dir;

    if (input.build !== false) {
      const build = await runCommand("bun", ["run", "build"], { cwd: input.workspaceRoot });
      if (build.status !== 0) {
        throw new Error(`bun run build failed with ${build.status}: ${build.stderr}`);
      }
    }

    const packedTarball = await packWorkspace({
      workspaceRoot: input.workspaceRoot,
      filename: join(scratchDir, "pack", "vv-opencode-smoke.tgz"),
    });
    const projectDir = join(scratchDir, "smoke-project");
    const installed: InstalledArtifact = await installPackedPackageWithDependencies({
      workspaceRoot: input.workspaceRoot,
      tarballPath: packedTarball.tarballPath,
      projectDir,
    });
    const installIssues = installedArtifactPathIssues(installed, input.workspaceRoot);
    if (installIssues.length > 0) throw new Error(installIssues.join("; "));
    const manifest = JSON.parse(
      await readFile(join(installed.packageDir, "package.json"), "utf8"),
    ) as { name?: string; version?: string };
    const packageName = manifest.name ?? "unknown";
    const packageVersion = manifest.version ?? "unknown";

    const reviewedPath = join(projectDir, "src", "reviewed.ts");
    await mkdir(join(projectDir, "src"), { recursive: true });
    const reviewedBefore = "export const REVIEWED_MARKER = 'unchanged';\n";
    await writeFile(reviewedPath, reviewedBefore, "utf8");

    const childFindingReport = `PASS\n\n${NATIVE_FINDING_MARKER}: the reviewed file was only read; this plain finding is delivered without any protocol header.`;
    const host = await bootAggregateHost({
      workspaceRoot: input.workspaceRoot,
      hostBinary: input.hostBinary,
      scratchDir,
      packageDir: installed.packageDir,
      owned,
      label: "native-review-smoke",
      childReportText: childFindingReport,
      childHoldMs: 0,
      toolPlanActivationText: "native review smoke",
      toolPlan: [
        {
          tool: "subagent",
          args: {
            agent: "vv-code-reviewer",
            description: "Background review",
            prompt: "<review-request>Review src/reviewed.ts and report findings as a plain report.</review-request>",
            background: true,
          },
        },
      ],
    });
    try {
      const rootSession = await controlPrompt(
        host.api,
        host.projectDir,
        "native review smoke",
        timeoutMs,
      );
      if (rootSession === undefined) throw new Error("smoke session did not open");

      const messageList = async (): Promise<Record<string, unknown>[] | undefined> => {
        const res = await host
          .api(`/api/session/${rootSession}/message`)
          .catch(() => undefined);
        if (res === undefined || res.status >= 400) return undefined;
        const body = res.body as { data?: unknown } | undefined;
        return Array.isArray(body?.data) ? (body?.data as Record<string, unknown>[]) : undefined;
      };

      // 1. The plain finding reaches the parent session: a background
      // subagent's completed report arrives as a synthetic message part
      // (metadata.source=subagent, state=completed), or as the completed
      // subagent tool part output.
      const delivered = await pollFor(
        async () => {
          const messages = await messageList();
          if (messages === undefined) return undefined;
          for (const part of collectTypedParts(messages)) {
            if (!JSON.stringify(part).includes(NATIVE_FINDING_MARKER)) continue;
            const metadata = (part as { metadata?: { state?: unknown } }).metadata;
            if (part.type === "synthetic" && metadata?.state === "completed") return part;
            if (part.type === "tool") {
              const state = (part as { state?: { status?: unknown } }).state;
              if (state?.status === "completed") return part;
            }
          }
          return undefined;
        },
        () => true,
        90_000,
      );
      checks.push({
        id: "native.review.delivery",
        ok: delivered !== undefined,
        detail:
          delivered !== undefined
            ? `plain finding delivered to parent session ${rootSession}`
            : "no completed synthetic/subagent part carried the finding marker",
      });

      // 2. No retired tool is visible in any provider request.
      const requests = await readProviderTrace(host.tracePath);
      const retiredSeen = RETIRED_WORKFLOW_TOOLS.filter((tool) =>
        requests.some((record) => JSON.stringify(record.body ?? {}).includes(tool)),
      );
      checks.push({
        id: "native.review.no-retired-tools",
        ok: retiredSeen.length === 0 && requests.length > 0,
        detail: `providerRequests=${requests.length} retiredVisible=${retiredSeen.length === 0 ? "none" : retiredSeen.join(", ")}`,
      });
    } finally {
      host.stop();
    }

    // 3. The read-only review changed nothing.
    const reviewedAfter = await readFile(reviewedPath, "utf8");
    checks.push({
      id: "native.review.readonly",
      ok: reviewedAfter === reviewedBefore,
      detail: `reviewedUnchanged=${reviewedAfter === reviewedBefore}`,
    });

    // 4. A fresh data home gained no workflow state at all: nothing repaired,
    // closed, persisted, or resumed by the retired layer.
    const dataDir = join(scratchDir, "native-review-smoke-data");
    const sentinelFiles = await readWorkflowSentinelFiles(dataDir);
    checks.push({
      id: "native.review.no-workflow-state",
      ok: sentinelFiles.length === 0,
      detail: `workflowStateFiles=${sentinelFiles.length}`,
    });

    evidencePath =
      input.evidencePath ?? join(input.scratchBase, "vvoc-e2e-evidence", "native-review-smoke.json");
    const summary: SmokeSummary = {
      ok: checks.every((check) => check.ok),
      requestedHostVersion: requested,
      reportedHostVersion: reported,
      hostBinary: input.hostBinary,
      hostSha256,
      packageName,
      packageVersion,
      workspaceRevision: revision.stdout.trim() || "unknown",
      evidencePath,
      checks,
    };
    try {
      await mkdir(dirname(evidencePath), { recursive: true });
      await writeFile(evidencePath, JSON.stringify(summary, null, 2), "utf8");
    } catch {
      evidencePath = undefined;
    }
    return summary;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    for (const id of [
      "native.review.delivery",
      "native.review.no-retired-tools",
      "native.review.readonly",
      "native.review.no-workflow-state",
    ]) {
      if (!checks.some((check) => check.id === id)) {
        checks.push({ id, ok: false, detail });
      }
    }
    return {
      ok: false,
      requestedHostVersion: requested,
      reportedHostVersion: reported,
      hostBinary: input.hostBinary,
      hostSha256,
      packageName: "unknown",
      packageVersion: "unknown",
      workspaceRevision: revision.stdout.trim() || "unknown",
      evidencePath: undefined,
      checks,
    };
  } finally {
    if (scratch !== undefined && input.keepScratch !== true) {
      await removeOwnedScratch(scratch).catch(() => undefined);
    }
    await owned.stopAll().catch(() => undefined);
  }
}

/** Parse --host-version, --host, --scratch-base, --keep-scratch, --no-build, --timeout-ms. */
export function parseArgs(argv: readonly string[]): {
  hostVersion?: string;
  host?: string;
  scratchBase: string;
  keepScratch: boolean;
  build: boolean;
  timeoutMs: number;
} {
  const value = (flag: string): string | undefined => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  return {
    hostVersion: value("--host-version"),
    host: value("--host"),
    scratchBase: value("--scratch-base") ?? "/tmp/opencode",
    keepScratch: argv.includes("--keep-scratch"),
    build: !argv.includes("--no-build"),
    timeoutMs: Number(value("--timeout-ms") ?? "60000"),
  };
}

/** Render the human-readable smoke result. */
export function printSummary(summary: SmokeSummary, stdout: (line: string) => void): void {
  stdout(`native-review-smoke requested=${summary.requestedHostVersion} reported=${summary.reportedHostVersion}`);
  stdout(`host=${summary.hostBinary} sha256=${summary.hostSha256}`);
  stdout(`package=${summary.packageName}@${summary.packageVersion} workspace=${summary.workspaceRevision}`);
  for (const check of summary.checks) {
    stdout(`${check.ok ? "PASS" : "FAIL"} ${check.id}: ${check.detail}`);
  }
  if (summary.evidencePath !== undefined) stdout(`evidence=${summary.evidencePath}`);
  stdout(summary.ok ? "✓ native-review-smoke passed." : "✗ native-review-smoke failed.");
}

/** Real entry that wires arguments, evidence, and the exit code. */
export async function main(
  argv: readonly string[],
  deps: {
    readonly workspaceRoot: string;
    readonly stdout: (line: string) => void;
  },
): Promise<number> {
  const args = parseArgs(argv);
  if (args.hostVersion === undefined) {
    deps.stdout("usage: bun scripts/e2e-v2/native-review-smoke.ts --host-version <x.y.z> [--host <path>] [--scratch-base <dir>] [--keep-scratch] [--no-build] [--timeout-ms <ms>]");
    return 2;
  }
  const binary = resolveSmokeBinary(args.hostVersion, args.host);
  let summary: SmokeSummary;
  try {
    summary = await runNativeReviewSmoke({
      workspaceRoot: deps.workspaceRoot,
      hostBinary: binary,
      requestedHostVersion: args.hostVersion,
      scratchBase: args.scratchBase,
      build: args.build,
      timeoutMs: args.timeoutMs,
      keepScratch: args.keepScratch,
    });
  } catch (error) {
    deps.stdout(
      `✗ native-review-smoke refused: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 2;
  }
  printSummary(summary, deps.stdout);
  return summary.ok ? 0 : 1;
}

if (import.meta.main) {
  const currentFile = new URL(import.meta.url).pathname;
  const workspaceRoot = currentFile.replace(/\/scripts\/e2e-v2\/native-review-smoke\.ts$/, "");
  process.exit(await main(process.argv.slice(2), { workspaceRoot, stdout: (line) => console.log(line) }));
}
