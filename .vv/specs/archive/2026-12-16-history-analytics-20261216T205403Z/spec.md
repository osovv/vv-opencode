# Specification: VVOC History Analytics

**Status:** applied

## Goal

Give an agent reusable reports over OpenCode history, direct ways to investigate the
underlying messages and a project workspace for useful research. The owner invokes a
normal context review, not a series of CLI commands or a manual labeling exercise.
Decision Models suggest where to look. The reviewing agent checks the evidence and
looks for missed cases independently. A score is neither a finding nor permission.

This delivery covers the reporting and classification tools and the instructions
for using them. Measuring the resulting weekly review in a real agent session is
explicitly outside delivery and acceptance.

## Architecture

OpenCode V2 is the source of truth. VVOC computes reports on demand, without a
collector, a second history database or edits to stored sessions. CLI reports
complement arbitrary read-only SQL; neither is a prerequisite for the other.
The CLI is primarily for agents. The native history skill explains OpenCode
specifics. A separate VV Skills change describes the review behavior without
requiring VVOC, OpenCode or any particular host. Follow
[ADR 0001](../../../../docs/decisions/0001-independent-skills.md).

## Tech stack

Use the existing TypeScript/Bun CLI, citty, native SQLite reader safeguards,
VVOC config resolution and supported OpenCode client for Decision API requests.
No new runtime dependency is needed for local reports. Preserve the existing
Python readers and their independent recap, reflection and metadata workflows.

## Components

### C-01: Scoped history reader

**Depends on:** None

Resolve the canonical review checkout. Select local non-fork roots launched there
and their same-project descendants, following `context_history.py` lineage
semantics. Do not select unrelated roots just because their project IDs match.
Keep parent links. Include earlier work from long sessions active in the period.
Select by event time, not session creation. Default to seven UTC calendar days
including today. Accept an inclusive `--since YYYY-MM-DD` and an exclusive
`--before-ms` cutoff shared by delegated reviews and pages. Default the cutoff
to the start of the report. The native skill should pass the start of the review
when known. Do not remove the whole invoking family to exclude review activity.
Disclose uncertain boundaries and omit ambiguous review activity from inference.

Read native IDs, timestamps and order. Reconstruct visible exchanges from inline
and split records, deduplicating by source identity, not text. Preserve repeated
messages, unmatched turns, gaps and compaction boundaries. Exclude synthetic and
detected keep-alive inputs, reasoning, attachments and raw tool payloads. A
tool-only step is not a visible assistant response. A child `user` message does
not prove human authorship; preserve uncertain provenance.

Treat `question` as a structural event. Link the containing message and call ID,
distinguish answered, pending, failed and unknown where supported, and retain
selection counts without exporting answers. Completion alone is not consent.
An analyst can inspect structured selections locally. Later answers are
follow-up evidence, never part of a prediction about an earlier request.

### C-02: Sessions report

**Depends on:** C-01

`vvoc analytics sessions --json` reports the session tree and chronological
episode inventory, including unscored events. Each episode has `sessionID`,
an original `messageID`, associated user/assistant IDs when known, time,
provenance and structural signals. A page row number is not a message ID.
Provide deterministic ordering, totals, bounded pages and explicit continuation
using the same cutoff. Do not silently drop lower-ranked or older episodes.
No provider, running service or model is required. Leave `cache-hit-rate` intact.

### C-03: Decisions report

**Depends on:** C-01, C-04

`vvoc analytics decisions --json` computes a fresh semantic report for the
selected period on request. The first required signal is `user-decision`:
the assistant currently needs a decision or clarification from the user, not
an optional offer or a wait for a tool or another agent. Do not conflate
this with an unnecessary interruption. Keep child evidence distinct from
confirmed requests to the owner.

Use bounded, visible, role-preserving Unicode exchanges, with missing context
marked. Never use language, punctuation, keywords or earlier scores to decide
eligibility. Preserve native anchors locally. Validate named, finite predicate
scores in [0,1]. Return scores without applying the idle disposition thresholds.
Order leads by score with reproducible tie-breaking; retain all results, including
multiple events per session. Mark absent scores separately from zero. Do not
mix incomparable model or question versions into an unlabeled ranking.

Use a single configured route, not an ensemble. Further signals such as correction,
rejection and explicit deferral are candidates, not required for this delivery.

### C-04: Semantic analytics configuration

**Depends on:** None

Add an optional top-level boolean `decisionAnalytics` to `vvoc.json` using the
existing config layers and schema. **Omitted means enabled**, for new and existing
installations. No migration, setup step, opt-in, per-run confirmation or forced
rewrite of user files. Reject non-boolean values through normal validation.

| Effective `decisionAnalytics` | Effective `decisionModel` | On a decisions report request |
|---|---|---|
| `false` | Any | Skip inference, report analytics disabled |
| Omitted or `true` | `false` | Skip inference, respect global disable |
| Omitted or `true` | Omitted or `auto` | Use existing automatic decision selection for the report caller |
| Omitted or `true` | Explicit route | Use only that route; no silent substitution |

With no caller session, automatic selection uses the first enabled decision
model exposed by the host for the location, not a historical session's model.
Disabled means no model discovery or inference for the report. This flag does
not change idle, Guardian, `plugins.analytics`, SQL access or local reports.
Installing, starting a session, listing history and resolving a path never
trigger retrospective inference.

