import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import {
  describeHostUpgradeGuidance,
  fetchChangelog,
  resolveTimeoutMs,
  runSubprocessCommand,
  runUpgradeFlow,
  UPGRADE_SUBPROCESS_TIMEOUT_EXIT_CODE,
} from "./upgrade.js";

test("newer installations never fetch notes or install either channel", async () => {
  for (const allowPrerelease of [true, false]) {
    const logger = createLoggerCapture();
    const calls: string[] = [];
    const result = await runUpgradeFlow(
      {
        getCurrentVersion: async () => "3.0.0-rc.2",
        fetchLatestVersion: async () => "2.14.2",
        fetchRcDistTagVersion: async () => "3.0.0-rc.1",
        fetchChangelog: async () => {
          calls.push("notes");
          return null;
        },
        runSubprocess: async () => {
          calls.push("install");
          throw new Error("unexpected");
        },
        logger,
      },
      { allowPrerelease },
    );
    expect(result.status).toBe("installed-newer");
    expect(calls).toEqual([]);
    expect(logger.logLines.join(" ")).toContain("3.0.0-rc.2 is newer");
    expect(logger.logLines.join(" ")).toContain(
      allowPrerelease ? "rc (3.0.0-rc.1)" : "latest (2.14.2)",
    );
  }
});

test("stable release supersedes its RC and repeated changelog blocks appear once", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = Object.assign(
      async () =>
        new Response(
          "## [3.0.0]\nStable\n## 3.0.0\nDuplicate\n## Unreleased\nPending\n## 3.0.0-rc.2\nOld",
        ),
      { preconnect: original.preconnect },
    );
    expect(await fetchChangelog("3.0.0-rc.2", "3.0.0")).toBe("## [3.0.0]\nStable");
  } finally {
    globalThis.fetch = original;
  }
});

test("runUpgradeFlow - reports already-latest without install or sync", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.14.0",
    fetchChangelog: async () => "should not be used",
    getCurrentVersion: async () => "0.14.0",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return { exitCode: 0, stderr: "", stdout: "" };
    },
  });

  expect(result).toEqual({ exitCode: 0, status: "already-latest" });
  expect(commands).toEqual([]);
  expect(logger.logLines.join("\n")).toContain("Already at latest version: 0.14.0");
  expect(logger.warnLines).toEqual([]);
  expect(logger.errorLines).toEqual([]);
});

test("runUpgradeFlow - reports registry failure and exits non-zero", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => null,
    fetchChangelog: async () => null,
    getCurrentVersion: async () => "0.14.0",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return { exitCode: 0, stderr: "", stdout: "" };
    },
  });

  expect(result).toEqual({ exitCode: 1, status: "registry-failed" });
  expect(commands).toEqual([]);
  expect(logger.errorLines.join("\n")).toContain("NETWORK_ERROR: Could not reach npm registry");
});

test("runUpgradeFlow - installs latest package with Bun and runs default global sync", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => "Latest fixes and sync improvements.",
    getCurrentVersion: async () => "0.14.0",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      if (command[0] === "bun") {
        return { exitCode: 0, stderr: "", stdout: "installed" };
      }

      return {
        exitCode: 0,
        stderr: "",
        stdout: "Updated /home/al/.config/opencode/opencode.json",
      };
    },
  });

  expect(result).toEqual({ exitCode: 0, status: "upgraded" });
  expect(commands).toEqual([
    ["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"],
    ["vvoc", "sync"],
    ["vvoc", "completion"],
  ]);
  expect(logger.logLines.join("\n")).toContain("Latest fixes and sync improvements.");
  expect(logger.logLines.join("\n")).toContain("Global upgrade installed successfully.");
  expect(logger.logLines.join("\n")).toContain("Updated /home/al/.config/opencode/opencode.json");
  expect(logger.warnLines).toEqual([]);
  expect(logger.errorLines).toEqual([]);
});

