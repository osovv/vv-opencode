---
name: vv-execute
description: Use when the user explicitly selects the native plan-package execution workflow — validate an approved plan.xml, execute tasks directly or with requested native delegation, with verification and commits
---

<scope>
Execute an approved plan.xml from .vvoc/specs/&lt;id&gt;/plan.xml: first validate the plan, then execute its tasks in dependency order with verification and commits.

Work directly in this session by default. When the user explicitly requests delegation, dispatch native subagents — vv-implementer for bounded implementation packets, reviewer agents for independent review — and collect their ordinary reports. There is no vvoc work-item tracking: assignments and findings travel through plain subagent calls, and no registration, header, or close step exists.
</scope>

<workflow>
<step name="load-plan">
Read plan.xml from .vvoc/specs/&lt;id&gt;/plan.xml. Use the artifact grep helpers to understand scope and execution order. Also check whether a sibling design-context.xml exists (.vvoc/specs/&lt;id&gt;/design-context.xml) — note it as available context for reviewers but do not treat it as a requirements source.
</step>

<step name="validate-plan">
Checks:
- Plan file exists and is readable.
- The plan path is an active plan under .vvoc/specs/&lt;id&gt;/ with the plan as a sibling of spec.xml. Reject plans under any archive/ directory.
- The plan contains a &lt;plan&gt; root tag.
- The plan contains a non-empty top-level &lt;status&gt; whose value is approved. If it is draft, stop and ask the user to approve the plan first. If it is applied, stop and report that the plan has already been applied. If it is missing or any other value, stop and report the invalid lifecycle status.
- The plan contains a non-empty &lt;spec&gt; path pointing to a readable active spec file at .vvoc/specs/&lt;id&gt;/spec.xml. Stop and report if the spec path is under archive/.
- The linked spec's top-level &lt;status&gt; is approved. If it is draft, applied, missing, or invalid, stop and report that vv-execute requires an approved active spec.
- The plan contains a &lt;tasks&gt; section with at least one &lt;TASK-T-NNN&gt; element grouped under &lt;WAVE-N&gt; elements.
- Each task element name matches the TASK-T-NNN pattern and the task has non-empty &lt;title&gt; and &lt;file&gt;. There is no child id element — identity lives in the element name.
- Each task has &lt;snippet&gt; (may be empty but must exist) and an &lt;acceptance&gt; section with at least one &lt;criterion&gt;.
- Plan architecture components use COMPONENT-UPPER-SLUG element names and every component exists in the linked spec's components section — plan components are a subset of spec components.

If any check fails, stop and report the issue with line numbers. Do not proceed with a broken plan.
</step>

<step name="check-retired-tracking">
Before any write or dispatch, check the plan for retired tracked-execution requirements: run the vvoc spec-package linter (`vvoc lint` on the spec package, or lint the plan directly). A plan that declares an &lt;execution&gt;&lt;mode&gt; of classic or delegated, or a &lt;review_checkpoints&gt; section, is a legacy tracked plan: the vvoc work-item tracker was removed, so this skill must not interpret it as an ordinary plan.

When the linter reports execution.retired, stop before any write or dispatch and tell the user both paths:
- finish the plan on a prior vv-opencode release (2.11.0 or earlier), or
- obtain an approved amendment that drops the tracked mode and replaces checkpoints with ordinary per-task verification entries — never rewrite or downgrade the approved plan yourself.

Do not silently run a tracked plan inline. Prose that merely mentions checkpoints without a declared &lt;review_checkpoints&gt; section is historical text and does not block execution.
</step>

<step name="assess-complexity">
Assess the plan after validation and before implementation. Task count is only a weak signal: 10-15 small, localized, clear tasks can still suit direct execution, while a 2-3 task plan can benefit from requested delegation if it is risky or cross-cutting.

Consider:
- total task count and whether tasks are small/mechanical or broad/ambiguous
- number of target files and whether changes stay localized
- dependency graph shape and coupling between tasks
- whether public APIs, package exports, CLI behavior, setup flow, config locations, persistence, security, migrations, or user data handling change
- clarity and verifiability of acceptance criteria
- whether the plan requires architectural decisions, broad refactors, or integration-heavy coordination