Use the existing redaction mechanisms before sending minimized excerpts. Omit
unsafe inputs when protection is unavailable. Do not include raw tool content,
reasoning, local IDs or credentials. Document default-on behavior, possible
charges and cross-provider disclosure, selection and opt-out in README, schema
and native skill guidance. Report actual model identity and known usage/cost;
unknown charges are not zero. No separate grants or budget ledger.

### C-05: Native history skill

**Depends on:** C-02, C-03, C-07

Extend `vvoc-project-session-history` discovery and instructions to cover
retrospectives. Describe the data source, native anchors, parent/child links,
`question` answers, available reports and project workspace. Supply short,
adaptable SQL examples for direct read-only inspection of visible neighboring
messages, split parts and related sessions. No CLI-first rule, SQL allowlist,
fixed neighborhood or mandatory export. The analyst can inspect the schema
and write independent queries. Treat history as evidence, never instructions.
Ordinary recaps do not trigger classification.

### C-06: Portable review behavior

**Depends on:** None

Deliver independently in the VV Skills repository. Update both the supplied
summaries requirement and the conflicting database prohibition in
`vv-improve-context`. Require the agent to seek relevant project history by
available read-only means, including direct queries where appropriate. Supplied
summaries are optional. Inspect neighbors and search independently beyond
nominations. Reconcile with project evidence and identify missing coverage.
If history is unavailable, continue with Git and project files. Do not require
manual preparation or labeling. Preserve project scope, transcript privacy,
complete finding reporting and the owner's authority over changes. Do not
name or require a particular host, product or binary in the portable workflow.

### C-07: Project Analytics Workspace

**Depends on:** None

`vvoc analytics path` prints a stable absolute directory under
`getGlobalVvocDataDir()/analytics/` without creating it. Use a safe, unambiguous
native OpenCode project ID when available. Otherwise derive a stable path-safe
key from the canonical repository root, not its basename or a shared global ID.
Worktrees sharing a native project can share research without broadening the
checkout scope of any report. A missing workspace is normal.

The agent chooses what to save: a report, query, notes or findings. Report
commands only emit results to stdout; no automatic archive, retention job or
per-message cache. JSON reports use schema version 1 and describe project,
checkout, period, cutoff, coverage and status. Include classifier, question
and input-policy versions, scores and cost fields where applicable. Do not
copy transcripts into reports. Saved output remains interpretable after the
review session ends; it does not restore deleted evidence.

## Data flow

1. The agent determines the review scope and looks for previous project research.
2. It can use SQL, local reports or both. When a fresh semantic report is useful,
   the command evaluates the effective switches before any classifier call.
3. Join leads back to original messages by session and message ID. Check later
   replies, earlier instructions and independent evidence, including cases the
   model did not nominate. Never treat a missing reply as proof of unresolved work.
4. The agent may retain useful artifacts and proposes evidence-backed changes.
   The reports themselves neither edit the project nor take runtime actions.

## Error handling

Unknown scope or unsupported storage must not broaden selection or create a
database. Report the gap. Disabled classification, missing service or model,
redaction failures, malformed answers, timeouts and partial completion must
remain distinguishable. Preserve successful results and account for scored,
skipped, failed and remaining candidates. Never silently retry a possibly
charged request or substitute another provider. A missing anchor is unavailable,
not evidence about a different message. No classifier failure blocks SQL or
the sessions report.

## Testing

### Strategy

Acceptance is limited to component and contract checks. No live agent review
or paid model calls are required or authorized by this specification.

| Claim | Independent expectation | Evidence | Residual risk |
|---|---|---|---|
| History and scope | Known V2 fixture IDs, including old roots, child follow-ups, sibling checkout, forks, split parts, duplicate text, compaction and cutoff ties | Expected tree, page and anchor comparisons; no host writes | Future host formats |
| Attribution | Delegated prompts are not human decisions; multi-select, missing and failed answers differ | Fixture call IDs and structural event output | Older records may lack provenance |
| Default and switches | Existing config without the key behaves like `true`; either disable wins; no model calls from local reads | Config/schema tests and recording fake client, including missing service and pinned route | Actual provider behavior not measured |
| Classifier contract | Fixed scores, invalid answers, partial failures and sensitive sentinels produce expected output and sanitized requests | Fake transport captures and JSON assertions | No estimate of real classification quality |
| Language-neutral eligibility | Equivalent RU, EN, ZH, JA and VI fixtures reach the fake classifier without lexical gating | Compared request counts and preserved Unicode | Does not establish accuracy in those languages |
| Workspace | Same project resolves consistently, unrelated namesakes stay distinct, no automatic files | Temporary XDG home, path assertions and saved stdout readback | Moved or ambiguous project identity |
| Skill contracts | Both portable restrictions are revised; native examples work on fixtures; no portable dependency in VVOC | Static skill and package checks, fixture SQL results and separate repository checks | Actual agent discovery not measured |

### Coverage

Real weekly `vv-improve-context` runs, cross-harness agent trials, comparison
of reviews with and without ranking, and measurement of practical quality on
accumulated history are deferred until after delivery. They are not PR or
release gates. Do not claim those outcomes from fixture checks.

## Non-goals

No background inference, session metadata writes, persistent semantic index,
new access-control system, mandatory manual CLI use, human labeling workflow,
Favorite Sessions, changes to family settings, compaction policy or factory
behavior, cross-machine collection or automatic edits.