test("runUpgradeFlow - stops after install failure and does not run sync", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => "Latest fixes and sync improvements.",
    getCurrentVersion: async () => "0.14.0",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return {
        exitCode: 1,
        stderr: "bun add failed",
        stdout: "",
      };
    },
  });

  expect(result).toEqual({ exitCode: 1, status: "install-failed" });
  expect(commands).toEqual([["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"]]);
  expect(logger.errorLines.join("\n")).toContain("bun add failed");
  expect(logger.errorLines.join("\n")).toContain("Upgrade install failed.");
});

test("runSubprocessCommand - captures stdout, stderr and the exit code of a command that finishes in time", async () => {
  const result = await runSubprocessCommand(
    ["sh", "-c", "printf out; printf err >&2; exit 3"],
    60_000,
  );

  expect(result).toEqual({ exitCode: 3, stderr: "err", stdout: "out" });
});

test("runSubprocessCommand - kills a command that exceeds the deadline and reports a timeout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "vvoc-upgrade-timeout-"));
  const marker = join(dir, "finished");

  try {
    // Left alone, the shell writes the marker after 5 s, far beyond the deadline, so the deadline
    // wins even if the test runner stalls for a while under a full parallel suite.
    const script = `sleep 5; touch "${marker}"`;
    const result = await runSubprocessCommand(["sh", "-c", script], 200);

    expect(result.exitCode).toBe(UPGRADE_SUBPROCESS_TIMEOUT_EXIT_CODE);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Timed out after");
    expect(result.stderr).toContain(script);
    // The shell is gone, so nothing is left to write the marker.
    expect(shellRunning(script)).toBe(false);
    expect(existsSync(marker)).toBe(false);
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
});

test("runSubprocessCommand - stops waiting at the deadline when the child has exited but its pipes stay open", async () => {
  // The shell exits at once; the backgrounded sleep inherits its pipes and keeps them open for 10 s,
  // far beyond the deadline, so the deadline wins even if the test runner stalls for a while.
  const result = await runSubprocessCommand(["sh", "-c", "sleep 10 & exit 0"], 300);

  expect(result.exitCode).toBe(UPGRADE_SUBPROCESS_TIMEOUT_EXIT_CODE);
  expect(result.stderr).toContain("Timed out after");
});

test("resolveTimeoutMs - keeps a positive finite wait and falls back to the default for anything else", () => {
  expect(resolveTimeoutMs(200)).toBe(200);
  expect(resolveTimeoutMs(90_000)).toBe(90_000);
  for (const invalid of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(resolveTimeoutMs(invalid)).toBe(60_000);
  }
});

test("runUpgradeFlow - reports an install timeout as a failed install without running sync", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => null,
    getCurrentVersion: async () => "0.14.0",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return {
        exitCode: UPGRADE_SUBPROCESS_TIMEOUT_EXIT_CODE,
        stderr: `Timed out after 1m and was killed: ${command.join(" ")}`,
        stdout: "",
      };
    },
  });

  expect(result).toEqual({
    exitCode: UPGRADE_SUBPROCESS_TIMEOUT_EXIT_CODE,
    status: "install-failed",
  });
  expect(commands).toEqual([["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"]]);
  expect(logger.errorLines.join("\n")).toContain("Timed out after 1m and was killed");
  expect(logger.errorLines.join("\n")).toContain("Upgrade install failed.");
});

test("runUpgradeFlow - keeps secret-like changelog text intact", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  const changelog = `Token fixture: ${[
    "__VVOC",
    "SECRET",
    "BEARER",
    "TOKEN",
    "1374aea45684__",
  ].join("_")}`;

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => changelog,
    getCurrentVersion: async () => "0.14.0",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return { exitCode: 0, stderr: "", stdout: "ok" };
    },
  });

  expect(result).toEqual({ exitCode: 0, status: "upgraded" });
  expect(commands).toEqual([
    ["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"],
    ["vvoc", "sync"],
    ["vvoc", "completion"],
  ]);
  expect(logger.logLines.join("\n")).toContain(changelog);
  expect(logger.logLines.join("\n")).toContain(changelog);
});

