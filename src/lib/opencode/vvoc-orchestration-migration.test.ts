// FILE: src/lib/opencode/vvoc-orchestration-migration.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify targeted migration and cancellation on content or file identity drift before VVOC configuration writes.
//   SCOPE: Root-only, preset-only, mixed, absent, invalid-JSON, backup-content, formatting preservation, and idempotent second-run cases over isolated temp directories. Cover obsolete-key removal, backup safety, invalid inputs, preservation and idempotence.
//   DEPENDS: [bun:test, node:fs, node:fs/promises, node:os, node:path, src/lib/vvoc-config.ts, src/lib/opencode/vvoc-orchestration-migration.ts]
//   LINKS: [M-CLI-CONFIG, V-M-CLI-CONFIG]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   withConfigDir - Runs one test body against an isolated temp config directory.
//   [test scenarios] - Migration behavior is expressed through module-level tests.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-STAGED-MIGRATION T-001 - Check replacement by a different file carrying identical bytes.]
// END_CHANGE_SUMMARY

import { expect, spyOn, test } from "bun:test";
import { renameSync, writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDefaultVvocConfig } from "../vvoc-config.js";
import { migrateVvocConfig } from "./vvoc-orchestration-migration.js";

async function withConfigDir(
  fn: (paths: { configDir: string; configPath: string }) => Promise<void>,
): Promise<void> {
  const configDir = await mkdtemp(join(tmpdir(), "vvoc-orchestration-migration-"));
  try {
    const vvocDir = join(configDir, "vvoc");
    await mkdir(vvocDir, { recursive: true });
    await fn({ configDir, configPath: join(vvocDir, "vvoc.json") });
  } finally {
    await rm(configDir, { recursive: true, force: true });
  }
}

test("removes a root orchestration section and preserves every other key", async () => {
  await withConfigDir(async ({ configPath }) => {
    const original =
      JSON.stringify(
        {
          ...createDefaultVvocConfig(),
          orchestration: { profile: "balanced" },
          plugins: { workflow: true },
        },
        null,
        2,
      ) + "\n";
    await writeFile(configPath, original, "utf8");

    const outcome = await migrateVvocConfig([{ vvocConfigPath: configPath }], "sync");

    expect(outcome.migrated).toHaveLength(1);
    expect(outcome.migrated[0]?.sections).toEqual(["orchestration"]);
    const migrated = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
    expect(migrated).not.toHaveProperty("orchestration");
    expect(migrated.roles).toEqual(createDefaultVvocConfig().roles);
    expect(migrated.plugins).toEqual({ workflow: true });
    expect(await readFile(outcome.migrated[0]!.backupPath, "utf8")).toBe(original);
  });
});

test("removes per-preset orchestration sections and keeps preset roles", async () => {
  await withConfigDir(async ({ configPath }) => {
    const original =
      JSON.stringify(
        {
          ...createDefaultVvocConfig(),
          presets: {
            custom: { agents: { default: "prov/m" }, orchestration: { profile: "delegated" } },
            untouched: { agents: { fast: "prov/f" } },
          },
          plugins: {},
        },
        null,
        2,
      ) + "\n";
    await writeFile(configPath, original, "utf8");

    const outcome = await migrateVvocConfig([{ vvocConfigPath: configPath }], "sync");

    expect(outcome.migrated[0]?.sections).toEqual(["presets.custom.orchestration"]);
    const migrated = JSON.parse(await readFile(configPath, "utf8")) as {
      presets: Record<string, Record<string, unknown>>;
    };
    expect(migrated.presets.custom).toEqual({ agents: { default: "prov/m" } });
    expect(migrated.presets.untouched).toEqual({ agents: { fast: "prov/f" } });
  });
});

