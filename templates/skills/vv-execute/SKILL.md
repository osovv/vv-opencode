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
Apply the delivery rules in rules. If the user chose direct implementation or requested native delegation (or already stated it for this run), reuse that choice; do not ask again. If neither the choice nor an agreed inline intent is available, present the recommendation and ask once. Do not auto-pick delegation.

When confirmation is needed: Wait for the user's answer before editing files, dispatching vv-implementer, or running implementation commands. Requesting independent review does not delegate implementation.
</step>

<step name="create-todo">
List task IDs in dependency order and track their status. Use the host's todo tool if available; otherwise keep a compact list in the session.
</step>

## Direct execution (default)

Use this workflow when the user chose direct execution. Write code yourself in the current session; the plan still governs task order, verification, required reviews, and commits.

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
Before accepting a task or wave, collect every independent review due for it, including reviews required by the plan or user. A missing review or unresolved blocking finding prevents acceptance. Address confirmed findings yourself in direct mode and verify the current revision. Once the acceptance criteria pass and the commit is complete or intentionally skipped with a warning, mark the task complete and continue in dependency order.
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
  &lt;contract&gt;
&lt;![CDATA[
...task's code snippet, copied with its CDATA wrapper from the plan...
]]&gt;
  &lt;/contract&gt;
  &lt;acceptance&gt;...task's criteria...&lt;/acceptance&gt;
  &lt;dependencies&gt;...material dependencies, affected consumers, and a diagnostic scenario exercising the property at risk...&lt;/dependencies&gt;
  &lt;verification&gt;Run the task's verification command from plan.xml and check each criterion against the observed output&lt;/verification&gt;
  &lt;write_scope&gt;...task's declared files, when the plan declares them...&lt;/write_scope&gt;
