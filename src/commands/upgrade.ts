import { realpathSync } from "node:fs";
import type { ReadableStreamDefaultReader } from "node:stream/web";
import { defineCommand } from "citty";
import { inspectOpenCodeRuntime, SUPPORTED_OPENCODE_VERSION_RANGE } from "../lib/opencode.js";
import { VERIFIED_HOST_VERSION } from "../lib/host-compat.js";
import { getPackageVersion, PACKAGE_NAME } from "../lib/package.js";

const NPM_REGISTRY = "https://registry.npmjs.org";
const JSDELIVR_BASE = "https://cdn.jsdelivr.net/npm";
type UpgradeCommand = readonly [string, ...string[]];

/**
 * Upper bound for one upgrade subprocess. A cold install of the package and its dependencies takes
 * seconds on a normal link; a minute leaves room for a slow one and still ends a hang promptly.
 */
const UPGRADE_SUBPROCESS_TIMEOUT_MS = 60 * 1000;
/** Exit code reported after a timeout, matching GNU timeout(1). */
export const UPGRADE_SUBPROCESS_TIMEOUT_EXIT_CODE = 124;

export type UpgradeFlowResult = {
  exitCode: number;
  status:
    | "already-latest"
    | "installed-newer"
    | "registry-failed"
    | "install-failed"
    | "sync-warning"
    | "upgraded"
    | "no-rc-candidate";
};

export type UpgradeSubprocessResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

type UpgradeLogger = Pick<Console, "error" | "log" | "warn">;

type UpgradeDependencies = {
  fetchChangelog: (fromVersion: string, toVersion: string) => Promise<string | null>;
  fetchLatestVersion: () => Promise<string | null>;
  fetchRcDistTagVersion: () => Promise<string | null>;
  getCurrentVersion: () => Promise<string>;
  inspectHost: () => Promise<{ version: string | undefined; versionSupported: boolean }>;
  logger: UpgradeLogger;
  runSubprocess: (command: UpgradeCommand) => Promise<UpgradeSubprocessResult>;
};

type UpgradeOptions = {
  /** When true, resolve the target from the npm rc dist-tag (release candidate channel). */
  allowPrerelease?: boolean;
};

export default defineCommand({
  meta: {
    name: "upgrade",
    description: "Upgrade the global vvoc package and sync config.",
  },
  args: {
    allowPrerelease: {
      type: "boolean",
      description: "Allow upgrade to release candidate versions (the npm rc dist-tag)",
      default: false,
    },
    rc: {
      type: "boolean",
      description: "Upgrade to the latest release candidate (npm rc dist-tag)",
      default: false,
    },
  },
  async run({ args }) {
    const result = await runUpgradeFlow({}, { allowPrerelease: args.allowPrerelease || args.rc });
    if (result.exitCode !== 0) {
      process.exitCode = result.exitCode;
    }
  },
});

