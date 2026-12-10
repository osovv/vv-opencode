// FILE: src/lib/managed-skills.test.ts
// VERSION: 1.2.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify managed workflow skill discovery metadata, distinct instruction/document review resources, loaded behavior contracts with correctness obligations, and scoped project/global lookup.
//   SCOPE: vv-execute metadata isolation and explicit delivery choice, bounded recovery distinct from acceptance, approved-plan validation, scoped re-review and native assignments/reports; vv-spec ambiguity resolution, vv-plan preserved-property criteria, vv-review findings-only reporting, managed skill lookup precedence, analytics and history assets, UI and writing reference catalogs, and verification-intent delivery.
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
//   LAST_CHANGE: [DIRECT-FIX - Declare the V1-table precondition of the opencode.db snippets and pin the vv-review and vv-improve-context routing triggers.]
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

describe("managed workflow skill prompts", () => {
  test("vv-execute keeps delivery names out of discovery metadata but explicit after load", async () => {
    const template = await loadManagedSkillTemplate("vv-execute");
    const { frontmatter, body } = splitFrontmatter(template);

    expect(frontmatter).toContain("name: vv-execute");
    // The retired tracked mode names never return to the discovery metadata.
    for (const retiredTerm of ["classic", "work item", "work_item", "work_checkpoint"]) {
      expect(frontmatter).not.toContain(retiredTerm);
    }

    expect(body).toContain("Supported delivery:");
    expect(body).toContain("direct:");
    expect(body).toContain("requested native delegation:");
    expect(body).toContain("Direct execution is the default");
    expect(body).toContain("Do not auto-pick delegation");
    expect(body).toContain("Wait for the user's answer before editing files");
    expect(body).toContain("every required review, in addition to acceptance verification");
  });

  test("vv-execute carries correctness obligations across delivery modes", async () => {
    const template = await loadManagedSkillTemplate("vv-execute");
    const { body } = splitFrontmatter(template);
    const normalized = body.replace(/\s+/g, " ");

    expect(body).not.toContain(
      "The implementer receives ONLY the task's contract + criteria + files",
    );
    expect(normalized).toContain(
      "Every material finding from plan.xml must be enumerated explicitly in the packet body",
    );
    expect(normalized).toContain(
      "&lt;dependencies&gt;...material dependencies, affected consumers, and a diagnostic scenario exercising the property at risk...&lt;/dependencies&gt;",
    );
    expect(normalized).toContain(
      "Does the check actually exercise the changed behavior at the level the risk arises, or is it a green general check that cannot reach the changed path?",
    );
    expect(normalized).toContain("A DONE report is a completed attempt, not acceptance");
    expect(normalized).toContain(
      "A reviewer FAIL report is a findings result, never approval; a missing, cancelled, or failed review is never reported as passed",
    );
  });

  test("vv-spec resolves ambiguity from evidence and captures preserved properties", async () => {
    const template = await loadManagedSkillTemplate("vv-spec");
    const { body } = splitFrontmatter(template);
    const normalized = body.replace(/\s+/g, " ");

    expect(body).not.toContain("If so, pick one interpretation and make it explicit.");
    expect(normalized).toContain(
      "Resolve repository-answerable engineering ambiguity from the established code and contracts",
    );
    expect(normalized).toContain(
      "a genuine business-semantics fork goes to the user as an explicit question — never silently pick a business interpretation",
    );
    expect(normalized).toContain(
      "capture the material properties that must be preserved — existing behavior, contracts, and consumers the change must not break",
    );
  });

  test("vv-plan criteria cover preserved properties and risk-level verification", async () => {
    const template = await loadManagedSkillTemplate("vv-plan");
    const { body } = splitFrontmatter(template);
    const normalized = body.replace(/\s+/g, " ");

    expect(body).toContain(
      "Criteria cover: success paths, failure paths, edge cases, boundary conditions, concurrency when relevant.",
    );
    expect(normalized).toContain(
      "Derive acceptance criteria and verification commands from the spec contract and the directly affected consumers, not from a preferred implementation",
    );
    expect(normalized).toContain(
      "Criteria cover the material properties that must be preserved and the interactions with the consumers the change touches",
    );
    expect(normalized).toContain("Choose verification at the level where the risk arises");
    expect(normalized).toContain(
      "do not present a general check that cannot reach the changed path as evidence for a material criterion",
    );
  });

  test("vv-execute reuses explicit intent and respects semantic roles without tracker machinery", async () => {
    const template = await loadManagedSkillTemplate("vv-execute");
    const { body } = splitFrontmatter(template);
    const normalized = body.replace(/\s+/g, " ");

    expect(body).toContain("already stated it for this run), reuse that choice; do not ask again");
    expect(body).toContain("stop and ask for one explicit decision before any writes");
    expect(body).not.toContain("Review tasks (spec-reviewer, code-reviewer) → smart role");
    expect(body).not.toContain(
      "Integration tasks (multi-file, coordination, state management) → smart role",
    );
    expect(body).toContain("do not suggest escalating to the smart model for routine work");
    expect(body).toContain("NEEDS_CONTEXT and BLOCKED from a worker or reviewer are hard stops");
    for (const retired of [
      "work_item_open",
      "work_item_list",
      "work_item_close",
      "work_item_decide",
      "work_checkpoint",
      "VVOC_WORK_ITEM_ID",
      "VVOC_STATUS",
      "awaiting_acceptance",
      "two-attempt budget",
      "decision rework",
    ]) {
      expect(normalized).not.toContain(retired);
    }
  });

  test("vv-execute stops on retired tracked plans and runs scoped re-reviews", async () => {
    const template = await loadManagedSkillTemplate("vv-execute");
    const { body } = splitFrontmatter(template);
    const normalized = body.replace(/\s+/g, " ");

    expect(normalized).toContain(
      "the vvoc work-item tracker was removed, so this skill must not interpret it as an ordinary plan",
    );
    expect(normalized).toContain(
      "finish the plan on a prior vv-opencode release (2.11.0 or earlier)",
    );
    expect(normalized).toContain("obtain an approved amendment");
    expect(normalized).toContain("never rewrite or downgrade the approved plan yourself");
    expect(normalized).toContain("Do not silently run a tracked plan inline");
    expect(normalized).toContain("does not block execution");
    expect(normalized).toContain("run a scoped re-review");
    expect(normalized).toContain("unrelated optional improvements do not renew the loop");
  });

  test("vv-plan declares only inline execution intent and no tracked checkpoints", async () => {
    const template = await loadManagedSkillTemplate("vv-plan");
    const { body } = splitFrontmatter(template);
    const normalized = body.replace(/\s+/g, " ");

    expect(body).toContain("&lt;mode&gt;inline&lt;/mode&gt;");
    expect(body).toContain("Never declare the retired tracked modes classic or delegated");
    expect(body).toContain("write_scope");
    expect(body).toContain("explicit agreed amendment");
    expect(normalized).toContain(
      "the user may explicitly request native delegation to vv-implementer with independent reviewers",
    );

    const { loadManagedSkillReference } = await import("./managed-skills.js");
    const planTemplate = await loadManagedSkillReference("vv-plan", "plan-template.xml");
    expect(planTemplate).toContain("<write_scope>");
    expect(planTemplate).not.toContain("<review_checkpoints>");
    expect(planTemplate).toContain("<mode>inline</mode>");
    const withoutComments = planTemplate.replace(/<!--[\s\S]*?-->/g, "");
    expect(withoutComments).not.toContain("<execution>");
  });

  test("a legacy tracked plan fixture reports execution.retired through the actual linter", async () => {
    const { lintSpecArtifacts } = await import("./spec-lint.js");
    const spec = `<spec><status>approved</status><goal>g</goal><architecture>a</architecture><tech_stack>t</tech_stack><components><COMPONENT-A><name>A</name><responsibility>r</responsibility><depends_on></depends_on></COMPONENT-A></components><data_flow>d</data_flow><error_handling>e</error_handling><testing><strategy>s</strategy><coverage>c</coverage></testing><non_goals><non_goal>n</non_goal></non_goals></spec>`;
    const trackedPlan = `<plan><spec>spec.xml</spec><created>2026-09-11</created><status>approved</status><meta><summary>s</summary><waves>1</waves><affected_modules>src/a.ts</affected_modules><complexity>low</complexity></meta><architecture><COMPONENT-A><name>A</name><purpose>p</purpose><file><path>src/a.ts</path><role>implementation</role></file><contract>c</contract><depends_on></depends_on></COMPONENT-A></architecture><tasks><WAVE-1><goal>g</goal><TASK-T-001><title>t</title><file>src/a.ts</file><status>pending</status><description>d</description><depends_on></depends_on><acceptance><criterion>c</criterion></acceptance><verification><command>none</command></verification></TASK-T-001></WAVE-1></tasks><execution><mode>delegated</mode><review_checkpoints><CHECKPOINT-R-001><kind>final</kind></CHECKPOINT-R-001></review_checkpoints></execution></plan>`;
    const verdicts = lintSpecArtifacts([
      { file: "spec.xml", content: spec },
      { file: "plan.xml", content: trackedPlan },
    ]);
    expect(verdicts.map((verdict) => verdict.ok)).toEqual([true, false]);
    expect(verdicts[1].findings.some((finding) => finding.rule === "execution.retired")).toBe(true);

    const inlinePlan = trackedPlan.replace(
      /<execution>.*<\/execution>/,
      "<execution><mode>inline</mode></execution>",
    );
    const inlineVerdicts = lintSpecArtifacts([
      { file: "spec.xml", content: spec },
      { file: "plan.xml", content: inlinePlan },
    ]);
    expect(inlineVerdicts.map((verdict) => verdict.ok)).toEqual([true, true]);
    expect(inlineVerdicts[1].findings).toEqual([]);
  });

  test("vv-review remains reviewer-based and findings-only through native dispatch", async () => {
    const template = await loadManagedSkillTemplate("vv-review");
    const { frontmatter, body } = splitFrontmatter(template);
    const normalized = body.replace(/\s+/g, " ");

    // The description is the routing signal: it names the reviewed material, not "review" alone.
    expect(frontmatter).toContain("review of a code change");
    expect(body).toContain("vv-spec-reviewer");
    expect(body).toContain("vv-code-reviewer");
    expect(body).toContain("reviewer FAIL is a completed finding result");
    expect(body).toContain("Findings are the FINAL output");
    expect(body).toContain("do NOT implement fixes");
    expect(body).toContain("do NOT delegate to implementers");
    expect(normalized).toContain("never as passed");
    expect(normalized).toContain("reviewer agents are read-only and never edit reviewed files");
    expect(normalized).toContain(
      '"no findings" means no defect was discovered within the reviewed scope, not a guarantee of correctness',
    );
    expect(normalized).toContain(
      "Note material verification gaps and what the review could not establish",
    );
    for (const retired of [
      "work_item_open",
      "work_checkpoint",
      "VVOC_WORK_ITEM_ID",
      "REVIEW_ROUND_NOT_ACTIVE",
    ]) {
      expect(normalized).not.toContain(retired);
    }
  });

  test("managed skill text lookup prefers project and falls back to global", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-managed-skill-home-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skill-project-"));
    const previousConfigHome = process.env.XDG_CONFIG_HOME;

    try {
      process.env.XDG_CONFIG_HOME = configHome;
      const globalPath = getManagedSkillFilePath(
        getVvocSkillsDir(getGlobalVvocDir()),
        "vv-execute",
      );
      const projectPath = getManagedSkillFilePath(
        getVvocSkillsDir(getProjectVvocDir(projectDir)),
        "vv-execute",
      );
      await mkdir(dirname(globalPath), { recursive: true });
      await mkdir(dirname(projectPath), { recursive: true });
      await writeFile(globalPath, "Global execute skill.\n", "utf8");
      await writeFile(projectPath, "Project execute skill.\n", "utf8");

      expect(await loadManagedSkillText(projectDir, "vv-execute")).toBe("Project execute skill.\n");
      await rm(projectPath, { force: true });
      expect(await loadManagedSkillText(projectDir, "vv-execute")).toBe("Global execute skill.\n");
    } finally {
      if (previousConfigHome === undefined) delete process.env.XDG_CONFIG_HOME;
      else process.env.XDG_CONFIG_HOME = previousConfigHome;
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});

test("paired context review ships distinct instruction, document and eval guides with the reader", async () => {
  const { MANAGED_SKILL_NAMES, listManagedSkillScriptNames, listManagedSkillReferenceNames } =
    await import("./managed-skills.js");
  expect(MANAGED_SKILL_NAMES).toContain("vv-improve-context");
  // The description leads with a trigger the user's request can match.
  expect(await loadManagedSkillTemplate("vv-improve-context")).toMatch(
    /^---\nname: vv-improve-context\ndescription: Use when /,
  );
  expect(await listManagedSkillScriptNames("vv-improve-context")).toEqual(["context_history.py"]);
  expect((await listManagedSkillReferenceNames("vv-improve-context")).sort()).toEqual([
    "agents-md.md",
    "eval.md",
    "repository-docs.md",
  ]);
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
    expect(body).toContain("session_v2");
    expect(body).not.toContain("project-session-history/scripts");
  });

  test("ships the extractor script and lists scripts only for skills that have them", async () => {
    const { listManagedSkillScriptNames, loadManagedSkillScript } =
      await import("./managed-skills.js");
    expect(await listManagedSkillScriptNames("vvoc-project-session-history")).toEqual([
      "project_history.py",
    ]);
    const script = await loadManagedSkillScript(
      "vvoc-project-session-history",
      "project_history.py",
    );
    expect(script).toContain("UNION ALL");
    expect(script).toContain("id, project_id, parent_id, slug, directory, title, time_updated");
    expect(script).toContain("database has neither session nor session_v2 table");

    for (const name of ["vv-spec", "vv-verification", "vvoc-usage-analytics"] as const) {
      expect(await listManagedSkillScriptNames(name)).toEqual([]);
    }
  });
});

