// FILE: scripts/release-bump.test.ts
// VERSION: 1.2.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify independent workflow and wrapper channel guards and exact-SHA publication before tag and release finalization.
//   SCOPE: Pure command-runner capture for workflow dispatch/finalization, run URL parsing, changelog extraction, and static workflow ordering assertions; no git, GitHub, or npm mutations. Guard the release file set and absence of documentation generation.
//   DEPENDS: [bun:test, node:fs, scripts/release-bump.ts, .github/workflows/publish.yml]
//   LINKS: [M-RELEASE-AUTOMATION, V-M-RELEASE-AUTOMATION, VF-RELEASE-AUTOMATION]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   CapturedCommand - One captured command invocation used by release workflow tests.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-VVOC-3-RC-CLEANUP - Guard the release file set and absence of documentation generation.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  ALLOWED_RELEASE_FILES,
  deriveReleaseChannel,
  dispatchVerifiedPublishWorkflow,
  extractReleaseChangelogEntry,
  finalizePublishedRelease,
  parseWorkflowRunId,
  resolveReleaseChannel,
  resolveWorkflowRunId,
  waitForPublishWorkflow,
  type ReleaseCommandRunner,
} from "./release-bump.ts";

type CapturedCommand = {
  mode: "run" | "capture";
  command: string;
  args: string[];
  failureMessage: string;
};

describe("release workflow dispatch", () => {
  test("release staging is limited to versioned metadata and changelog", () => {
    const source = readFileSync(new URL("./release-bump.ts", import.meta.url), "utf8");
    expect(ALLOWED_RELEASE_FILES).toEqual(["package.json", "schemas/vvoc/v3.json", "CHANGELOG.md"]);
    expect(source).toContain('["add", ...ALLOWED_RELEASE_FILES]');
    expect(source).not.toContain("contracts:generate");
  });

  test("pushes only the release branch and dispatches publish.yml with exact version and SHA", () => {
    const commands: CapturedCommand[] = [];
    const execute: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "run", command, args, failureMessage });
      return "";
    };
    const capture: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "capture", command, args, failureMessage });
      return "https://github.com/osovv/vv-opencode/actions/runs/123456789\n";
    };

    const output = dispatchVerifiedPublishWorkflow(
      {
        branchName: "main",
        version: "1.2.3",
        commitSha: "0123456789abcdef0123456789abcdef01234567",
        channel: "latest",
      },
      execute,
      capture,
    );

    expect(output).toBe("https://github.com/osovv/vv-opencode/actions/runs/123456789");
    expect(commands).toEqual([
      {
        mode: "run",
        command: "git",
        args: ["push", "origin", "main"],
        failureMessage:
          "git push origin main failed. The release commit exists locally but CI was not dispatched.",
      },
      {
        mode: "capture",
        command: "gh",
        args: [
          "workflow",
          "run",
          "publish.yml",
          "--ref",
          "main",
          "-f",
          "version=1.2.3",
          "-f",
          "commit_sha=0123456789abcdef0123456789abcdef01234567",
          "-f",
          "channel=latest",
        ],
        failureMessage:
          "Failed to dispatch publish.yml. Retry with: gh workflow run publish.yml --ref main -f version=1.2.3 -f commit_sha=0123456789abcdef0123456789abcdef01234567 -f channel=latest",
      },
    ]);
    expect(commands.some((entry) => entry.command === "git" && entry.args[0] === "tag")).toBe(
      false,
    );
    expect(
      commands.some(
        (entry) =>
          entry.command === "git" && entry.args[0] === "push" && entry.args.includes("v1.2.3"),
      ),
    ).toBe(false);
  });
});

describe("workflow run parsing", () => {
  test("extracts the run ID from gh workflow run output and rejects missing URLs", () => {
    expect(parseWorkflowRunId("https://github.com/osovv/vv-opencode/actions/runs/123456789")).toBe(
      "123456789",
    );
    expect(() => parseWorkflowRunId("")).toThrow("Could not determine GitHub Actions run ID");
  });
});

