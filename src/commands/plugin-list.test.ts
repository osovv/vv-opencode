// FILE: src/commands/plugin-list.test.ts
// VERSION: 0.4.0
// START_MODULE_CONTRACT
//   PURPOSE: Tests for M-CLI-PLUGIN-LIST - OpenCode plugin listing.
//   SCOPE: Native string and object inventory, no option disclosure, removal selectors, legacy listing, canonical toggles, table rendering and empty state.
//   DEPENDS: [src/commands/plugin-list.ts]
//   LINKS: [M-CLI-PLUGIN-LIST, V-M-CLI-PLUGIN-LIST]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   captureStdout - Captures plugin-list output for assertions.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-002 - Check legacy config appears under one public name.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  loadVvocPluginToggles,
  listPlugins,
  parsePluginSpecifier,
  renderPluginTable,
  type PluginEntry,
} from "./plugin-list.js";
import { createDefaultVvocConfig, renderVvocConfig } from "../lib/vvoc-config.js";

test("parsePluginSpecifier - npm package plugin", () => {
  const result = parsePluginSpecifier("@osovv/vv-opencode");
  expect(result.name).toBe("@osovv/vv-opencode");
  expect(result.source).toBe("@osovv/vv-opencode");
  expect(result.enabled).toBe(true);
});

test("parsePluginSpecifier - file-based plugin", () => {
  const result = parsePluginSpecifier("/path/to/local/plugin");
  expect(result.name).toBe("plugin");
  expect(result.source).toBe("/path/to/local/plugin");
  expect(result.enabled).toBe(true);
});

test("parsePluginSpecifier - scoped npm package", () => {
  const result = parsePluginSpecifier("@anthropic/anthropic-sdk");
  expect(result.name).toBe("@anthropic/anthropic-sdk");
  expect(result.source).toBe("@anthropic/anthropic-sdk");
  expect(result.enabled).toBe(true);
});

test("parsePluginSpecifier - disabled plugin with hash prefix", () => {
  const result = parsePluginSpecifier("#@osovv/vv-opencode");
  expect(result.name).toBe("@osovv/vv-opencode");
  expect(result.source).toBe("@osovv/vv-opencode");
  expect(result.enabled).toBe(false);
});

test("parsePluginSpecifier - disabled file-based plugin", () => {
  const result = parsePluginSpecifier("#./my-plugin");
  expect(result.name).toBe("my-plugin");
  expect(result.source).toBe("./my-plugin");
  expect(result.enabled).toBe(false);
});

test("parsePluginSpecifier - github shorthand", () => {
  const result = parsePluginSpecifier("github:owner/repo");
  expect(result.name).toBe("repo");
  expect(result.source).toBe("github:owner/repo");
  expect(result.enabled).toBe(true);
});

test("parsePluginSpecifier - npm package with version", () => {
  const result = parsePluginSpecifier("@osovv/vv-opencode@0.4.0");
  expect(result.name).toBe("@osovv/vv-opencode");
  expect(result.source).toBe("@osovv/vv-opencode@0.4.0");
  expect(result.enabled).toBe(true);
});

describe("renderPluginTable", () => {
  test("renders empty state", () => {
    const output = captureStdout(() => renderPluginTable([]));
    expect(output).toContain("No plugins configured.");
  });

  test("renders single plugin", () => {
    const plugins: PluginEntry[] = [
      { name: "@osovv/vv-opencode", source: "@osovv/vv-opencode", enabled: true },
    ];
    const output = captureStdout(() => renderPluginTable(plugins));
    expect(output).toContain("@osovv/vv-opencode");
    expect(output).toContain("enabled");
  });

  test("renders disabled plugin", () => {
    const plugins: PluginEntry[] = [
      { name: "@osovv/vv-opencode", source: "@osovv/vv-opencode", enabled: false },
    ];
    const output = captureStdout(() => renderPluginTable(plugins));
    expect(output).toContain("disabled");
  });

  test("renders multiple plugins with columns aligned", () => {
    const plugins: PluginEntry[] = [
      { name: "@osovv/vv-opencode", source: "@osovv/vv-opencode", enabled: true },
      { name: "my-plugin", source: "./my-plugin", enabled: true },
      { name: "@org/pkg", source: "@org/pkg", enabled: false },
    ];
    const output = captureStdout(() => renderPluginTable(plugins));
    expect(output).toContain("@osovv/vv-opencode");
    expect(output).toContain("./my-plugin");
    expect(output).toContain("@org/pkg");
    expect(output).toContain("enabled");
    expect(output).toContain("disabled");
  });
});

test("effective plugin listing uses project OpenCode and matching project vvoc toggles", async () => {
  const projectDir = await mkdtemp(join(tmpdir(), "vvoc-plugin-list-project-"));
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-plugin-list-global-"));

  try {
    await mkdir(join(projectDir, ".opencode"), { recursive: true });
    await mkdir(join(projectDir, ".vvoc"), { recursive: true });
    await writeFile(
      join(projectDir, ".opencode", "opencode.json"),
      JSON.stringify({ plugin: ["@osovv/vv-opencode"] }, null, 2) + "\n",
      "utf8",
    );
    await writeFile(
      join(projectDir, ".vvoc", "vvoc.json"),
      renderVvocConfig({
        ...createDefaultVvocConfig(),
        plugins: { "hashline-edit": { enabled: false }, guardian: false },
      }),
      "utf8",
    );

    const plugins = await listPlugins("effective", projectDir, configHome);
    const toggles = await loadVvocPluginToggles("effective", projectDir, configHome);

    expect(plugins.map((plugin) => plugin.name)).toEqual(["@osovv/vv-opencode"]);
    expect(toggles?.guardian).toBe(false);
    expect(toggles?.["edit-routing"]).toBe(false);
    expect(toggles).not.toHaveProperty("hashline-edit");
    await writeFile(
      join(projectDir, ".opencode", "opencode.json"),
      JSON.stringify({
        plugins: [
          { package: "@osovv/vv-opencode@3.0.0", options: { private: "DO_NOT_PRINT" } },
          "other",
          "-opencode.tool.*",
        ],
      }),
    );
    const native = await listPlugins("effective", projectDir, configHome);
    expect(native.map(({ name, enabled }) => [name, enabled])).toEqual([
      ["@osovv/vv-opencode", true],
      ["other", true],
      ["opencode.tool.*", false],
    ]);
    const output = captureStdout(() => renderPluginTable(native, toggles));
    expect(output).toMatch(/edit-routing\s+disabled/);
    expect(output).not.toContain("DO_NOT_PRINT");
  } finally {
    await rm(projectDir, { recursive: true, force: true });
    await rm(configHome, { recursive: true, force: true });
  }
});

function captureStdout(fn: () => void): string {
  const chunks: string[] = [];
  const originalConsoleLog = console.log;
  console.log = (...args: unknown[]) => {
    chunks.push(args.map((a) => String(a)).join(" ") + "\n");
  };
  try {
    fn();
  } finally {
    console.log = originalConsoleLog;
  }
  return chunks.join("");
}