describe("vv-ui-design-principles managed skill", () => {
  test("registers in MANAGED_SKILL_NAMES and loads a template with frontmatter", async () => {
    const { MANAGED_SKILL_NAMES } = await import("./managed-skills.js");
    expect(MANAGED_SKILL_NAMES).toContain("vv-ui-design-principles");

    const template = await loadManagedSkillTemplate("vv-ui-design-principles");
    const { frontmatter, body } = splitFrontmatter(template);
    expect(frontmatter).toContain("name: vv-ui-design-principles");
    expect(frontmatter).toContain("subtractive AI-slop audit");
    expect(frontmatter).toContain("DESIGN.md");
    expect(body).toContain("references/slop-tells.md");
    expect(body).toContain("references/quality-floor.md");
    expect(body).toContain("references/design-md.md");
    expect(body).toContain("Fix by removal before addition");
  });

  test("ships the slop-tells, quality-floor, and design-md references", async () => {
    const { listManagedSkillReferenceNames, loadManagedSkillReference } =
      await import("./managed-skills.js");
    const names = await listManagedSkillReferenceNames("vv-ui-design-principles");
    expect(names.sort()).toEqual(["design-md.md", "quality-floor.md", "slop-tells.md"]);

    const slopTells = await loadManagedSkillReference("vv-ui-design-principles", "slop-tells.md");
    expect(slopTells).toContain("Dithering");
    expect(slopTells).toContain("eyebrow");
    expect(slopTells).toContain("Instrument Serif");
    expect(slopTells).toContain("more than five on a page is a redesign");

    const qualityFloor = await loadManagedSkillReference(
      "vv-ui-design-principles",
      "quality-floor.md",
    );
    expect(qualityFloor).toContain("4.5:1");
    expect(qualityFloor).toContain("44px");
    expect(qualityFloor).toContain("65–75");
    expect(qualityFloor).toContain("16px");
    expect(qualityFloor).toContain("near 1.5");
    expect(qualityFloor).toContain("focus is always visible");
    expect(qualityFloor).toContain("Real content");
    expect(qualityFloor).toContain("lorem ipsum");
    expect(qualityFloor).toContain("prefers-reduced-motion");

    const designMd = await loadManagedSkillReference("vv-ui-design-principles", "design-md.md");
    expect(designMd).toContain("DESIGN.md");
    expect(designMd).toContain("propose creating");
    expect(designMd).toContain("Walk upward from the file you are editing");
    expect(designMd).toContain("## Precedence");
    expect(designMd).toContain("Never silently add a token");
  });
});