describe("workflow run resolution", () => {
  const commit = "0123456789abcdef0123456789abcdef01234567";

  test("uses the dispatch URL when gh prints one", () => {
    let captures = 0;
    const capture: ReleaseCommandRunner = () => {
      captures += 1;
      return "";
    };
    expect(
      resolveWorkflowRunId(
        "https://github.com/osovv/vv-opencode/actions/runs/123456789",
        commit,
        capture,
        () => undefined,
      ),
    ).toBe("123456789");
    expect(captures).toBe(0);
  });

  test("falls back to the commit run list when the dispatch prints nothing", () => {
    const commands: CapturedCommand[] = [];
    const capture: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "capture", command, args, failureMessage });
      return JSON.stringify([
        { databaseId: 111, headSha: "ffffffffffffffffffffffffffffffffffffffff" },
        { databaseId: 222, headSha: commit },
      ]);
    };

    expect(resolveWorkflowRunId("", commit, capture, () => undefined)).toBe("222");
    expect(commands[0]?.args.slice(0, 4)).toEqual([
      "run",
      "list",
      "--workflow",
      "publish.yml",
    ]);
    expect(commands[0]?.args).toContain(commit);
  });

  test("retries while the run has not appeared yet", () => {
    let calls = 0;
    const sleeps: number[] = [];
    const capture: ReleaseCommandRunner = () => {
      calls += 1;
      return calls < 3 ? "[]" : JSON.stringify([{ databaseId: 333, headSha: commit }]);
    };

    expect(
      resolveWorkflowRunId("", commit, capture, (ms) => {
        sleeps.push(ms);
      }),
    ).toBe("333");
    expect(sleeps).toHaveLength(2);
  });

  test("fails closed with the commit and inspection command when no run is found", () => {
    expect(() =>
      resolveWorkflowRunId(
        "",
        commit,
        () => "[]",
        () => undefined,
        2,
      ),
    ).toThrow(`Could not resolve the publish.yml run for commit ${commit}`);
  });
});

describe("workflow run waiting", () => {
  test("watches the exact run and requires a successful conclusion", () => {
    const commands: CapturedCommand[] = [];
    const execute: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "run", command, args, failureMessage });
      return "";
    };

    waitForPublishWorkflow("123456789", execute);

    expect(commands).toEqual([
      {
        mode: "run",
        command: "gh",
        args: ["run", "watch", "123456789", "--exit-status"],
        failureMessage:
          "Failed to watch publish.yml run 123456789. CI may have failed or the local gh authentication may not support run watch; inspect it with: gh run view 123456789. No release tag was created.",
      },
    ]);
  });
});

