// FILE: src/lib/managed-skills.test.ts
// VERSION: 1.2.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify native skill discovery, assets, and scoped lookup.
//   SCOPE: Exact bundled catalog, all-step cache denominator in the skill and reference, and read-only history scripts.
//   DEPENDS: [bun:test, node:fs/promises, node:os, node:path, src/lib/managed-skills.ts, src/lib/vvoc-paths.ts]
//   LINKS: [M-CLI-MANAGED-SKILLS, V-M-CLI-MANAGED-SKILLS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   splitFrontmatter - Separates managed skill discovery metadata from loaded instructions.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-OWNERSHIP-CACHE T-004 - Check cache definition against mixed-step example.]
//   PREVIOUS: [DIRECT-FIX - Check direct implementation retains its independent review obligations.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  getManagedSkillFilePath,
  loadManagedSkillTemplate,
  loadManagedSkillText,
} from "./managed-skills.js";
import { getGlobalVvocDir, getProjectVvocDir, getVvocSkillsDir } from "./vvoc-paths.js";

function splitFrontmatter(template: string): { frontmatter: string; body: string } {
  const closing = template.indexOf("\n---\n", 4);
  if (!template.startsWith("---\n") || closing < 0) {
    throw new Error("managed skill template is missing YAML frontmatter");
  }
  return {
    frontmatter: template.slice(0, closing + 5),
    body: template.slice(closing + 5),
  };
}

describe("managed native skills", () => {
  test("only the two native templates ship", async () => {
    const { MANAGED_SKILL_NAMES } = await import("./managed-skills.js");
    const names = ["vvoc-project-session-history", "vvoc-usage-analytics"];
    expect(names).toEqual([...MANAGED_SKILL_NAMES].sort());
    expect((await readdir(new URL("../../templates/skills/", import.meta.url))).sort()).toEqual(
      names,
    );
  });
  test("managed skill text lookup prefers project and falls back to global", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-managed-skill-home-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skill-project-"));
    const previousConfigHome = process.env.XDG_CONFIG_HOME;

    try {
      process.env.XDG_CONFIG_HOME = configHome;
      const globalPath = getManagedSkillFilePath(
        getVvocSkillsDir(getGlobalVvocDir()),
        "vvoc-project-session-history",
      );
      const projectPath = getManagedSkillFilePath(
        getVvocSkillsDir(getProjectVvocDir(projectDir)),
        "vvoc-project-session-history",
      );
      await mkdir(dirname(globalPath), { recursive: true });
      await mkdir(dirname(projectPath), { recursive: true });
      await writeFile(globalPath, "Global history skill.\n", "utf8");
      await writeFile(projectPath, "Project history skill.\n", "utf8");

      expect(await loadManagedSkillText(projectDir, "vvoc-project-session-history")).toBe(
        "Project history skill.\n",
      );
      await rm(projectPath, { force: true });
      expect(await loadManagedSkillText(projectDir, "vvoc-project-session-history")).toBe(
        "Global history skill.\n",
      );
    } finally {
      if (previousConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = previousConfigHome;
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});

describe("vvoc-usage-analytics managed skill", () => {
  test("registers in MANAGED_SKILL_NAMES and loads a template with frontmatter", async () => {
    const { MANAGED_SKILL_NAMES } = await import("./managed-skills.js");
    expect(MANAGED_SKILL_NAMES).toContain("vvoc-usage-analytics");

    const template = await loadManagedSkillTemplate("vvoc-usage-analytics");
    const { frontmatter, body } = splitFrontmatter(template);
    expect(frontmatter).toContain("name: vvoc-usage-analytics");
    expect(frontmatter).toContain("cache hit rate");
    expect(body).toContain("mode=ro");
    expect(body).toContain("cacheRead / (cacheRead + cacheWrite + input)");
    expect(body).toContain("all steps");
    expect(body).toContain("90 / 1000 = 9%");
  });

  test("ships the opencode-db-queries reference", async () => {
    const { listManagedSkillReferenceNames, loadManagedSkillReference } =
      await import("./managed-skills.js");
    expect(await listManagedSkillReferenceNames("vvoc-usage-analytics")).toEqual([
      "opencode-db-queries.md",
    ]);
    const reference = await loadManagedSkillReference(
      "vvoc-usage-analytics",
      "opencode-db-queries.md",
    );
    expect(reference).toContain("mode=ro");
    expect(reference).toContain("step-finish");
    expect(reference).toContain("all steps");
    expect(reference).toContain("1.18.x");
    // The snippets read V1 tables only; a V2-only database is reported, never guessed at.
    expect(reference).toContain("no such table: part");
    expect(reference).toContain("session_v2");
  });
});

describe("vvoc-project-session-history managed skill", () => {
  test("registers in MANAGED_SKILL_NAMES and loads a template with frontmatter", async () => {
    const { MANAGED_SKILL_NAMES } = await import("./managed-skills.js");
    expect(MANAGED_SKILL_NAMES).toContain("vvoc-project-session-history");

    const template = await loadManagedSkillTemplate("vvoc-project-session-history");
    const { frontmatter, body } = splitFrontmatter(template);
    expect(frontmatter).toContain("name: vvoc-project-session-history");
    expect(frontmatter).toContain("recent OpenCode sessions");
    expect(frontmatter).toContain("vvoc-usage-analytics");
    const description = frontmatter.split("\n").find((line) => line.startsWith("description:"));
    expect(description?.length ?? 0).toBeLessThanOrEqual(1038);
    expect(body).toContain("<scope>");
    expect(body).toContain("<workflow>");
    expect(body).toContain("<rules>");
    expect(body).toContain("<done>");
    expect(body).toContain("scripts/project_history.py");
    expect(body).toContain("scripts/context_history.py");
    expect(body).toContain("scripts/session-graph.py");
    expect(body).toContain("Neither is an automatic follow-up");
    expect(body).toContain("session_v2");
    expect(body).not.toContain("project-session-history/scripts");
  });

  test("ships the extractor script and lists scripts only for skills that have them", async () => {
    const { listManagedSkillScriptNames, loadManagedSkillScript } =
      await import("./managed-skills.js");
    expect((await listManagedSkillScriptNames("vvoc-project-session-history")).sort()).toEqual([
      "context_history.py",
      "project_history.py",
      "session-graph.py",
    ]);
    const script = await loadManagedSkillScript(
      "vvoc-project-session-history",
      "project_history.py",
    );
    expect(script).toContain("UNION ALL");
    expect(script).toContain("id, project_id, parent_id, slug, directory, title, time_updated");
    expect(script).toContain("database has neither session nor session_v2 table");

    expect(await listManagedSkillScriptNames("vvoc-usage-analytics")).toEqual([]);
  });
});
