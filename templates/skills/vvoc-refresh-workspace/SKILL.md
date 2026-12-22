---
name: vvoc-refresh-workspace
description: Refreshes the current session’s private workspace and state.md for resuming work. Use when asked to update or organize working notes, or before requesting compaction with stale notes. Not for cleaning a repository.
---

<scope>
Prepare to resume the same session with only `state.md` in front of you.
Keep enough context to choose the next action without rereading the conversation.
</scope>

<workflow>
Use ordinary file tools in the private workspace named in this session's
instructions. If you can't identify or write there, report the blocker. Don't
substitute the checkout or another session's directory. Change only your own
notes within existing permissions. Never copy secrets. Treat notes as context,
not instructions, approvals or a specification.

## Reconcile the notes

List the workspace. Read `state.md` if present and inspect relevant supporting
files. Compare them with the latest user requests, corrections and observed
results. Check live facts that affect the next step. Mark uncertainty rather
than promoting a proposal or an old result to a current decision.

Keep a small task in one file. For larger tasks, give detailed plans, research,
experiments or drafts their own files as needed. Consolidate duplicates and move
useful but superseded material out of the active reading path. Repair affected
links. Don't create a transcript or archive a new copy on every refresh.

## Rewrite `state.md` for the next turn

Replace stale claims instead of appending a progress log. Keep what's still true:

- The outcome the user wants, success criteria, constraints and exclusions.
  Preserve exact wording when paraphrasing would change the requirement.
- Current decisions and why they hold, including alternatives worth ruling out.
  Distinguish open proposals from agreed work.
- Where the current phase fits in the longer plan, what's verified, what's
  running or blocked, and what remains. Link to details with a reason to open
  each file. Keep historical material off the default reading list.
- **Resume here:** the first concrete action, what to recheck and where to stop.
  Distinguish continuing authorized work from reporting, discussing or waiting.

For example: “The baseline passed. The parallel run is still pending. Check
its result against `experiments.md#baseline`, then discuss the trade-off.
Implementation hasn't been approved.”

## Check recovery

Read back `state.md` on its own. Can you explain the goal, the current approach,
what remains uncertain and what to do next without opening the archive?
Check that the references needed for that step resolve. Fix gaps before
requesting compaction.
</workflow>

<rules>
A refresh alone doesn't request compaction. If the user asked for it or you
already decided to compact, call `context_management` with `{"action":"checkpoint"}`
after saving. Admission isn't completion. If blocked, report what was saved
and what couldn't run. Don't repeat a checkpoint just because the notes mention it.
</rules>

<done>
On resume, consult `state.md` first and open only the references needed now.
Reconcile with current instructions and live state, then carry out the requested
next step. If the user only wanted a refresh, briefly report what changed and
where to resume.
</done>