test("runUpgradeFlow - reports a partial upgrade if post-install sync fails on a backup", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  let callCount = 0;

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => null,
    getCurrentVersion: async () => "0.14.0",
    inspectHost: async () => ({ version: "2.5.1", versionSupported: true }),
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      callCount += 1;
      return callCount === 1
        ? { exitCode: 0, stderr: "", stdout: "installed" }
        : {
            exitCode: 1,
            stderr: "Could not create backup fixture/vvoc.json.vvoc-backup-123 (EACCES).",
            stdout: "",
          };
    },
  });

  expect(result).toEqual({ exitCode: 1, status: "sync-warning" });
  expect(commands).toEqual([
    ["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"],
    ["vvoc", "sync"],
  ]);
  expect(logger.warnLines.join("\n")).toContain(
    "Could not create backup fixture/vvoc.json.vvoc-backup-123 (EACCES).",
  );
  expect(logger.warnLines.join("\n")).toContain("Upgrade partial");
  expect(logger.warnLines.join("\n")).toContain("Fix vvoc.json manually, then run `vvoc sync`.");
});

test("runUpgradeFlow - surfaces the migration guide when sync rejects an old profile", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => null,
    getCurrentVersion: async () => "0.14.0",
    inspectHost: async () => ({ version: "2.5.1", versionSupported: true }),
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return command[0] === "bun"
        ? { exitCode: 0, stderr: "", stdout: "installed" }
        : {
            exitCode: 1,
            stderr:
              "vvoc.json: Expected vvoc.json version 4. Migrate the profile using https://github.com/osovv/vv-opencode/blob/main/docs/migrate-to-v3.md.\nNo files were changed.",
            stdout: "",
          };
    },
  });

  expect(result).toEqual({ exitCode: 1, status: "sync-warning" });
  expect(commands).toEqual([
    ["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"],
    ["vvoc", "sync"],
  ]);
  expect(logger.warnLines.join("\n")).toContain("docs/migrate-to-v3.md");
  expect(logger.warnLines.join("\n")).toContain("No files were changed.");
  expect(logger.warnLines.join("\n")).toContain("Fix vvoc.json manually, then run `vvoc sync`.");
});

test("runUpgradeFlow - warns partial upgrade when post-install sync launch throws", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  let callCount = 0;

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => null,
    getCurrentVersion: async () => "0.14.0",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      callCount += 1;
      if (callCount === 1) {
        return { exitCode: 0, stderr: "", stdout: "installed" };
      }
      throw new Error("sync launch failed");
    },
  });

  expect(result).toEqual({ exitCode: 1, status: "sync-warning" });
  expect(commands).toEqual([
    ["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"],
    ["vvoc", "sync"],
  ]);
  expect(logger.warnLines.join("\n")).toContain("sync launch failed");
  expect(logger.warnLines.join("\n")).toContain("Upgrade partial");
  expect(logger.warnLines.join("\n")).toContain("Fix vvoc.json manually, then run `vvoc sync`.");
});

test("runUpgradeFlow - displays multi-version changelog between current and latest", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  const changelog = `## [0.15.0] - 2026-06-13

### Features
* feat(test): mock feature

### Bug Fixes
* fix(test): mock fix

## [0.14.5] - 2026-06-12

### Documentation
* docs(test): mock docs
`;
  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => changelog,
    getCurrentVersion: async () => "0.14.4",
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return { exitCode: 0, stderr: "", stdout: "ok" };
    },
  });
  expect(result.status).toBe("upgraded");
  expect(logger.logLines.some((line) => line.includes("0.14.5"))).toBe(true);
  expect(logger.logLines.some((line) => line.includes("0.15.0"))).toBe(true);
  expect(logger.logLines.join("\n")).toContain("mock feature");
  expect(logger.logLines.join("\n")).toContain("mock docs");
});

