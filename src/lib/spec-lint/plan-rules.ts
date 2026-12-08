// FILE: src/lib/spec-lint/plan-rules.ts
// VERSION: 1.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Plan artifact rules: template compliance, task/wave identity, and the retired tracked-execution diagnostic at the plan boundary.
//   SCOPE: lintPlan over the positioned tree (status, architecture mirror, waves and TASK-T-NNN tasks, dependencies, snippet CDATA, lifecycle completeness, cross-file subset hookup) plus a narrow diagnostic that reports retired classic/delegated tracked execution modes and review_checkpoints so a legacy tracked plan is never interpreted as an ordinary plan.
//   DEPENDS: [src/lib/spec-lint/parser.ts]
//   LINKS: [M-SPEC-LINT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   lintRetiredTrackedExecution - Retired tracked-execution diagnostic at the plan boundary.
//   lintPlan - Plan template, identity, reference, and lifecycle rules.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-REMOVE-WORKFLOW-PLUGIN - Removed delegated fact collection, delegated write-scope obligations, and checkpoint execution rules; added the retired tracked-execution diagnostic so legacy classic/delegated plans and review_checkpoints stop at the plan boundary instead of being interpreted as ordinary plans.]
//   PREVIOUS: [C-SPEC-LINT-RULES-SPLIT-R1 - Extracted plan rules, delegated fact collection, and execution-section validation from the former src/lib/spec-lint.ts monolith into this zone module.]
// END_CHANGE_SUMMARY

import {
  ACCEPTANCE_CHILDREN,
  checkChildren,
  checkPackageLayout,
  child,
  children,
  DOC_STATUSES,
  EXECUTION_MODES,
  IDENTITY_PATTERNS,
  LINT_VERSION,
  nonEmpty,
  PLAN_CONTRACT,
  PLAN_FILE_CHILDREN,
  requiresCompleteness,
  RETIRED_TRACKED_EXECUTION_MODES,
  SpecLintFinding,
  SpecLintOptions,
  SpecLintVerdict,
  TASK_CHILDREN,
  TASK_DEPENDS_CHILDREN,
  TASK_ID_REF,
  TASK_STATUSES,
  TASK_WRITE_SCOPE_CHILDREN,
  textOf,
  VERIFICATION_CHILDREN,
  WAVE_CHILDREN,
  type XmlNode,
} from "./parser.js";
import { resolveSpecFacts } from "./cross-file-rules.js";
import type { SpecFacts } from "./spec-rules.js";

// START_BLOCK_EXECUTION_LEGACY
/**
 * Retired tracked-execution diagnostic at the plan boundary. Tracked
 * classic/delegated execution and review_checkpoints were removed with the
 * workflow plugin; a plan that still declares them is never interpreted as an
 * ordinary plan. Ordinary inline plans and plans without an execution section
 * pass untouched, and prose that merely mentions checkpoints is not flagged.
 */
export function lintRetiredTrackedExecution(
  root: XmlNode,
  file: string,
  findings: SpecLintFinding[],
): void {
  const executionNode = child(root, "execution");
  if (!executionNode) return;
  checkChildren(executionNode, PLAN_CONTRACT.execution, file, findings);

  const modeNode = child(executionNode, "mode");
  const mode = textOf(modeNode);
  if (RETIRED_TRACKED_EXECUTION_MODES.has(mode)) {
    findings.push({
      severity: "error",
      rule: "execution.retired",
      message: `execution mode "${mode}" declares retired tracked execution; the vvoc work-item tracker was removed, so finish this plan on a prior release (<= 2.11.0) or obtain an approved amendment that drops the tracked mode`,
      file,
      line: modeNode?.line ?? executionNode.line,
    });
  } else if (!EXECUTION_MODES.has(mode)) {
    findings.push({
      severity: "error",
      rule: "execution.mode",
      message: `execution mode "${mode}" is not one of inline`,
      file,
      line: modeNode?.line ?? executionNode.line,
    });
  }

  const reviewCheckpointsNode = child(executionNode, "review_checkpoints");
  if (reviewCheckpointsNode) {
    findings.push({
      severity: "error",
      rule: "execution.retired",
      message:
        "review_checkpoints declare retired tracked checkpoint obligations; the vvoc work-item tracker was removed, so finish this plan on a prior release (<= 2.11.0) or obtain an approved amendment that replaces checkpoints with ordinary verification entries",
      file,
      line: reviewCheckpointsNode.line,
    });
  }
}
// END_BLOCK_EXECUTION_LEGACY

