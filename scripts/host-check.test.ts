// FILE: scripts/host-check.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Test host drift classification, reporting and preparation of a versioned scratch directory.
//   SCOPE: Stable versions including retired 2.x hosts, support levels, next steps, and a first download versus cached reuse with an offline stand-in for the installer.
//   DEPENDS: bun:test, host-check
//   LINKS: [M-HOST-COMPAT, V-M-HOST-COMPAT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   registry - Minimal registry document fixture.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-HOST-FLOOR T-001 - Check drift classification on each side of the new minimum.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  classifyHosts,
  formatDriftReport,
  newestStable,
  stableVersions,
} from "./host-check.ts";

const registry = {
  versions: {
    "0.0.0-dev-1": {},
    "1.18.33": {},
    "2.0.18": {},
    "2.2.5": {},
    "2.2.6-rc.1": {},
    "3.0.0": {},
  },
  "dist-tags": { latest: "2.2.5", dev: "0.0.0-dev-1" },
};

test("download prepares the exact scratch directory and reuses an existing binary", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-download-"));
  try {
    const bin = join(root, "bin");
    const scratch = join(root, "scratch dir");
    const marker = join(root, "invocations");
    await mkdir(bin);
    await writeFile(join(bin, "bun"), `#!/bin/sh
set -eu
[ "$1" = add ] && [ "$2" = '@opencode/cli@2.2.6' ] || exit 2
[ -f package.json ] || exit 3
pwd >> "$MARKER"
mkdir -p node_modules/@opencode/cli/bin
printf fixture > node_modules/@opencode/cli/bin/opencode.exe
`, { mode: 0o755 });
    for (let i = 0; i < 2; i++) {
      const run = Bun.spawnSync([process.execPath, join(import.meta.dir, "host-check.ts"), "--download", "2.2.6"], {
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MARKER: marker, VVOC_E2E_SCRATCH: scratch },
      });
      expect(run.exitCode, run.stderr.toString()).toBe(0);
      const expectedBinary = join(scratch, "host-2.2.6/node_modules/@opencode/cli/bin/opencode.exe");
      const digest = createHash("sha256").update("fixture").digest("hex");
      expect(run.stdout.toString()).toContain(
        `run: VVOC_HOST_VERSION=2.2.6 VVOC_E2E_V2_HOST="${expectedBinary}" VVOC_E2E_V2_HOST_SHA256=${digest} bun run contracts:host`,
      );
    }
    expect((await readFile(marker, "utf8")).trim()).toBe(join(scratch, "host-2.2.6"));
    // The published package can leave this stub instead of a native binary
    // when Bun blocks its postinstall. Reusing the directory must not bless it.
    await writeFile(join(scratch, "host-2.2.6/node_modules/@opencode/cli/bin/opencode.exe"),
      `echo "Error: @opencode/cli's postinstall script was not run." >&2\nexit 1\n`);
    const blocked = Bun.spawnSync([process.execPath, join(import.meta.dir, "host-check.ts"), "--download", "2.2.6"], {
      env: { ...process.env, VVOC_E2E_SCRATCH: scratch },
    });
    expect(blocked.exitCode).not.toBe(0);
    expect(blocked.stderr.toString()).toContain("postinstall");
    expect(blocked.stdout.toString()).not.toContain("run:");
    const invalid = Bun.spawnSync([process.execPath, join(import.meta.dir, "host-check.ts"), "--download", "2.2.6"], {
      cwd: root,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, MARKER: marker, VVOC_E2E_SCRATCH: "" },
    });
    expect(invalid.exitCode).not.toBe(0);
    expect(invalid.stderr.toString()).toContain("absolute scratch directory");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

describe("stable version filtering", () => {
  test("keeps stable semver releases newest first", () => {
    expect(stableVersions(registry)).toEqual(["3.0.0", "2.2.5", "2.0.18", "1.18.33"]);
  });

  test("prefers the latest dist-tag when it is stable", () => {
    expect(newestStable(registry)).toBe("2.2.5");
    expect(newestStable({ versions: { "2.2.5": {} }, "dist-tags": { latest: "next" } })).toBe(
      "2.2.5",
    );
    expect(newestStable({ versions: {} })).toBeUndefined();
  });
});

describe("drift classification", () => {
  test("classifies verified, tolerated, and unsupported versions", () => {
    expect(classifyHosts(["2.2.5", "2.5.1", "2.5.2", "3.0.0", "1.18.33"])).toEqual([
      { version: "2.2.5", support: "unsupported" },
      { version: "2.5.1", support: "verified" },
      { version: "2.5.2", support: "tolerated" },
      { version: "3.0.0", support: "unsupported" },
      { version: "1.18.33", support: "unsupported" },
    ]);
  });

  test("reports the next step for each classification", () => {
    const verified = formatDriftReport(classifyHosts(["2.5.1"]), "2.5.1");
    expect(verified).toContain("newestStable=2.5.1 (verified)");
    expect(verified).toContain("nothing to do");

    const tolerated = formatDriftReport(classifyHosts(["2.5.2"]), "2.5.1");
    expect(tolerated).toContain("no release required");
    expect(tolerated).toContain("bump train");

    const unsupported = formatDriftReport(classifyHosts(["3.0.0"]), "2.5.1");
    expect(unsupported).toContain("migration change");
  });
});