test("runUpgradeFlow - proceeds without changelog when fetch returns null", async () => {
  const logger = createLoggerCapture();
  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.36.0",
    fetchChangelog: async () => null,
    getCurrentVersion: async () => "0.35.10",
    logger,
    runSubprocess: async () => ({ exitCode: 0, stderr: "", stdout: "ok" }),
  });
  expect(result.exitCode).toBe(0);
  expect(result.status).toBe("upgraded");
  expect(logger.logLines.join("\n")).not.toContain("--- Changelog ---");
});

test("runUpgradeFlow - resolves the rc dist-tag version with allowPrerelease option", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  const result = await runUpgradeFlow(
    {
      getCurrentVersion: async () => "0.35.10",
      fetchLatestVersion: async () => "0.35.10",
      fetchRcDistTagVersion: async () => "0.36.0-rc.1",
      fetchChangelog: async () => null,
      logger,
      runSubprocess: async (command) => {
        commands.push([...command]);
        return { exitCode: 0, stderr: "", stdout: "ok" };
      },
    },
    { allowPrerelease: true },
  );
  expect(result.status).toBe("upgraded");
  expect(commands[0]?.[3]).toContain("0.36.0-rc.1");
  expect(logger.logLines.join("\n")).toContain("Latest release candidate: 0.36.0-rc.1");
});

test("runUpgradeFlow - rc channel upgrade ignores the latest dist-tag resolution", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  const result = await runUpgradeFlow(
    {
      getCurrentVersion: async () => "0.35.10",
      fetchLatestVersion: async () => "1.0.0",
      fetchRcDistTagVersion: async () => "0.36.0-rc.1",
      fetchChangelog: async () => null,
      logger,
      runSubprocess: async (command) => {
        commands.push([...command]);
        return { exitCode: 0, stderr: "", stdout: "ok" };
      },
    },
    { allowPrerelease: true },
  );
  expect(result.status).toBe("upgraded");
  expect(commands[0]?.[3]).toContain("0.36.0-rc.1");
  expect(commands[0]?.[3]).not.toContain("1.0.0");
});

test("runUpgradeFlow - reports no-rc-candidate when the rc dist-tag is absent", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  const result = await runUpgradeFlow(
    {
      getCurrentVersion: async () => "0.35.10",
      fetchLatestVersion: async () => "0.36.0",
      fetchRcDistTagVersion: async () => null,
      fetchChangelog: async () => null,
      logger,
      runSubprocess: async (command) => {
        commands.push([...command]);
        return { exitCode: 0, stderr: "", stdout: "ok" };
      },
    },
    { allowPrerelease: true },
  );
  expect(result).toEqual({ exitCode: 0, status: "no-rc-candidate" });
  expect(commands).toEqual([]);
  expect(logger.logLines.join("\n")).toContain("no release candidate on the rc channel");
  expect(logger.errorLines).toEqual([]);
});

test("runUpgradeFlow - reports already-latest on rc channel when the candidate is not newer", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  const result = await runUpgradeFlow(
    {
      getCurrentVersion: async () => "0.36.0-rc.1",
      fetchLatestVersion: async () => "0.35.10",
      fetchRcDistTagVersion: async () => "0.36.0-rc.1",
      fetchChangelog: async () => null,
      logger,
      runSubprocess: async (command) => {
        commands.push([...command]);
        return { exitCode: 0, stderr: "", stdout: "ok" };
      },
    },
    { allowPrerelease: true },
  );
  expect(result).toEqual({ exitCode: 0, status: "already-latest" });
  expect(commands).toEqual([]);
  expect(logger.logLines.join("\n")).toContain("Already at release candidate version: 0.36.0-rc.1");
});