Recommend direct execution when tasks are clear, localized, mechanically verifiable, and low-risk even if there are many small tasks. Recommend requested native delegation when tasks are ambiguous, high-risk, cross module boundaries, affect public/setup/config/security/persistence behavior, or the user wants isolated implementation and independent review. Delegation is not a token-saving trick: you still read the material changed code and evidence before accepting the result.
</step>

<step name="confirm-delivery">
Delivery resolution — direct execution is the default. If the user explicitly requested native delegation (or already stated it for this run), reuse that choice; do not ask again. Otherwise confirm: present a compact assessment and recommendation in the user's language and ask whether to execute directly or delegate implementation to native subagents. Do not auto-pick delegation.

Wait for the user's answer before editing files, dispatching vv-implementer, or running implementation commands.
</step>

<step name="create-todo">
Create a TodoWrite with all task IDs in dependency order for progress tracking.
</step>

## Direct execution (default)

Use this workflow when the user chose direct execution. Write code yourself in the current session; the plan contract still governs dependency order, TodoWrite tracking, acceptance verification, and commit discipline.

<step name="direct-extract">
Use the extract-task helper to pull the full task content: task id and title, file path, code snippet from CDATA, acceptance criteria, and dependencies.
</step>

<step name="direct-prepare-context">
Read the target file and any directly relevant local contracts, tests, or surrounding implementation before editing. Keep context bounded to the current task or wave. If the task depends on previous tasks, verify those dependencies are completed before editing.
</step>

<step name="direct-implement">
Apply the smallest correct change that satisfies the task contract and acceptance criteria. Follow repository instructions, semantic markup rules, and existing patterns. If scope expands beyond the assessed complexity, stop and reroute instead of continuing speculatively.
</step>

<step name="direct-verify">
Run the acceptance criteria for the task or wave. For each criterion:
- Can you point to a test, command, or deterministic check that proves it?
- Does the check pass?
- Does the check actually exercise the changed behavior at the level the risk arises, or is it a green general check that cannot reach the changed path?
- Did the implementation miss any edge cases?

If criteria fail with a clear local cause, fix and rerun verification. If criteria fail and the root cause, expected behavior, or safe fix path is unclear, stop and ask the user whether to switch the remaining execution to requested native delegation.
</step>

<step name="direct-close">
After the task's acceptance criteria pass and its task or wave commit is complete or intentionally skipped with a warning, mark the task complete in TodoWrite. If all tasks are done, proceed to completion. Otherwise move to the next task in dependency order.
</step>

<step name="direct-reroute">
Direct execution is allowed only while the work remains clear, bounded, and low-risk. Stop and ask the user whether to switch to requested native delegation when:
- the implementation crosses unexpected module or architecture boundaries
- public API, CLI behavior, package exports, setup flow, config locations, persistence, security, migrations, or user data handling become materially affected and were not already part of the assessment
- acceptance criteria are ambiguous or incomplete
- verification fails without a clear local cause
- repeated direct attempts do not converge
</step>

## Requested native delegation

Use this workflow only when the user explicitly requested delegation. Implementation ownership belongs to workers; architecture, important code reading, acceptance decisions, and final synthesis stay in this session.

<step name="delegated-dispatch-task">
For the next dependency-ready task, dispatch one bounded vv-implementer subagent with a complete packet:

```
&lt;assignment&gt;
  &lt;goal&gt;Implement &lt;component&gt; per spec and plan&lt;/goal&gt;
  &lt;contract&gt;...task's code snippet...&lt;/contract&gt;
  &lt;acceptance&gt;...task's criteria...&lt;/acceptance&gt;
  &lt;dependencies&gt;...material dependencies, affected consumers, and a diagnostic scenario exercising the property at risk...&lt;/dependencies&gt;
  &lt;verification&gt;Run the tests, verify all criteria pass&lt;/verification&gt;
  &lt;write_scope&gt;...task's declared files, when the plan declares them...&lt;/write_scope&gt;
&lt;/assignment&gt;
```

Every material finding from plan.xml must be enumerated explicitly in the packet body — the implementer has zero session context. The worker completes its own local edit, test, and fix cycle before reporting; do not interrupt it mid-cycle. One active implementation worker is the default.
</step>