export async function runUpgradeFlow(
  overrides: Partial<UpgradeDependencies> = {},
  options: UpgradeOptions = {},
): Promise<UpgradeFlowResult> {
  const logger = overrides.logger ?? console;
  const fetchLatest = overrides.fetchLatestVersion ?? fetchLatestVersion;
  const fetchRc = overrides.fetchRcDistTagVersion ?? fetchRcDistTagVersion;
  const fetchReleaseNotes = overrides.fetchChangelog ?? fetchChangelog;
  const getCurrentVersion = overrides.getCurrentVersion ?? getPackageVersion;
  const inspectHost = overrides.inspectHost ?? inspectOpenCodeRuntime;
  const runSubprocess = overrides.runSubprocess ?? runSubprocessCommand;

  try {
    const currentVersion = await getCurrentVersion();
    const latestVersion = options.allowPrerelease ? await fetchRc() : await fetchLatest();

    if (!latestVersion) {
      if (options.allowPrerelease) {
        logger.log("There is no release candidate on the rc channel yet.");
        logger.log("Default upgrades keep using the stable latest channel.");
        return { exitCode: 0, status: "no-rc-candidate" };
      }
      logger.error("NETWORK_ERROR: Could not reach npm registry");
      return { exitCode: 1, status: "registry-failed" };
    }

    const comparison = compareVersions(currentVersion, latestVersion);
    if (comparison > 0) {
      const channel = options.allowPrerelease ? "rc" : "latest";
      logger.log(
        `Installed ${currentVersion} is newer than ${channel} (${latestVersion}). Not downgrading.`,
      );
      return { exitCode: 0, status: "installed-newer" };
    }
    if (comparison === 0) {
      const channel = options.allowPrerelease ? "release candidate" : "latest";
      logger.log(`Already at ${channel} version: ${currentVersion}`);
      return { exitCode: 0, status: "already-latest" };
    }

    logger.log(`Current version: ${currentVersion}`);
    logger.log(
      options.allowPrerelease
        ? `Latest release candidate: ${latestVersion}`
        : `Latest version: ${latestVersion}`,
    );
    logger.log("Upgrade available!");

    const changelog = await getBestEffortChangelog({
      currentVersion,
      latestVersion,
      fetchChangelog: fetchReleaseNotes,
    });
    if (changelog) {
      logger.log("\n--- Changelog ---");
      logger.log(changelog);
    }

    const installCommand = buildInstallCommand(latestVersion);
    logger.log("\nInstalling global package:");
    logger.log(`  ${formatCommand(installCommand)}`);

    let installResult: UpgradeSubprocessResult;
    try {
      installResult = await runSubprocess(installCommand);
    } catch (error) {
      logger.error(`Upgrade install failed: ${formatError(error)}`);
      return { exitCode: 1, status: "install-failed" };
    }

    if (installResult.exitCode !== 0) {
      logProcessOutput(logger.error, installResult.stdout);
      logProcessOutput(logger.error, installResult.stderr);
      logger.error("Upgrade install failed.");
      return {
        exitCode: installResult.exitCode || 1,
        status: "install-failed",
      };
    }

    logProcessOutput(logger.log, installResult.stdout);
    logProcessOutput(logger.warn, installResult.stderr);
    logger.log("Global upgrade installed successfully.");

    const syncCommand = buildPostInstallSyncCommand();
    logger.log("\nRunning post-upgrade sync:");
    logger.log(`  ${formatCommand(syncCommand)}`);

    let syncResult: UpgradeSubprocessResult;
    try {
      syncResult = await runSubprocess(syncCommand);
    } catch (error) {
      warnManualSync(logger, `Could not launch sync: ${formatError(error)}`);
      return { exitCode: 1, status: "sync-warning" };
    }

    if (syncResult.exitCode !== 0) {
      logProcessOutput(logger.warn, syncResult.stdout);
      logProcessOutput(logger.warn, syncResult.stderr);
      const host = await inspectHost();
      if (!host.versionSupported) {
        for (const line of describeHostUpgradeGuidance(host.version ?? "unknown")) {
          logger.warn(line);
        }
        logger.warn("OpenCode config migration did not run.");
        return { exitCode: 1, status: "sync-warning" };
      }
      warnManualSync(logger, "Post-upgrade sync failed.");
      return { exitCode: syncResult.exitCode || 1, status: "sync-warning" };
    }
    logProcessOutput(logger.log, syncResult.stdout);
    logProcessOutput(logger.warn, syncResult.stderr);

    const completionCommand = buildPostInstallCompletionCommand();
    logger.log("\nReinstalling shell completions:");
    logger.log(`  ${formatCommand(completionCommand)}`);

    let completionResult: UpgradeSubprocessResult | undefined;
    try {
      completionResult = await runSubprocess(completionCommand);
    } catch (error) {
      logger.warn(`Completion install could not launch: ${formatError(error)}`);
      logger.warn("Run `vvoc completion` manually to reinstall shell completions.");
    }

    if (completionResult && completionResult.exitCode !== 0) {
      logProcessOutput(logger.warn, completionResult.stdout);
      logProcessOutput(logger.warn, completionResult.stderr);
      logger.warn("Completion install failed.");
      logger.warn("Run `vvoc completion` manually to reinstall shell completions.");
    }

    if (completionResult && completionResult.exitCode === 0) {
      logProcessOutput(logger.log, completionResult.stdout);
      logProcessOutput(logger.warn, completionResult.stderr);
    }

    logger.log("Upgrade complete.");
    return { exitCode: 0, status: "upgraded" };
  } catch (error) {
    logger.error(`Upgrade check failed: ${formatError(error)}`);
    return { exitCode: 1, status: "registry-failed" };
  }
}

