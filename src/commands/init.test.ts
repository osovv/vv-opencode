// FILE: src/commands/init.test.ts
// VERSION: 0.10.3
// START_MODULE_CONTRACT
//   PURPOSE: Verify project initialization on the verified OpenCode host, preservation and reporting of custom prompts, exact native agent inventory, confirmation boundaries and defaults-only global batch reruns including linked client isolation.
//   SCOPE: Non-interactive init path, local project runtime/TUI config layers, managed agent/skill scaffolding, canonical config scaffolding, global side-effect guards, and idempotent re-run handling. Manage only native skills and report shadow risks without replacing foreign assets. Check confirmation and cancellation before migrating Spec Guard.
//   DEPENDS: [src/commands/init.ts, @clack/prompts, node:fs/promises, src/lib/vvoc-config.ts]
//   LINKS: [M-CLI-INIT, V-M-CLI-INIT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   SUPPORTED_RUNTIME - Runtime inspector fixture reporting the supported OpenCode host window.
//   [test scenarios] - Init behavior coverage is expressed through module-level tests.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-OWNERSHIP-CACHE T-003 - Check fresh batch setup with a preexisting controller.]
// END_CHANGE_SUMMARY

import { describe, expect, spyOn, test } from "bun:test";
import * as p from "@clack/prompts";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { parse } from "jsonc-parser";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInit } from "./init.js";
import {
  createDefaultVvocConfig,
  parseVvocConfigText,
  VVOC_CONFIG_SCHEMA_URL,
  VVOC_CONFIG_VERSION,
} from "../lib/vvoc-config.js";
import { resolvePaths, SUPPORTED_OPENCODE_VERSION_RANGE } from "../lib/opencode.js";

const SUPPORTED_RUNTIME = async () => ({
  version: "2.5.1",
  supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
  versionSupported: true,
});

test("fresh batch init preserves and reports a preexisting custom controller", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "vvoc-custom-init-"));
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    const options = { cwd, configDir: join(cwd, "cfg"), scope: "project" as const };
    const paths = await resolvePaths(options);
    const controller = join(paths.managedAgentsDirPath, "vv-controller.md");
    await mkdir(paths.managedAgentsDirPath, { recursive: true });
    await writeFile(controller, "custom instructions\n");
    await runInit({ ...options, nonInteractive: true, inspectRuntime: SUPPORTED_RUNTIME });
    expect(await readFile(controller, "utf8")).toBe("custom instructions\n");
    expect(
      warn.mock.calls.flat().filter((line) => String(line).includes(`Skipped ${controller}`)),
    ).toHaveLength(1);
    expect(await readdir(paths.managedAgentsDirPath)).toContain("vv-reviewer.md");
    expect(await readdir(paths.vvocBaseDir)).toContain("vvoc.json");
  } finally {
    warn.mockRestore();
    await rm(cwd, { force: true, recursive: true });
  }
});

test("configured global batch init adds only missing defaults without repinning or reinstalling", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "vvoc-existing-init-"));
  const configDir = join(cwd, "cfg");
  const options = {
    scope: "global" as const,
    cwd,
    configDir,
    nonInteractive: true,
    inspectRuntime: SUPPORTED_RUNTIME,
  };
  try {
    const server = join(configDir, "opencode");
    const path = join(server, "opencode.jsonc");
    const prompt = join(server, "agents", "vv-controller.md");
    const client = join(server, "cli.json");
    const settings = join(configDir, "vvoc", "vvoc.json");
    await mkdir(join(server, "agents"), { recursive: true });
    await mkdir(join(configDir, "vvoc"));
    const pin = "@osovv/vv-opencode@2.1.2";
    const registration = { package: pin, options: { custom: true } };
    const clientText = JSON.stringify({ plugins: [pin] });
    const settingsText = JSON.stringify(createDefaultVvocConfig());
    await writeFile(client, clientText);
    await writeFile(settings, settingsText);
    await writeFile(prompt, "custom instructions");
    for (const [selectors, missing] of [
      [
        ["opencode.tool.automation", "-opencode.tool.classify"],
        [
          "-opencode.prompt.identity",
          "-opencode.tool.image-generate",
          "-opencode.tool.video-generate",
        ],
      ],
      [["opencode.tool.*"], ["-opencode.prompt.identity"]],
      [["*"], []],
    ]) {
      const entries = [registration, ...selectors];
      const before = `{\n  "plugins": [\n    // keep the pin\n    ${entries.map((item) => JSON.stringify(item)).join(",\n    ")}\n  ]\n}\n`;
      await writeFile(path, before);
      await runInit(options);
      const after = await readFile(path, "utf8");
      expect(parse(after)).toEqual({ plugins: [...entries, ...missing] });
      expect(after).toContain("// keep the pin");
      if (!missing.length) expect(after).toBe(before);
      await runInit(options);
      expect(await readFile(path, "utf8")).toBe(after);
      expect(await readFile(prompt, "utf8")).toBe("custom instructions");
      expect(await readFile(client, "utf8")).toBe(clientText);
      expect(await readFile(settings, "utf8")).toBe(settingsText);
      expect((await readdir(server)).sort()).toEqual(["agents", "cli.json", "opencode.jsonc"]);
    }
    const unchanged = await readFile(path, "utf8");
    await chmod(path, 0o400);
    try {
      await runInit(options);
      expect(await readFile(path, "utf8")).toBe(unchanged);
    } finally {
      await chmod(path, 0o600);
    }
    for (const createLink of [symlink, link]) {
      await rm(path);
      await createLink(client, path);
      await expect(runInit(options)).rejects.toThrow("linked");
      expect(await readFile(client, "utf8")).toBe(clientText);
    }
    await rm(path);
    await rm(client);
    await writeFile(path, clientText);
    await symlink(path, client);
    await expect(runInit(options)).rejects.toThrow("linked");
    expect(await readFile(client, "utf8")).toBe(clientText);
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
});