&lt;/assignment&gt;
```

Every material finding from plan.xml must be enumerated explicitly in the packet body — the implementer has zero session context. Keep the snippet inside its CDATA wrapper so code with angle brackets cannot blur the packet's element boundaries. The worker completes its own local edit, test, and fix cycle before reporting; do not interrupt it mid-cycle. One active implementation worker is the default.
</step>

<step name="delegated-handle-report">
Read the worker's ordinary report:
- DONE: verify the material changed code and evidence yourself. Run the test command from the plan (if specified) and check each acceptance criterion against evidence that actually reaches the changed behavior. A DONE report is a completed attempt, not acceptance.
- DONE_WITH_CONCERNS: read the concerns before proceeding. Address correctness or scope concerns by updating the packet; note observations and continue verification.
- NEEDS_CONTEXT or BLOCKED: a hard stop. Do not re-dispatch the unchanged stopped worker. Diagnose the stop from the report and the changed code, then return to the user for an explicit decision (fresh dispatch with the missing context, a different approach, or a plan change).

When verification fails, dispatch a follow-up vv-implementer with the specific failure details as a scoped correction packet in the format the delegated-review step defines.
</step>

<step name="delegated-review">
Collect every required review when due. For additional reviews, consider materially risky or cross-cutting tasks. Dispatch vv-spec-reviewer with a spec-compliance packet and/or vv-code-reviewer with the changed code and diff as native subagent calls — plain assignments, no protocol headers, no registration, no close step.

Collect their findings:
- PASS findings: proceed to commit.
- Any FAIL: route the findings to vv-implementer as a scoped correction packet that gives each finding the fields vv-implementer reuses — `Location`, `Symbol/Scope`, `Expected fix direction`, `Evidence`, `Verification target`; then verify the fix and run a scoped re-review that checks the prior findings against the fix and its material effects; unrelated optional improvements do not renew the loop.
- NEEDS_CONTEXT from a reviewer is a hard stop: surface it to the user instead of re-dispatching.

Review agents are read-only: a review never edits reviewed files.
</step>

<step name="delegated-commit">
After acceptance criteria pass and all required reviews pass for the current result, commit the task's changes under the commit discipline in rules, mark the task complete, and continue in dependency order.
</step>

## Closing (both deliveries)

<step name="close-run">
After the last task, prepare archival: ensure .vvoc/specs/archive/ exists, resolve a non-clobbering destination .vvoc/specs/archive/&lt;id&gt;-&lt;timestamp&gt;/, update the linked spec and plan top-level statuses to applied, move the entire .vvoc/specs/&lt;id&gt;/ directory there, and commit the archival change separately. If the archive move fails, stop and report the exact source and destination paths; do not claim execution is complete.

Then report the selected delivery, completed tasks, changed files, acceptance outcome, and archive paths, and ask the user whether they want a review; vv-review can check the implementation against the spec.
</step>
</workflow>

<rules>
- Write execution output in English by default. Use the user's language only for dialogue; if the user explicitly requests a different output language, follow that request.
- Direct execution is the default. Native delegation happens only when the user explicitly requested it; an already-stated choice is reused without asking again.
- If the approved plan declares an &lt;execution&gt;&lt;mode&gt;inline section compatible with the user's explicit choice, reuse the declared intent without asking again. A retired tracked mode stops at the check-retired-tracking step instead of being reused.
- If execution intent is missing, or the plan and the user conflict, stop and ask for one explicit decision before any writes. Do not guess and do not silently switch policy mid-run.
- Commit discipline: after verification and required reviews, commit the task's changes. Follow the repository's commit rules and recent history (`git log --oneline -10`). Put a business reference in the subject only if the convention permits it; otherwise use the body/footer when needed. Do NOT include internal T-NNN task IDs. If git is unavailable, skip with a warning; if the commit fails, report the failure and stop. Commit per task by default, or per wave when the plan defines waves or several small tasks are tightly coupled. Do not collapse a multi-wave plan into one final commit.
- Verification: choose checks at the level where the risk arises. A green general check that cannot reach the changed path is not evidence for a material criterion.
- Model selection respects the configured semantic roles; do not suggest escalating to the smart model for routine work. vv-implementer runs on the default role; reviewers use the reviewer role. A restart does not replace the recorded settings of the session family (a root session plus its forks and subagents). Use its assigned roles unless the user explicitly changes the family via `vvoc session set` or `/vv-settings`.
- NEEDS_CONTEXT and BLOCKED from a worker or reviewer are hard stops.
- A reviewer FAIL report is a findings result, never approval; a missing, cancelled, or failed review is never reported as passed.
</rules>

<artifact>
Supported delivery:
- direct: implement in the current session. Track progress, verify acceptance, collect required independent reviews, and commit per task or wave.
- requested native delegation: walk tasks in dependency order, dispatch vv-implementer with the extracted contract and acceptance criteria per task as a plain subagent call, read the material changed code and evidence yourself, spend independent review where it matters, and commit per task.

| Delivery | Implementer | Reviews | Commit |
|---|---|---|---|
| direct | current session | every required review, in addition to acceptance verification | per task or wave |
| requested native delegation | vv-implementer per task, plain subagent calls | every required review; additional review where risk warrants it | per task or wave |

Grep helpers for navigation in template-formatted XML (not a substitute for lint or approval). Set `plan` to the approved plan path and substitute the actual task ID.

```sh
sed -n '/<meta>/,/<\/meta>/p' "$plan"
sed -n '/<architecture>/,/<\/architecture>/p' "$plan"
grep '<TASK-T-' "$plan"
grep '<task_id>' "$plan"
grep -E '<(file|path)>[^<]+' "$plan"  # architecture paths, primary files, write-scope files
grep '<command>' "$plan"
sed -n '/<TASK-T-001>/,/<\/TASK-T-001>/p' "$plan"  # extract-task: contract and criteria
```
</artifact>

<refs>
- `references/tool-contracts.md` — generated four-tool contract reference; load only the tool section you need instead of the whole manual.
</refs>

<done>
All tasks are complete, acceptance criteria passed, requested reviews delivered their findings (and every review that was required actually completed), and task or wave commits are complete. The package is archived at .vvoc/specs/archive/&lt;id&gt;-&lt;timestamp&gt;/ with the linked spec and plan top-level statuses set to applied, the archival change is committed separately, and the final summary reports the selected delivery, completed tasks, changed files, acceptance outcome, and archive paths. A failed archive move means execution is not complete.
</done>
