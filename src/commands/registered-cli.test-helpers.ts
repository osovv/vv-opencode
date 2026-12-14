import { fileURLToPath } from "node:url";

export const REGISTERED_CLI_PATH = fileURLToPath(new URL("../cli.ts", import.meta.url));

// Registered-CLI subprocesses occasionally stall far past their healthy runtime under a full
// parallel `bun run check` (healthy launches finish in well under a second). Each attempt is
// bounded by Bun.spawn's own kill timeout, and one clean retry absorbs the stall; natural exit
// codes — including expected failures — pass through to the test assertions untouched.
export const REGISTERED_CLI_SPAWN_TIMEOUT_MS = 15_000;
export const REGISTERED_CLI_SPAWN_ATTEMPTS = 2;

// Per-test budget for tests that launch the registered CLI: two sequential launches, each up to
// two bounded attempts, plus Bun's own boot overhead under load. The healthy path stays far
// below this cap; the ceiling only bounds a worst-case stall sequence.
export const REGISTERED_CLI_TEST_TIMEOUT_MS =
  REGISTERED_CLI_SPAWN_TIMEOUT_MS * REGISTERED_CLI_SPAWN_ATTEMPTS * 2;

export type RegisteredCliResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

export type RegisteredCliOptions = {
  cwd: string;
  env?: Record<string, string>;
};

export async function runRegisteredCli(
  args: readonly string[],
  options: RegisteredCliOptions,
): Promise<RegisteredCliResult> {
  let lastFailure = "";
  for (let attempt = 1; attempt <= REGISTERED_CLI_SPAWN_ATTEMPTS; attempt += 1) {
    const command = Bun.spawn({
      cmd: [process.execPath, "run", REGISTERED_CLI_PATH, ...args],
      cwd: options.cwd,
      env: options.env ? { ...process.env, ...options.env } : undefined,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      timeout: REGISTERED_CLI_SPAWN_TIMEOUT_MS,
      killSignal: "SIGKILL",
    });
    const [stdout, stderr] = await Promise.all([
      new Response(command.stdout).text(),
      new Response(command.stderr).text(),
    ]);
    await command.exited;
    const { exitCode, signalCode } = command;
    if (signalCode === null && exitCode !== null) {
      return { stdout, stderr, exitCode };
    }
    lastFailure = `signalCode=${signalCode} exitCode=${exitCode} stdout: ${stdout} stderr: ${stderr}`;
  }
  throw new Error(
    `registered CLI did not exit within ${REGISTERED_CLI_SPAWN_TIMEOUT_MS}ms in ${REGISTERED_CLI_SPAWN_ATTEMPTS} attempts; last attempt: ${lastFailure}`,
  );
}