test("interactive init defers migration until overwrite is confirmed", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "vvoc-confirm-init-"));
  const options = {
    scope: "project" as const,
    cwd,
    configDir: join(cwd, "cfg"),
    inspectRuntime: SUPPORTED_RUNTIME,
  };
  const select = spyOn(p, "select").mockResolvedValue("project");
  const confirm = spyOn(p, "confirm").mockResolvedValue(false);
  const data = await mkdtemp(join(tmpdir(), "vvoc-init-data-"));
  const previous = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = data;
  try {
    await runInit({ ...options, nonInteractive: true });
    const paths = await resolvePaths(options);
    const cfg = JSON.parse(await readFile(paths.vvocConfigPath, "utf8"));
    cfg.plugins["spec-guard"] = false;
    const before = JSON.stringify(cfg);
    await writeFile(paths.vvocConfigPath, before);
    await runInit({ ...options, nonInteractive: false });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(await readFile(paths.vvocConfigPath, "utf8")).toBe(before);
    expect((await readdir(paths.vvocBaseDir)).some((n) => n.includes("vvoc-backup"))).toBe(false);
    confirm.mockResolvedValue(true);
    await runInit({ ...options, nonInteractive: false });
    expect(JSON.parse(await readFile(paths.vvocConfigPath, "utf8")).plugins).not.toHaveProperty(
      "spec-guard",
    );
    const backups = (await readdir(data, { recursive: true })).filter((n) =>
      n.includes("vvoc-backup"),
    );
    expect(backups).toHaveLength(1);
    expect(await readFile(join(data, backups[0]!), "utf8")).toBe(before);
  } finally {
    if (previous === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = previous;
    await rm(data, { force: true, recursive: true });
    select.mockRestore();
    confirm.mockRestore();
    await rm(cwd, { force: true, recursive: true });
  }
});

test("resolvePaths - global scope resolves correctly", async () => {
  const result = await resolvePaths({ scope: "global", cwd: "/tmp/test" });
  expect(result.scope).toBe("global");
});

test("resolvePaths - project scope resolves correctly", async () => {
  const result = await resolvePaths({
    scope: "project",
    cwd: "/tmp/test",
    configDir: "/tmp/vvoc-config-home",
  });
  expect(result.scope).toBe("project");
});