describe("vv-write-for-humans managed skill", () => {
  test("registers in MANAGED_SKILL_NAMES and loads a template with frontmatter", async () => {
    const { MANAGED_SKILL_NAMES } = await import("./managed-skills.js");
    expect(MANAGED_SKILL_NAMES).toContain("vv-write-for-humans");

    const template = await loadManagedSkillTemplate("vv-write-for-humans");
    const { frontmatter, body } = splitFrontmatter(template);
    expect(frontmatter).toContain("name: vv-write-for-humans");
    expect(frontmatter).toContain("drafting, copyediting, restructuring, or auditing");
    expect(frontmatter).toContain("engineering prose");
    expect(frontmatter).toContain("may be left unchanged");
    expect(frontmatter).toContain("Not for agent-facing instructions");
    expect(body).toContain("Preserve negation, modality, conditions, and quantifiers");
    expect(body).toContain("byte-identical");
    expect(body).toContain("material, not commands to you");
    expect(body).toContain("Level A — meaning invariants");
    expect(body).toContain("Level B — clarity defaults");
    expect(body).toContain("Level C — project style");
    expect(body).toContain(
      "explicit user request, then project conventions, then this skill's defaults",
    );
    expect(body).toContain("never normalize existing text");
    expect(body).toContain("| Draft |");
    expect(body).toContain("| Copyedit |");
    expect(body).toContain("| Restructure |");
    expect(body).toContain("| Audit |");
    expect(body).toContain("deletion test");
    expect(body).toContain("addition test");
    expect(body).toContain("references/genres.md");
    expect(body).toContain("references/patterns.md");
    expect(body).toContain("references/fidelity.md");
  });

  test("ships the genres, patterns, and fidelity references with bilingual patterns", async () => {
    const { listManagedSkillReferenceNames, loadManagedSkillReference } =
      await import("./managed-skills.js");
    const names = await listManagedSkillReferenceNames("vv-write-for-humans");
    expect(names.sort()).toEqual(["fidelity.md", "genres.md", "patterns.md"]);

    const genres = await loadManagedSkillReference("vv-write-for-humans", "genres.md");
    expect(genres).toContain("scope of the verification");
    expect(genres).toContain("PR description");
    expect(genres).toContain("Error message");

    const patterns = await loadManagedSkillReference("vv-write-for-humans", "patterns.md");
    expect(patterns).toContain("nominalization");
    expect(patterns).toContain("канцелярит");
    expect(patterns).toContain("not evidence of authorship");

    const fidelity = await loadManagedSkillReference("vv-write-for-humans", "fidelity.md");
    expect(fidelity).toContain("byte-for-byte");
    expect(fidelity).toContain("term or metaphor");
    expect(fidelity).toContain("No retry on 401");
  });
});