test("runUpgradeFlow - default resolution never consults the rc channel", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  let rcConsulted = false;
  const result = await runUpgradeFlow({
    getCurrentVersion: async () => "0.35.10",
    fetchLatestVersion: async () => "0.36.0",
    fetchRcDistTagVersion: async () => {
      rcConsulted = true;
      return "0.37.0-rc.1";
    },
    fetchChangelog: async () => null,
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return { exitCode: 0, stderr: "", stdout: "ok" };
    },
  });
  expect(result.status).toBe("upgraded");
  expect(rcConsulted).toBe(false);
  expect(commands[0]?.[3]).toContain("0.36.0");
});

test("runUpgradeFlow - default upgrade off a candidate uses the latest dist-tag", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];
  const result = await runUpgradeFlow({
    getCurrentVersion: async () => "0.36.0-rc.1",
    fetchLatestVersion: async () => "0.36.0",
    fetchRcDistTagVersion: async () => "0.36.0-rc.1",
    fetchChangelog: async () => null,
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return { exitCode: 0, stderr: "", stdout: "ok" };
    },
  });
  expect(result.status).toBe("upgraded");
  expect(commands[0]?.[3]).toContain("0.36.0");
});
test("describeHostUpgradeGuidance - prints a single method-specific command for a global install", () => {
  const lines = describeHostUpgradeGuidance(
    "1.18.2",
    "/home/user/.bun/install/global/node_modules/@opencode/cli/bin/opencode",
  );
  const joined = lines.join("\n");
  expect(joined).toContain("outside the supported window");
  expect(joined).toContain("bun add -g @opencode/cli@2.5.1");
  expect(joined).not.toContain("official OpenCode 2.5.1 binary distribution");
});

test("describeHostUpgradeGuidance - falls back to both documented paths when the method is unknown", () => {
  const lines = describeHostUpgradeGuidance("1.18.2", null);
  const joined = lines.join("\n");
  expect(joined).toContain("bun add -g @opencode/cli@2.5.1");
  expect(joined).toContain("official OpenCode 2.5.1 binary distribution");
});

test("runUpgradeFlow - guides the user and exits non-zero when the host is out of window", async () => {
  const logger = createLoggerCapture();
  const commands: string[][] = [];

  const result = await runUpgradeFlow({
    fetchLatestVersion: async () => "0.15.0",
    fetchChangelog: async () => null,
    getCurrentVersion: async () => "0.14.0",
    inspectHost: async () => ({ version: "1.18.2", versionSupported: false }),
    logger,
    runSubprocess: async (command) => {
      commands.push([...command]);
      return commands.length === 1
        ? { exitCode: 0, stderr: "", stdout: "installed" }
        : { exitCode: 1, stderr: "host unsupported", stdout: "" };
    },
  });

  expect(result).toEqual({ exitCode: 1, status: "sync-warning" });
  expect(commands).toEqual([
    ["bun", "add", "-g", "@osovv/vv-opencode@0.15.0"],
    ["vvoc", "sync"],
  ]);
  expect(logger.warnLines.join("\n")).toContain("outside the supported window");
  expect(logger.warnLines.join("\n")).toContain("migration did not run");
});

/** True while a `sh -c` process with exactly this script is alive; pgrep never reports itself. */
function shellRunning(script: string): boolean {
  return Bun.spawnSync(["pgrep", "-f", script]).exitCode === 0;
}

function createLoggerCapture(): {
  error: (message: string) => void;
  errorLines: string[];
  log: (message: string) => void;
  logLines: string[];
  warn: (message: string) => void;
  warnLines: string[];
} {
  const logLines: string[] = [];
  const warnLines: string[] = [];
  const errorLines: string[] = [];

  return {
    error: (message: string) => {
      errorLines.push(message);
    },
    errorLines,
    log: (message: string) => {
      logLines.push(message);
    },
    logLines,
    warn: (message: string) => {
      warnLines.push(message);
    },
    warnLines,
  };
}
