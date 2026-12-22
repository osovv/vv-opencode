import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { HOST_EVIDENCE_DIR_NAME, HOST_EVIDENCE_FILE_NAME } from "./check-tool-contracts-host.ts";
import { defaultEvidencePath } from "./e2e-v2/core.ts";
import { createOwnedScratch, discoverHostBinary } from "./e2e-v2/host.ts";

async function verifyHost(): Promise<number> {
  const base = process.env.VVOC_E2E_SCRATCH ?? "/tmp/opencode";
  if (!isAbsolute(base)) throw new Error("VVOC_E2E_SCRATCH must be an absolute directory");
  // Never substitute another binary for an explicit target. Both gates verify the pin.
  const host = process.env.VVOC_E2E_V2_HOST ?? discoverHostBinary() ?? Bun.which("opencode");
  if (!host || !isAbsolute(host))
    throw new Error("Set VVOC_E2E_V2_HOST to the absolute path of the pinned OpenCode binary");

  const { dir } = await createOwnedScratch(base);
  console.log(`Host: ${host}\nEvidence: ${dir}`);
  const env = {
    ...process.env,
    VVOC_E2E_V2_HOST: host,
    VVOC_E2E_SCRATCH: dir,
    VVOC_PROBE_TMP: join(dir, "probes"),
  };
  const steps = [
    { args: ["build"] },
    { args: ["contracts:host", "--probe"] },
    {
      args: ["contracts:host"],
      evidence: join(dir, HOST_EVIDENCE_DIR_NAME, HOST_EVIDENCE_FILE_NAME),
    },
    { args: ["e2e:v2"], evidence: defaultEvidencePath(dir, "parity-evidence.json") },
  ];
  for (const { args, evidence } of steps) {
    const result = spawnSync(process.execPath, ["run", ...args], { env, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      console.error(`Failed: bun run ${args.join(" ")} (${result.signal ?? result.status})`);
      return result.status ?? 1;
    }
    if (evidence) {
      const file = statSync(evidence, { throwIfNoEntry: false });
      if (!file?.isFile() || !file.size) throw new Error(`Missing or empty evidence: ${evidence}`);
    }
  }
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await verifyHost();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
