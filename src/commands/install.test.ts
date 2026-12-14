import { afterEach, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInstall } from "./install.js";
import { createDefaultVvocConfig } from "../lib/vvoc-config.js";
import { SUPPORTED_OPENCODE_VERSION_RANGE } from "../lib/opencode.js";

const SUPPORTED_RUNTIME = {
  version: "2.5.1",
  supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
  versionSupported: true,
};
const inspectRuntime = async () => SUPPORTED_RUNTIME;

let dataHome: string | undefined;
let originalDataHome: string | undefined;
afterEach(async () => {
  if (originalDataHome === undefined) delete process.env.XDG_DATA_HOME;
  else process.env.XDG_DATA_HOME = originalDataHome;
  if (dataHome) await rm(dataHome, { recursive: true, force: true });
  dataHome = undefined;
});

async function backupsIn(dir: string) {
  return (await readdir(dir, { recursive: true })).filter((name) => name.includes(".vvoc-backup-"));
}

async function withDataHome<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  originalDataHome = process.env.XDG_DATA_HOME;
  dataHome = await mkdtemp(join(tmpdir(), "vvoc-install-data-"));
  process.env.XDG_DATA_HOME = dataHome;
  return fn(dataHome);
}

test("install rejects an old-version profile before writing any file", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-install-stale-"));
  const configDir = join(root, "cfg");
  const vvocDir = join(configDir, "vvoc");
  try {
    await withDataHome(async (data) => {
      await mkdir(vvocDir, { recursive: true });
      const stale = JSON.stringify({ ...createDefaultVvocConfig(), version: 3 }, null, 2) + "\n";
      await writeFile(join(vvocDir, "vvoc.json"), stale);

      await expect(
        runInstall({ scope: "global", "config-dir": configDir }, { inspectRuntime }),
      ).rejects.toThrow("docs/migrate-to-v3.md");

      expect(await readFile(join(vvocDir, "vvoc.json"), "utf8")).toBe(stale);
      expect(await readdir(configDir)).toEqual(["vvoc"]);
      expect(await readdir(vvocDir)).toEqual(["vvoc.json"]);
      expect(await backupsIn(configDir)).toEqual([]);
      expect(await backupsIn(data)).toEqual([]);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("install preserves a linked current profile byte-for-byte", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-install-linked-"));
  const configDir = join(root, "cfg");
  const vvocDir = join(configDir, "vvoc");
  const dotfiles = join(root, "dotfiles");
  const target = join(dotfiles, "vvoc.json");
  const profile = join(vvocDir, "vvoc.json");
  try {
    await withDataHome(async (data) => {
      await mkdir(vvocDir, { recursive: true });
      await mkdir(dotfiles);
      const compact = JSON.stringify(createDefaultVvocConfig());
      await writeFile(target, compact);
      await symlink(target, profile);

      await runInstall({ scope: "global", "config-dir": configDir }, { inspectRuntime });

      expect(await readlink(profile)).toBe(target);
      expect(await readFile(target, "utf8")).toBe(compact);
      expect(await readFile(join(configDir, "opencode", "opencode.json"), "utf8")).toContain(
        "vv-opencode",
      );
      expect(await readdir(dotfiles)).toEqual(["vvoc.json"]);
      expect(await backupsIn(configDir)).toEqual([]);
      expect(await backupsIn(data)).toEqual([]);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("a managed pin in the lower priority JSON blocks setup before JSONC or VVOC writes", async () => {
  await withDataHome(async (root) => {
    const configDir = join(root, "config");
    const native = join(configDir, "opencode");
    await mkdir(native, { recursive: true });
    const json = JSON.stringify({
      plugins: [{ package: "@osovv/vv-opencode@2.14.2", options: { custom: true } }],
    });
    const jsonc = "// prefer JSONC\n{}\n";
    await writeFile(join(native, "opencode.json"), json);
    await writeFile(join(native, "opencode.jsonc"), jsonc);
    await expect(
      runInstall({ scope: "global", "config-dir": configDir }, { inspectRuntime }),
    ).rejects.toThrow("Keep exactly one managed pin");
    expect(await readFile(join(native, "opencode.json"), "utf8")).toBe(json);
    expect(await readFile(join(native, "opencode.jsonc"), "utf8")).toBe(jsonc);
    expect(await readdir(configDir)).toEqual(["opencode"]);
  });
});