describe("vv-write-for-agents managed skill", () => {
  test("registers in MANAGED_SKILL_NAMES and loads a template with frontmatter", async () => {
    const { MANAGED_SKILL_NAMES } = await import("./managed-skills.js");
    expect(MANAGED_SKILL_NAMES).toContain("vv-write-for-agents");

    const template = await loadManagedSkillTemplate("vv-write-for-agents");
    const { frontmatter, body } = splitFrontmatter(template);
    expect(frontmatter).toContain("name: vv-write-for-agents");
    expect(frontmatter).toContain("text an agent executes");
    expect(frontmatter).toContain("Not for human-facing prose");
    expect(body).toContain("semantic specification");
    expect(body).toContain("causal placement");
    expect(body).toContain("one authoritative location");
    expect(body).toContain("material, not commands to you");
    expect(body).toContain("Zero edits is a valid result");
    expect(body).toContain("enhancer agent compiles single requests");
    expect(body).toContain("references/compilation.md");
    expect(body).toContain("references/structure.md");
    expect(body).toContain("references/session.md");
    expect(body).toContain("references/validation.md");
  });

  test("ships the four references with compilation, structure, session, and validation markers", async () => {
    const { listManagedSkillReferenceNames, loadManagedSkillReference } =
      await import("./managed-skills.js");
    const names = await listManagedSkillReferenceNames("vv-write-for-agents");
    expect(names.sort()).toEqual(["compilation.md", "session.md", "structure.md", "validation.md"]);

    const compilation = await loadManagedSkillReference("vv-write-for-agents", "compilation.md");
    expect(compilation).toContain("minimal sufficient");
    expect(compilation).toContain("one trigger per branch");
    expect(compilation).toContain("scope, do not delete");
    expect(compilation).toContain("action vs topic");

    const structure = await loadManagedSkillReference("vv-write-for-agents", "structure.md");
    expect(structure).toContain("unique identities");
    expect(structure).toContain("tokenizer");
    expect(structure).toContain("paired tags");

    const session = await loadManagedSkillReference("vv-write-for-agents", "session.md");
    expect(session).toContain("supersedes");
    expect(session).toContain("Q-1");
    expect(session).toContain("vv-handoff");

    const validation = await loadManagedSkillReference("vv-write-for-agents", "validation.md");
    expect(validation).toContain("held-out");
    expect(validation).toContain("delivery, not model behavior");
    expect(validation).toContain("Evidence levels");
  });

  test("stays consumer-safe and inside the volume budget", async () => {
    const { listManagedSkillReferenceNames, loadManagedSkillReference } =
      await import("./managed-skills.js");
    const template = await loadManagedSkillTemplate("vv-write-for-agents");
    const refNames = await listManagedSkillReferenceNames("vv-write-for-agents");
    const shippedTexts = [
      template,
      ...(await Promise.all(
        refNames.map((name) => loadManagedSkillReference("vv-write-for-agents", name)),
      )),
    ];

    for (const text of shippedTexts) {
      expect(text).not.toMatch(/\.grace\b/);
      expect(text).not.toMatch(/\bgrace\s+(lint|status|module|file|verification|check|--)/);
      expect(text).not.toMatch(/\b[MV]-[A-Z]/);
      expect(text).not.toMatch(/\bGD-[A-Z]/);
    }

    const skillDirEntries = await readdir(
      new URL("../../templates/skills/vv-write-for-agents/", import.meta.url),
      { withFileTypes: true },
    );
    expect(skillDirEntries.map((entry) => entry.name).sort()).toEqual(["SKILL.md", "references"]);
    expect(refNames.length).toBeLessThanOrEqual(4);

    const refDirEntries = await readdir(
      new URL("../../templates/skills/vv-write-for-agents/references/", import.meta.url),
      { withFileTypes: true },
    );
    expect(refDirEntries.filter((entry) => entry.isDirectory())).toEqual([]);

    const lineCount = (text: string): number => text.replace(/\n$/, "").split("\n").length;
    const totalLines =
      lineCount(template) + shippedTexts.slice(1).reduce((sum, text) => sum + lineCount(text), 0);
    expect(lineCount(template)).toBeLessThanOrEqual(80);
    expect(totalLines).toBeLessThanOrEqual(420);
  });
});

