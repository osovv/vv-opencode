import { defineCommand } from "citty";
import type { OpenCodeRuntimeInspection } from "../lib/opencode.js";
import { inspectInstallationForScope } from "../lib/opencode.js";
import { installationReport } from "./installation-report.js";

export default defineCommand({
  meta: {
    name: "doctor",
    description: "Diagnose vv-opencode installation issues.",
  },
  args: installationReport.args,
  async run({ args }) {
    await runDoctor(args as Record<string, unknown>);
  },
});

export async function runDoctor(
  args: Record<string, unknown>,
  options: { inspectRuntime?: () => Promise<OpenCodeRuntimeInspection> } = {},
): Promise<void> {
  const { scope, configDir } = installationReport.resolve(args);
  const inspection = await inspectInstallationForScope({
    scope,
    cwd: process.cwd(),
    configDir,
    ...(options.inspectRuntime === undefined ? {} : { inspectRuntime: options.inspectRuntime }),
  });
  const { lines, problems } = installationReport.render(inspection, "doctor");

  for (const line of lines) {
    console.log(line);
  }
  if (problems.length > 0) {
    console.error("Problems:");
    for (const problem of problems) {
      console.error(`- ${problem}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log("Doctor: ok");
}
