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
    expect(names.includes("systemone")).toBe(false);
    expect(names.includes("telegram")).toBe(true);
    // The workflow plugin was removed; its toggle must not be a managed choice.
    expect(names.find((name) => name === "workflow")).toBeUndefined();
    expect(names).toContain("context-management");
    expect(names.length).toBe(10);
  });

  test("both editor commands preserve the configured key and rules", async () => {
    const configHome = mkdtempSync(join(tmpdir(), "vvoc-editor-cli-"));
    const path = join(configHome, "vvoc", "vvoc.json");
    const routing = { default: "native", rules: { kimi: "edit" } } as const;
    try {
      mkdirSync(join(configHome, "vvoc"));
      const key = "edit-routing";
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
          args: { plugin: key, scope: "global", "config-dir": configHome },
        });
        const { plugins } = JSON.parse(await readFile(path, "utf8"));
        expect(plugins[key]).toEqual({ enabled, routing });
        expect(plugins).not.toHaveProperty("hashline-edit");
      }
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("invalid profiles cannot be rewritten by unrelated toggle commands", async () => {
    const configHome = mkdtempSync(join(tmpdir(), "vvoc-invalid-"));
    const path = join(configHome, "vvoc", "vvoc.json");
    try {
      mkdirSync(join(configHome, "vvoc"));
      const original = JSON.stringify({
        ...createDefaultVvocConfig(),
        plugins: { "peak-hours": { mode: "warn" } },
      });
      await writeFile(path, original);
      await expect(
        (
          disableCommand as { run: (input: { args: Record<string, unknown> }) => Promise<void> }
        ).run({ args: { plugin: "guardian", scope: "global", "config-dir": configHome } }),
      ).rejects.toThrow();
      expect(await readFile(path, "utf8")).toBe(original);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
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