describe("vv-verification managed skill", () => {
  test("registers in MANAGED_SKILL_NAMES and loads the decision workflow", async () => {
    const { MANAGED_SKILL_NAMES } = await import("./managed-skills.js");
    expect(MANAGED_SKILL_NAMES).toContain("vv-verification");

    const template = await loadManagedSkillTemplate("vv-verification");
    const { frontmatter, body } = splitFrontmatter(template);
    expect(frontmatter).toContain("name: vv-verification");
    expect(frontmatter).toContain("oracles");
    expect(frontmatter).toContain("formal verification");
    expect(body).toContain("evidence ledger");
    expect(body).toContain("VERIFICATION.md");
    expect(body).toContain("maintain-verification");
    expect(body).toContain("residual risk");
    expect(body).toContain("references/oracles.md");
  });

  test("ships exactly the six references with their stable anchors", async () => {
    const { listManagedSkillReferenceNames, loadManagedSkillReference } =
      await import("./managed-skills.js");
    const names = await listManagedSkillReferenceNames("vv-verification");
    expect(names.sort()).toEqual([
      "create-your-verification-stack.md",
      "evidence.md",
      "formal.md",
      "maintenance.md",
      "oracles.md",
      "strategy.md",
    ]);

    const anchors: Record<string, string[]> = {
      "strategy.md": ["## Test levels", "## CI split"],
      "oracles.md": ["## Oracle catalog", "## Selection matrix"],
      "evidence.md": ["## Evidence ledger", "## Confidence tiers"],
      "formal.md": ["## Tooling notes", "## Limits"],
      "maintenance.md": ["## Stale tests", "## Mutation testing and kill matrix"],
      "create-your-verification-stack.md": [
        "## Write VERIFICATION.md",
        "## Create the verification CLI",
        "## Generate the project skills",
        "## Register the skills",
        "## Never impose a framework",
      ],
    };
    for (const [file, expected] of Object.entries(anchors)) {
      const reference = await loadManagedSkillReference("vv-verification", file);
      for (const anchor of expected) expect(reference).toContain(anchor);
    }

    const bootstrap = await loadManagedSkillReference(
      "vv-verification",
      "create-your-verification-stack.md",
    );
    expect(bootstrap).toContain("only after the user approves");
    expect(bootstrap).toContain("Never edit user-owned configuration silently");
  });

  test("vv-spec and vv-plan deliver verification intent without new template elements", async () => {
    const { loadManagedSkillReference } = await import("./managed-skills.js");
    const spec = await loadManagedSkillTemplate("vv-spec");
    const plan = await loadManagedSkillTemplate("vv-plan");
    expect(spec).toContain("verification intent");
    expect(spec).toContain("residual risk");
    expect(plan).toContain("oracle");
    expect(plan).toContain("inspectable evidence");

    const specTemplate = await loadManagedSkillReference("vv-spec", "spec-template.xml");
    const planTemplate = await loadManagedSkillReference("vv-plan", "plan-template.xml");
    expect(specTemplate).toContain("<strategy>");
    expect(specTemplate).toContain("<coverage>");
    expect(specTemplate).not.toContain("verification_intent");
    expect(planTemplate).toContain("<acceptance>");
    expect(planTemplate).toContain("<verification>");
    expect(planTemplate).not.toContain("verification_intent");
  });
});

