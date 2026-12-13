// FILE: src/commands/sync.test.ts
// VERSION: 1.1.0
// START_MODULE_CONTRACT
//   INVARIANT: Reject linked native files and nonwritable migration inputs before either profile changes.
//   PURPOSE: Verify host and native migration refusal before VVOC writes, scoped setup, global-only native server defaults and migration, preserving linked dotfiles and protecting backups outside project and dotfiles trees.
//   SCOPE: Command-level invalid existing config rejection without rewrite, legacy orchestration migration with backup, preservation of valid current plugin toggles, and conservative dedicated tui.json(c) sync. Exercise migration through setup, repeated sync and upgrade, including failure without writes.
//   DEPENDS: [bun:test, node:fs/promises, node:os, node:path, src/commands/sync.ts, src/commands/install.ts, src/commands/init.ts, src/commands/launch.ts, src/commands/upgrade.ts, src/lib/opencode.ts, src/lib/vvoc-config.ts]
//   LINKS: [M-CLI-COMMANDS, M-CLI-CONFIG, V-M-CLI-COMMANDS, V-M-CLI-CONFIG]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   SUPPORTED_RUNTIME - Supported runtime inspection fixture stub.
//   dataHome - Isolated XDG recovery directory for the current case.
//   originalDataHome - Previous XDG value restored after each case.
//   backupsIn - Enumerate recovery copies under a fixture root.
//   V1_OPENCODE_CONFIG - vvoc 1.7.0 OpenCode config fixture used by migration coverage.
//   captureConsoleLog - Captures sync command diagnostics.
//   runSyncCommand - Runs the sync command against isolated fixtures.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-OWNERSHIP-CACHE T-003 - Check mixed migration refusal without backups or edits.]
// END_CHANGE_SUMMARY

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
import { createDefaultVvocConfig, renderVvocConfig } from "../lib/vvoc-config.js";
import { buildLaunchPlan } from "./launch.js";
import { runUpgradeFlow } from "./upgrade.js";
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

test("sync command rejects invalid existing global vvoc config without rewriting it", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-invalid-global-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const vvocConfigPath = join(vvocDir, "vvoc.json");
    await mkdir(vvocDir, { recursive: true });
    const invalidText =
      JSON.stringify({ ...createDefaultVvocConfig(), version: 2 }, null, 2) + "\n";
    await writeFile(vvocConfigPath, invalidText, "utf8");

    await expect(
      captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome })),
    ).rejects.toThrow();
    expect(await readFile(vvocConfigPath, "utf8")).toBe(invalidText);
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
  const original = JSON.stringify({ ...createDefaultVvocConfig(), orchestration: {} });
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
        () => runSyncCommand({ ...args, scope: "global" }),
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
        expect((await readdir(root)).sort()).toEqual([".vvoc", "child"]);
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

test("unsafe backup diagnostics identify the destination without config values", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-unsafe-destination-"));
  const previous = process.cwd();
  try {
    process.chdir(root);
    await mkdir(".vvoc");
    const text = JSON.stringify({
      ...createDefaultVvocConfig(),
      orchestration: { value: "private-fixture" },
    });
    await writeFile(".vvoc/vvoc.json", text);
    process.env.XDG_DATA_HOME = join(root, "unsafe");
    const failure = await runSyncCommand({
      scope: "project",
      "config-dir": join(root, "config"),
    }).then(
      () => "",
      (error) => String(error),
    );
    expect(failure).toContain("Backup location inside configuration or project");
    expect(failure).toContain(join(root, "unsafe"));
    expect(failure).not.toContain("private-fixture");
    expect(await readFile(".vvoc/vvoc.json", "utf8")).toBe(text);
  } finally {
    process.env.XDG_DATA_HOME = dataHome;
    process.chdir(previous);
    await rm(root, { recursive: true, force: true });
  }
});

