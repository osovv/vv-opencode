import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  link,
  chmod,
  symlink,
  readlink,
  realpath,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInit } from "./init.js";
import { runInstall } from "./install.js";
import { runSync } from "./sync.js";
import { readRawOpenCodeModelIntent } from "../lib/config-layers.js";
import { createDefaultVvocConfig, renderVvocConfig } from "../lib/vvoc-config.js";
import { buildLaunchPlan } from "./launch.js";
import {
  inspectInstallation,
  inspectOpenCodeRuntime,
  resolvePaths,
  SUPPORTED_OPENCODE_VERSION_RANGE,
} from "../lib/opencode.js";

const SUPPORTED_RUNTIME = {
  version: "2.5.1",
  supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
  versionSupported: true,
};

let dataHome: string;
let originalDataHome: string | undefined;
beforeEach(async () => {
  originalDataHome = process.env.XDG_DATA_HOME;
  dataHome = await mkdtemp(join(tmpdir(), "vvoc-sync-data-"));
  process.env.XDG_DATA_HOME = dataHome;
});
afterEach(async () => {
  if (originalDataHome === undefined) delete process.env.XDG_DATA_HOME;
  else process.env.XDG_DATA_HOME = originalDataHome;
  await rm(dataHome, { recursive: true, force: true });
});

async function backupsIn(dir: string) {
  return (await readdir(dir, { recursive: true }))
    .filter((name) => name.includes(".vvoc-backup-"))
    .map((name) => join(dir, name));
}

test("sync rejects an old-version global profile with the migration guide and no writes", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-invalid-global-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const vvocConfigPath = join(vvocDir, "vvoc.json");
    await mkdir(vvocDir, { recursive: true });
    const staleText = JSON.stringify({ ...createDefaultVvocConfig(), version: 3 }, null, 2) + "\n";
    await writeFile(vvocConfigPath, staleText, "utf8");

    await expect(
      captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome })),
    ).rejects.toThrow("docs/migrate-to-v3.md");
    expect(await readFile(vvocConfigPath, "utf8")).toBe(staleText);
    expect(await readdir(configHome)).toEqual(["vvoc"]);
    expect(await readdir(vvocDir)).toEqual(["vvoc.json"]);
    expect(await backupsIn(configHome)).toEqual([]);
    expect(await backupsIn(dataHome)).toEqual([]);
  } finally {
    await rm(configHome, { recursive: true, force: true });
  }
});

test("broken child config links never redirect setup to the parent profile", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-broken-child-"));
  const previous = process.cwd();
  const child = join(root, "child");
  const configDir = join(root, "config");
  const parent = join(root, ".vvoc", "vvoc.json");
  const original = JSON.stringify(createDefaultVvocConfig());
  const inspectRuntime = async () => SUPPORTED_RUNTIME;
  try {
    await mkdir(join(root, ".vvoc"));
    await writeFile(parent, original);
    await mkdir(child);
    process.chdir(child);
    for (const [dir, name] of [
      [".vvoc", "vvoc.json"],
      [".opencode", "opencode.json"],
      [".opencode", "opencode.jsonc"],
    ] as const) {
      const path = join(child, dir, name);
      await mkdir(join(child, dir), { recursive: true });
      await symlink("missing", path);
      const args = { scope: "project", "config-dir": configDir };
      for (const run of [
        () => runSyncCommand(args),
        () => runInstall(args, { inspectRuntime }),
        () =>
          runInit({
            scope: "project",
            cwd: child,
            configDir,
            nonInteractive: true,
            inspectRuntime,
          }),
      ]) {
        await expect(captureConsoleLog(run)).rejects.toThrow(path);
        expect(await readFile(parent, "utf8")).toBe(original);
        expect(await readdir(join(root, ".vvoc"))).toEqual(["vvoc.json"]);
        expect(await readlink(path)).toBe("missing");
      }
      await rm(path);
    }
    expect(await backupsIn(dataHome)).toEqual([]);
    expect((await resolvePaths({ scope: "project", cwd: child, configDir })).projectRoot).toBe(
      root,
    );
  } finally {
    process.chdir(previous);
    await rm(root, { recursive: true, force: true });
  }
});

