// FILE: src/lib/managed-agents.test.ts
// VERSION: 0.9.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify prompt loading and review contracts, including rejection of untrusted session readers and preservation of edited scripts.
//   SCOPE: Bundled inventory and native permissions, bounded worker statuses and independent review with assigned reporting, the canonical controller and work-policy-default section, scoped prompt lookup and native history readers without portable skills.
//   DEPENDS: [bun:test, node:child_process, node:fs/promises, node:os, node:path, src/lib/managed-agents.ts, src/lib/vvoc-paths.ts]
//   LINKS: [M-CLI-MANAGED-AGENTS, V-M-CLI-MANAGED-AGENTS]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   [test scenarios] - Managed prompt behavior and native reader lookup are expressed through module-level tests.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-AGENT-SIMPLIFICATION T-001 - Check shipped inventory, native metadata parity and bounded working profiles.]
//   PREVIOUS: [C-BUNDLE-SESSION-HISTORY-SKILL T-005 - Added script delivery tests: install copies scripts/project_history.py byte-identically, sync keeps an up-to-date copy, and sync refreshes a modified copy back to the template.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MANAGED_NATIVE_AGENT_NAMES,
  MANAGED_PRIMARY_AGENT_NAMES,
  getManagedNativeAgentFrontmatter,
  getManagedAgentPromptPath,
  loadManagedAgentPromptTemplate,
  loadManagedAgentPromptText,
} from "./managed-agents.js";
import { loadManagedSkillReference, loadManagedSkillScript } from "./managed-skills.js";
import { installManagedSkillFiles, syncManagedSkillFiles } from "./opencode/agent-registrations.js";
import type { ResolvedPaths } from "./opencode/paths.js";
import { getGlobalVvocDir, getProjectVvocDir, getVvocAgentsDir } from "./vvoc-paths.js";