for (const scope of ["global", "project"]) {
  test(`sync preserves ${scope} dotfiles links and backs up only actual migrations`, async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-dotfiles-"));
    const cwd = process.cwd();
    const home = join(root, "config");
    const project = join(root, "project");
    const dir = scope === "global" ? join(home, "vvoc") : join(project, ".vvoc");
    const dotfiles = join(root, "dotfiles");
    const target = join(dotfiles, "vvoc.json");
    const path = join(dir, "vvoc.json");
    const link = scope === "project" ? "../../dotfiles/vvoc.json" : target;
    const sync = (selected = scope) =>
      captureConsoleLog(() => runSyncCommand({ scope: selected, "config-dir": "../config" }));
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
      current.plugins["secrets-redaction"] = false;
      const compact = JSON.stringify(current);
      await writeFile(target, compact);
      await sync();
      expect(await readFile(target, "utf8")).toBe(compact);
      expect(await readdir(dotfiles)).toEqual(["vvoc.json"]);
      const old = JSON.stringify({ ...current, orchestration: { profile: "balanced" } });
      await writeFile(target, old);
      await sync(scope === "global" ? "project" : "global");
      const migrated = await readFile(target, "utf8");
      expect(JSON.parse(migrated)).toEqual(JSON.parse(compact));
      await sync();
      expect(await readlink(path)).toBe(link);
      expect(await readFile(target, "utf8")).toBe(migrated);
      expect(await backupsIn(dotfiles)).toEqual([]);
      const backups = await backupsIn(dataHome);
      expect(backups).toHaveLength(1);
      expect(await readFile(backups[0]!, "utf8")).toBe(old);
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
          "secrets-redaction": false,
        },
      }),
      "utf8",
    );

    await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome }));
    const synced = JSON.parse(await readFile(vvocConfigPath, "utf8")) as {
      plugins?: Record<string, boolean>;
    };
    expect(synced.plugins?.["secrets-redaction"]).toBe(false);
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
  model: "vv-role:smart",
  small_model: "vv-role:fast",
  default_agent: "vv-controller",
  agent: { explore: { model: "vv-role:fast" } },
  skills: { paths: ["./.vvoc/skills"] },
  command: {},
  plugin: ["@osovv/vv-opencode@1.7.0"],
};

test("sync command materializes a V1 OpenCode config with a backup", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-migrate-"));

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
    await writeFile(opencodePath, `${JSON.stringify(V1_OPENCODE_CONFIG, null, 2)}\n`, "utf8");

    await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome }));

    const migrated = JSON.parse(await readFile(opencodePath, "utf8")) as Record<string, unknown>;
    expect("plugin" in migrated).toBe(false);
    expect("small_model" in migrated).toBe(false);
    expect(Array.isArray(migrated.plugins)).toBe(true);
    expect(JSON.stringify(migrated.plugins)).toContain("vv-opencode");
    expect((await readdir(opencodeDir)).some((name) => name.includes(".vvoc-backup-"))).toBe(true);
  } finally {
    await rm(configHome, { recursive: true, force: true });
  }
});

for (const kind of ["symlink", "hardlink", "read-only", "linked-client"]) {
  test(`preflight rejects ${kind} before migrating VVOC`, async () => {
    if (kind === "read-only" && !process.getuid) return;
    const home = await mkdtemp(join(tmpdir(), "vvoc-native-preflight-"));
    try {
      await mkdir(join(home, "opencode"));
      await mkdir(join(home, "vvoc"));
      const profile = join(home, "vvoc", "vvoc.json");
      const legacy = JSON.stringify({ ...createDefaultVvocConfig(), orchestration: {} });
      await writeFile(profile, legacy);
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
      expect(await readFile(profile, "utf8")).toBe(legacy);
      expect(await readFile(path, "utf8")).toBe(original);
      expect(await backupsIn(home)).toEqual([]);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
}

test("sync aborts before VVOC migration when V1 OpenCode fields need manual work", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-migrate-abort-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const opencodeDir = join(configHome, "opencode");
    const opencodePath = join(opencodeDir, "opencode.json");
    await mkdir(vvocDir, { recursive: true });
    await mkdir(opencodeDir, { recursive: true });
    const legacy = JSON.stringify({ ...createDefaultVvocConfig(), orchestration: {} });
    const vvocPath = join(vvocDir, "vvoc.json");
    await writeFile(vvocPath, legacy);
    const original = `${JSON.stringify({ enabled_providers: ["anthropic"] }, null, 2)}\n`;
    await writeFile(opencodePath, original, "utf8");

    await expect(
      captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome })),
    ).rejects.toThrow("migration needs manual work");
    expect(await readFile(opencodePath, "utf8")).toBe(original);
    expect(await readFile(vvocPath, "utf8")).toBe(legacy);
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

test("sync migrates legacy orchestration sections with a backup and completes", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-orchestration-"));

  try {
    const vvocDir = join(configHome, "vvoc");
    const vvocConfigPath = join(vvocDir, "vvoc.json");
    await mkdir(vvocDir, { recursive: true });
    const legacy = createDefaultVvocConfig() as ReturnType<typeof createDefaultVvocConfig> &
      Record<string, unknown>;
    legacy.orchestration = { profile: "balanced" };
    const legacyPresets = legacy.presets as unknown as Record<string, Record<string, unknown>>;
    legacyPresets["vv-codex"] = {
      ...legacyPresets["vv-codex"],
      orchestration: { profile: "single-session" },
    };
    const original = `${JSON.stringify(legacy, null, 2)}\n`;
    await writeFile(vvocConfigPath, original, "utf8");

    await captureConsoleLog(() => runSyncCommand({ scope: "global", "config-dir": configHome }));

    const synced = JSON.parse(await readFile(vvocConfigPath, "utf8")) as Record<string, unknown>;
    expect(synced).not.toHaveProperty("orchestration");
    const syncedPresets = synced.presets as Record<string, Record<string, unknown>>;
    expect(syncedPresets["vv-codex"]).not.toHaveProperty("orchestration");
    const backups = (await readdir(vvocDir)).filter((name) => name.includes("vvoc-backup"));
    expect(backups).toHaveLength(1);
    expect(await readFile(join(vvocDir, backups[0]!), "utf8")).toBe(original);
  } finally {
    await rm(configHome, { recursive: true, force: true });
  }
});

