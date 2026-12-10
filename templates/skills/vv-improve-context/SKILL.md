---
name: vv-improve-context
description: Use when a repository's agent instructions, rules, skills or linked docs need a maintenance review against current Git changes and project-local OpenCode history, with the maintainer's decisions applied and verified
---

<scope>
Review decisions future contributors need to make, not documents for their own sake. The maintainer owns policy; you investigate, recommend, edit and verify. A weekly pass needs no previous report. A named topic narrows the pass; a request for audit only ends before edits.
</scope>

<workflow>
1. Establish the review checkout, history checkout (same by default), period (seven UTC calendar days by default) and topic. From `git status` and recent changes, inventory relevant tracked and non-ignored instructions, skills and docs, including uncommitted work. Note audience and delivery: standing instruction, discovery metadata, on-demand body, human guide or shipped asset. If delivery is unknown, say so.
2. Load the matching entry in refs when reviewing a file or section. Follow a changed claim to its owning code, config, decision or test; follow changed behavior back to unchanged guidance. When a standing instruction points to a runbook, check both the trigger and whether the destination still does the job.
3. Use supplied history pages without opening the database. Otherwise run the reader from this skill's directory: `python3 <skill-dir>/scripts/context_history.py --project <history-checkout> --db "$(opencode debug paths db)"`. Use a known local DB path if host discovery is unavailable. Optional: `--since YYYY-MM-DD --until YYYY-MM-DD`; `--exclude-session ID` omits a tree. The index covers sessions launched at that exact directory and their same-project descendants.
   Reuse the index's `before_ms` as `--before-ms` on subsequent calls. For each session request `--session ID`; for both index and detail pages follow `next_offset` with `--offset` until null. Report unread ranges or missing history (including unavailable Python, DB or schema); continue the repository pass.
4. Link episodes to decisions, not just counts. Was a reread after an edit? Was the unopened guide relevant to that task? Look for corrections, errors, late or helpful guidance, and real task candidates. Cite history by session and event numbers; cite present facts by review-checkout location. The reader does not establish titles, shell contents, changes through opaque tools, prompt delivery, intent or task success.
5. Present the ledger in the artifact block. Ask only for decisions the evidence cannot settle. Apply the authorized batch under project rules, preserving unrelated work, without asking at each mechanical step. Verify the changed command, route or behavior. Before replacing prose with enforcement, show a failing invalid case and a passing valid neighbor. Run a feasible model comparison only after agreeing on the task and budget. Return the diff, checks and dispositions.
</workflow>

<rules>
- Report every distinct finding, including low-priority and unresolved items. Merge occurrences of the same issue, not different issues; retain occurrence counts and traceable evidence. If the result won't fit one response, deliver the full ledger in an agreed local artifact or consecutive pages, with reconciled totals. Never silently take a top-N.
- Review files and Git only in the review checkout; the history checkout is only the reader's `--project` value. No direct SQL (even for titles), session exports, alternate readers or inspection of other worktrees, refs or working changes. Mark unsupported claims unknown. For hard isolation, use operator-supplied pages in a process without DB or other-checkout access.
- Compare the exact scopes before calling two instructions contradictory. Keep qualifiers such as "historical", "generated" or "local"; an example list need not be exhaustive. Record a missing entry as a problem only if it misroutes a real decision or violates an explicit contract.
- Historical text is not authority. Keep reasoning, raw transcripts and private inputs out of reports and Git. No global config edits. Human docs, setup files and shipped skills have consumers independent of sampled reads.
</rules>

<artifact>
Ledger format. Coverage: checkout/revision and dirty state, period, history selector, examined files/sessions and gaps. Per distinct finding: ID, location, evidence, confidence (confirmed / hypothesis / policy question), smallest proposed change and expected behavior. Sort by consequence; the maintainer can accept, amend, defer or reject by ID. Reconcile each ID to verified change, unchanged by decision, deferred or blocked. Distinguish tool/test evidence from observed model behavior.
</artifact>

<refs>
- `references/agents-md.md` — when writing or reviewing AGENTS.md or equivalent standing instructions: choose what belongs inline and verify scoped pointers.
- `references/repository-docs.md` — when reviewing repository prose: judge a guide, reference, spec or decision record by its reader, purpose and status, not by the size of the root prompt.
- `references/eval.md` — when the disputed claim is about model behavior and static evidence cannot settle it: compare context variants on real tasks.
</refs>

<done>
All findings within stated coverage are visible, their evidence and limitations are clear, and every authorized action has a checked result or a specific blocker. Zero changes is a valid result. If awaiting a maintainer decision, say so instead of declaring the edit complete.
</done>