test("global sync leaves an unrelated stale project profile byte-identical", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-unrelated-stale-"));
  const previous = process.cwd();
  const project = join(root, "project");
  const configDir = join(root, "config");
  const projectProfile = join(project, ".vvoc", "vvoc.json");
  try {
    await mkdir(join(project, ".vvoc"), { recursive: true });
    const stale = JSON.stringify({ ...createDefaultVvocConfig(), version: 3 });
    await writeFile(projectProfile, stale);
    process.chdir(project);

    await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configDir }));

    expect(await readFile(projectProfile, "utf8")).toBe(stale);
    expect(await readdir(join(project, ".vvoc"))).toEqual(["vvoc.json"]);
    expect(await readdir(join(configDir, "vvoc"))).toContain("vvoc.json");
    expect(await backupsIn(join(project, ".vvoc"))).toEqual([]);
    expect(await backupsIn(dataHome)).toEqual([]);
  } finally {
    process.chdir(previous);
    await rm(root, { recursive: true, force: true });
  }
});

for (const scope of ["global", "project"]) {
  test(`sync preserves ${scope} profile links and validates stale bytes without writing`, async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-dotfiles-"));
    const cwd = process.cwd();
    const home = join(root, "config");
    const project = join(root, "project");
    const dir = scope === "global" ? join(home, "vvoc") : join(project, ".vvoc");
    const dotfiles = join(root, "dotfiles");
    const target = join(dotfiles, "vvoc.json");
    const path = join(dir, "vvoc.json");
    const link = scope === "project" ? "../../dotfiles/vvoc.json" : target;
    const sync = () =>
      captureConsoleLog(() => runSyncCommand({ scope, "config-dir": "../config" }));
    try {
      for (const folder of [project, dir, dotfiles]) await mkdir(folder, { recursive: true });
      process.chdir(project);
      await symlink(link, path);
      await expect(sync()).rejects.toThrow("link");
      expect(await readdir(dotfiles)).toEqual([]);
      await mkdir(target);
      await expect(sync()).rejects.toThrow("non-regular");
      await rm(target, { recursive: true });
      await symlink(path, target);
      await expect(sync()).rejects.toThrow("link");
      await rm(target);
      await writeFile(target, "{");
      await expect(sync()).rejects.toThrow("invalid JSON");
      const current = createDefaultVvocConfig();
      current.plugins["guardian"] = false;
      const compact = JSON.stringify({
        ...current,
        secretsRedaction: { patterns: { keywords: [{ value: "legacy-fixture" }] } },
        plugins: { ...current.plugins, "secrets-redaction": true },
      });
      await writeFile(target, compact);
      await sync();
      expect(await readFile(target, "utf8")).toBe(compact);
      expect(await readlink(path)).toBe(link);
      expect(await readdir(dotfiles)).toEqual(["vvoc.json"]);
      const stale = JSON.stringify({ ...current, version: 3 });
      await writeFile(target, stale);
      await expect(sync()).rejects.toThrow("docs/migrate-to-v3.md");
      expect(await readlink(path)).toBe(link);
      expect(await readFile(target, "utf8")).toBe(stale);
      expect(await readdir(dotfiles)).toEqual(["vvoc.json"]);
      expect(await backupsIn(dotfiles)).toEqual([]);
      expect(await backupsIn(dataHome)).toEqual([]);
    } finally {
      process.chdir(cwd);
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("sync command preserves disabled current plugin toggles", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-plugin-toggle-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const vvocConfigPath = join(vvocDir, "vvoc.json");
    await mkdir(vvocDir, { recursive: true });
    await writeFile(
      vvocConfigPath,
      renderVvocConfig({
        ...createDefaultVvocConfig(),
        plugins: {
          ...createDefaultVvocConfig().plugins,
          guardian: false,
        },
      }),
      "utf8",
    );

    await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome }));
    const synced = JSON.parse(await readFile(vvocConfigPath, "utf8")) as {
      plugins?: Record<string, boolean>;
    };
    expect(synced.plugins?.["guardian"]).toBe(false);
    const opencode = JSON.parse(
      await readFile(join(configHome, "opencode", "opencode.json"), "utf8"),
    ) as { plugins?: Array<string | { package: string }> };
    expect(
      opencode.plugins?.some((entry) =>
        typeof entry === "string"
          ? entry.includes("vv-opencode")
          : entry.package.includes("vv-opencode"),
      ),
    ).toBe(true);
  } finally {
    await rm(configHome, { recursive: true, force: true });
  }
});