test("a project-scope sync also migrates the global document", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-sync-orchestration-project-"));
  const projectDir = await mkdtemp(join(tmpdir(), "vvoc-sync-orchestration-project-cwd-"));
  const initialCwd = process.cwd();

  try {
    const vvocDir = join(configHome, "vvoc");
    const globalConfigPath = join(vvocDir, "vvoc.json");
    await mkdir(vvocDir, { recursive: true });
    const legacy = createDefaultVvocConfig() as ReturnType<typeof createDefaultVvocConfig> &
      Record<string, unknown>;
    legacy.orchestration = { profile: "balanced" };
    const original = `${JSON.stringify(legacy, null, 2)}\n`;
    await writeFile(globalConfigPath, original, "utf8");

    process.chdir(projectDir);
    await captureConsoleLog(() => runSyncCommand({ scope: "project", "config-dir": configHome }));

    const migrated = JSON.parse(await readFile(globalConfigPath, "utf8")) as Record<
      string,
      unknown
    >;
    expect(migrated).not.toHaveProperty("orchestration");
    const backups = (await readdir(vvocDir)).filter((name) => name.includes("vvoc-backup"));
    expect(backups).toHaveLength(1);
    expect(await readFile(join(vvocDir, backups[0]!), "utf8")).toBe(original);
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
    test(`${command} migrates only the selected ${scope} profile`, async () => {
      const root = await mkdtemp(join(tmpdir(), "vvoc-guard-setup-"));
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
        const original = JSON.stringify({
          ...createDefaultVvocConfig(),
          plugins: { "spec-guard": { enabled: false, mode: "enforce" }, other: false },
        });
        for (const target of [selected, other]) {
          await mkdir(target.vvocBaseDir, { recursive: true });
          await writeFile(target.vvocConfigPath, original);
        }
        const inspectRuntime = async () => SUPPORTED_RUNTIME;
        const run = () =>
          command === "init"
            ? runInit({ scope, cwd: root, configDir, nonInteractive: true, inspectRuntime })
            : runInstall({ scope, "config-dir": configDir }, { inspectRuntime });
        await captureConsoleLog(run);
        const server = JSON.parse(await readFile(selected.opencodeConfigPath, "utf8"));
        expect(server.plugins.filter((entry: unknown) => typeof entry === "string")).toEqual(
          scope === "global"
            ? [
                "-opencode.prompt.identity",
                "-opencode.tool.image-generate",
                "-opencode.tool.video-generate",
                "-opencode.tool.automation",
                "-opencode.tool.classify",
              ]
            : [],
        );
        const parsed = JSON.parse(await readFile(selected.vvocConfigPath, "utf8"));
        expect(parsed.plugins).not.toHaveProperty("spec-guard");
        expect(parsed.plugins.other).toBe(false);
        await captureConsoleLog(run);
        expect(await backupsIn(scope === "project" ? dataHome : selected.vvocBaseDir)).toHaveLength(
          1,
        );
        expect(await readdir(other.vvocBaseDir)).toEqual(["vvoc.json"]);
        expect(await readFile(other.vvocConfigPath, "utf8")).toBe(original);
      } finally {
        process.chdir(cwd);
        await rm(root, { force: true, recursive: true });
      }
    });
  }

  test(`${scope} sync backs up both legacy profiles once and preserves unrelated plugin modes`, async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-retired-"));
    const cwd = process.cwd();
    const configDir = join(root, "config");
    const inspectRuntime = async () => SUPPORTED_RUNTIME;
    try {
      process.chdir(root);
      const files = new Map<string, string>();
      for (const layer of ["project", "global"]) {
        const native = layer === "project" ? join(root, ".opencode") : join(configDir, "opencode");
        const dir = layer === "project" ? join(root, ".vvoc") : join(configDir, "vvoc");
        await mkdir(native, { recursive: true });
        await mkdir(dir, { recursive: true });
        files.set(
          join(native, "opencode.json"),
          '{ "plugins": ["other", "opencode.tool.automation"] }\n',
        );
        files.set(
          join(dir, "vvoc.json"),
          JSON.stringify({
            ...createDefaultVvocConfig(),
            orchestration: { profile: "balanced" },
            plugins: {
              other: false,
              reports: { enabled: true, mode: "warn" },
              checks: { enabled: false, mode: "enforce" },
              "spec-guard": scope === layer ? false : { enabled: true, mode: "warn" },
            },
          }),
        );
      }
      files.set(
        join(configDir, "opencode", "cli.json"),
        '{ "plugins": ["@osovv/vv-opencode@2.0.0"] }\n',
      );
      for (const [path, text] of files) await writeFile(path, text);
      const args = { scope, force: true, "config-dir": configDir };
      const before = await inspectInstallation(
        await resolvePaths({ scope, cwd: root, configDir }),
        { runtime: await inspectRuntime() },
      );
      expect(before.vvoc.parseError).toContain("vvoc sync");
      for (const [path, text] of files) expect(await readFile(path, "utf8")).toBe(text);
      await captureConsoleLog(() => runSyncCommand(args));
      const { opencodeConfigPath } = await resolvePaths({ scope, cwd: root, configDir });
      const serverText = await readFile(opencodeConfigPath, "utf8");
      const plugins = JSON.parse(serverText).plugins;
      expect(plugins).toContain("opencode.tool.automation");
      expect(plugins).not.toContain("-opencode.tool.automation");
      expect(plugins.includes("-opencode.prompt.identity")).toBe(scope === "global");
      expect(plugins.includes("-opencode.tool.classify")).toBe(scope === "global");
      const client = JSON.parse(await readFile(join(configDir, "opencode", "cli.json"), "utf8"));
      expect(client.plugins).toHaveLength(1);
      for (const dir of [join(root, ".vvoc"), join(configDir, "vvoc")]) {
        const path = join(dir, "vvoc.json");
        const backup = await backupsIn(dir === join(root, ".vvoc") ? dataHome : dir);
        expect(backup).toHaveLength(1);
        expect(await readFile(backup[0]!, "utf8")).toBe(files.get(path)!);
        const current = JSON.parse(await readFile(path, "utf8"));
        expect(current.plugins).not.toHaveProperty("spec-guard");
        expect(current).not.toHaveProperty("orchestration");
      }
      const fixed = join(
        scope === "project" ? join(root, ".vvoc") : join(configDir, "vvoc"),
        "vvoc.json",
      );
      const synced = await readFile(fixed, "utf8");
      expect(JSON.parse(synced).plugins.other).toBe(false);
      expect(JSON.parse(synced).plugins.reports).toEqual({ enabled: true, mode: "warn" });
      expect(JSON.parse(synced).plugins.checks).toEqual({ enabled: false, mode: "enforce" });
      await captureConsoleLog(() => runSyncCommand(args));
      expect(await readFile(fixed, "utf8")).toBe(synced);
      expect(await readFile(opencodeConfigPath, "utf8")).toBe(serverText);
      expect(await backupsIn(join(root, ".vvoc"))).toEqual([]);
      expect(await backupsIn(dataHome)).toHaveLength(1);
      expect(await backupsIn(join(configDir, "vvoc"))).toHaveLength(1);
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
        const config = JSON.parse(await readFile(paths.vvocConfigPath, "utf8"));
        config.plugins["spec-guard"] = { enabled: true, mode: "warn" };
        const preUpgrade = JSON.stringify(config);
        await writeFile(paths.vvocConfigPath, preUpgrade);
        await captureConsoleLog(async () => {
          const result = await runUpgradeFlow({
            getCurrentVersion: async () => "2.14.2",
            fetchLatestVersion: async () => "3.0.0",
            fetchChangelog: async () => null,
            inspectHost: async () => SUPPORTED_RUNTIME,
            runSubprocess: async (command) => {
              if (command[1] === "sync") await runSyncCommand({ scope, "config-dir": configDir });
              return { exitCode: 0, stdout: "", stderr: "" };
            },
          });
          expect(result.status).toBe("upgraded");
        });
        expect(JSON.parse(await readFile(paths.vvocConfigPath, "utf8")).plugins).not.toHaveProperty(
          "spec-guard",
        );
        const backups = (await readdir(paths.vvocBaseDir)).filter((n) =>
          n.includes(".vvoc-backup-"),
        );
        expect(backups).toHaveLength(1);
        expect(await readFile(join(paths.vvocBaseDir, backups[0]!), "utf8")).toBe(preUpgrade);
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