test("reports a document without orchestration as unchanged and writes no backup", async () => {
  await withConfigDir(async ({ configPath }) => {
    const original = JSON.stringify(createDefaultVvocConfig(), null, 2) + "\n";
    await writeFile(configPath, original, "utf8");

    const outcome = await migrateVvocConfig([{ vvocConfigPath: configPath }], "sync");

    expect(outcome.migrated).toHaveLength(0);
    expect(outcome.unchanged).toEqual([configPath]);
    expect(await readFile(configPath, "utf8")).toBe(original);
    const entries = await readdir(join(configPath, ".."));
    expect(entries.filter((name) => name.includes("vvoc-backup"))).toEqual([]);
  });
});

test("preserves untouched formatting while removing the section", async () => {
  await withConfigDir(async ({ configPath }) => {
    const current = createDefaultVvocConfig();
    const original =
      JSON.stringify({ ...current, orchestration: { profile: "balanced" } }, null, 4) + "\n";
    await writeFile(configPath, original, "utf8");

    const outcome = await migrateVvocConfig([{ vvocConfigPath: configPath }], "sync");

    expect(outcome.migrated[0]?.sections).toEqual(["orchestration"]);
    const migrated = await readFile(configPath, "utf8");
    expect(migrated).not.toContain("orchestration");
    expect(migrated).toContain('    "version": 3,');
    expect(migrated).toContain(`        "default": "${current.roles.default}"`);
    expect(JSON.parse(migrated)).toEqual(JSON.parse(JSON.stringify(current)));
  });
});

test("leaves invalid JSON untouched so strict validation fails loudly", async () => {
  await withConfigDir(async ({ configPath }) => {
    const original = '{ "version": 3, "orchestration": { "profile": "balanced" }, }\n';
    await writeFile(configPath, original, "utf8");

    await expect(migrateVvocConfig([{ vvocConfigPath: configPath }], "sync")).rejects.toThrow(
      "JSON",
    );
    expect(await readFile(configPath, "utf8")).toBe(original);
  });
});

test("a second pass is a no-op and deduplicates repeated paths", async () => {
  await withConfigDir(async ({ configPath }) => {
    const original =
      JSON.stringify(
        { ...createDefaultVvocConfig(), orchestration: { profile: "balanced" } },
        null,
        2,
      ) + "\n";
    await writeFile(configPath, original, "utf8");

    const first = await migrateVvocConfig(
      [{ vvocConfigPath: configPath }, { vvocConfigPath: configPath }],
      "sync",
    );
    expect(first.migrated).toHaveLength(1);
    const afterFirst = await readFile(configPath, "utf8");

    const second = await migrateVvocConfig([{ vvocConfigPath: configPath }], "sync");
    expect(second.migrated).toHaveLength(0);
    expect(await readFile(configPath, "utf8")).toBe(afterFirst);
  });
});

for (const value of [false, true, { enabled: false }, { mode: "warn" }, { mode: "enforce" }]) {
  test(`migrates plugins.spec-guard=${JSON.stringify(value)} without touching other modes`, async () => {
    await withConfigDir(async ({ configPath }) => {
      const current = {
        ...createDefaultVvocConfig(),
        plugins: { other: { enabled: false, mode: "warn" }, "spec-guard-extra": true },
      };
      const original =
        JSON.stringify(
          { ...current, plugins: { ...current.plugins, "spec-guard": value }, orchestration: {} },
          null,
          2,
        ) + "\n";
      await writeFile(configPath, original);
      const paths = [{ vvocConfigPath: configPath }];
      const { migrated } = await migrateVvocConfig(paths, "setup");
      expect(migrated).toHaveLength(1);
      const backup = migrated[0]!.backupPath;
      expect(migrated[0]!.sections).toEqual(["plugins.spec-guard", "orchestration"]);
      expect(await readFile(backup, "utf8")).toBe(original);
      expect((await stat(backup)).mode & 0o077).toBe(0);
      expect(JSON.parse(await readFile(configPath, "utf8"))).toEqual(
        JSON.parse(JSON.stringify(current)),
      );
      expect((await migrateVvocConfig(paths, "sync")).migrated).toHaveLength(0);
      expect(await readdir(join(configPath, ".."))).toHaveLength(2);
    });
  });
}

