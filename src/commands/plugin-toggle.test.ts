// FILE: src/commands/plugin-toggle.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Generic v3 entries remain valid after toggling an unrelated plugin.
//   PURPOSE: Verify plugin enable/disable CLI toggles including editor aliases and scoped config preservation.
//   SCOPE: Deterministic assertions for plugin name validation and toggle value. Keep the retired guard out of the known plugin inventory.
//   DEPENDS: [bun:test, src/commands/plugin-toggle.js, src/lib/vvoc-config.ts]
//   LINKS: [M-CLI-PLUGIN-TOGGLE, V-M-CLI-PLUGIN-TOGGLE]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   WEB_TOOLS_PLUGIN_NAME - Canonical web-tools toggle key used by inventory assertions.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-002 - Check CLI aliases preserve saved editor routing.]
//   PREVIOUS: [C-SYSTEMONE-DECISION-BACKEND T-003 - Added the systemone toggle name and updated the inventory count.]
// END_CHANGE_SUMMARY

import { describe, test, expect } from "bun:test";
import { mkdtempSync, mkdirSync } from "node:fs";
import { writeFile, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { disableCommand, enableCommand } from "./plugin-toggle.js";
import { createDefaultVvocConfig } from "../lib/vvoc-config.js";

const WEB_TOOLS_PLUGIN_NAME = "web-tools";

describe("plugin toggle", () => {
  test("PLUGIN_TOGGLE_NAMES contains expected names", async () => {
    const { PLUGIN_TOGGLE_NAMES } = await import("../lib/plugin-toggle-config.js");
    const names: string[] = Array.from(PLUGIN_TOGGLE_NAMES);
    expect(names.includes("guardian")).toBe(true);
    expect(names.includes("secrets-redaction")).toBe(true);
    expect(names).toContain("edit-routing");
    expect(names).not.toContain("hashline-edit");
    expect(names.includes("context")).toBe(true);
    expect(names.includes(WEB_TOOLS_PLUGIN_NAME)).toBe(true);
    expect(names.includes("spec-guard")).toBe(false);
    expect(names.includes("systemone")).toBe(true);
    expect(names.includes("telegram")).toBe(true);
    // The workflow plugin was removed; its toggle must not be a managed choice.
    expect(names.find((name) => name === "workflow")).toBeUndefined();
    expect(names).toContain("context-management");
    expect(names.length).toBe(13);
  });

  test("both editor commands preserve the configured key and rules", async () => {
    const configHome = mkdtempSync(join(tmpdir(), "vvoc-editor-cli-"));
    const path = join(configHome, "vvoc", "vvoc.json");
    const routing = { default: "native", rules: { kimi: "edit" } };
    try {
      mkdirSync(join(configHome, "vvoc"));
      for (const [key, alias] of [
        ["hashline-edit", "edit-routing"],
        ["edit-routing", "hashline-edit"],
      ] as const) {
        const config = createDefaultVvocConfig();
        config.plugins = { [key]: { enabled: true, routing } };
        await writeFile(path, JSON.stringify(config));
        for (const [command, enabled] of [
          [disableCommand, false],
          [enableCommand, true],
        ] as const) {
          await (
            command as { run: (context: { args: Record<string, unknown> }) => Promise<void> }
          ).run({
            args: { plugin: alias, scope: "global", "config-dir": configHome },
          });
          const { plugins } = JSON.parse(await readFile(path, "utf8"));
          expect(plugins[key]).toEqual({ enabled, routing });
          expect(plugins).not.toHaveProperty(alias);
        }
      }
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("an unrelated toggle preserves v3 generic editor settings without injecting routing", async () => {
    const configHome = mkdtempSync(join(tmpdir(), "vvoc-legacy-editor-"));
    const path = join(configHome, "vvoc", "vvoc.json");
    try {
      mkdirSync(join(configHome, "vvoc"));
      for (const key of ["edit-routing", "hashline-edit"]) {
        const entry = { enabled: false, mode: "enforce" };
        await writeFile(
          path,
          JSON.stringify({ ...createDefaultVvocConfig(), plugins: { [key]: entry } }),
        );
        for (const command of [disableCommand, enableCommand]) {
          await (
            command as { run: (context: { args: Record<string, unknown> }) => Promise<void> }
          ).run({
            args: { plugin: "guardian", scope: "global", "config-dir": configHome },
          });
          expect(JSON.parse(await readFile(path, "utf8")).plugins[key]).toEqual(entry);
        }
      }
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("vvoc.json toggle write round-trips", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "vvoc-toggle-cli-"));
    const vvocDir = join(tmpDir, "vvoc");
    mkdirSync(vvocDir, { recursive: true });
    const configPath = join(vvocDir, "vvoc.json");

    const initialConfig = {
      $schema: "https://example.com/schema.json",
      version: 3,
      roles: { default: "openai/gpt-4" },
      guardian: { timeoutMs: 90_000, approvalRiskThreshold: 80, reviewToastDurationMs: 5000 },
      secretsRedaction: {
        secret: "test",
        ttlMs: 3600,
        maxMappings: 100,
        patterns: { keywords: [], regex: [], builtin: [], exclude: [] },
        debug: false,
      },
      presets: {},
    };
    await writeFile(configPath, JSON.stringify(initialConfig, null, 2));

    const config = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
    config.plugins = { guardian: false, "hashline-edit": true };
    await writeFile(configPath, JSON.stringify(config, null, 2));

    const updated = JSON.parse(await readFile(configPath, "utf8")) as Record<string, unknown>;
    const plugins = updated.plugins as Record<string, unknown>;
    expect(plugins.guardian).toBe(false);
    expect(plugins["hashline-edit"]).toBe(true);
  });

  test("disable command with project scope writes project-local toggles only", async () => {
    const configHome = mkdtempSync(join(tmpdir(), "vvoc-toggle-global-"));
    const projectDir = mkdtempSync(join(tmpdir(), "vvoc-toggle-project-"));
    const initialCwd = process.cwd();

    try {
      process.chdir(projectDir);
      await (
        disableCommand as { run: (context: { args: Record<string, unknown> }) => Promise<void> }
      ).run({
        args: { plugin: "guardian", scope: "project", "config-dir": configHome },
      });

      const local = JSON.parse(await readFile(join(projectDir, ".vvoc", "vvoc.json"), "utf8")) as {
        plugins?: Record<string, boolean>;
      };
      expect(local.plugins?.guardian).toBe(false);
      await expect(readFile(join(configHome, "vvoc", "vvoc.json"), "utf8")).rejects.toBeDefined();
    } finally {
      process.chdir(initialCwd);
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});
