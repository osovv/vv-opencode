import { describe, expect, spyOn, test } from "bun:test";
import { existsSync } from "node:fs";
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  classifyOpenCodeConfig,
  migrateOpenCodeConfig,
  planOpenCodeConfigMigration,
} from "./config-migration.js";
import { OPENCODE_SCHEMA_URL } from "./shared-utils.js";
import type { ResolvedPaths } from "./paths.js";

const VVOC_V1_CONFIG = {
  $schema: "https://opencode.ai/config.json",
  model: "vv-role:smart",
  small_model: "vv-role:fast",
  default_agent: "vv-controller",
  tools: { apply_patch: false },
  agent: {
    explore: { model: "vv-role:fast" },
    "vv-controller": { model: "vv-role:smart" },
  },
  skills: { paths: ["./.vvoc/skills"] },
  command: {},
  plugin: ["@osovv/vv-opencode@1.7.0"],
};

function pathsFor(opencodeConfigPath: string): ResolvedPaths {
  return { opencodeConfigPath } as unknown as ResolvedPaths;
}

async function makeConfigDir(contents: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "vvoc-migrate-"));
  await writeFile(join(dir, "opencode.json"), contents, "utf8");
  return dir;
}

describe("classifyOpenCodeConfig", () => {
  test("flags a vvoc 1.7.0 document as V1-shaped", () => {
    const result = classifyOpenCodeConfig(VVOC_V1_CONFIG);
    expect(result.shape).toBe("v1");
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  test("treats a native document as native-clean", () => {
    const result = classifyOpenCodeConfig({
      $schema: OPENCODE_SCHEMA_URL,
      default_agent: "vv-controller",
      skills: ["./.vvoc/skills"],
      plugins: ["@osovv/vv-opencode@2.1.2"],
      permissions: [{ action: "edit", resource: "*", effect: "allow" }],
    });
    expect(result.shape).toBe("native-clean");
  });
});

describe("planOpenCodeConfigMigration", () => {
  test("refuses competing replacements even for empty, equal or falsy settings", () => {
    for (const [legacy, native, value] of [
      ["plugin", "plugins", []],
      ["command", "commands", {}],
      ["provider", "providers", {}],
      ["reference", "references", []],
      ["snapshot", "snapshots", false],
      ["attachment", "media", null],
      ["autoshare", "share", false],
      ["autoupdate", "update", false],
    ] as const) {
      for (const input of [
        { [legacy]: value, [native]: value },
        { [native]: "private-value", [legacy]: value },
      ]) {
        const plan = planOpenCodeConfigMigration(input);
        expect(plan.changed).toBe(false);
        expect(plan.document).toEqual(input);
        expect(plan.unmappable).toHaveLength(1);
        expect(plan.unmappable[0]).toContain(`"${legacy}"`);
        expect(plan.unmappable[0]).toContain(`"${native}"`);
        expect(plan.unmappable[0]).not.toContain("private-value");
      }
    }
  });

  test("detects repeated agent targets and canonical provider IDs in either order", () => {
    for (const input of [
      { agents: { a: {} }, agent: { a: {} } },
      { agent: { a: {} }, mode: { a: {} } },
      { agents: { a: {} }, mode: { a: {} } },
      { agents: { a: { prompt: "legacy", system: "native" } } },
      { agent: { a: { system: "native", prompt: "legacy" } } },
      { small_model: "p/x", agents: { title: { model: "p/y" } } },
      { provider: { azure: {}, "azure-cognitive-services": {} } },
      { provider: { "google-vertex-anthropic": {}, "google-vertex": {} } },
    ]) {
      expect(planOpenCodeConfigMigration(input).unmappable).toHaveLength(1);
    }
  });

  test("still merges disjoint agent names without replacing the native title model", () => {
    const plan = planOpenCodeConfigMigration({
      small_model: "vv-role:fast",
      agents: { title: { model: "p/y" } },
      agent: { a: { prompt: "A" } },
      mode: { b: { prompt: "B" } },
    });
    expect(plan.unmappable).toEqual([]);
    expect(plan.document.agents).toEqual({
      title: { model: "p/y" },
      a: { system: "A" },
      b: { system: "B", mode: "primary" },
    });
  });

  test("materializes the vvoc 1.7.0 managed document into the native shape", () => {
    const plan = planOpenCodeConfigMigration(VVOC_V1_CONFIG);
    expect(plan.unmappable).toEqual([]);
    expect(plan.reportOnly).toEqual([]);
    expect(plan.document.$schema).toBe(OPENCODE_SCHEMA_URL);
    expect(plan.document.plugins).toEqual([
      {
        package: "@osovv/vv-opencode@1.7.0",
        options: {
          modelIntent: {
            model: "vv-role:smart",
            smallModel: "vv-role:fast",
            agents: { explore: "vv-role:fast", "vv-controller": "vv-role:smart" },
          },
        },
      },
    ]);
    expect(plan.document.skills).toEqual(["./.vvoc/skills"]);
    expect(plan.document.commands).toEqual({});
    expect(plan.document.permissions).toEqual([
      { action: "apply_patch", resource: "*", effect: "deny" },
    ]);
    expect(plan.document.default_agent).toBe("vv-controller");
    expect("model" in plan.document).toBe(false);
    expect("small_model" in plan.document).toBe(false);
    expect("tools" in plan.document).toBe(false);
    expect("agent" in plan.document).toBe(false);
    expect("plugin" in plan.document).toBe(false);
    expect(plan.document.agents).toEqual({ explore: {}, "vv-controller": {} });
  });

  test("moves mode roles without replacing plugin options or native literals", () => {
    const input = {
      plugins: ["other", ["@osovv/vv-opencode", { enabled: true }]],
      mode: { custom: { model: "vv-role:fast" } },
      model: "p/native",
    };
    const before = structuredClone(input);
    const plan = planOpenCodeConfigMigration(input);
    expect(input).toEqual(before);
    expect(plan.document).toMatchObject({
      plugins: [
        "other",
        {
          package: "@osovv/vv-opencode",
          options: {
            enabled: true,
            modelIntent: {
              agents: { custom: "vv-role:fast" },
            },
          },
        },
      ],
      model: "p/native",
    });
    expect(classifyOpenCodeConfig(plan.document).shape).toBe("native-clean");
  });

  test("rejects ambiguous targets and invalid role references without printing values", () => {
    expect(planOpenCodeConfigMigration({ model: "vv-role:smart", plugins: {} }).unmappable).toEqual(
      ['"plugins" is not an array'],
    );
    for (const input of [
      { model: "vv-role:private", plugins: ["@osovv/vv-opencode", "@osovv/vv-opencode/tui"] },
      { model: "vv-role:private", plugin: [["@osovv/vv-opencode", "private"]] },
      { agent: { explore: { model: "vv-role:private", variant: "high" } } },
      { command: { review: { model: "vv-role:private", variant: "high" } } },
      { small_model: "vv-role:" },
    ]) {
      const { unmappable } = planOpenCodeConfigMigration(input);
      expect(unmappable).toHaveLength(1);
      expect(unmappable.join()).not.toContain("private");
    }
  });

  test("converts a V1 plugin tuple into a package-and-options object", () => {
    const plan = planOpenCodeConfigMigration({
      plugin: [["@osovv/vv-opencode", { enabled: true }]],
    });
    expect(plan.document.plugins).toEqual([
      { package: "@osovv/vv-opencode", options: { enabled: true } },
    ]);
  });

  test("converts agent fields including variant joining and request-body moves", () => {
    const plan = planOpenCodeConfigMigration({
      agent: {
        reviewer: {
          prompt: "Review for correctness.",
          disable: false,
          maxSteps: 5,
          temperature: 0.2,
          model: "anthropic/claude-sonnet-4-5",
          variant: "high",
        },
      },
    });
    expect(plan.document.agents).toEqual({
      reviewer: {
        system: "Review for correctness.",
        disabled: false,
        steps: 5,
        request: { body: { temperature: 0.2 } },
        model: "anthropic/claude-sonnet-4-5#high",
      },
    });
  });

  test("converts command fields including subtask and variant joining", () => {
    const plan = planOpenCodeConfigMigration({
      command: {
        review: {
          template: "Review the changes.",
          subtask: true,
          model: "anthropic/claude-sonnet-4-5",
          variant: "high",
        },
      },
    });
    expect(plan.document.commands).toEqual({
      review: {
        template: "Review the changes.",
        subagent: true,
        model: "anthropic/claude-sonnet-4-5#high",
      },
    });
  });

  test("converts provider shape, canonical IDs, and provider models", () => {
    const plan = planOpenCodeConfigMigration({
      provider: {
        "azure-cognitive-services": {
          npm: "@ai-sdk/openai-compatible",
          api: "https://llm.example.com/v1",
          options: { apiKey: "secret" },
          models: {
            gpt: {
              id: "gpt",
              tool_call: true,
              cache_read: 1,
              cache_write: 2,
              status: "deprecated",
              variants: { high: { reasoningEffort: "high" } },
            },
          },
        },
      },
    });
    expect(plan.document.providers).toEqual({
      azure: {
        package: "aisdk:@ai-sdk/openai-compatible",
        settings: { apiKey: "secret", baseURL: "https://llm.example.com/v1" },
        models: {
          gpt: {
            modelID: "gpt",
            capabilities: { tools: true },
            cache: { read: 1, write: 2 },
            disabled: true,
            variants: [{ id: "high", settings: { reasoningEffort: "high" } }],
          },
        },
      },
    });
  });

  test("converts mcp into servers with disabled inversion, split timeouts, and snake_case OAuth", () => {
    const plan = planOpenCodeConfigMigration({
      mcp: {
        playwright: {
          type: "local",
          command: ["npx", "@playwright/mcp"],
          enabled: true,
          timeout: 30000,
          clientId: "abc",
        },
      },
    });
    expect(plan.document.mcp).toEqual({
      servers: {
        playwright: {
          type: "local",
          command: ["npx", "@playwright/mcp"],
          disabled: false,
          timeout: { catalog: 30000, execution: 30000 },
          client_id: "abc",
        },
      },
    });
  });

  test("converts compaction keep and buffer and simple renames", () => {
    const plan = planOpenCodeConfigMigration({
      compaction: { preserve_recent_tokens: 8000, reserved: 20000, auto: true },
      autoshare: true,
      autoupdate: false,
      snapshot: false,
      reference: { docs: "../docs" },
    });
    expect(plan.document.compaction).toEqual({ keep: { tokens: 8000 }, buffer: 20000, auto: true });
    expect(plan.document.share).toBe("auto");
    expect(plan.document.update).toBe("disable");
    expect(plan.document.snapshots).toBe(false);
    expect(plan.document.references).toEqual({ docs: "../docs" });
  });

  test("reports report-only fields without converting them", () => {
    const plan = planOpenCodeConfigMigration({ enabled_providers: ["anthropic"] });
    expect(plan.reportOnly).toContain('"enabled_providers"');
    expect("enabled_providers" in plan.document).toBe(false);
  });

  test("marks an unmappable permission effect without writing", () => {
    const plan = planOpenCodeConfigMigration({ permission: { edit: 42 } });
    expect(plan.unmappable.length).toBeGreaterThan(0);
  });
});

describe("migrateOpenCodeConfig", () => {
  test("reports all competing sections without creating a backup or rewriting JSONC", async () => {
    const original = `{\n  // retain this\n  "plugin": ["old"], "plugins": ["new"],\n  "command": {}, "commands": {"mine": {"template":"private-value"}}\n}\n`;
    const dir = await makeConfigDir(original);
    try {
      const path = join(dir, "opencode.json");
      const result = await migrateOpenCodeConfig(pathsFor(path));
      expect(result.action).toBe("aborted");
      expect(result.unmappable).toHaveLength(2);
      expect(result.unmappable.join(" ")).not.toContain("private-value");
      expect(result.backupPath).toBeUndefined();
      expect(await readdir(dir)).toEqual(["opencode.json"]);
      expect(await readFile(path, "utf8")).toBe(original);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("project JSONC backup refuses unsafe storage and separates identical filenames", async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-xdg-"));
    const previous = process.env.XDG_DATA_HOME;
    const original = `// private\n${JSON.stringify(VVOC_V1_CONFIG)}\n`;
    const data = join(root, "data");
    try {
      await mkdir(data);
      const backups = new Set<string>();
      for (const project of ["a", "b"]) {
        const cwd = join(root, project);
        await mkdir(join(cwd, ".opencode"), { recursive: true });
        const path = join(cwd, ".opencode", "opencode.jsonc");
        await writeFile(path, original);
        const paths = { ...pathsFor(path), scope: "project" as const, cwd, projectRoot: cwd };
        process.env.XDG_DATA_HOME = cwd;
        await expect(migrateOpenCodeConfig(paths)).rejects.toThrow("Backup location");
        if (project === "a") {
          process.env.XDG_DATA_HOME = data;
          await symlink(cwd, join(data, "vvoc"));
          await expect(migrateOpenCodeConfig(paths)).rejects.toThrow("Unsafe backup");
          await rm(join(data, "vvoc"));
        }
        expect(await readFile(path, "utf8")).toBe(original);
        process.env.XDG_DATA_HOME = data;
        const { backupPath } = await migrateOpenCodeConfig(paths);
        expect(backupPath!.startsWith(data + "/")).toBe(true);
        expect((await stat(backupPath!)).mode & 0o777).toBe(0o600);
        expect(await readFile(backupPath!, "utf8")).toBe(original);
        expect(await readdir(join(cwd, ".opencode"))).toEqual(["opencode.jsonc"]);
        backups.add(join(backupPath!, ".."));
      }
      expect(backups.size).toBe(2);
    } finally {
      if (previous === undefined) delete process.env.XDG_DATA_HOME;
      else process.env.XDG_DATA_HOME = previous;
      await rm(root, { force: true, recursive: true });
    }
  });

  test("replaces the config with a private native document and a timestamped backup", async () => {
    const original = `${JSON.stringify(VVOC_V1_CONFIG, null, 2)}\n`;
    const dir = await makeConfigDir(original);
    const configPath = join(dir, "opencode.json");
    try {
      await chmod(configPath, 0o644);
      const before = await stat(configPath);
      const result = await migrateOpenCodeConfig(pathsFor(configPath));

      expect(result.action).toBe("migrated");
      const migrated = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
      expect(migrated.plugins).toEqual(
        planOpenCodeConfigMigration(VVOC_V1_CONFIG).document.plugins,
      );
      expect(migrated.skills).toEqual(["./.vvoc/skills"]);
      expect("plugin" in migrated).toBe(false);
      expect(classifyOpenCodeConfig(migrated).shape).toBe("native-clean");
      const entries = (await readdir(dir)).sort();
      expect(entries).toEqual([
        "opencode.json",
        expect.stringMatching(/^opencode\.json\.vvoc-backup-\d+$/),
      ]);
      expect(result.backupPath).toBe(join(dir, entries[1]!));
      expect(await readFile(result.backupPath!)).toEqual(Buffer.from(original));
      if (process.platform !== "win32") {
        const after = await stat(configPath);
        expect(after.ino).not.toBe(before.ino);
        expect(after.mode & 0o777).toBe(0o600);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === "win32")(
    "refuses a read-only config after backup without exposing values",
    async () => {
      const original = '{"plugin":["private-value"]}\r\n';
      const dir = await makeConfigDir(original);
      const path = join(dir, "opencode.json");
      try {
        await chmod(path, 0o400);
        const before = await stat(path);
        const error = await migrateOpenCodeConfig(pathsFor(path)).catch((cause: unknown) => cause);
        expect(error).toBeInstanceOf(Error);
        const entries = (await readdir(dir)).sort();
        expect(entries).toEqual([
          "opencode.json",
          expect.stringMatching(/^opencode\.json\.vvoc-backup-\d+$/),
        ]);
        const backup = join(dir, entries[1]!);
        expect(String(error).replaceAll(backup, "")).toMatch(/\bbackup\b/i);
        expect(String(error)).toContain(backup);
        expect(String(error)).not.toContain("private-value");
        expect(await readFile(backup)).toEqual(Buffer.from(original));
        expect(await readFile(path)).toEqual(Buffer.from(original));
        const after = await stat(path);
        expect(after.ino).toBe(before.ino);
        expect(after.mode & 0o777).toBe(0o400);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  test.skipIf(process.platform === "win32")(
    "never installs or removes a substituted staging file",
    async () => {
      const original = JSON.stringify(VVOC_V1_CONFIG);
      const dir = await makeConfigDir(original);
      const path = join(dir, "opencode.json");
      const handle = await open(path);
      const prototype = Object.getPrototypeOf(handle) as typeof handle;
      await handle.close();
      const sync = prototype.sync;
      let replaced: string | undefined;
      const spy = spyOn(prototype, "sync").mockImplementation(async function (this: typeof handle) {
        await sync.call(this);
        const temp = (await readdir(dir)).find((name) => name.endsWith(".tmp"));
        if (!temp) return;
        replaced = join(dir, temp);
        await rename(replaced, join(dir, "moved"));
        await writeFile(replaced, "unrelated file");
      });
      try {
        await expect(migrateOpenCodeConfig(pathsFor(path))).rejects.toThrow("staging file changed");
        expect(await readFile(path, "utf8")).toBe(original);
        expect(await readFile(replaced!, "utf8")).toBe("unrelated file");
        const backup = (await readdir(dir)).find((name) => name.includes(".vvoc-backup-"));
        expect(await readFile(join(dir, backup!), "utf8")).toBe(original);
      } finally {
        spy.mockRestore();
        await rm(dir, { recursive: true, force: true });
      }
    },
  );

  for (const kind of ["hardlink", "symlink"]) {
    test.skipIf(process.platform === "win32")(`refuses a ${kind} before backup`, async () => {
      const original = JSON.stringify(VVOC_V1_CONFIG);
      const dir = await makeConfigDir(original);
      try {
        const target = join(dir, "opencode.json");
        const alias = join(dir, "alias.json");
        if (kind === "hardlink") await link(target, alias);
        else await symlink(target, alias);
        const before = await lstat(alias);
        await expect(migrateOpenCodeConfig(pathsFor(alias))).rejects.toThrow();
        expect((await readdir(dir)).sort()).toEqual(["alias.json", "opencode.json"]);
        expect((await lstat(alias)).ino).toBe(before.ino);
        expect(await readFile(target, "utf8")).toBe(original);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }

  test("is idempotent and writes no second backup", async () => {
    const dir = await makeConfigDir(`${JSON.stringify(VVOC_V1_CONFIG, null, 2)}\n`);
    const configPath = join(dir, "opencode.json");

    expect((await migrateOpenCodeConfig(pathsFor(configPath))).action).toBe("migrated");
    const afterFirst = await readdir(dir);
    const backupsAfterFirst = afterFirst.filter((name) => name.includes(".vvoc-backup-")).length;

    const second = await migrateOpenCodeConfig(pathsFor(configPath));
    expect(second.action).toBe("kept");
    const afterSecond = await readdir(dir);
    expect(afterSecond.filter((name) => name.includes(".vvoc-backup-")).length).toBe(
      backupsAfterFirst,
    );
  });

  test("aborts without writing when a report-only field is present", async () => {
    const original = `${JSON.stringify({ enabled_providers: ["anthropic"] }, null, 2)}\n`;
    const dir = await makeConfigDir(original);
    const configPath = join(dir, "opencode.json");

    const result = await migrateOpenCodeConfig(pathsFor(configPath));

    expect(result.action).toBe("aborted");
    expect(result.reportOnly.length).toBeGreaterThan(0);
    expect(await readFile(configPath, "utf8")).toBe(original);
    expect((await readdir(dir)).some((name) => name.includes(".vvoc-backup-"))).toBe(false);
  });

  test("preserves comments on unchanged keys", async () => {
    const original = [
      "{",
      "  // keep this agent comment",
      '  "default_agent": "vv-controller",',
      '  "plugin": ["@osovv/vv-opencode@1.7.0"]',
      "}",
      "",
    ].join("\n");
    const dir = await makeConfigDir(original);
    const configPath = join(dir, "opencode.json");

    expect((await migrateOpenCodeConfig(pathsFor(configPath))).action).toBe("migrated");
    const migrated = await readFile(configPath, "utf8");
    expect(migrated).toContain("// keep this agent comment");
    expect(migrated).toContain('"plugins"');
  });

  test("reports a legacy tui.json without deleting it", async () => {
    const dir = await makeConfigDir(`${JSON.stringify(VVOC_V1_CONFIG, null, 2)}\n`);
    await writeFile(join(dir, "tui.json"), "{}\n", "utf8");
    const configPath = join(dir, "opencode.json");

    const result = await migrateOpenCodeConfig(pathsFor(configPath));

    expect(result.legacyTuiPaths.length).toBe(1);
    expect(existsSync(join(dir, "tui.json"))).toBe(true);
  });
});