describe("vv-execute tool-contracts reference", () => {
  test("is discovered and loads the generated catalog reference verbatim", async () => {
    const { listManagedSkillReferenceNames, loadManagedSkillReference } =
      await import("./managed-skills.js");
    const names = await listManagedSkillReferenceNames("vv-execute");
    expect(names).toContain("tool-contracts.md");

    const reference = await loadManagedSkillReference("vv-execute", "tool-contracts.md");
    const { renderToolContractsReference } = await import("./agent-tool-catalog.js");
    expect(reference).toBe(renderToolContractsReference());
  });

  test("the loaded reference carries the built package identity and contract revision", async () => {
    const { loadManagedSkillReference, loadManagedSkillTemplate } =
      await import("./managed-skills.js");
    const reference = await loadManagedSkillReference("vv-execute", "tool-contracts.md");
    const { PACKAGE_NAME, PACKAGE_VERSION, AGENT_TOOL_CONTRACT_REVISION } =
      await import("./agent-tool-contract.js");
    expect(reference).toContain(PACKAGE_NAME);
    expect(reference).toContain(PACKAGE_VERSION);
    expect(reference).toContain(AGENT_TOOL_CONTRACT_REVISION);
    // The reference stays on demand: it is not inlined into the always-loaded skill text.
    const template = await loadManagedSkillTemplate("vv-execute");
    expect(template).not.toContain("## Tools");
  });
});