// START_BLOCK_PLAN_RULES
export function lintPlan(
  root: XmlNode,
  file: string,
  parseFindings: SpecLintFinding[],
  specByLabel: Map<string, SpecFacts>,
  options: SpecLintOptions,
): SpecLintVerdict {
  const findings = [...parseFindings];
  checkChildren(root, PLAN_CONTRACT.plan, file, findings);

  const statusNode = child(root, "status");
  const status = textOf(statusNode);
  if (!DOC_STATUSES.has(status)) {
    findings.push({
      severity: "error",
      rule: "lifecycle.status",
      message: `plan status "${status}" is not one of draft, approved, applied`,
      file,
      line: statusNode?.line ?? root.line,
    });
  }
  const completeness = requiresCompleteness(root);

  // Cross-file facts are resolved early so architecture depends_on may reference
  // spec components that the plan does not touch.
  const specPathNodeEarly = child(root, "spec");
  const specFacts = options.skipCrossFile
    ? undefined
    : resolveSpecFacts(textOf(specPathNodeEarly), specByLabel);

  // Architecture: component identity elements mirroring the spec.
  const architectureNode = child(root, "architecture");
  const componentSlugs: string[] = [];
  if (architectureNode) {
    checkChildren(architectureNode, PLAN_CONTRACT.architecture, file, findings);
    const seen = new Set<string>();
    for (const c of architectureNode.children) {
      if (!IDENTITY_PATTERNS.component.test(c.name)) {
        findings.push({
          severity: "error",
          rule: "identity.pattern",
          message: `architecture element <${c.name}> does not match the COMPONENT-UPPER-SLUG pattern mirrored from spec.xml`,
          file,
          line: c.line,
        });
        continue;
      }
      if (seen.has(c.name)) {
        findings.push({
          severity: "error",
          rule: "identity.duplicate",
          message: `architecture component ${c.name} is declared more than once`,
          file,
          line: c.line,
        });
        continue;
      }
      seen.add(c.name);
      componentSlugs.push(c.name);
      checkChildren(
        c,
        { names: ["name", "purpose", "file", "contract", "depends_on"] },
        file,
        findings,
      );
      const fileNode = child(c, "file");
      if (fileNode) checkChildren(fileNode, { names: PLAN_FILE_CHILDREN }, file, findings);
    }

    for (const c of architectureNode.children) {
      for (const dep of children(c, "depends_on")) {
        const ref = textOf(dep);
        if (!ref) continue;
        const target = ref.startsWith("COMPONENT-") ? ref : `COMPONENT-${ref}`;
        const knownLocally = seen.has(target);
        const knownInSpec = specFacts?.componentSlugs.includes(target) ?? false;
        // Without a resolved spec, non-local references stay unverifiable: the
        // crossfile.spec_missing warning already reports the skipped checks.
        if (specFacts && !knownLocally && !knownInSpec) {
          findings.push({
            severity: "error",
            rule: "ref.dangling",
            message: `architecture depends_on references "${ref}" which is declared neither in this plan's architecture nor in the linked spec`,
            file,
            line: dep.line,
          });
        }
      }
    }
  }

  // Tasks: waves with TASK-T-NNN identity elements.
  const tasksNode = child(root, "tasks");
  const taskIds = new Set<string>();
  if (tasksNode) {
    checkChildren(tasksNode, PLAN_CONTRACT.tasks, file, findings);
    for (const wave of tasksNode.children) {
      if (!IDENTITY_PATTERNS.wave.test(wave.name)) {
        findings.push({
          severity: "error",
          rule: "identity.pattern",
          message: `wave element <${wave.name}> does not match the WAVE-N pattern`,
          file,
          line: wave.line,
        });
        continue;
      }
      checkChildren(wave, { names: WAVE_CHILDREN, identity: "task" }, file, findings);
    }

    for (const wave of tasksNode.children) {
      for (const task of wave.children) {
        if (!IDENTITY_PATTERNS.task.test(task.name)) {
          if (!WAVE_CHILDREN.includes(task.name as (typeof WAVE_CHILDREN)[number])) {
            findings.push({
              severity: "error",
              rule: "identity.pattern",
              message: `task element <${task.name}> does not match the TASK-T-NNN pattern`,
              file,
              line: task.line,
            });
          }
          continue;
        }
        if (taskIds.has(task.name)) {
          findings.push({
            severity: "error",
            rule: "identity.duplicate",
            message: `task ${task.name} is declared more than once`,
            file,
            line: task.line,
          });
          continue;
        }
        taskIds.add(task.name);
        checkChildren(task, { names: TASK_CHILDREN }, file, findings);
        const dependsNode = child(task, "depends_on");
        if (dependsNode)
          checkChildren(dependsNode, { names: TASK_DEPENDS_CHILDREN }, file, findings);
        const acceptanceNode = child(task, "acceptance");
        if (acceptanceNode)
          checkChildren(acceptanceNode, { names: ACCEPTANCE_CHILDREN }, file, findings);
        const verificationNode = child(task, "verification");
        if (verificationNode)
          checkChildren(verificationNode, { names: VERIFICATION_CHILDREN }, file, findings);
        const writeScopeNode = child(task, "write_scope");
        if (writeScopeNode)
          checkChildren(writeScopeNode, { names: TASK_WRITE_SCOPE_CHILDREN }, file, findings);

        const taskStatusNode = child(task, "status");
        const taskStatus = textOf(taskStatusNode);
        if (!TASK_STATUSES.has(taskStatus)) {
          findings.push({
            severity: "error",
            rule: "lifecycle.task_status",
            message: `task ${task.name} status "${taskStatus}" is not one of pending, in_progress, done, skipped`,
            file,
            line: taskStatusNode?.line ?? task.line,
          });
        }

        const snippetNode = child(task, "snippet");
        if (snippetNode && snippetNode.text.trim() !== "" && snippetNode.cdataCount === 0) {
          findings.push({
            severity: "error",
            rule: "snippet.cdata",
            message: `task ${task.name} has a non-empty <snippet> that is not wrapped in CDATA`,
            file,
            line: snippetNode.line,
          });
        }

        if (completeness) {
          if (!nonEmpty(child(task, "title"))) {
            findings.push({
              severity: "error",
              rule: "lifecycle.required",
              message: `task ${task.name} has an empty <title>; the plan is ${status} and must be complete`,
              file,
              line: task.line,
            });
          }
          if (!nonEmpty(child(task, "file"))) {
            findings.push({
              severity: "error",
              rule: "lifecycle.required",
              message: `task ${task.name} has an empty <file>; the plan is ${status} and must be complete`,
              file,
              line: task.line,
            });
          }
          if (!nonEmpty(child(task, "description"))) {
            findings.push({
              severity: "error",
              rule: "lifecycle.required",
              message: `task ${task.name} has an empty <description>; the plan is ${status} and must be complete`,
              file,
              line: task.line,
            });
          }
          const acceptance = child(task, "acceptance");
          if (!acceptance || children(acceptance, "criterion").length === 0) {
            findings.push({
              severity: "error",
              rule: "lifecycle.required",
              message: `task ${task.name} has no acceptance criteria; the plan is ${status} and must be complete`,
              file,
              line: acceptance?.line ?? task.line,
            });
          }
          const verification = child(task, "verification");
          if (!verification || children(verification, "command").length === 0) {
            findings.push({
              severity: "error",
              rule: "lifecycle.required",
              message: `task ${task.name} has no verification command; the plan is ${status} and must be complete`,
              file,
              line: verification?.line ?? task.line,
            });
          }
        }
      }
    }

    for (const wave of tasksNode.children) {
      for (const task of wave.children) {
        const dependsNode = child(task, "depends_on");
        if (!dependsNode) continue;
        for (const ref of children(dependsNode, "task_id")) {
          const value = textOf(ref);
          if (!value) continue;
          if (!TASK_ID_REF.test(value) || !taskIds.has(`TASK-${value}`)) {
            findings.push({
              severity: "error",
              rule: "ref.dangling",
              message: `task_id references "${value}" which is not a declared task in this plan`,
              file,
              line: ref.line,
            });
          }
        }
      }
    }
  }

  if (completeness) {
    const metaNode = child(root, "meta");
    const required: Array<[string, XmlNode | undefined]> = metaNode
      ? [
          ["meta.summary", child(metaNode, "summary")],
          ["meta.waves", child(metaNode, "waves")],
          ["meta.affected_modules", child(metaNode, "affected_modules")],
          ["meta.complexity", child(metaNode, "complexity")],
        ]
      : [];
    for (const [label, node] of required) {
      if (!nonEmpty(node)) {
        findings.push({
          severity: "error",
          rule: "lifecycle.required",
          message: `<${label}> is empty; the plan is ${status} and must be complete`,
          file,
          line: node?.line ?? root.line,
        });
      }
    }
    if (tasksNode && tasksNode.children.length === 0) {
      findings.push({
        severity: "error",
        rule: "lifecycle.required",
        message: `<tasks> declares no waves; the plan is ${status} and must be complete`,
        file,
        line: tasksNode.line,
      });
    }
  }

  // Optional execution section: retired tracked modes stop at the plan boundary.
  lintRetiredTrackedExecution(root, file, findings);

  // Cross-file: plan components are a subset of spec components.
  if (!options.skipCrossFile) {
    const specPath = textOf(specPathNodeEarly);
    if (!specFacts) {
      findings.push({
        severity: "warning",
        rule: "crossfile.spec_missing",
        message: `linked spec "${specPath || "(empty)"}" was not part of this lint run; plan-subset-of-spec checks were skipped`,
        file,
        line: specPathNodeEarly?.line ?? root.line,
      });
    } else {
      const specSlugs = new Set(specFacts.componentSlugs);
      for (const slug of componentSlugs) {
        if (!specSlugs.has(slug)) {
          const archNode = architectureNode?.children.find((c) => c.name === slug);
          findings.push({
            severity: "error",
            rule: "crossfile.plan_component",
            message: `plan architecture component ${slug} does not exist in the linked spec; plan components must be a subset of spec components`,
            file,
            line: archNode?.line ?? root.line,
          });
        }
      }
    }
  }

  checkPackageLayout(file, findings);

  return {
    version: LINT_VERSION,
    file,
    kind: "plan",
    ok: !findings.some((f) => f.severity === "error"),
    findings,
  };
}
// END_BLOCK_PLAN_RULES