describe("release finalization", () => {
  test("verifies npm gitHead before creating the local annotated tag and GitHub Release", () => {
    const commands: CapturedCommand[] = [];
    const commitSha = "0123456789abcdef0123456789abcdef01234567";
    const execute: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "run", command, args, failureMessage });
      return "";
    };
    const capture: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "capture", command, args, failureMessage });
      return `${commitSha}\n`;
    };
    const changelog =
      "## <small>1.2.3 (2026-07-16)</small>\n\n### Summary\n\nCurrent release.\n\n## <small>1.2.2 (2026-07-15)</small>\n\nOlder release.";

    finalizePublishedRelease(
      {
        version: "1.2.3",
        commitSha,
        tagName: "v1.2.3",
        changelogText: changelog,
        channel: "latest",
      },
      execute,
      capture,
    );

    expect(commands[0]).toEqual({
      mode: "capture",
      command: "npm",
      args: ["view", "@osovv/vv-opencode@1.2.3", "gitHead"],
      failureMessage: "Failed to verify @osovv/vv-opencode@1.2.3 after CI publication.",
    });
    expect(commands[1]).toMatchObject({
      mode: "run",
      command: "git",
      args: ["tag", "-a", "-m", "v1.2.3", "v1.2.3", commitSha],
    });
    expect(commands[2]).toMatchObject({
      mode: "run",
      command: "git",
      args: ["push", "origin", "v1.2.3"],
    });
    expect(commands[3]?.command).toBe("gh");
    expect(commands[3]?.args.slice(0, 7)).toEqual([
      "release",
      "create",
      "v1.2.3",
      "--verify-tag",
      "--title",
      "v1.2.3",
      "--notes",
    ]);
    expect(commands[3]?.args[7]).toContain("Current release.");
    expect(commands[3]?.args[7]).not.toContain("Older release.");
  });

  test("does not create a tag when npm gitHead does not match the release commit", () => {
    const commands: CapturedCommand[] = [];
    const execute: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "run", command, args, failureMessage });
      return "";
    };
    const capture: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "capture", command, args, failureMessage });
      return "ffffffffffffffffffffffffffffffffffffffff\n";
    };

    expect(() =>
      finalizePublishedRelease(
        {
          version: "1.2.3",
          commitSha: "0123456789abcdef0123456789abcdef01234567",
          tagName: "v1.2.3",
          changelogText: "## 1.2.3\n\nCurrent release.",
          channel: "latest",
        },
        execute,
        capture,
      ),
    ).toThrow("gitHead is ffffffffffffffffffffffffffffffffffffffff");
    expect(commands).toHaveLength(1);
    expect(commands[0]?.mode).toBe("capture");
  });

  test("retries delayed npm metadata before creating the tag", () => {
    const commands: CapturedCommand[] = [];
    const waits: number[] = [];
    const commitSha = "0123456789abcdef0123456789abcdef01234567";
    let captureAttempts = 0;
    const execute: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "run", command, args, failureMessage });
      return "";
    };
    const capture: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "capture", command, args, failureMessage });
      captureAttempts++;
      if (captureAttempts < 3) throw new Error("package metadata not propagated");
      return `${commitSha}\n`;
    };

    finalizePublishedRelease(
      {
        version: "1.2.3",
        commitSha,
        tagName: "v1.2.3",
        changelogText: "## 1.2.3\n\nCurrent release.",
        channel: "latest",
      },
      execute,
      capture,
      (milliseconds) => waits.push(milliseconds),
    );

    expect(captureAttempts).toBe(3);
    expect(waits).toEqual([1_000, 2_000]);
    expect(commands.filter((entry) => entry.mode === "capture")).toHaveLength(3);
    expect(commands.some((entry) => entry.command === "git" && entry.args[0] === "tag")).toBe(true);
  });

  test("keeps polling npm metadata long enough for npm propagation", () => {
    const waits: number[] = [];
    const execute: ReleaseCommandRunner = () => "";
    const capture: ReleaseCommandRunner = () => {
      throw new Error("package metadata not propagated");
    };

    expect(() =>
      finalizePublishedRelease(
        {
          version: "1.2.3",
          commitSha: "abc123",
          tagName: "v1.2.3",
          changelogText: "## 1.2.3\n\nCurrent release.",
          channel: "latest",
        },
        execute,
        capture,
        (milliseconds) => waits.push(milliseconds),
      ),
    ).toThrow("did not expose gitHead");

    const totalWaitMs = waits.reduce((sum, milliseconds) => sum + milliseconds, 0);
    expect(totalWaitMs).toBeGreaterThanOrEqual(300_000);
  });

  test("extracts only the requested changelog block", () => {
    const changelog = "## 2.0.0\n\nNew.\n\n## 1.9.0\n\nOld.";
    expect(extractReleaseChangelogEntry(changelog, "2.0.0")).toBe("## 2.0.0\n\nNew.");
  });

  test("does not match a longer version that only contains the requested version", () => {
    const changelog = "## 1.2.30\n\nWrong.\n\n## <small>1.2.3 (2026-07-17)</small>\n\nRight.";
    expect(extractReleaseChangelogEntry(changelog, "1.2.3")).toBe(
      "## <small>1.2.3 (2026-07-17)</small>\n\nRight.",
    );
  });
});

describe("publish workflow ordering", () => {
  test("uses explicit dispatch, publishes after tests, and leaves tag/release mutation to the local wrapper", () => {
    const workflowPath = fileURLToPath(
      new URL("../.github/workflows/publish.yml", import.meta.url),
    );
    const workflow = readFileSync(workflowPath, "utf8");

    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("ref: ${{ inputs.commit_sha }}");
    expect(workflow).not.toMatch(/push:\s*\n\s*tags:/);
    expect(workflow).toContain("contents: read");

    const testStep = workflow.indexOf("- name: Test");
    const publishStep = workflow.indexOf("- name: Publish to npm");

    expect(testStep).toBeGreaterThan(-1);
    expect(publishStep).toBeGreaterThan(testStep);
    expect(workflow).not.toContain("Create and push release tag");
    expect(workflow).not.toContain("git tag -a");
    expect(workflow).not.toContain("softprops/action-gh-release");
  });
});