describe("init scenarios", () => {
  test("init creates role-based canonical config and managed OpenCode defaults", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const os = await import("node:os");

    const tmpDir = mkdtempSync(join(os.tmpdir(), "vvoc-test-"));
    const configHome = mkdtempSync(join(os.tmpdir(), "vvoc-config-home-"));
    try {
      const { runInit } = await import("./init.js");
      await runInit({
        scope: "project",
        cwd: tmpDir,
        configDir: configHome,
        nonInteractive: true,
        inspectRuntime: SUPPORTED_RUNTIME,
      });

      const { readFileSync, existsSync } = await import("node:fs");
      const paths = await resolvePaths({ scope: "project", cwd: tmpDir, configDir: configHome });

      expect(paths.opencodeConfigPath).toBe(join(tmpDir, ".opencode", "opencode.json"));
      expect(paths.vvocConfigPath).toBe(join(tmpDir, ".vvoc", "vvoc.json"));
      expect(existsSync(paths.opencodeConfigPath)).toBe(true);
      expect(existsSync(paths.vvocConfigPath)).toBe(true);
      expect(existsSync(join(tmpDir, ".opencode", "tui.json"))).toBe(false);
      expect((await readdir(paths.managedAgentsDirPath)).sort()).toEqual([
        "guardian.md",
        "vv-controller.md",
        "vv-implementer.md",
        "vv-reflector.md",
        "vv-reviewer.md",
      ]);
      expect(existsSync(paths.managedSkillsDirPath + "/vvoc-usage-analytics/SKILL.md")).toBe(true);
      expect(
        existsSync(paths.managedSkillsDirPath + "/vvoc-project-session-history/SKILL.md"),
      ).toBe(true);
      expect(existsSync(paths.managedSkillsDirPath + "/vv-spec")).toBe(false);
      expect(existsSync(join(configHome, "opencode"))).toBe(false);
      expect(existsSync(join(configHome, "vvoc"))).toBe(false);
      expect(existsSync(join(tmpDir, ".vvoc", "guardian.jsonc"))).toBe(false);
      expect(existsSync(join(tmpDir, ".vvoc", "secrets-redaction.config.json"))).toBe(false);

      const opencodeContent = readFileSync(paths.opencodeConfigPath, "utf8");
      const vvocContent = readFileSync(paths.vvocConfigPath, "utf8");
      const opencodeConfig = JSON.parse(opencodeContent) as {
        model?: unknown;
        small_model?: unknown;
        default_agent?: string;
        agent?: unknown;
        agents?: unknown;
        plugins?: Array<string | { package: string }>;
        skills?: string[];
      };
      const vvocConfig = parseVvocConfigText(vvocContent, paths.vvocConfigPath);

      expect(opencodeContent).toContain("@osovv/vv-opencode");
      expect(
        opencodeConfig.plugins?.some((entry) =>
          typeof entry === "string"
            ? entry.includes("vv-opencode")
            : entry.package.includes("vv-opencode"),
        ),
      ).toBe(true);
      expect(opencodeConfig.model).toBeUndefined();
      expect(opencodeConfig.small_model).toBeUndefined();
      expect(opencodeConfig.agent).toBeUndefined();
      expect(opencodeConfig.agents).toBeUndefined();
      expect(opencodeConfig.default_agent).toBe("vv-controller");
      expect(opencodeConfig.skills).toContain(".vvoc/skills");

      const controllerMarkdown = readFileSync(
        join(paths.managedAgentsDirPath, "vv-controller.md"),
        "utf8",
      );
      expect(controllerMarkdown).toContain("mode: primary");
      expect(controllerMarkdown).toContain("Managed by vvoc");
      expect(controllerMarkdown).not.toContain("prompt:");

      expect(vvocConfig.version).toBe(VVOC_CONFIG_VERSION);
      expect(vvocConfig.$schema).toBe(VVOC_CONFIG_SCHEMA_URL);
      expect(vvocConfig.roles.default).toBeDefined();
      expect(vvocConfig.roles.smart).toBeDefined();
      expect(vvocConfig.roles.fast).toBeDefined();
      expect(vvocConfig.roles.reviewer).toBeDefined();
      expect(vvocConfig.presets["vv-codex"]?.agents.default).toBeDefined();
      expect(vvocConfig.presets["vv-zai"]?.agents.default).toBeDefined();
      expect(vvocConfig.presets["vv-deepseek"]?.agents.default).toBeDefined();
      expect(vvocConfig.presets["vv-osovv-ds"]?.agents.default).toBeDefined();
    } finally {
      rmSync(configHome, { recursive: true, force: true });
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("init is idempotent when already configured", async () => {
    const { mkdtempSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const os = await import("node:os");

    const tmpDir = mkdtempSync(join(os.tmpdir(), "vvoc-test-"));
    const configHome = mkdtempSync(join(os.tmpdir(), "vvoc-config-home-"));
    try {
      const { runInit } = await import("./init.js");

      await runInit({
        scope: "project",
        cwd: tmpDir,
        configDir: configHome,
        nonInteractive: true,
        inspectRuntime: SUPPORTED_RUNTIME,
      });

      const { readFileSync } = await import("node:fs");
      const paths = await resolvePaths({ scope: "project", cwd: tmpDir, configDir: configHome });
      const beforeOpenCode = readFileSync(paths.opencodeConfigPath, "utf8");
      const beforeVvoc = readFileSync(paths.vvocConfigPath, "utf8");

      await runInit({
        scope: "project",
        cwd: tmpDir,
        configDir: configHome,
        nonInteractive: true,
        inspectRuntime: SUPPORTED_RUNTIME,
      });

      const afterOpenCode = readFileSync(paths.opencodeConfigPath, "utf8");
      const afterVvoc = readFileSync(paths.vvocConfigPath, "utf8");
      expect(afterOpenCode).toBe(beforeOpenCode);
      expect(afterVvoc).toBe(beforeVvoc);
    } finally {
      rmSync(configHome, { recursive: true, force: true });
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
