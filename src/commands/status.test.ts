import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import statusCommand from "./status.js";
import {
  ensurePackageInstalled,
  installVvocConfig,
  resolvePaths,
  syncManagedAgentRegistrations,
} from "../lib/opencode.js";
import { createDefaultVvocConfig, renderVvocConfig } from "../lib/vvoc-config.js";

test("status prints built-in role inventory after init-style seeding", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-status-config-"));
  const projectDir = await mkdtemp(join(tmpdir(), "vvoc-status-project-"));
  const initialCwd = process.cwd();

  try {
    const paths = await resolvePaths({
      scope: "project",
      cwd: projectDir,
      configDir: configHome,
    });

    await ensurePackageInstalled(paths);
    await syncManagedAgentRegistrations(paths);
    await installVvocConfig(paths);
    const oldSkill = join(paths.managedSkillsDirPath, "vv-spec", "SKILL.md");
    await mkdir(dirname(oldSkill), { recursive: true });
    await writeFile(oldSkill, "edited");

    process.chdir(projectDir);
    const stdout = await captureStdout(async () => {
      await (
        statusCommand as { run: (context: { args: Record<string, unknown> }) => Promise<void> }
      ).run({
        args: {
          scope: "project",
          "config-dir": configHome,
        },
      });
    });

    expect(stdout).toContain(dirname(oldSkill));
    expect(stdout).toContain("shadow");
    expect(await readFile(oldSkill, "utf8")).toBe("edited");
    expect(stdout).toContain("Roles:");
    expect(stdout).toContain("OpenCode config exists:");
    expect(stdout).toContain("Package configured:");
    expect(stdout).not.toContain("Configured plugins:");
    expect(stdout).not.toContain("Doctor: ok");
    expect(stdout).not.toContain("Unresolved role references:");
    expect(stdout).toContain("OpenCode source: project");
    expect(stdout).toContain("OpenCode version:");
    expect(stdout).toContain("OpenCode supported range: >=2.5.1 <3.0.0");
    expect(stdout).toContain("TUI package registered: yes");
    expect(stdout).toContain("vvoc source: project");
    expect(stdout).not.toContain("Orchestration profile");
    const defaultIndex = stdout.indexOf("  default:");
    const smartIndex = stdout.indexOf("  smart:");
    const fastIndex = stdout.indexOf("  fast:");
    const reviewerIndex = stdout.indexOf("  reviewer:");

    expect(defaultIndex).toBeGreaterThan(-1);
    expect(smartIndex).toBeGreaterThan(defaultIndex);
    expect(fastIndex).toBeGreaterThan(smartIndex);
    expect(reviewerIndex).toBeGreaterThan(fastIndex);
  } finally {
    process.chdir(initialCwd);
    await rm(configHome, { recursive: true, force: true });
    await rm(projectDir, { recursive: true, force: true });
  }
});

test("status reports invalid explicit profile without mutating the selected file", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-status-invalid-config-"));
  const projectDir = await mkdtemp(join(tmpdir(), "vvoc-status-invalid-project-"));
  const initialCwd = process.cwd();

  try {
    const paths = await resolvePaths({
      scope: "project",
      cwd: projectDir,
      configDir: configHome,
    });

    await ensurePackageInstalled(paths);
    await installVvocConfig(paths);
    const invalidText =
      JSON.stringify(
        { ...createDefaultVvocConfig(), orchestration: { profile: "balanced" } },
        null,
        2,
      ) + "\n";
    await writeFile(paths.vvocConfigPath, invalidText, "utf8");

    process.chdir(projectDir);
    const stdout = await captureStdout(async () => {
      await (
        statusCommand as { run: (context: { args: Record<string, unknown> }) => Promise<void> }
      ).run({
        args: {
          scope: "project",
          "config-dir": configHome,
        },
      });
    });

    expect(stdout).toContain(`vvoc config: ${paths.vvocConfigPath}`);
    expect(stdout).toContain("vvoc config parse:");
    expect(stdout).toContain("Problems:");
    // The removed orchestration section is rejected loudly and never reported as a profile.
    expect(stdout).toContain("orchestration");
    expect(stdout).not.toContain("Orchestration profile");
    expect(await readFile(paths.vvocConfigPath, "utf8")).toBe(invalidText);
  } finally {
    process.chdir(initialCwd);
    await rm(configHome, { recursive: true, force: true });
    await rm(projectDir, { recursive: true, force: true });
  }
});

test("effective status with no vvoc file reports the default source without a profile", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-status-default-config-"));
  const projectDir = await mkdtemp(join(tmpdir(), "vvoc-status-default-project-"));
  const initialCwd = process.cwd();

  try {
    process.chdir(projectDir);
    const stdout = await captureStdout(async () => {
      await (
        statusCommand as { run: (context: { args: Record<string, unknown> }) => Promise<void> }
      ).run({ args: { scope: "effective", "config-dir": configHome } });
    });

    expect(stdout).toContain("vvoc source: default");
    expect(stdout).not.toContain("Orchestration profile");
  } finally {
    process.chdir(initialCwd);
    await rm(configHome, { recursive: true, force: true });
    await rm(projectDir, { recursive: true, force: true });
  }
});

test("effective status reports the selected project source", async () => {
  const configHome = await mkdtemp(join(tmpdir(), "vvoc-status-layered-config-"));
  const projectDir = await mkdtemp(join(tmpdir(), "vvoc-status-layered-project-"));
  const initialCwd = process.cwd();

  try {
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
    const globalConfig = createDefaultVvocConfig();
    const projectConfig = createDefaultVvocConfig();
    await mkdir(dirname(globalPaths.vvocConfigPath), { recursive: true });
    await mkdir(dirname(projectPaths.vvocConfigPath), { recursive: true });
    await writeFile(globalPaths.vvocConfigPath, renderVvocConfig(globalConfig), "utf8");
    await writeFile(projectPaths.vvocConfigPath, renderVvocConfig(projectConfig), "utf8");

    process.chdir(projectDir);
    const stdout = await captureStdout(async () => {
      await (
        statusCommand as { run: (context: { args: Record<string, unknown> }) => Promise<void> }
      ).run({ args: { scope: "effective", "config-dir": configHome } });
    });

    expect(stdout).toContain(`vvoc source: project ${projectPaths.vvocConfigPath}`);
    expect(stdout).not.toContain("Orchestration profile");
  } finally {
    process.chdir(initialCwd);
    await rm(configHome, { recursive: true, force: true });
    await rm(projectDir, { recursive: true, force: true });
  }
});

async function captureStdout(fn: () => Promise<void>): Promise<string> {
  const chunks: string[] = [];
  const originalConsoleLog = console.log;

  console.log = (...args: unknown[]) => {
    chunks.push(args.map((arg) => String(arg)).join(" ") + "\n");
  };

  try {
    await fn();
  } finally {
    console.log = originalConsoleLog;
  }

  return chunks.join("");
}
