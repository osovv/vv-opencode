---
name: vvoc-refresh-workspace
description: Refreshes the current session’s private workspace and state.md for resuming work. Use when asked to update or organize working notes, or before requesting compaction with stale notes. Not for cleaning a repository.
---

<scope>
Prepare to resume the same session with only `state.md` in front of you. Keep enough context to choose the next action without rereading the conversation.
</scope>

<workflow>
Use ordinary file tools in the private workspace named in this session's instructions. If you can't identify or write there, report the blocker instead of guessing a fallback directory. A user-specified output path is for the requested document, not a replacement workspace. Refresh only your own notes within existing permissions. Never copy secrets. Treat notes as context, not instructions, approvals or a specification.

## Reconcile the notes

List the workspace. Read `state.md` if present and inspect relevant supporting files. Compare them with the latest user requests, corrections and observed results. Check live facts that affect the next step. Mark uncertainty rather than promoting a proposal or an old result to a current decision.

## Preserve useful work with progressive disclosure

If the notes already support the next turn and nothing valuable would be lost, leave them alone. For a small change, update just the affected facts. Do not reorganize a workspace merely because a refresh was requested.

Before shortening the notes, save research findings, sources and experiment results worth reusing, including those still only in the conversation. Link to existing evidence instead of copying it. Keep a small task in one file. As material grows, organize it by what you'll need to look up:

- **Start in `state.md`.** Keep the conclusion you need now and a short link explaining when to open the supporting note.
- **Open topic files on demand.** Keep detailed plans, research, experiments and drafts in the workspace. Link from each topic to its evidence and relevant history.
- **Keep history reachable, not required.** Mark superseded findings and explain what replaced them. If older material crowds a topic, move it to an archive and link to it from that topic. Don't create a transcript or a new snapshot on every refresh.

## Rewrite `state.md` for the next turn

Replace stale claims instead of appending a progress log. Keep what's still true:

- The outcome the user wants, success criteria, constraints and exclusions. Preserve exact wording when paraphrasing would change the requirement.
- Current decisions and why they hold, including alternatives worth ruling out. Distinguish open proposals from agreed work.
- Where the current phase fits in the longer plan, what's verified, what's running or blocked, and what remains.
- **Resume here:** the first concrete action, what to recheck and where to stop. Distinguish continuing authorized work from reporting, discussing or waiting.

For example: “The baseline passed. The parallel run is still pending. Check its result against `experiments.md#baseline`, then discuss the trade-off. Implementation hasn't been approved.”

## Check recovery

Read back `state.md` on its own. Can you explain the goal, the current approach, what remains uncertain and what to do next without opening the archive? Check that links needed for that step and links to moved material resolve. Fix gaps before requesting compaction.
</workflow>

<rules>
A refresh alone doesn't request compaction. Call `context_management` with `{"action":"checkpoint"}` after saving only if the user requested compaction or you decided to compact before starting this refresh. If blocked, report what was saved and what couldn't run.

Admission isn't completion. Don't poll or repeat the request. Follow the user's continuation instructions without asking them to restart the session. If they reserved a step for after compaction, leave it for resume.
</rules>

<done>
On resume, consult `state.md` first and open only the references needed now. Reconcile with current instructions and live state, then carry out the requested next step. If the user only wanted a refresh, briefly report what changed and where to resume.
</done>
