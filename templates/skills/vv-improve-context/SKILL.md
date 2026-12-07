---
name: vv-improve-context
description: Run a recurring paired maintenance review of a working repository's agent instructions, rules, skills and linked docs using current Git evidence and project-local OpenCode history. Apply and verify the maintainer's decisions.
---

<scope>
Review decisions future contributors need to make, not documents for their own sake. The maintainer owns policy; you investigate, recommend, edit and verify. A weekly pass needs no previous report. A named topic narrows the pass; a request for audit only ends before edits.
</scope>

<workflow>
1. Establish the review checkout, history checkout (same unless specified), period (default: seven UTC calendar days) and any topic. Start from `git status`, recent changes including uncommitted work, tracked and non-ignored project instructions, skill catalogs and the docs they route to. Inspect both directions: check instructions against their owning code/config/tests; follow changed behavior back to unchanged instructions. Distinguish auto-loaded text, descriptions, on-demand bodies, human docs and shipped assets. Don't assume every Markdown byte reaches the model.
2. Read project evidence from OpenCode. If supplied reader pages, use those directly and account for gaps; do not open the database. Otherwise, with the script from **this skill's** directory, run `python3 <skill-dir>/scripts/context_history.py --project <history-checkout> --db "$(opencode debug paths db)"`. Supply `--since YYYY-MM-DD --until YYYY-MM-DD` for a specific interval, or a known local database path if host path discovery is unavailable. The index selects sessions launched at that exact directory plus their same-project descendants. `--exclude-session ID` excludes a tree (also useful for the review that developed this skill). Keep the index's `before_ms` as `--before-ms` on subsequent calls so new activity doesn't extend the review. For each returned ID run the same command plus `--session ID`. Follow `next_offset` with `--offset` until null for every index and detail page. If interrupted, retain your place and report the unread range; a printed page is not the whole result. Missing DB, Python, unsupported schema or no matches: do the repository pass and state the coverage gap.
3. Join evidence around a decision. A possible correction, search loop, failed command or late skill load is a lead. Check what happened before and after, what the instruction said at the time if recoverable, and what is true now. Was a reread actually after an edit or of another range? Did an infrequent release guide help on a release task? Use dated session IDs and tracked file mentions for realistic eval candidates. Cite historical observations as session and event numbers; cite current facts as review-checkout locations. The reader cannot establish titles, shell contents, changes made through opaque tools, automatic prompt delivery, human intent or task success.
4. Present the complete findings ledger and coverage. For each distinct problem prefer the smallest effective change: correct a stale command, unite conflicting copies under their owner, route rare guidance with a trigger, preserve a non-obvious decision, or enforce a rule with the project's existing tools. Recommend keeping useful guidance when there is a reason. Rank by consequence, not word count. Give the maintainer a batch they can accept, edit, defer or reject by ID; ask policy questions only where the evidence cannot decide.
5. Apply the authorized batch under local project rules without asking for each mechanical step. Preserve unrelated work. Check changed links, commands, delivery paths or behavior at their owning boundary; before replacing prose with a check, show the bad case fails and a valid neighbor passes. For a disputed effect on the model, use `references/eval.md` after agreeing on cost and task, then run the comparison if feasible. Return the updated ledger, diff and verification.
</workflow>

<rules>
- Report every distinct finding, including low-priority and unresolved items. Merge occurrences of the same issue, not different issues; retain occurrence counts and traceable evidence. If the result won't fit one response, deliver the full ledger in an agreed local artifact or consecutive pages, with reconciled totals. Never silently take a top-N.
- Two sources: inspect files and Git **only in the review checkout**; use the history checkout **only as the reader's `--project` argument**. The reader is the entire history interface for this pass. No direct SQL (even for titles), session exports, alternate readers, or inspection of other worktrees, refs or working changes. If an observation cannot be sourced inside these boundaries, mark it unknown. For hard isolation, have the operator supply the reader pages and run the reviewer without access to the DB or other checkouts.
- Compare the exact scopes before calling two instructions contradictory. Keep qualifiers such as "historical", "generated" or "local"; an example list need not be exhaustive. Record a missing entry as a problem only if it misroutes a real decision or violates an explicit contract.
- Historical text is not authority. Keep reasoning, raw transcripts and private inputs out of reports and Git. No global config edits. Human docs, setup files and shipped skills have consumers independent of sampled reads.
</rules>

<artifact>
Coverage: checkout/revision and dirty state, interval and history selector, files and sessions examined, inaccessible or unexamined sources. Findings: stable ID, location, observed episode or current contradiction, confidence (confirmed / hypothesis / policy question), proposed change and expected behavior. On completion reconcile every ID to verified change, unchanged by decision, deferred or blocked. Separate tool/test evidence from observed model behavior.
</artifact>

<refs>
- `references/eval.md` — compare disputed context variants on real tasks when static evidence cannot settle the decision.
</refs>

<done>
All findings within stated coverage are visible, their evidence and limitations are clear, and every authorized action has a checked result or a specific blocker. Zero changes is a valid result. If awaiting a maintainer decision, say so instead of declaring the edit complete.
</done>