test("sync command rejects a malformed native plugins document without rewriting it", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-invalid-plugins-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const opencodeDir = join(configHome, "opencode");
    const opencodePath = join(opencodeDir, "opencode.json");
    await mkdir(vvocDir, { recursive: true });
    await mkdir(opencodeDir, { recursive: true });
    await writeFile(
      join(vvocDir, "vvoc.json"),
      renderVvocConfig(createDefaultVvocConfig()),
      "utf8",
    );
    const invalidText = '{ "plugins": [["broken"]] }\n';
    await writeFile(opencodePath, invalidText, "utf8");

    await expect(
      captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome })),
    ).rejects.toThrow('expected "plugins[0]"');
    expect(await readFile(opencodePath, "utf8")).toBe(invalidText);
  } finally {
    await rm(configHome, { recursive: true, force: true });
  }
});

const V1_OPENCODE_CONFIG = {
  model: "vv-role:custom",
  small_model: "vv-role:smart",
  default_agent: "vv-controller",
  agent: { explore: { model: "vv-role:reviewer" } },
  skills: { paths: ["./.vvoc/skills"] },
  command: { check: { template: "Review", model: "user/native" } },
  plugin: ["@osovv/vv-opencode@1.7.0"],
};

test("sync command materializes a V1 OpenCode config with a backup", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-migrate-"));
  const overrides = ["OPENCODE_CONFIG_DIR", "OPENCODE_CONFIG", "OPENCODE_CONFIG_CONTENT"];
  const previous = new Map(overrides.map((key) => [key, process.env[key]]));

  try {
    const vvocDir = join(configHome, "vvoc");
    const opencodeDir = join(configHome, "opencode");
    for (const key of overrides) delete process.env[key];
    process.env.OPENCODE_CONFIG_DIR = opencodeDir;
    const opencodePath = join(opencodeDir, "opencode.json");
    await mkdir(vvocDir, { recursive: true });
    await mkdir(opencodeDir, { recursive: true });
    await writeFile(
      join(vvocDir, "vvoc.json"),
      renderVvocConfig(createDefaultVvocConfig()),
      "utf8",
    );
    await writeFile(opencodePath, `${JSON.stringify(V1_OPENCODE_CONFIG, null, 2)}\n`, "utf8");

    await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome }));

    const migrated = JSON.parse(await readFile(opencodePath, "utf8")) as Record<string, unknown>;
    expect("plugin" in migrated).toBe(false);
    expect("small_model" in migrated).toBe(false);
    expect(Array.isArray(migrated.plugins)).toBe(true);
    expect(JSON.stringify(migrated.plugins)).toContain("vv-opencode");
    expect(migrated.commands).toEqual({ check: { template: "Review", model: "user/native" } });
    const first = await readFile(opencodePath, "utf8");
    await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome }));
    expect(await readFile(opencodePath, "utf8")).toBe(first);
    expect(await readRawOpenCodeModelIntent(configHome)).toMatchObject({
      model: "vv-role:custom",
      smallModel: "vv-role:smart",
      agents: { explore: "vv-role:reviewer" },
      commands: { check: "user/native" },
    });
    expect((await readdir(opencodeDir)).some((name) => name.includes(".vvoc-backup-"))).toBe(true);
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(configHome, { recursive: true, force: true });
  }
});

