import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolvePaths, syncVvocConfig, writeGuardianConfig } from "../opencode.js";
import {
  createDefaultVvocConfig,
  VVOC_CONFIG_SCHEMA_URL,
  VVOC_CONFIG_VERSION,
  type VvocConfig,
} from "../vvoc-config.js";
import { updateVvocConfigDocument } from "./vvoc-config-io.js";

async function seedDocument(
  configHome: string,
  build: (config: VvocConfig) => VvocConfig,
): Promise<{ configPath: string; text: string }> {
  const paths = await resolvePaths({
    scope: "global",
    cwd: "/workspace/project",
    configDir: configHome,
  });
  await mkdir(join(configHome, "vvoc"), { recursive: true });
  const text = `${JSON.stringify(build(createDefaultVvocConfig()), null, 2)}\n`;
  await writeFile(paths.vvocConfigPath, text, "utf8");
  return { configPath: paths.vvocConfigPath, text };
}

describe("vvoc config document boundary", () => {
  test("a no-op preserves formatting and a concurrent edit wins over a stale write", async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-stale-write-"));
    try {
      const path = join(root, "vvoc.json");
      const paths = { vvocConfigPath: path };
      const original = JSON.stringify(createDefaultVvocConfig());
      await writeFile(path, original);
      expect((await syncVvocConfig(paths)).action).toBe("kept");
      expect(await readFile(path, "utf8")).toBe(original);
      const replacement = `${original}\n`;
      await expect(
        updateVvocConfigDocument(paths, (config) => {
          writeFileSync(path, replacement);
          config.plugins.guardian = false;
        }),
      ).rejects.toThrow("original changed");
      expect(await readFile(path, "utf8")).toBe(replacement);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  test("fresh install materializes only the editable plugin defaults", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-io-fresh-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      expect((await syncVvocConfig(paths)).action).toBe("created");

      const raw = JSON.parse(await readFile(paths.vvocConfigPath, "utf8")) as VvocConfig;
      expect(raw.version).toBe(VVOC_CONFIG_VERSION);
      expect(raw).not.toHaveProperty("decisionAnalytics");
      expect(raw.$schema).toBe(VVOC_CONFIG_SCHEMA_URL);
      expect(raw.plugins["edit-routing"]).toMatchObject({
        enabled: true,
        routing: { default: "hashline_edit" },
      });
      expect(raw.plugins["peak-hours"]).toMatchObject({
        enabled: true,
        mode: "soft",
        graceActiveSessions: true,
      });
      expect(raw.plugins).not.toHaveProperty("tool-history-compaction");
      // Non-materialized managed toggles stay booleans.
      expect(raw.plugins["context-management"]).toBe(true);

      expect((await syncVvocConfig(paths)).action).toBe("kept");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("sync refreshes the schema and managed presets without injecting plugin defaults", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-io-sync-"));

    try {
      const { configPath } = await seedDocument(configHome, (config) => ({
        ...config,
        $schema: "https://example.com/previous-vvoc-schema.json",
        decisionModel: false,
        decisionAnalytics: false,
        plugins: { guardian: false, "edit-routing": true, "peak-hours": true },
        presets: {
          custom: { description: "user preset", agents: { custom: "openai/gpt-5.4-mini" } },
        },
      }));

      expect(
        (
          await syncVvocConfig(
            await resolvePaths({
              scope: "global",
              cwd: "/workspace/project",
              configDir: configHome,
            }),
          )
        ).action,
      ).toBe("updated");

      const raw = JSON.parse(await readFile(configPath, "utf8")) as VvocConfig;
      expect(raw.$schema).toBe(VVOC_CONFIG_SCHEMA_URL);
      expect(raw.decisionModel).toBe(false);
      await syncVvocConfig(
        await resolvePaths({ scope: "global", cwd: "/workspace/project", configDir: configHome }),
      );
      expect(JSON.parse(await readFile(configPath, "utf8"))).toEqual(raw);
      expect(raw.decisionAnalytics).toBe(false);
      // Existing minimal entries are left exactly as the user wrote them.
      expect(raw.plugins).toEqual({ guardian: false, "edit-routing": true, "peak-hours": true });
      expect(raw.presets.custom?.agents.custom).toBe("openai/gpt-5.4-mini");
      expect(raw.presets["vv-codex"]).toBeDefined();
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("an update preserves unrelated sections, custom presets, and plugin policy", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-io-preserve-"));

    try {
      const routing = { default: "native", rules: { kimi: "edit" } } as const;
      const { configPath } = await seedDocument(configHome, (config) => ({
        ...config,
        decisionModel: "openai/gpt-5.4",
        web: { search: { provider: "exa", apiKey: "${EXA_API_KEY}" } },
        guardian: { ...config.guardian, model: "anthropic/claude-sonnet-4-5" },
        plugins: {
          "edit-routing": { enabled: false, routing },
          "context-management": { enabled: true, idleCompaction: false },
        },
        presets: {
          ...config.presets,
          "vv-codex": { ...config.presets["vv-codex"]!, description: "user-tuned preset" },
          custom: { description: "user preset", agents: { custom: "openai/gpt-5.4-mini" } },
        },
      }));
      const before = JSON.parse(await readFile(configPath, "utf8")) as VvocConfig;

      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      const result = await writeGuardianConfig(paths, { timeoutMs: 123_456 }, { merge: true });
      expect(result.action).toBe("updated");

      const after = JSON.parse(await readFile(configPath, "utf8")) as VvocConfig;
      expect(after.guardian.timeoutMs).toBe(123_456);
      expect(after.guardian.model).toBe("anthropic/claude-sonnet-4-5");
      expect(after.decisionModel).toBe(before.decisionModel);
      expect(after.web).toEqual(before.web);
      expect(after.presets).toEqual(before.presets);
      expect(after.plugins).toEqual(before.plugins);
      expect(after.roles).toEqual(before.roles);

      // A repeated merge with the same values is a clean no-op.
      expect(
        (await writeGuardianConfig(paths, { timeoutMs: 123_456 }, { merge: true })).action,
      ).toBe("kept");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("an invalid source document is rejected before the mutation runs", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-io-invalid-"));

    try {
      const { configPath, text } = await seedDocument(configHome, (config) => ({
        ...config,
        version: VVOC_CONFIG_VERSION - 1,
      }));
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      let mutated = false;
      await expect(
        updateVvocConfigDocument(paths, (config) => {
          mutated = true;
          config.roles.default = "openai/gpt-5.4";
        }),
      ).rejects.toThrow(/version/);

      expect(mutated).toBe(false);
      expect(await readFile(configPath, "utf8")).toBe(text);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("an invalid mutation is rejected before the file is written", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-io-invalid-mutation-"));

    try {
      const { configPath, text } = await seedDocument(configHome, (config) => config);
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      await expect(
        updateVvocConfigDocument(paths, (config) => {
          config.roles["Not-A-Role"] = "openai/gpt-5.4";
        }),
      ).rejects.toThrow(/roles/);

      expect(await readFile(configPath, "utf8")).toBe(text);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});
