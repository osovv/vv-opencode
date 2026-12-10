---
name: vv-review
description: Use when the user asks for a review of a code change or of an implementation against its spec — dispatches vv-spec-reviewer and vv-code-reviewer as native subagents, reports findings, and stops before fixes
---

<scope>
Route review requests to the appropriate reviewer sub-agents (vv-spec-reviewer, vv-code-reviewer) and present their findings. Your output is the review report: within this skill, do NOT implement fixes and do NOT delegate to implementers.

Pin the review scope yourself — a commit, a diff, or named files — pass it in every reviewer packet, and review only that scope. If the covered files change during the review, say so explicitly instead of reviewing a moving tree.
</scope>

<workflow>
1. Treat this request as a review-only request: reviewer agents are read-only and never edit reviewed files.
2. Decide what kind of review is needed:
   - Spec review (vv-spec-reviewer): when checking against a spec or acceptance criteria.
   - Code review (vv-code-reviewer): when checking for bugs, regressions, maintainability, or security.
   - Both: when the request calls for comprehensive review.
3. Dispatch each selected reviewer as a native subagent call with a plain assignment packet: the review scope (files, diff, or spec), what to check, the report format, and for a re-review the prior findings. No protocol header, no registration, and no close step exist — the reviewers' ordinary reports are the results.
4. Collect the findings from every selected reviewer. A reviewer FAIL is a completed finding result; it does not route to vv-implementer and must not prevent other reviewers from completing. If a reviewer is cancelled, fails to deliver, or returns NEEDS_CONTEXT, report it under the not-completed rule in rules.
5. Present the collected findings in one report and stop.
</workflow>

<rules>
- Findings are the FINAL output. Do NOT proceed to fixes without explicit user confirmation.
- When the request is a re-review after a fix, scope the reviewer packets to a scoped re-review: verify the prior findings against the fix and the fix's material effects — including directly affected consumers where necessary — rather than re-reviewing an entire unchanged change from scratch. Take the prior findings from the request; if it carries none, ask for them or run an initial review. Cosmetic preferences and unrelated optional improvements do not renew the correction loop.
- Present findings honestly: "no findings" means no defect was discovered within the reviewed scope, not a guarantee of correctness. Note material verification gaps and what the review could not establish; do not turn an empty findings list into a completion or correctness claim.
- A missing, cancelled, or failed review is reported as not completed — never as passed and never folded into a pass.
</rules>

<artifact>
Finding format:
`[Severity] path:line (symbol/scope) — what is wrong, why it matters, and the expected fix direction`

Severities:
- Critical: bug, crash, data loss, security issue.
- Important: missing feature, wrong behavior, spec violation.
- Minor: style, clarity, improvement suggestion.
</artifact>

<done>
Every required reviewer reported (or every non-reporting reviewer is explicitly named as not completed), the findings report is presented, and no files were edited. Stop before any fix.
</done>