for (const kind of ["symlink", "hardlink", "read-only", "linked-client"]) {
  test(`preflight rejects ${kind} before writing either profile`, async () => {
    if (kind === "read-only" && !process.getuid) return;
    const home = await mkdtemp(join(tmpdir(), "vvoc-native-preflight-"));
    try {
      await mkdir(join(home, "opencode"));
      await mkdir(join(home, "vvoc"));
      const profile = join(home, "vvoc", "vvoc.json");
      const current = JSON.stringify(createDefaultVvocConfig());
      await writeFile(profile, current);
      const target = join(home, "original");
      const path = join(home, "opencode", kind === "linked-client" ? "cli.json" : "opencode.json");
      const original =
        kind === "symlink" || kind === "linked-client"
          ? '{"plugins":[]}'
          : JSON.stringify(V1_OPENCODE_CONFIG);
      if (kind === "read-only") {
        await writeFile(path, original);
        await chmod(path, 0o400);
      } else {
        await writeFile(target, original);
        await (kind === "hardlink" ? link : symlink)(target, path);
      }
      await expect(runSyncCommand({ scope: "global", "config-dir": home })).rejects.toThrow(
        /linked|read-only/,
      );
      expect(await readFile(profile, "utf8")).toBe(current);
      expect(await readFile(path, "utf8")).toBe(original);
      expect(await backupsIn(home)).toEqual([]);
      expect(await backupsIn(dataHome)).toEqual([]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
}

test.each([
  { enabled_providers: ["anthropic"] },
  { command: { review: { template: "Review", model: "vv-role:smart" } } },
  { commands: { review: { template: "Review", model: "vv-role:smart" } } },
  {
    model: "vv-role:fast",
    plugin: [["@osovv/vv-opencode", { modelIntent: { model: "vv-role:smart" } }]],
  },
])("sync aborts before writing profiles on unmappable V1 settings %#", async (input) => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-migrate-abort-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const opencodeDir = join(configHome, "opencode");
    const opencodePath = join(opencodeDir, "opencode.json");
    await mkdir(vvocDir, { recursive: true });
    await mkdir(opencodeDir, { recursive: true });
    const current = JSON.stringify(createDefaultVvocConfig());
    const vvocPath = join(vvocDir, "vvoc.json");
    await writeFile(vvocPath, current);
    const original = `${JSON.stringify(input, null, 2)}\n`;
    await writeFile(opencodePath, original, "utf8");

    await expect(
      captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome })),
    ).rejects.toThrow("migration needs manual work");
    expect(await readFile(opencodePath, "utf8")).toBe(original);
    expect(await readFile(vvocPath, "utf8")).toBe(current);
    expect(await backupsIn(configHome)).toEqual([]);
    expect(await backupsIn(dataHome)).toEqual([]);
  } finally {
    await rm(configHome, { recursive: true, force: true });
  }
});

test("sync command leaves a V1 config untouched when the host is out of window", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-migrate-host-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const opencodeDir = join(configHome, "opencode");
    const opencodePath = join(opencodeDir, "opencode.json");
    await mkdir(vvocDir, { recursive: true });
    await mkdir(opencodeDir, { recursive: true });
    const vvocPath = join(vvocDir, "vvoc.json");
    const settings = renderVvocConfig(createDefaultVvocConfig());
    await writeFile(vvocPath, settings, "utf8");
    const original = `${JSON.stringify(V1_OPENCODE_CONFIG, null, 2)}\n`;
    await writeFile(opencodePath, original, "utf8");

    for (const version of ["1.18.2", "2.2.5", "2.5.0"]) {
      await expect(
        captureConsoleLog(() =>
          runSync(
            { scope: "global", "config-dir": configHome },
            {
              inspectRuntime: () =>
                inspectOpenCodeRuntime(async () => ({ exitCode: 0, stdout: version, stderr: "" })),
            },
          ),
        ),
      ).rejects.toThrow(`OpenCode ${version} is not supported`);
      expect(await readFile(opencodePath, "utf8")).toBe(original);
      expect(await readFile(vvocPath, "utf8")).toBe(settings);
    }
  } finally {
    await rm(configHome, { recursive: true, force: true });
  }
});