<step name="delegated-handle-report">
Read the worker's ordinary report:
- DONE: verify the material changed code and evidence yourself. Run the test command from the plan (if specified) and check each acceptance criterion against evidence that actually reaches the changed behavior. A DONE report is a completed attempt, not acceptance.
- DONE_WITH_CONCERNS: read the concerns before proceeding. Address correctness or scope concerns by updating the packet; note observations and continue verification.
- NEEDS_CONTEXT or BLOCKED: a hard stop. Do not re-dispatch the unchanged stopped worker. Diagnose the stop from the report and the changed code, then return to the user for an explicit decision (fresh dispatch with the missing context, a different approach, or a plan change).

When verification fails, dispatch a follow-up vv-implementer with the specific failure details as a scoped correction packet.
</step>

<step name="delegated-review">
Spend independent review where it matters: after materially risky or cross-cutting tasks, or when the user asks for it. Dispatch vv-spec-reviewer with a spec-compliance packet and/or vv-code-reviewer with the changed code and diff as native subagent calls — plain assignments, no protocol headers, no registration, no close step.

Collect their findings:
- PASS findings: proceed to commit.
- Any FAIL: route the normalized findings to vv-implementer as a correction packet, verify the fix, and run a scoped re-review that checks the prior findings against the fix and its material effects; unrelated optional improvements do not renew the loop.
- NEEDS_CONTEXT from a reviewer is a hard stop: surface it to the user instead of re-dispatching.

A missing, cancelled, or failed review is never reported as a passed review. Review agents are read-only: a review never edits reviewed files.
</step>

<step name="delegated-commit">
After acceptance criteria pass and any requested reviews are collected, commit the task's changes under the commit discipline in rules, mark the task complete in TodoWrite, and move to the next task in dependency order.
</step>
</workflow>

<rules>
- Write execution output in English by default. Use the user's language only for dialogue; if the user explicitly requests a different output language, follow that request.
- Direct execution is the default. Native delegation happens only when the user explicitly requested it; an already-stated choice is reused without asking again.
- If the approved plan declares an &lt;execution&gt;&lt;mode&gt;inline section compatible with the user's explicit choice, reuse the declared intent without asking again. A retired tracked mode stops at the check-retired-tracking step instead of being reused.
- If execution intent is missing, or the plan and the user conflict, stop and ask for one explicit decision before any writes. Do not guess and do not silently switch policy mid-run.
- Commit discipline: after the task's acceptance criteria pass, commit the task's changes. Derive a business task identifier in priority order from the branch name ticket reference, then the spec package directory name or plan summary, then the plan title, then ask the user. Match the repository's existing convention (`git log --oneline -10`). Format `&lt;business-ref&gt; &lt;type&gt;(&lt;scope&gt;): &lt;task title&gt;`; if no business identifier is available, omit it. Do NOT include internal T-NNN task IDs. If git is unavailable, skip with a warning; if the commit fails, report the failure and stop. Inline commits per task by default, or per wave when the plan defines waves or several small tasks are tightly coupled. Do not collapse the whole plan into one final commit unless the plan is a single logical task or single logical wave.
- Verification: choose checks at the level where the risk arises. A green general check that cannot reach the changed path is not evidence for a material criterion.
- Model selection respects the configured semantic roles; do not suggest escalating to the smart model for routine work. vv-implementer runs on the default role regardless of task size. Reviewers run on the reviewer role; routine code or spec reviews do not need the smart role. Role assignments come from the vvoc configuration and presets; changing them requires an OpenCode restart, not a mid-run override.
- NEEDS_CONTEXT and BLOCKED from a worker or reviewer are hard stops.
- A reviewer FAIL report is a findings result, never approval; a missing, cancelled, or failed review is never reported as passed.
</rules>

<artifact>
Supported delivery:
- direct: walk tasks in dependency order and implement directly in the current session without subagent dispatch, while preserving TodoWrite tracking, acceptance verification, and per-task or per-wave commit discipline.
- requested native delegation: walk tasks in dependency order, dispatch vv-implementer with the extracted contract and acceptance criteria per task as a plain subagent call, read the material changed code and evidence yourself, spend independent review where it matters, and commit per task.