test("refuses ambiguous, linked or invalid second input before a first backup", async () => {
  await withConfigDir(async ({ configPath }) => {
    const original = JSON.stringify({
      ...createDefaultVvocConfig(),
      plugins: { "spec-guard": false },
    });
    await writeFile(configPath, original);
    const second = configPath + ".second";
    const run = () =>
      migrateVvocConfig([{ vvocConfigPath: configPath }, { vvocConfigPath: second }], "sync");
    for (const bad of [
      original.replace('"spec-guard":false', '"spec-guard":true,"spec-guard":false'),
      original.slice(0, -2),
      original.replace('"version":3', '"version":2'),
    ]) {
      await writeFile(second, bad);
      await expect(run()).rejects.toThrow(second);
      expect(await readFile(second, "utf8")).toBe(bad);
    }
    await rm(second);
    await symlink(configPath, second);
    await expect(run()).rejects.toThrow("link");
    expect(await readFile(configPath, "utf8")).toBe(original);
    expect(await readdir(join(configPath, ".."))).toHaveLength(2);
  });
});

test("a concurrent edit prevents the second replacement and reports recovery paths, not values", async () => {
  await withConfigDir(async ({ configPath }) => {
    const text = JSON.stringify({
      ...createDefaultVvocConfig(),
      plugins: { "spec-guard": { mode: "warn" } },
    });
    const second = configPath + ".second";
    await writeFile(configPath, text);
    await writeFile(second, text);
    const messages: string[] = [];
    const failure = await migrateVvocConfig(
      [{ vvocConfigPath: configPath }, { vvocConfigPath: second }],
      "sync",
      (message) => {
        messages.push(message);
        writeFileSync(second, "concurrent-private-edit");
      },
    ).then(
      () => "",
      (error) => String(error),
    );
    expect(failure).toContain("original changed");
    expect(failure).toContain(`Changed: ${configPath}.`);
    expect(failure).toContain(second + ".vvoc-backup-");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("plugins.spec-guard");
    expect(failure + messages.join("")).not.toContain("concurrent-private-edit");
    expect(await readFile(second, "utf8")).toBe("concurrent-private-edit");
    const files = await readdir(join(configPath, ".."));
    expect(files.filter((n) => n.includes("vvoc-backup"))).toHaveLength(2);
    expect(files.some((n) => n.endsWith(".tmp"))).toBe(false);
  });
});

test("a replacement with identical bytes still invalidates the second backup identity", async () => {
  await withConfigDir(async ({ configPath }) => {
    const text = JSON.stringify({ ...createDefaultVvocConfig(), orchestration: {} });
    const second = configPath + ".second";
    const replacement = configPath + ".replacement";
    for (const path of [configPath, second, replacement]) await writeFile(path, text);
    const before = await stat(replacement);
    await expect(
      migrateVvocConfig([{ vvocConfigPath: configPath }, { vvocConfigPath: second }], "sync", () =>
        renameSync(replacement, second),
      ),
    ).rejects.toThrow("original changed during migration");
    expect((await stat(second)).ino).toBe(before.ino);
    expect(await readFile(second, "utf8")).toBe(text);
    expect((await readdir(join(configPath, ".."))).some((n) => n.endsWith(".tmp"))).toBe(false);
  });
});

test("a backup collision never clobbers the backup or mutates either scope", async () => {
  await withConfigDir(async ({ configPath }) => {
    const text = JSON.stringify({ ...createDefaultVvocConfig(), plugins: { "spec-guard": true } });
    const second = configPath + ".second";
    const collision = second + ".vvoc-backup-123456";
    await writeFile(configPath, text);
    await writeFile(second, text);
    await writeFile(collision, "existing");
    const clock = spyOn(Date, "now").mockReturnValue(123456);
    try {
      await expect(
        migrateVvocConfig([{ vvocConfigPath: configPath }, { vvocConfigPath: second }], "sync"),
      ).rejects.toThrow("backup");
    } finally {
      clock.mockRestore();
    }
    expect(await readFile(collision, "utf8")).toBe("existing");
    expect(await readFile(configPath, "utf8")).toBe(text);
    expect(await readFile(second, "utf8")).toBe(text);
  });
});