for (const [label, staleDocument] of [
  [
    "old-schema",
    (current: ReturnType<typeof createDefaultVvocConfig>) => ({ ...current, version: 3 }),
  ],
  [
    "retired-orchestration",
    (current: ReturnType<typeof createDefaultVvocConfig>) => ({
      ...current,
      orchestration: { profile: "balanced" },
    }),
  ],
  [
    "retired-spec-guard",
    (current: ReturnType<typeof createDefaultVvocConfig>) => ({
      ...current,
      plugins: { ...current.plugins, "spec-guard": false },
    }),
  ],
] as const) {
  test(`sync rejects a ${label} profile with the migration guide and no writes`, async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-stale-"));

    try {
      const vvocDir = join(configHome, "vvoc");
      const vvocConfigPath = join(vvocDir, "vvoc.json");
      await mkdir(vvocDir, { recursive: true });
      const stale = `${JSON.stringify(staleDocument(createDefaultVvocConfig()), null, 2)}\n`;
      await writeFile(vvocConfigPath, stale, "utf8");

      await expect(
        captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome })),
      ).rejects.toThrow("docs/migrate-to-v3.md");
      expect(await readFile(vvocConfigPath, "utf8")).toBe(stale);
      expect(await readdir(configHome)).toEqual(["vvoc"]);
      expect(await readdir(vvocDir)).toEqual(["vvoc.json"]);
      expect(await backupsIn(configHome)).toEqual([]);
      expect(await backupsIn(dataHome)).toEqual([]);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
}

test("project-scope sync leaves a stale unrelated global profile byte-identical", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-unrelated-project-"));
  const projectDir = await mkdtemp(join(tmpdir(), "vvoc-sync-unrelated-cwd-"));
  const initialCwd = process.cwd();

  try {
    const vvocDir = join(configHome, "vvoc");
    const globalConfigPath = join(vvocDir, "vvoc.json");
    await mkdir(vvocDir, { recursive: true });
    const stale = JSON.stringify({ ...createDefaultVvocConfig(), version: 3 });
    await writeFile(globalConfigPath, stale, "utf8");

    process.chdir(projectDir);
    await captureConsoleLog(() => runSyncCommand({ scope: "project", "config-dir": configHome }));

    expect(await readFile(globalConfigPath, "utf8")).toBe(stale);
    expect(await readdir(vvocDir)).toEqual(["vvoc.json"]);
    expect(await backupsIn(vvocDir)).toEqual([]);
    const projectProfile = JSON.parse(
      await readFile(join(projectDir, ".vvoc", "vvoc.json"), "utf8"),
    ) as { version?: number };
    expect(projectProfile.version).toBe(4);
  } finally {
    process.chdir(initialCwd);
    await rm(configHome, { recursive: true, force: true });
    await rm(projectDir, { recursive: true, force: true });
  }
});

async function runSyncCommand(args: Record<string, unknown>): Promise<void> {
  await runSync(args, { inspectRuntime: async () => SUPPORTED_RUNTIME });
}

async function captureConsoleLog(fn: () => Promise<void>): Promise<void> {
  const originalLog = console.log;
  console.log = () => undefined;
  try {
    await fn();
  } finally {
    console.log = originalLog;
  }
}

