import { describe, expect, test } from "bun:test";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { listConfiguredRoles, setRoleAssignment, unsetRoleAssignment } from "./role.js";
import { readVvocConfig, resolvePaths } from "../lib/opencode.js";
import { createDefaultVvocConfig } from "../lib/vvoc-config.js";

describe("role helpers", () => {
  test("listConfiguredRoles shows built-ins first in deterministic order", () => {
    const listed = listConfiguredRoles({
      team: "openai/gpt-5.4",
      smart: "openai/gpt-5.4",
      default: "openai/gpt-5.4",
      vision: "openai/gpt-5.4",
      custom: "anthropic/claude-sonnet-4-5",
      fast: "openai/gpt-5.4-mini",
    });

    expect(listed.map((entry) => entry.roleId)).toEqual([
      "default",
      "smart",
      "fast",
      "custom",
      "team",
      "vision",
    ]);
  });

  test("setRoleAssignment bootstraps canonical vvoc config and normalizes model selections", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-role-config-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-role-project-"));

    try {
      await setRoleAssignment("team-review", "openai/gpt-5.4:xhigh", {
        cwd: projectDir,
        configDir: configHome,
      });

      const globalPaths = await resolvePaths({
        scope: "global",
        cwd: projectDir,
        configDir: configHome,
      });
      const projectPaths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
        configDir: configHome,
      });

      const config = await readVvocConfig(globalPaths);
      expect(config?.roles["team-review"]).toBe("openai/gpt-5.4:xhigh");

      await expect(access(projectPaths.opencodeConfigPath, fsConstants.F_OK)).rejects.toBeDefined();
    } finally {
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("unsetRoleAssignment rejects seeded role IDs", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-role-builtins-"));

    try {
      await expect(unsetRoleAssignment("default", { configDir: configHome })).rejects.toThrow(
        "cannot unset seeded role: default",
      );
      await expect(unsetRoleAssignment("reflector", { configDir: configHome })).rejects.toThrow(
        "cannot unset seeded role: reflector",
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("unsetRoleAssignment removes only custom role IDs", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-role-unset-"));

    try {
      await setRoleAssignment("team-review", "openai/gpt-5.4", { configDir: configHome });
      await unsetRoleAssignment("team-review", { configDir: configHome });

      const paths = await resolvePaths({
        scope: "global",
        cwd: process.cwd(),
        configDir: configHome,
      });
      const config = await readVvocConfig(paths);

      expect(config?.roles["team-review"]).toBeUndefined();
      expect(config?.roles.default).toBeDefined();
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("setRoleAssignment with project scope writes only project-local vvoc config", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-role-project-global-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-role-project-local-"));

    try {
      await setRoleAssignment("team-review", "openai/gpt-5.4", {
        cwd: projectDir,
        configDir: configHome,
        scope: "project",
      });
      const projectPaths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
        configDir: configHome,
      });
      const globalPaths = await resolvePaths({
        scope: "global",
        cwd: projectDir,
        configDir: configHome,
      });

      const projectConfig = await readVvocConfig(projectPaths);
      expect(projectConfig?.roles["team-review"]).toBe("openai/gpt-5.4");
      await expect(access(globalPaths.vvocConfigPath, fsConstants.F_OK)).rejects.toBeDefined();
    } finally {
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("setRoleAssignment validates role id syntax", async () => {
    await expect(setRoleAssignment("Team", "openai/gpt-5.4")).rejects.toThrow(
      "set: invalid role id",
    );
  });

  test("setRoleAssignment edits only the role map of an existing source document", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-role-preserve-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-role-preserve-project-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: projectDir,
        configDir: configHome,
      });
      const seeded = {
        ...createDefaultVvocConfig(),
        decisionModel: false,
        plugins: { guardian: false, "edit-routing": true },
        presets: {
          "vv-codex": {
            ...createDefaultVvocConfig().presets["vv-codex"],
            description: "user-tuned preset",
          },
          custom: { agents: { custom: "openai/gpt-5.4-mini" } },
        },
      };
      await mkdir(dirname(paths.vvocConfigPath), { recursive: true });
      const seededText = `${JSON.stringify(seeded, null, 2)}\n`;
      await writeFile(paths.vvocConfigPath, seededText, "utf8");

      expect(
        (await setRoleAssignment("team-review", "openai/gpt-5.4", { configDir: configHome }))
          .action,
      ).toBe("updated");

      const after = JSON.parse(await readFile(paths.vvocConfigPath, "utf8"));
      expect(after.roles["team-review"]).toBe("openai/gpt-5.4");
      expect(after.decisionModel).toBe(false);
      // Minimal plugin entries and user-tuned managed presets are untouched.
      expect(after.plugins).toEqual({ guardian: false, "edit-routing": true });
      expect(after.presets).toEqual(seeded.presets);

      expect(
        (await setRoleAssignment("team-review", "openai/gpt-5.4", { configDir: configHome }))
          .action,
      ).toBe("kept");
    } finally {
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});
