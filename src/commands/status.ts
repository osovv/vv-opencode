import { defineCommand } from "citty";
import { inspectInstallationForScope } from "../lib/opencode.js";
import { installationReport } from "./installation-report.js";

export default defineCommand({
  meta: {
    name: "status",
    description: "Show vv-opencode installation status.",
  },
  args: installationReport.args,
  async run({ args }) {
    const { scope, configDir } = installationReport.resolve(args);
    const inspection = await inspectInstallationForScope({ scope, cwd: process.cwd(), configDir });
    const { lines, problems } = installationReport.render(inspection, "status");

    for (const line of lines) {
      console.log(line);
    }
    if (problems.length > 0) {
      console.log("Problems:");
      for (const problem of problems) {
        console.log(`- ${problem}`);
      }
    }
  },
});