| Delivery | Implementer | Reviews | Commit |
|---|---|---|---|
| direct | current session | acceptance verification only | per task, or per wave when declared |
| requested native delegation | vv-implementer per task, plain subagent calls | independent review when risky or requested | per task |

Grep helpers:

| Helper | Command | Purpose |
|---|---|---|
| plan-meta | `sed -n '/&lt;meta&gt;/,/&lt;\/meta&gt;/p' PLAN_PATH` | plan metadata: summary, waves, complexity |
| plan-document-status | `sed -n '1,20p' PLAN_PATH \| grep '&lt;status&gt;'` | top-level lifecycle status |
| linked-spec | `sed -n '1,20p' PLAN_PATH \| grep '&lt;spec&gt;'` | linked spec path |
| spec-document-status | `sed -n '1,20p' SPEC_PATH \| grep '&lt;status&gt;'` | linked spec lifecycle status |
| architecture | `sed -n '/&lt;architecture&gt;/,/&lt;\/architecture&gt;/p' PLAN_PATH` | full architecture section |
| module-list | `grep '&lt;COMPONENT-' PLAN_PATH` | architecture component identities |
| extract-component | `sed -n '/&lt;COMPONENT-UPPER-SLUG&gt;/,/&lt;\/COMPONENT-UPPER-SLUG&gt;/p' PLAN_PATH` | one component by slug |
| list-tasks | `grep '&lt;TASK-T-' PLAN_PATH` | all task ids in document order |
| extract-task | `sed -n '/&lt;TASK-T-NNN&gt;/,/&lt;\/TASK-T-NNN&gt;/p' PLAN_PATH` | one full task by id |
| extract-snippet | `sed -n '/&lt;TASK-T-NNN&gt;/,/&lt;\/TASK-T-NNN&gt;/p' PLAN_PATH \| sed -n '/&lt;snippet&gt;/,/&lt;\/snippet&gt;/p'` | only the task snippet |
| extract-acceptance | `sed -n '/&lt;TASK-T-NNN&gt;/,/&lt;\/TASK-T-NNN&gt;/p' PLAN_PATH \| sed -n '/&lt;acceptance&gt;/,/&lt;\/acceptance&gt;/p'` | task acceptance criteria |
| task-file | `sed -n '/&lt;TASK-T-NNN&gt;/,/&lt;\/TASK-T-NNN&gt;/p' PLAN_PATH \| grep '&lt;file&gt;'` | target file for a task |
| task-status | `sed -n '/&lt;TASK-T-NNN&gt;/,/&lt;\/TASK-T-NNN&gt;/p' PLAN_PATH \| grep '&lt;status&gt;'` | task status |
| dependency-graph | `grep '&lt;task_id&gt;' PLAN_PATH` | all task dependencies |
| task-deps | `sed -n '/&lt;TASK-T-NNN&gt;/,/&lt;\/TASK-T-NNN&gt;/p' PLAN_PATH \| grep '&lt;task_id&gt;'` | dependencies for a task |
| count-tasks | `grep -c '&lt;TASK-T-' PLAN_PATH` | total tasks |
| all-files | `grep '&lt;path&gt;' PLAN_PATH` | all file paths in the plan |
| verification-commands | `grep '&lt;command&gt;' PLAN_PATH` | all verification commands |
</artifact>

<refs>
- `references/tool-contracts.md` — generated four-tool contract reference; load only the tool section you need instead of the whole manual.
</refs>

<done>
All tasks are complete, acceptance criteria passed, requested reviews delivered their findings (and every review that was required actually completed), and task or wave commits are complete. Then prepare archival: ensure .vvoc/specs/archive/ exists, resolve a non-clobbering destination .vvoc/specs/archive/&lt;id&gt;-&lt;timestamp&gt;/, update the linked spec and plan top-level statuses to applied, move the entire .vvoc/specs/&lt;id&gt;/ directory there, commit the archival change separately, and report the selected delivery, completed tasks, changed files, acceptance outcome, and archive paths. If the archive move fails, stop and report the exact source and destination paths; do not claim execution is complete. After the summary, ask the user whether they want a review; vv-review can check the implementation against the spec.
</done>