describe("release channel derivation", () => {
  test("derives rc for numbered candidates and latest only for stable versions", () => {
    expect(deriveReleaseChannel("1.4.0-rc.1")).toBe("rc");
    expect(deriveReleaseChannel("1.4.0-rc.12")).toBe("rc");
    expect(() => deriveReleaseChannel("2.0.0-0")).toThrow("Unsupported");
    expect(() => deriveReleaseChannel("1.4.0-beta.1")).toThrow("Unsupported");
    expect(deriveReleaseChannel("1.4.0")).toBe("latest");
    expect(deriveReleaseChannel("v1.4.0-rc.2")).toBe("rc");
  });

  test("workflow independently refuses channel mismatches before any publication", () => {
    const workflow = readFileSync(new URL("../.github/workflows/publish.yml", import.meta.url), "utf8");
    const start = workflow.indexOf("stable='");
    const end = workflow.indexOf('if [ "${PKG_VERSION}"', start);
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    expect(end).toBeLessThan(workflow.indexOf("npm publish"));
    const guard = workflow.slice(start, end);
    for (const version of ["3.0.0", "3.0.0-rc.2", "3.0.0-beta.1", "3.0.0-rc.01", "oops"]) {
      for (const channel of ["latest", "rc"]) {
        const valid = version === (channel === "rc" ? "3.0.0-rc.2" : "3.0.0");
        const result = Bun.spawnSync(["bash", "-eu", "-c", guard], {
          env: { PATH: process.env.PATH, PKG_VERSION: version, REQUESTED_CHANNEL: channel },
        });
        expect(result.exitCode === 0).toBe(valid);
      }
    }
  });

  test("resolveReleaseChannel accepts a confirming explicit channel and rejects contradiction", () => {
    expect(resolveReleaseChannel("1.4.0-rc.1", undefined)).toBe("rc");
    expect(resolveReleaseChannel("1.4.0-rc.1", "rc")).toBe("rc");
    expect(resolveReleaseChannel("1.4.0", "latest")).toBe("latest");

    const originalExit = process.exit;
    const exits: number[] = [];
    process.exit = ((code?: number) => {
      exits.push(code ?? 0);
      throw new Error("exit called");
    }) as typeof process.exit;
    try {
      expect(() => resolveReleaseChannel("1.4.0-rc.1", "latest")).toThrow("exit called");
      expect(() => resolveReleaseChannel("1.4.0", "rc")).toThrow("exit called");
      expect(exits).toEqual([1, 1]);
    } finally {
      process.exit = originalExit;
    }
  });
});

describe("rc release finalization", () => {
  test("marks rc channel GitHub Releases as pre-release", () => {
    const commands: CapturedCommand[] = [];
    const commitSha = "0123456789abcdef0123456789abcdef01234567";
    const execute: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "run", command, args, failureMessage });
      return "";
    };
    const capture: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "capture", command, args, failureMessage });
      return `${commitSha}\n`;
    };

    finalizePublishedRelease(
      {
        version: "1.4.0-rc.1",
        commitSha,
        tagName: "v1.4.0-rc.1",
        changelogText: "## 1.4.0-rc.1\n\nCandidate.",
        channel: "rc",
      },
      execute,
      capture,
    );

    const releaseCreate = commands.find(
      (entry) => entry.command === "gh" && entry.args[0] === "release",
    );
    expect(releaseCreate?.args).toContain("--prerelease");
  });

  test("does not mark latest channel GitHub Releases as pre-release", () => {
    const commands: CapturedCommand[] = [];
    const commitSha = "0123456789abcdef0123456789abcdef01234567";
    const execute: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "run", command, args, failureMessage });
      return "";
    };
    const capture: ReleaseCommandRunner = (command, args, failureMessage) => {
      commands.push({ mode: "capture", command, args, failureMessage });
      return `${commitSha}\n`;
    };

    finalizePublishedRelease(
      {
        version: "1.4.0",
        commitSha,
        tagName: "v1.4.0",
        changelogText: "## 1.4.0\n\nStable.",
        channel: "latest",
      },
      execute,
      capture,
    );

    const releaseCreate = commands.find(
      (entry) => entry.command === "gh" && entry.args[0] === "release",
    );
    expect(releaseCreate?.args).not.toContain("--prerelease");
  });
});
