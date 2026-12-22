import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("host verification isolates runs, stops on failure and requires fresh evidence", () => {
  const root = mkdtempSync(join(tmpdir(), "vvoc-verify-"));
  try {
    // Exercise the real CLI and Bun script runner without opening a service.
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        scripts: {
          build: "bun step.ts build",
          "contracts:host": "bun step.ts matrix",
          "e2e:v2": "bun step.ts parity",
        },
      }),
    );
    writeFileSync(
      join(root, "step.ts"),
      `
      import { appendFileSync } from "node:fs";
      const { VVOC_E2E_SCRATCH: dir, VVOC_PROBE_TMP, VVOC_E2E_V2_HOST, mode } = process.env;
      const step = process.argv.includes("--probe") ? "probe" : process.argv[2];
      appendFileSync(dir + "/steps", step + " ");
      if (VVOC_PROBE_TMP !== dir + "/probes" || VVOC_E2E_V2_HOST !== "/fixture/host") process.exit(2);
      if (mode === step) process.exit(7);
      if (step === "matrix" && mode !== "missing")
        await Bun.write(dir + "/vvoc-contracts-host-evidence/compatibility-evidence.json", "{}");
      if (step === "parity")
        await Bun.write(dir + "/vvoc-e2e-evidence/parity-evidence.json", mode === "empty" ? "" : "{}");
    `,
    );
    function run(mode: string) {
      const result = Bun.spawnSync(
        [process.execPath, fileURLToPath(new URL("./verify-host.ts", import.meta.url))],
        {
          cwd: root,
          env: {
            ...process.env,
            VVOC_E2E_SCRATCH: join(root, "runs"),
            VVOC_E2E_V2_HOST: "/fixture/host",
            mode,
          },
        },
      );
      const dir = result.stdout.toString().match(/^Evidence: (.+)$/m)?.[1];
      if (!dir) throw new Error(result.stderr.toString());
      return {
        dir,
        code: result.exitCode,
        error: result.stderr.toString(),
        steps: readFileSync(join(dir, "steps"), "utf8").trim(),
      };
    }
    const success = run("success");
    expect(success).toMatchObject({ code: 0, steps: "build probe matrix parity" });
    const missing = run("missing");
    expect(missing.dir).not.toBe(success.dir);
    expect(missing).toMatchObject({ code: 1, steps: "build probe matrix" });
    expect(missing.error).toContain("compatibility-evidence.json");
    expect(run("empty").error).toContain("parity-evidence.json");
    expect(run("probe")).toMatchObject({ code: 7, steps: "build probe" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
