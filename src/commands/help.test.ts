import { expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REGISTERED_CLI_TEST_TIMEOUT_MS, runRegisteredCli } from "./registered-cli.test-helpers.js";

for (const [args, synopsis, detail] of [
  [["--help"], "vvoc <command> [options]", "vvoc <command> --help"],
  [["role", "set", "-h"], "vvoc role set [OPTIONS] <ROLE> <MODEL>", "--scope"],
  [["preset", "constructor", "--help"], "vvoc preset [OPTIONS] [COMMAND] [PRESET]", "--scope"],
  [["preset", "my-custom", "--help"], "vvoc preset [OPTIONS] [COMMAND] [PRESET]", "--scope"],
  [["preset", "list", "--help"], "vvoc preset list [OPTIONS]", "--scope"],
  [["patch-provider", "--help"], "vvoc patch-provider [OPTIONS] <PRESET>", "openai for codex"],
  [
    ["preset", "--scope", "project", "show", "--help"],
    "vvoc preset show [OPTIONS] <PRESET>",
    "--config-dir",
  ],
  [["inspect", "diff", "--help"], "vvoc inspect diff [OPTIONS] [SESSIONID]", "--json"],
  [["analytics", "decisions", "--help"], "vvoc analytics decisions [OPTIONS]", "incur charges"],
] as const) {
  test(
    `vvoc ${args.join(" ")} describes the selected command without setup`,
    async () => {
      const cwd = await mkdtemp(join(tmpdir(), "vvoc-help-"));
      try {
        const env = {
          HOME: cwd,
          XDG_CONFIG_HOME: cwd,
          XDG_DATA_HOME: cwd,
          BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0",
        };
        const result = await runRegisteredCli(args, { cwd, env });
        expect(result.exitCode).toBe(0);
        const text = Bun.stripANSI(result.stdout);
        expect(text.split("\n").find((line) => line.startsWith("USAGE"))).toBe(`USAGE ${synopsis}`);
        expect(text).toContain(detail);
        if (args[0] === "inspect") expect(text).not.toContain("--tree");
        expect(await readdir(cwd)).toEqual([]);
      } finally {
        await rm(cwd, { recursive: true, force: true });
      }
    },
    REGISTERED_CLI_TEST_TIMEOUT_MS,
  );
}