export function describeHostUpgradeGuidance(
  installedVersion: string,
  commandPath: string | null = detectHostCommandPath(),
): string[] {
  const method = resolveHostInstallMethod(commandPath);
  const lines = [
    `OpenCode ${installedVersion} is outside the supported window; vvoc supports ${SUPPORTED_OPENCODE_VERSION_RANGE}.`,
  ];
  if (method === "bun-global" || method === "npm-global") {
    lines.push("Install the supported host, then run `vvoc sync` to materialize your config:");
    lines.push(`  bun add -g @opencode/cli@${VERIFIED_HOST_VERSION}`);
  } else {
    lines.push(
      "Install the supported host from one of the documented paths, then run `vvoc sync`:",
    );
    lines.push(`  bun add -g @opencode/cli@${VERIFIED_HOST_VERSION}`);
    lines.push(`  or the matching official OpenCode ${VERIFIED_HOST_VERSION} binary distribution`);
  }
  return lines;
}

function detectHostCommandPath(): string | null {
  const bun = (globalThis as { Bun?: { which?: (name: string) => string | null } }).Bun;
  return typeof bun?.which === "function" ? bun.which("opencode") : null;
}

function resolveHostInstallMethod(
  commandPath: string | null,
): "bun-global" | "npm-global" | "binary" {
  if (!commandPath) return "binary";
  let resolved = commandPath;
  try {
    resolved = realpathSync(commandPath);
  } catch {
    // Keep the unresolved path; the heuristic below still applies.
  }
  const normalized = resolved.replaceAll("\\", "/");
  if (normalized.includes("/node_modules/@opencode/cli")) {
    return normalized.includes("/.bun/") || normalized.includes("/bun/install/global/")
      ? "bun-global"
      : "npm-global";
  }
  if (normalized.includes("/node_modules/")) return "npm-global";
  return "binary";
}

export function buildInstallCommand(latestVersion: string): UpgradeCommand {
  return ["bun", "add", "-g", `${PACKAGE_NAME}@${latestVersion}`];
}

export function buildPostInstallSyncCommand(): UpgradeCommand {
  return ["vvoc", "sync"];
}

export function buildPostInstallCompletionCommand(): UpgradeCommand {
  return ["vvoc", "completion"];
}

export async function fetchLatestVersion(): Promise<string | null> {
  try {
    const url = `${NPM_REGISTRY}/${encodeURIComponent(PACKAGE_NAME)}/latest`;
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as { version?: string };
    return data.version ?? null;
  } catch {
    return null;
  }
}

/**
 * Fetch CHANGELOG.md from jsDelivr CDN for the target version,
 * then extract all entries between fromVersion (exclusive) and toVersion (inclusive).
 * Returns null on any fetch or parse failure for graceful degradation.
 */
export async function fetchChangelog(
  fromVersion: string,
  toVersion: string,
): Promise<string | null> {
  try {
    const url = `${JSDELIVR_BASE}/${encodeURIComponent(PACKAGE_NAME)}@${encodeURIComponent(toVersion)}/CHANGELOG.md`;
    const response = await fetch(url);
    if (!response.ok) return null;
    const fullText = await response.text();
    return parseChangelogRange(fullText, fromVersion, toVersion);
  } catch {
    return null;
  }
}