for (const scope of ["global", "project"] as const) {
  for (const command of ["install", "init"]) {
    test(`${command} rejects a stale ${scope} profile before writing either profile`, async () => {
      const root = await mkdtemp(join(tmpdir(), "vvoc-stale-setup-"));
      const cwd = process.cwd();
      const configDir = join(root, "cfg");
      try {
        process.chdir(root);
        const selected = await resolvePaths({ scope, cwd: root, configDir });
        const other = await resolvePaths({
          scope: scope === "project" ? "global" : "project",
          cwd: root,
          configDir,
        });
        const stale = JSON.stringify({ ...createDefaultVvocConfig(), version: 3 });
        const current = JSON.stringify(createDefaultVvocConfig());
        for (const target of [selected, other]) {
          await mkdir(target.vvocBaseDir, { recursive: true });
        }
        await writeFile(selected.vvocConfigPath, stale);
        await writeFile(other.vvocConfigPath, current);
        const inspectRuntime = async () => SUPPORTED_RUNTIME;
        const run = () =>
          command === "init"
            ? runInit({ scope, cwd: root, configDir, nonInteractive: true, inspectRuntime })
            : runInstall({ scope, "config-dir": configDir }, { inspectRuntime });
        await expect(captureConsoleLog(run)).rejects.toThrow("docs/migrate-to-v3.md");
        expect(await readFile(selected.vvocConfigPath, "utf8")).toBe(stale);
        expect(await readFile(other.vvocConfigPath, "utf8")).toBe(current);
        expect(await readdir(selected.vvocBaseDir)).toEqual(["vvoc.json"]);
        expect(await readdir(other.vvocBaseDir)).toEqual(["vvoc.json"]);
        expect(await backupsIn(selected.vvocBaseDir)).toEqual([]);
        expect(await backupsIn(other.vvocBaseDir)).toEqual([]);
        expect(await backupsIn(dataHome)).toEqual([]);
      } finally {
        process.chdir(cwd);
        await rm(root, { force: true, recursive: true });
      }
    });
  }

  test(`${scope} sync writes only the selected profile and leaves the other byte-identical`, async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-selected-"));
    const cwd = process.cwd();
    const configDir = join(root, "config");
    try {
      process.chdir(root);
      const selected = await resolvePaths({ scope, cwd: root, configDir });
      const other = await resolvePaths({
        scope: scope === "project" ? "global" : "project",
        cwd: root,
        configDir,
      });
      const otherText = JSON.stringify(createDefaultVvocConfig());
      await mkdir(other.vvocBaseDir, { recursive: true });
      await writeFile(other.vvocConfigPath, otherText);
      const run = () => runSyncCommand({ scope, force: true, "config-dir": configDir });

      await captureConsoleLog(run);

      expect(await readFile(other.vvocConfigPath, "utf8")).toBe(otherText);
      expect(await readdir(other.vvocBaseDir)).toEqual(["vvoc.json"]);
      expect(await backupsIn(other.vvocBaseDir)).toEqual([]);
      expect(await backupsIn(dataHome)).toEqual([]);
      const selectedText = await readFile(selected.vvocConfigPath, "utf8");
      expect((JSON.parse(selectedText) as { version?: number }).version).toBe(4);
      await captureConsoleLog(run);
      expect(await readFile(selected.vvocConfigPath, "utf8")).toBe(selectedText);
      expect(await readFile(other.vvocConfigPath, "utf8")).toBe(otherText);
    } finally {
      process.chdir(cwd);
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("a relative global config home keeps an absolute registration and a working discovery alias", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-relative-"));
  const cwd = process.cwd();
  try {
    process.chdir(root);
    for (let pass = 0; pass < 2; pass++) {
      await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": "cfg" }));
      const managed = join(process.cwd(), "cfg/vvoc/skills");
      expect(await realpath("cfg/opencode/skills/vvoc")).toBe(managed);
      expect(JSON.parse(await readFile("cfg/opencode/opencode.json", "utf8")).skills).toEqual([
        managed,
      ]);
    }
  } finally {
    process.chdir(cwd);
    await rm(root, { force: true, recursive: true });
  }
});

for (const scope of ["project", "global"] as const) {
  test(`${scope} setup refuses linked config roots before writing through them`, async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-root-links-"));
    const cwd = process.cwd();
    const configDir = join(root, "cfg");
    const external = join(root, "external");
    const inspectRuntime = async () => SUPPORTED_RUNTIME;
    try {
      process.chdir(root);
      await mkdir(configDir);
      await mkdir(external);
      const paths = await resolvePaths({ scope, cwd: root, configDir });
      for (const dir of [paths.vvocBaseDir, paths.opencodeBaseDir]) {
        await symlink(external, dir);
        const args = { scope, "config-dir": configDir, force: true };
        for (const run of [
          () => runInit({ cwd: root, scope, configDir, nonInteractive: true, inspectRuntime }),
          () => runInstall(args, { inspectRuntime }),
          () => runSyncCommand(args),
        ]) {
          await expect(run()).rejects.toThrow(/symbolic link/);
          expect(await readdir(external)).toEqual([]);
          expect(await readlink(dir)).toBe(external);
        }
        await rm(dir);
      }
    } finally {
      process.chdir(cwd);
      await rm(root, { force: true, recursive: true });
    }
  });

  test(`${scope} setup preserves external registrations, former trees and links, even under force`, async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-shadow-"));
    const cwd = process.cwd();
    const configDir = join(root, "config");
    const inspectRuntime = async () => SUPPORTED_RUNTIME;
    const logs: string[] = [];
    const warn = console.warn;
    try {
      process.chdir(root);
      console.warn = (line) => logs.push(String(line));
      const paths = await resolvePaths({ scope, cwd: root, configDir });
      const external = join(root, "external");
      const managed = paths.managedSkillsDirPath;
      const externalSkill = join(external, "vv-spec");
      const stale = join(managed, "vv-plan");
      const native = join(paths.opencodeSkillsDirPath, "vvoc");
      const registrations = [external, external + "/.", managed];
      const body = "---\nname: vv-spec\ndescription: External fixture\n---\nuser copy\n";
      await mkdir(paths.opencodeSkillsDirPath, { recursive: true });
      await writeFile(paths.opencodeConfigPath, JSON.stringify({ skills: registrations }));
      await mkdir(externalSkill, { recursive: true });
      await writeFile(join(externalSkill, "SKILL.md"), body);
      await mkdir(join(managed, "vv-review"), { recursive: true });
      await writeFile(join(managed, "vv-review", "SKILL.md"), "edited");
      await mkdir(join(managed, "vv-execute"));
      await writeFile(join(managed, "vv-execute", "SKILL.md"), body);
      await symlink(externalSkill, join(managed, "vv-spec"));
      // Neither force nor the native catalog name grants ownership of a foreign link.
      await symlink(externalSkill, join(managed, "vvoc-usage-analytics"));
      await symlink("missing", stale);
      await symlink(scope === "global" ? "missing-root" : managed, native);
      const args = { scope, "config-dir": configDir, force: true };
      const verify = async () => {
        expect(await readFile(join(externalSkill, "SKILL.md"), "utf8")).toBe(body);
        expect(await readFile(join(managed, "vv-review", "SKILL.md"), "utf8")).toBe("edited");
        expect(await readFile(join(managed, "vv-execute", "SKILL.md"), "utf8")).toBe(body);
        expect(await readlink(join(managed, "vv-spec"))).toBe(externalSkill);
        expect(await readlink(join(managed, "vvoc-usage-analytics"))).toBe(externalSkill);
        expect(await readdir(externalSkill)).toEqual(["SKILL.md"]);
        expect(await readlink(stale)).toBe("missing");
        expect(await readlink(native)).toBe(scope === "global" ? "missing-root" : managed);
        expect(JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")).skills).toEqual(
          registrations,
        );
      };
      for (const run of [
        () => runInit({ cwd: root, scope, configDir, nonInteractive: true, inspectRuntime }),
        () => runInstall(args, { inspectRuntime }),
        () => runSyncCommand(args),
        () => runSyncCommand(args),
      ]) {
        logs.length = 0;
        await captureConsoleLog(run);
        await verify();
        expect(logs.filter((line) => line.includes(join(managed, "vv-spec")))).toHaveLength(1);
        expect(logs.join(" ")).toContain("shadow");
        expect(logs.join(" ")).toContain("manually");
      }
      if (scope === "global") {
        await rm(native);
        await symlink(external, native);
        await captureConsoleLog(() => runSyncCommand(args));
        expect(await readlink(native)).toBe(external);
        await rm(native);
        await symlink("missing-root", native);
      }
      const warnings = (await inspectInstallation(paths)).warnings.filter((line) =>
        line.includes("shadow"),
      );
      expect(warnings.filter((line) => line.includes(join(managed, "vv-spec")))).toHaveLength(1);
      expect(warnings.join(" ")).not.toContain(externalSkill);
      expect(warnings.join(" ")).toContain(stale);
      if (scope === "global") expect(warnings.join(" ")).toContain(native);
      const plan = await buildLaunchPlan({ scope, cwd: root, configDir, passthroughArgs: [] });
      expect(plan.opencodeSource.path).toBe(paths.opencodeConfigPath);
      await verify();
    } finally {
      console.warn = warn;
      process.chdir(cwd);
      await rm(root, { force: true, recursive: true });
    }
  });
}
