#!/usr/bin/env bun
// FILE: scripts/host-check.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Report upstream OpenCode drift against the shipped compatibility window and verified-host list, and prepare a downloaded host binary for the live contract gates.
//   SCOPE: Registry lookup, supported-window classification, optional promotion guidance, and exact-version downloads into a prepared scratch directory with the environment command for contracts:host. A known uninstalled CLI stub is not a host. No repository mutation, script-trust change or gate execution.
//   DEPENDS: [node:fs, node:path, node:child_process, src/lib/host-compat.ts, src/hosts.json]
//   LINKS: [M-HOST-COMPAT, V-M-HOST-COMPAT]
//   ROLE: SCRIPT
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   REGISTRY_URL - Public npm registry endpoint for @opencode/cli.
//   HOST_SCRATCH_PARENT - Shared scratch parent for downloaded host binaries.
//   VersionClassification - Window/verified classification of one upstream version.
//   RegistryDocument - Minimal npm registry document shape used by the helpers.
//   nextStepFor - Actionable next step for the newest classified release.
//   fetchRegistry - Read the public registry document for @opencode/cli.
//   stableVersions - Filter a registry version map down to stable semver releases.
//   newestStable - Highest stable version from a registry version map.
//   classifyHosts - Classify upstream versions against the shipped window and evidence.
//   formatDriftReport - Render the bounded drift report and next step.
//   downloadHost - Install one @opencode/cli version into the scratch root and return its binary path.
//   main - CLI entry point.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [DIRECT-FIX - Prepare the version directory before the installer starts and distinguish optional promotion from host acceptance.]
// END_CHANGE_SUMMARY

import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import {
  MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE,
  MIN_SUPPORTED_OPENCODE_VERSION,
  openCodeHostSupport,
  parseOpenCodeVersion,
  SUPPORTED_OPENCODE_VERSION_RANGE,
  VERIFIED_HOST_VERSIONS,
} from "../src/lib/host-compat.ts";

/** Public npm registry endpoint for @opencode/cli. */
export const REGISTRY_URL = "https://registry.npmjs.org/@opencode/cli";

/** Shared scratch parent for downloaded host binaries. */
export const HOST_SCRATCH_PARENT = process.env.VVOC_E2E_SCRATCH ?? "/tmp/opencode";

/** Window/verified classification of one upstream version. */
export type VersionClassification = {
  readonly version: string;
  readonly support: "verified" | "tolerated" | "unsupported";
};

type RegistryDocument = {
  readonly versions?: Record<string, unknown>;
  readonly "dist-tags"?: Record<string, string>;
};

/** Filter a registry version map down to stable semver releases, newest first. */
export function stableVersions(document: RegistryDocument): string[] {
  return Object.keys(document.versions ?? {})
    .filter((version) => parseOpenCodeVersion(version) !== undefined)
    .sort((left, right) => {
      const a = parseOpenCodeVersion(left)!;
      const b = parseOpenCodeVersion(right)!;
      return b[0] - a[0] || b[1] - a[1] || b[2] - a[2];
    });
}

/** Highest stable version from a registry version map. */
export function newestStable(document: RegistryDocument): string | undefined {
  const versions = stableVersions(document);
  const latestTag = document["dist-tags"]?.latest;
  if (latestTag !== undefined && parseOpenCodeVersion(latestTag) !== undefined) {
    return latestTag;
  }
  return versions[0];
}

/** Classify upstream versions against the shipped window and evidence. */
export function classifyHosts(versions: readonly string[]): VersionClassification[] {
  return versions.map((version) => ({
    version,
    support: openCodeHostSupport(version),
  }));
}

/** Render the bounded drift report and next step. */
export function formatDriftReport(
  classification: readonly VersionClassification[],
  pinnedVersion: string,
): string {
  const newest = classification[0];
  const lines = [
    "vvoc host drift report",
    `window=${SUPPORTED_OPENCODE_VERSION_RANGE} (floor ${MIN_SUPPORTED_OPENCODE_VERSION}, major bound ${MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE})`,
    `verified=${VERIFIED_HOST_VERSIONS.join(", ") || "none"}`,
    `pinnedBuildVersion=${pinnedVersion}`,
    `newestStable=${newest?.version ?? "unknown"} (${newest?.support ?? "unknown"})`,
    `nextStep=${nextStepFor(newest, pinnedVersion)}`,
  ];
  const recent = classification.slice(0, 5);
  if (recent.length > 0) {
    lines.push("recent:");
    for (const item of recent) lines.push(`  ${item.version} ${item.support}`);
  }
  return lines.join("\n");
}