describe("managed agent prompts", () => {
  test("loads bundled guardian template", async () => {
    const template = await loadManagedAgentPromptTemplate("guardian");
    expect(template).toStartWith("---\n");
    expect(template).toContain("mode: subagent");
    expect(template).toContain("hidden: true");
    expect(template).toContain("You are performing a risk assessment of a coding-agent tool call.");
  });

  test("ships exactly the native inventory with guardian hidden", async () => {
    const names = [
      "guardian",
      "vv-controller",
      "vv-implementer",
      "vv-reviewer",
      "vv-reflector",
    ] as const;
    expect(MANAGED_NATIVE_AGENT_NAMES).toEqual(names);
    expect(MANAGED_PRIMARY_AGENT_NAMES).toEqual(["vv-controller"]);
    expect(getManagedNativeAgentFrontmatter("guardian").hidden).toBe(true);
    const files = await readdir(new URL("../../templates/agents/", import.meta.url));
    expect(files.sort()).toEqual(names.map((name) => `${name}.md`).sort());
  });

  test("native definitions and bundled working profiles enforce the same permissions", async () => {
    const denyDelegation = { action: "subagent", resource: "*", effect: "deny" } as const;
    const denyEdit = { action: "edit", resource: "*", effect: "deny" } as const;
    for (const name of ["vv-implementer", "vv-reviewer"] as const) {
      const metadata = getManagedNativeAgentFrontmatter(name);
      expect(metadata.mode).toBe("subagent");
      expect(metadata.permissions).toEqual(
        name === "vv-reviewer" ? [denyEdit, denyDelegation] : [denyDelegation],
      );
      const template = await loadManagedAgentPromptTemplate(name);
      const frontmatter = template.match(/^---\n([\s\S]*?)\n---\n/)?.[1];
      expect(Bun.YAML.parse(frontmatter ?? "")).toEqual(metadata);
      expect(template).not.toContain("VVOC_");
    }
  });

  test("loads bundled vv-controller template with profile-neutral universal guidance", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-controller");
    expect(template).toStartWith("---\n");
    expect(template).toContain("mode: primary");
    expect(template).toContain(
      "You are vv-controller, a coding agent responsible for the user's requested outcome.",
    );
    expect(MANAGED_PRIMARY_AGENT_NAMES.filter((name) => name === "vv-controller")).toHaveLength(1);
    expect([...template.matchAll(/^<([a-z_]+)>$/gm)].map((match) => match[1])).toEqual([
      "task_and_scope",
      "work_policy_default",
      "project_context",
      "repository_memory",
      "evidence_discipline",
      "working_cycle",
      "delegation_and_workflow",
      "communication",
    ]);
    const normalized = template.replace(/\s+/g, " ");
    expect(normalized).toContain("Use the user's language in replies");
    expect(normalized).toContain(
      "Keep system-level prompts and workflow artifacts in English unless their owning format requires otherwise",
    );
    expect(normalized).toContain(
      "Follow the work policy in this prompt or supplied for this session",
    );
    expect(normalized).toContain(
      "Perform repository exploration, investigation, planning, implementation, and verification in the current session",
    );
    expect(normalized).toContain(
      "For questions, reviews, investigations, and planning requests, present the requested findings or plan",
    );
    expect(normalized).toContain("Proceed to implementation when authorized by the user");
    for (const retired of [
      "core_principles",
      "working_state",
      "assumption_discipline",
      "editing_workflow",
      "reroute_on_evidence",
      "skill_trigger_rule",
      "source_and_authority",
      "stop_and_recovery",
      "plan_artifacts",
      "final_response_format",
      "task",
    ]) {
      expect(template).not.toContain(`<${retired}>`);
    }
    expect(template).not.toContain(".vvoc/specs/");
    expect(template).not.toContain("`vv-spec`");

    for (const inactivePolicyTerm of [
      "direct_change",
      "change_with_review",
      "explore",
      "investigator",
      "vv-implementer",
      "requiredReviewers",
      "VVOC_WORK_ITEM_ID",
      "work_item_open",
      "tracked_implementation_loop",
      "delegation_packet_convention",
    ]) {
      expect(template).not.toContain(inactivePolicyTerm);
    }
  });

  test("vv-controller template distinguishes stops, recovery, and completion without automatic handoff files", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-controller");
    const normalized = template.replace(/\s+/g, " ");

    // The automatic blocker-to-handoff-file ritual is gone.
    expect(template).not.toContain("<hard_stop_handoff>");
    expect(template).not.toContain("leave a compact handoff");

    expect(normalized).toContain(
      "A worker stop or exhausted loop returns control to the controller for diagnosis; it does not itself end the session",
    );
    expect(normalized).toContain(
      "redispatch only with a changed condition or approach, and never grant unlimited retries",
    );
    expect(normalized).toContain("A retry is not acceptance, a passing review, or completion");
    expect(normalized).toContain(
      "Write a handoff file only when the user requests a transfer or the session genuinely ends",
    );
    expect(normalized).toContain(
      "Resolve repository-answerable technical questions from code, contracts, tests, and documentation yourself",
    );
    expect(normalized).toContain("ask the user for genuine business-semantics decisions");
  });

  test("vv-controller template carries profile-neutral correctness leadership", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-controller");
    const normalized = template.replace(/\s+/g, " ");

    expect(template).toContain("<delegation_and_workflow>");
    expect(normalized).toContain("Own the correctness of delegated work");
    expect(normalized).toContain(
      "Before dispatch, resolve missing consumer-visible acceptance criteria",
    );
    expect(normalized).toContain(
      "Give each bounded task its material dependencies and at least one diagnostic scenario",
    );
    expect(normalized).toContain(
      "absence of discovered defects alone does not establish acceptance",
    );
    expect(normalized).toContain(
      "Support substantive completion claims with observed evidence that exercises the behavior at risk",
    );
  });

  test("vv-controller template keeps supported conclusions and separates pressure from evidence", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-controller");
    const normalized = template.replace(/\s+/g, " ");

    expect(normalized).toContain("Surface false premises and investigate the actual mechanism");
    expect(normalized).toContain("Vague doubt or unsupported pressure alone is not a trigger");
    expect(normalized).toContain(
      "briefly explain the supported conclusion and ask for a specific discrepancy when needed",
    );
    expect(normalized).toContain(
      "Handle explicit user changes in requirements through the applicable scope and approval process",
    );
    expect(normalized).toContain("Reopen supported conclusions on concrete evidence");
    expect(normalized).toContain("An unchecked claim is not settled");
    expect(normalized).toContain(
      "Once the required checks support the material claims for the current files and inputs, proceed",
    );
    expect(normalized).toContain(
      "Treat test results as evidence against the request and contracts",
    );
    expect(normalized).toContain(
      "Preserve required fresh verification, independent review, and explicit acceptance",
    );
    expect(normalized).toContain(
      "Surface a failing test that contradicts the agreed contract as a discrepancy before deciding whether the implementation or tests should change",
    );

    // No blanket bans on apologizing or agreeing, and no mandatory per-claim rituals.
    for (const banned of ["Never apologize", "Do not agree", "Mark each claim"]) {
      expect(template).not.toContain(banned);
    }
    expect(template).not.toContain("restate the requirement in one line in your own words");
  });

  test("controller retains repository memory, bounded authority and acceptance distinctions", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-controller");
    const normalized = template.replace(/\s+/g, " ");
    for (const obligation of [
      "Treat lessons and runbooks as advisory memory",
      "Direct requests, supplied requirements and external plans are valid sources",
      "An unavailable independent reviewer never counts as a pass",
      "Do not impose a universal final-review pair",
      "keep the grant bounded and finite",
      "Respect reserved stops, host permissions, and destructive, publication, or credential-operation boundaries",
      "BLOCKED and NEEDS_CONTEXT suspend the affected work",
      "Report completion as controller-accepted when no independent review was assigned",
      "independently reviewed only after every registered review obligation passes for the current result",
      "two major strategy changes for the same task, two review rounds without convergence",
      "challenge at least one material assumption with a diagnostic counterexample",
      "Distinguish write scope, impact scope, and verification scope",
      "reconcile the result with every part of the request",
    ])
      expect(normalized).toContain(obligation);
  });

  test("worker stays within the assigned design and reports fresh verification with a plain status", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-implementer");
    expect(template).toMatch(/design established by the controller/i);
    expect(template).toContain("writes within the assigned scope");
    expect(template).toContain("affected consumers");
    expect(template).toContain("return the decision to the controller");
    expect(template).toContain("exact commands and fresh results");
    expect(template).toContain(
      "plain status line: DONE, DONE_WITH_CONCERNS, NEEDS_CONTEXT or BLOCKED",
    );
  });

  test("review is independent, read-only and defers to the assigned method and format", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-reviewer");
    expect(template).toContain("Review independently");
    expect(template).toContain("Do not edit, run mutating commands");
    expect(template).toContain("initial review");
    expect(template).toContain("scoped re-review");
    expect(template).toContain("assigned review method and report format first");
    expect(template).toContain("No skill is required");
    expect(template).not.toMatch(/\b(PASS|FAIL|NEEDS_CONTEXT)\b/);
    expect(template).toContain("Separate uncertainty and missing evidence");
  });

  test("loads bundled vv-reflector template with read-only subagent-tree contract", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-reflector");
    const normalized = template.replace(/\s+/g, " ");

    expect(template).toContain("You are the vv-reflector subagent");
    expect(normalized).toContain("read-only analyst");
    expect(normalized).toContain("session and its subagent tree");
    expect(normalized).toContain("vvoc-project-session-history/scripts/session-graph.py");
    expect(normalized).toContain("session-graph.py not found");
    expect(normalized).toContain("Read-only. Never edit, write, or run mutating commands.");
    expect(normalized).toContain("Never spawn a subagent.");
    expect(normalized).toContain("Return at most ten proposals");
    expect(normalized).toContain("Return only the proposal list");
  });

  test("reflector locates installed readers in trusted project, global and native link roots only", async () => {
    const template = await loadManagedAgentPromptTemplate("vv-reflector");
    const locate = template.split("```bash\n")[1]?.split("```")[0];
    expect(locate).toBeDefined();
    const root = await mkdtemp(join(tmpdir(), "reflector-locate-"));
    const config = join(root, "cfg");
    const project = join(root, ".vvoc", "skills");
    const global = join(config, "vvoc", "skills");
    const linked = join(root, "native", "skills", "vvoc");
    const asset = join("vvoc-project-session-history", "scripts", "session-graph.py");
    const run = () =>
      spawnSync("bash", ["-c", `${locate}\nprintf '%s' "$SCRIPT"`], {
        cwd: root,
        env: { HOME: root, XDG_CONFIG_HOME: config, OPENCODE_CONFIG_DIR: join(root, "native") },
        encoding: "utf8",
      });
    try {
      expect(run().status).toBe(1);
      for (const path of [project, global, join(root, "foreign")]) {
        await installManagedSkillFiles({ managedSkillsDirPath: path } as ResolvedPaths, {
          force: false,
        });
      }
      await mkdir(join(root, "native", "skills"), { recursive: true });
      const foreign = join(root, "foreign");
      await symlink(foreign, linked);
      expect(run().stdout).toBe(join(project, asset));
      await rm(join(project, asset));
      await symlink(join(foreign, asset), join(project, asset));
      expect(run().stdout).toBe(join(global, asset));
      await rm(join(project, asset));
      await writeFile(join(project, asset), "# untrusted local script");
      expect(run().stdout).toBe(join(global, asset));
      await rm(project, { recursive: true });
      await symlink(foreign, project);
      expect(run().stdout).toBe(join(global, asset));
      await rm(join(global, asset));
      expect(run().status).toBe(1);
      await rm(linked);
      await symlink(global, linked);
      await rm(project);
      await installManagedSkillFiles({ managedSkillsDirPath: global } as ResolvedPaths, {
        force: true,
      });
      expect(run().stdout).toBe(join(global, asset));
      for (const dir of [".vvoc", "cfg/vvoc"]) {
        await rm(join(root, dir), { recursive: true, force: true });
        await symlink(root, join(root, dir));
      }
      expect(run().status).toBe(1);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  test("prefers project managed prompt over global prompt", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-managed-prompt-home-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-prompt-project-"));
    const previousConfigHome = process.env.XDG_CONFIG_HOME;

    try {
      process.env.XDG_CONFIG_HOME = configHome;

      const globalAgentsDir = getVvocAgentsDir(getGlobalVvocDir());
      const projectAgentsDir = getVvocAgentsDir(getProjectVvocDir(projectDir));
      await mkdir(globalAgentsDir, { recursive: true });
      await mkdir(projectAgentsDir, { recursive: true });
      await writeFile(
        getManagedAgentPromptPath(globalAgentsDir, "guardian"),
        "Global guardian prompt.\n",
        "utf8",
      );
      await writeFile(
        getManagedAgentPromptPath(projectAgentsDir, "guardian"),
        "Project guardian prompt.\n",
        "utf8",
      );

      expect(await loadManagedAgentPromptText(projectDir, "guardian")).toBe(
        "Project guardian prompt.\n",
      );
    } finally {
      if (previousConfigHome === undefined) {
        delete process.env.XDG_CONFIG_HOME;
      } else {
        process.env.XDG_CONFIG_HOME = previousConfigHome;
      }
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("falls back to global managed prompt when project prompt is missing", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-managed-prompt-home-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-prompt-project-"));
    const previousConfigHome = process.env.XDG_CONFIG_HOME;

    try {
      process.env.XDG_CONFIG_HOME = configHome;

      const globalAgentsDir = getVvocAgentsDir(getGlobalVvocDir());
      await mkdir(globalAgentsDir, { recursive: true });
      await writeFile(
        getManagedAgentPromptPath(globalAgentsDir, "guardian"),
        "Global guardian prompt.\n",
      );

      expect(await loadManagedAgentPromptText(projectDir, "guardian")).toBe(
        "Global guardian prompt.\n",
      );
    } finally {
      if (previousConfigHome === undefined) {
        delete process.env.XDG_CONFIG_HOME;
      } else {
        process.env.XDG_CONFIG_HOME = previousConfigHome;
      }
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});

describe("managed skill reference installation", () => {
  /** Minimal resolved-paths view: only managedSkillsDirPath is consumed by the skill installers. */
  function skillsPaths(managedSkillsDirPath: string): ResolvedPaths {
    return { managedSkillsDirPath } as unknown as ResolvedPaths;
  }

  test("installManagedSkillFiles copies the vvoc-usage-analytics query reference into a temp scope", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vvoc-managed-analytics-"));
    try {
      const results = await installManagedSkillFiles(skillsPaths(dir), { force: false });
      const copied = join(dir, "vvoc-usage-analytics", "references", "opencode-db-queries.md");
      expect(existsSync(copied)).toBe(true);
      expect(results.find((result) => result.path === copied)?.action).toBe("created");
      expect(await readFile(copied, "utf8")).toBe(
        await loadManagedSkillReference("vvoc-usage-analytics", "opencode-db-queries.md"),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("syncManagedSkillFiles keeps an up-to-date copied reference", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vvoc-managed-analytics-sync-"));
    try {
      await installManagedSkillFiles(skillsPaths(dir), { force: false });
      const copied = join(dir, "vvoc-usage-analytics", "references", "opencode-db-queries.md");
      const synced = await syncManagedSkillFiles(skillsPaths(dir), { force: true });
      expect(synced.find((result) => result.path === copied)?.action).toBe("kept");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("installManagedSkillFiles copies the vvoc-project-session-history script byte-identically", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vvoc-managed-project-history-"));
    try {
      const results = await installManagedSkillFiles(skillsPaths(dir), { force: false });
      const copied = join(dir, "vvoc-project-session-history", "scripts", "project_history.py");
      expect(existsSync(copied)).toBe(true);
      expect(results.find((result) => result.path === copied)?.action).toBe("created");
      expect(await readFile(copied, "utf8")).toBe(
        await loadManagedSkillScript("vvoc-project-session-history", "project_history.py"),
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("syncManagedSkillFiles keeps a shipped script and preserves a user edit even with force", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vvoc-managed-project-history-sync-"));
    try {
      await installManagedSkillFiles(skillsPaths(dir), { force: false });
      const copied = join(dir, "vvoc-project-session-history", "scripts", "project_history.py");

      const kept = await syncManagedSkillFiles(skillsPaths(dir), { force: true });
      expect(kept.find((result) => result.path === copied)?.action).toBe("kept");

      await writeFile(copied, "# user-edited script\n", "utf8");
      const refreshed = await syncManagedSkillFiles(skillsPaths(dir), { force: true });
      expect(refreshed.find((result) => result.path === copied)?.action).toBe("skipped");
      expect(await readFile(copied, "utf8")).toBe("# user-edited script\n");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