/**
 * Extract all Keep a Changelog entries from fullText between fromVersion (exclusive)
 * and toVersion (inclusive). Returns concatenated entries with original whitespace,
 * or null if parsing fails.
 */
function parseChangelogRange(
  fullText: string,
  fromVersion: string,
  toVersion: string,
): string | null {
  const entries = new Map<string, string>();
  for (const block of fullText.split(/(?=^##[ \t]+)/m)) {
    const version =
      /^##[ \t]+(?:<small>)?\[?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?=[\]\s(<]|$)/.exec(block)?.[1];
    if (!version || entries.has(version)) continue;
    if (compareVersions(version, fromVersion) > 0 && compareVersions(version, toVersion) <= 0)
      entries.set(version, block.trim());
  }
  return entries.has(toVersion) ? [...entries.values()].reverse().join("\n\n") : null;
}

/**
 * Fetch the version currently pointed to by the package's rc dist-tag.
 * Returns the version string, or null when the tag is absent or the registry
 * is unreachable — never falls back to another version.
 */
export async function fetchRcDistTagVersion(): Promise<string | null> {
  try {
    const url = `${NPM_REGISTRY}/-/package/${encodeURIComponent(PACKAGE_NAME)}/dist-tags`;
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as { rc?: string };
    return typeof data.rc === "string" && data.rc.trim() ? data.rc : null;
  } catch {
    return null;
  }
}

/**
 * Run one upgrade step with a bounded wait. The exit promise and both pipe reads must all settle;
 * a child that exits without closing its pipes, or a runtime that never resolves the exit promise,
 * would otherwise keep the CLI alive indefinitely. Past the deadline the child is killed and the
 * result reports a timeout instead of hanging. Only the spawned process itself is killed;
 * processes it started on its own are left alone.
 */
export async function runSubprocessCommand(
  command: UpgradeCommand,
  timeoutMs: number = UPGRADE_SUBPROCESS_TIMEOUT_MS,
): Promise<UpgradeSubprocessResult> {
  const deadlineMs = resolveTimeoutMs(timeoutMs);
  const proc = Bun.spawn({
    cmd: [...command],
    cwd: process.cwd(),
    env: process.env,
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdoutPipe = readPipe(proc.stdout);
  const stderrPipe = readPipe(proc.stderr);
  const settled = Promise.all([stdoutPipe.text, stderrPipe.text, proc.exited]);
  // After a timeout the reads are abandoned; their eventual rejection must not surface as unhandled.
  settled.catch(() => undefined);
  const outcome = await withDeadline(settled, deadlineMs);

  if (outcome === "timeout") {
    await stopSubprocess(proc, [stdoutPipe, stderrPipe]);
    return {
      exitCode: UPGRADE_SUBPROCESS_TIMEOUT_EXIT_CODE,
      stdout: "",
      stderr: `Timed out after ${formatDuration(deadlineMs)} and was killed: ${formatCommand(command)}. Re-run the upgrade to retry.`,
    };
  }

  const [stdout, stderr, exitCode] = outcome;
  return { exitCode, stderr, stdout };
}

/** The bound can neither be disabled by accident nor overflow the timer: anything but a positive finite wait is the default. */
export function resolveTimeoutMs(timeoutMs: number): number {
  return Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : UPGRADE_SUBPROCESS_TIMEOUT_MS;
}

async function withDeadline(
  settled: Promise<[string, string, number]>,
  timeoutMs: number,
): Promise<[string, string, number] | "timeout"> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
  });
  try {
    return await Promise.race([settled, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function stopSubprocess(
  proc: ReturnType<typeof Bun.spawn>,
  pipes: readonly PipeRead[],
): Promise<void> {
  // The exit promise is exactly what may be stuck, so nothing here waits for it.
  try {
    proc.kill("SIGKILL");
  } catch {
    // Already exited: nothing to signal.
  }
  await Promise.all(pipes.map((pipe) => pipe.cancel()));
}

async function getBestEffortChangelog({
  currentVersion,
  fetchChangelog,
  latestVersion,
}: {
  currentVersion: string;
  fetchChangelog: (fromVersion: string, toVersion: string) => Promise<string | null>;
  latestVersion: string;
}): Promise<string | null> {
  try {
    const changelog = await fetchChangelog(currentVersion, latestVersion);
    return changelog?.trim() ? changelog : null;
  } catch {
    return null;
  }
}

type PipeRead = {
  cancel: () => Promise<void>;
  text: Promise<string>;
};

/**
 * Read a subprocess pipe to EOF through our own reader. Owning the reader matters: cancelling the
 * stream itself fails while a read holds its lock, and only a real cancellation closes the pipe,
 * which otherwise keeps the CLI alive as long as any process holds the write end.
 */
function readPipe(stream: ReadableStream<Uint8Array> | number | null | undefined): PipeRead {
  if (typeof stream !== "object" || !stream) {
    return { cancel: () => Promise.resolve(), text: Promise.resolve("") };
  }
  const reader = stream.getReader();
  return {
    cancel: () => reader.cancel().catch(() => undefined),
    text: drainReader(reader),
  };
}

async function drainReader(reader: ReadableStreamDefaultReader<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      return text + decoder.decode(new Uint8Array());
    }
    text += decoder.decode(value, { stream: true });
  }
}

function compareVersions(left: string, right: string): number {
  const leftVersion = parseVersion(left);
  const rightVersion = parseVersion(right);

  if (!leftVersion || !rightVersion) {
    return left.localeCompare(right, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  }

  for (let index = 0; index < 3; index += 1) {
    const difference = leftVersion.release[index] - rightVersion.release[index];
    if (difference !== 0) {
      return difference;
    }
  }

  if (leftVersion.prerelease.length === 0 && rightVersion.prerelease.length === 0) {
    return 0;
  }

  if (leftVersion.prerelease.length === 0) {
    return 1;
  }

  if (rightVersion.prerelease.length === 0) {
    return -1;
  }

  const prereleaseLength = Math.max(leftVersion.prerelease.length, rightVersion.prerelease.length);
  for (let index = 0; index < prereleaseLength; index += 1) {
    const leftIdentifier = leftVersion.prerelease[index];
    const rightIdentifier = rightVersion.prerelease[index];

    if (leftIdentifier === undefined) {
      return -1;
    }

    if (rightIdentifier === undefined) {
      return 1;
    }

    const leftNumeric = /^\d+$/.test(leftIdentifier);
    const rightNumeric = /^\d+$/.test(rightIdentifier);

    if (leftNumeric && rightNumeric) {
      const difference = Number(leftIdentifier) - Number(rightIdentifier);
      if (difference !== 0) {
        return difference;
      }
      continue;
    }

    if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    }

    const difference = leftIdentifier.localeCompare(rightIdentifier);
    if (difference !== 0) {
      return difference;
    }
  }

  return 0;
}

function parseVersion(value: string): {
  prerelease: string[];
  release: [number, number, number];
} | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
    value.trim(),
  );

  if (!match) {
    return null;
  }

  return {
    prerelease: match[4] ? match[4].split(".") : [],
    release: [Number(match[1] ?? 0), Number(match[2] ?? 0), Number(match[3] ?? 0)],
  };
}

function formatCommand(command: UpgradeCommand): string {
  return command.join(" ");
}

function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder ? `${minutes}m ${remainder}s` : `${minutes}m`;
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function logProcessOutput(write: (message: string) => void, output: string): void {
  const trimmed = output.trim();
  if (trimmed) {
    write(trimmed);
  }
}

function warnManualSync(logger: UpgradeLogger, reason: string): void {
  logger.warn(reason);
  logger.warn(
    "Upgrade partial: package installation completed, but vvoc config sync did not complete.",
  );
  logger.warn("Your vvoc config was not migrated or repaired automatically.");
  logger.warn("Fix vvoc.json manually, then run `vvoc sync`.");
}