function nextStepFor(
  newest: VersionClassification | undefined,
  pinnedVersion: string,
): string {
  if (newest === undefined) return "could not read upstream versions; rerun when the registry is reachable";
  if (newest.support === "unsupported") {
    return `outside the window: run the migration change before accepting ${newest.version}`;
  }
  if (newest.support === "verified") {
    return "nothing to do: the newest stable host is verified";
  }
  if (newest.version === pinnedVersion) {
    return `run the live gates against ${pinnedVersion} to move it into the verified list`;
  }
  return `no release required to use ${newest.version}; for optional promotion follow the bump train in docs/host-updates.md`;
}

/** Install one @opencode/cli version into the scratch root and return its binary path. */
export async function downloadHost(version: string): Promise<string> {
  if (parseOpenCodeVersion(version) === undefined || version !== version.trim()) {
    throw new Error("--download requires an exact stable host version");
  }
  if (!isAbsolute(HOST_SCRATCH_PARENT)) {
    throw new Error("VVOC_E2E_SCRATCH must be an absolute scratch directory");
  }
  const directory = join(HOST_SCRATCH_PARENT, `host-${version}`);
  const binary = join(directory, "node_modules", "@opencode", "cli", "bin", "opencode.exe");
  if (existsSync(binary)) return binary;
  await mkdir(directory, { recursive: true });
  // Without a local manifest, `bun add` can select an ancestor project.
  try {
    await writeFile(join(directory, "package.json"), '{"private":true}\n', { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const install = Bun.spawn({
    cmd: ["bun", "add", `@opencode/cli@${version}`],
    cwd: directory,
    stdout: "inherit",
    stderr: "inherit",
    env: { ...process.env, BUN_INSTALL_CACHE_DIR: join(HOST_SCRATCH_PARENT, ".bun-cache") },
  });
  const code = await install.exited;
  if (code !== 0) throw new Error(`failed to install @opencode/cli@${version} (exit ${code})`);
  if (!existsSync(binary)) throw new Error(`installed @opencode/cli@${version} but found no binary`);
  return binary;
}

async function fetchRegistry(): Promise<RegistryDocument> {
  const response = await fetch(REGISTRY_URL, {
    headers: { accept: "application/json" },
  });
  if (!response.ok) throw new Error(`registry responded ${response.status}`);
  return (await response.json()) as RegistryDocument;
}

/** CLI entry point. */
export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const downloadArg = argv.indexOf("--download");
  const requested = downloadArg >= 0 ? argv[downloadArg + 1] : undefined;
  const packageJson = (await Bun.file(join(import.meta.dir, "..", "package.json")).json()) as {
    dependencies?: Record<string, string>;
  };
  const pinnedVersion = packageJson.dependencies?.["@opencode/plugin"] ?? "unknown";

  if (requested !== undefined) {
    const binary = await downloadHost(requested);
    const file = Bun.file(binary);
    if ((await file.slice(0, 256).text()).includes("@opencode/cli's postinstall script was not run")) {
      console.error(`Not a host binary: ${binary} is the package's postinstall placeholder. Review the package scripts in ${join(HOST_SCRATCH_PARENT, `host-${requested}`)} before deciding whether to trust them, or supply an independently verified host to the gate.`);
      return 1;
    }
    const sha = createHash("sha256").update(await file.bytes()).digest("hex");
    console.log(`downloaded @opencode/cli@${requested}`);
    console.log(`binary=${binary}`);
    console.log(`sha256=${sha}`);
    console.log(
      `run: VVOC_HOST_VERSION=${requested} VVOC_E2E_V2_HOST=${Bun.$.escape(binary)} VVOC_E2E_V2_HOST_SHA256=${sha} bun run contracts:host`,
    );
    return 0;
  }

  const classification = classifyHosts(stableVersions(await fetchRegistry()).slice(0, 8));
  console.log(formatDriftReport(classification, pinnedVersion));
  const newest = classification[0];
  return newest === undefined ? 1 : newest.support === "verified" ? 0 : 1;
}

if (import.meta.main) {
  process.exit(await main());
}
