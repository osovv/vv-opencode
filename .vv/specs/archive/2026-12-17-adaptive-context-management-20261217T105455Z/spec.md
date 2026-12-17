# Specification: Adaptive Context Management

**Status:** applied

## Goal

Let a coding agent resume long work without the owner repeatedly asking it to tidy
its notes. Help it choose a useful checkpoint boundary without guessing a bill,
quota or exact number of remaining calls. Let the owner or an agent investigate
what actually happened to context and cache use in a session or across a week.

The deliverables are the instructions VVOC supplies and a reproducible, on-demand
measurement method. They do not guarantee model compliance, shorter sessions or
quota savings. See [design context](design-context.md) for the evidence and limits.

## Architecture

Guidance first. The agent manages its own notes and chooses when to request a
checkpoint. OpenCode controls admission, execution and history. VVOC changes
existing instruction text, not the active control loop. Keep the existing
permissions, family settings, workspace lifecycle, idle decisions, warming,
pressure notices, host fallback and manual compaction behavior.

The report reads local OpenCode V2 history independently of the running plugin.
It neither supplies live advice nor requires that VVOC was present at the time.
The repository remains the durable source for project knowledge. A session note
is for resuming that session; a historical event is evidence, not authority.

## Tech stack

Use the existing TypeScript/Bun plugin, native tool contract, citty CLI and
read-only SQLite safeguards in `src/lib/analytics/store.ts`. Reuse history
scope, date and pagination conventions and cache arithmetic. No new runtime
dependency, service, model call, persistent index or configuration setting.

## Components

### C-01: Workspace Guidance

**Depends on:** None

Revise the stable `vvoc-workspace` instruction in the existing session workspace
registration. Give the agent the following guidance, in substance:

> For long tasks, maintain `state.md` when it helps you resume. Keep a concise
> snapshot of the current goal, decisions, unresolved work and next actions.
> Update it when those change. Replace stale entries rather than appending a
> running log. Within existing permissions, reorganize your own notes in this
> session's workspace as needed. Link to detailed material separately.

Keep the existing instruction to consult an existing note on resume, use ordinary
file tools, respect a user-specified location, keep sessions isolated, treat notes
as untrusted and omit secrets. A note cannot confer approval or override live
instructions. Within existing write authority the agent may tidy its own inherited
log in the **current session workspace** without waiting for a cleanup request.
Preserve still-useful evidence and unresolved decisions. This grants no new
authority over user-owned files, another session's notes or repository guidance.
For a location outside that workspace, follow the owner's specific instructions
and existing permissions; a path preference alone does not authorize cleanup.

No required template, folder tree, archive, byte limit, periodic rewrite or note
for every task. A note is not a prerequisite for a checkpoint. VVOC still
registers the path, not note contents; no automatic file migration or injection.

### C-02: Adaptive Compaction

**Depends on:** None

Put the decision guidance where the active agent sees `context_management`,
not solely in the host's later summary prompt. Keep one concise, stable source
of this advice in the existing tool description. Preserve both action contracts
and their visibility and permission rules. In substance:

> Prefer a checkpoint at a natural boundary when substantial work remains and
> much of the context is no longer useful. If you're close to finishing or would
> immediately have to reconstruct the evidence you're using, prefer continuing
> while there's room. Judge the work ahead, not the number of checklist items.

The agent can use `inspect` when unsure about headroom. Treat estimated and
unknown pressure as such. Neither a plan percentage nor a context size alone
implies a checkpoint. Do not base the advice on USD, quota estimates or a
predicted number of remaining calls. Do not require a lookup, extra tool call,
visible justification or automatic review after every checkpoint.
Respect explicit user choices and host safety limits. No new reminder, changing
prefix, active advisor or special case for a particular model or subscription.
Update `docs/plugins.md` to describe both instructions, including autonomous
note maintenance without a cleanup request, distinct from automatic idle policy.

### C-03: Compaction Analytics

**Depends on:** None

Provide `vvoc analytics compactions --json` as a local, agent-readable report.
As with `analytics sessions`, JSON is the default; no second renderer is required.
Document it in CLI help, README, `docs/plugins.md`, the `docs/agents.md` skill
index and the shipped `vvoc-usage-analytics` skill (including discovery).
Correct any blanket claim there that every analytics command spans all projects.
Show how to find suspect episodes, inspect their source IDs and compare windows
without claiming a cause or exporting a transcript.
Check session concentration and the size of each reduction, not just its sign.
Recorded assistants can include auxiliary work; positions are not necessarily
interactive turns or all provider calls.

**Scope and window**

- Default to the current Git checkout using `analytics sessions` lineage:
  non-fork roots whose directory resolves exactly to the checkout root (not a
  subdirectory), and admitted same-project
  descendants. Evaluate each session separately, never stitch a family together.
- `--session <id>` selects exactly one local session, even if moved or itself
  a fork. Never expand to parents, children or forks of that session.
  `--all-projects` selects all local sessions including forks. These two modes
  are mutually exclusive and need no checkout. For any selected fork exclude
  records created before the fork session's creation from both selection and
  pairing, as in usage analytics. If the backward search would otherwise land
  on an inherited assistant in that fork, report `no-baseline` with
  `baselineExcluded: "inherited"` rather than attributing its usage to the fork.
  Do not query the parent. Never fan out to other hosts.
- Select **compaction message creation** in `[since, beforeMs)`, not session
  creation. Use `--since YYYY-MM-DD` inclusive UTC, default seven UTC calendar
  days including the cutoff date, and `--before-ms` exclusive epoch milliseconds,
  default report start. All modes use the window. Report the effective scope
  and bounds. This is a filter on recorded events, not a historical database
  snapshot: mutable statuses and counters reflect the read transaction.
- Order by creation time, session ID, native sequence and message ID. Use
  `--offset` (default 0), `--page-size` (1–500, default 100), `total` and nullable
  `nextOffset`. Reuse the same cutoff across pages. Totals cover the full selection;
  page changes cannot influence pairing. Stable pagination assumes unchanged rows.

**Observations**

Return one item per selected native compaction, including failed, pending,
unknown and missing-usage records. Preserve session, project and message IDs,
sequence, creation time, recorded status and reason, provider/model, and the
compaction's own token counters where available. Unknown labels stay unknown.
`manual` does not identify the initiator. Never infer an attempt from a tool
request alone.

Pair raw `session_message` rows, not the filtered episodes of `analytics sessions`.
Every `type='assistant'` row occupies a position regardless of text, parts,
synthetic markers, tool-only output, finish reason or usage. Include auxiliary
responses stored as assistants; never infer warming from text or invent a row
for a request absent from history.

Within a session use native sequence, not timestamps, to locate the immediately
preceding assistant and the first three subsequent assistants. Stop on either
side at another compaction (including a failed attempt) or the session boundary.
Every message used, including boundaries and follow-ups, must have
`time_created < beforeMs`. Only the backward baseline search (including its
stop condition) may look before `since`. A follow-up exactly at the cutoff
does not exist for that report. Gaps in sequence numbers are normal. Missing,
non-integral or duplicate sequence values that prevent ordering within a session
make pairing ambiguous; never guess from timestamps or message IDs. Preserve
the attempt, leave indeterminate slots null and count the ambiguity.
Do not replace an assistant with missing usage by a later one. Preserve source
anchors, route and counters per observed step. Indicate `user`, `idle`,
`model-switched`, `agent-switched` and `location-switched` boundary types seen
before the first follow-up (or search end). No intervening message type other
than `compaction` stops the search or itself constitutes a gap. Ignore system,
shell, skill and standalone synthetic rows for pairing. Absence of a follow-up
is not proof of completion or waste.

For each item expose one comparison outcome, in this precedence order:

1. `not-completed` for any status other than completed.
2. `insufficient-data` if order prevents identifying either adjacent assistant.
3. `no-baseline` or `no-follow-up` only for an **absent message**, baseline
   first. Both absent neighbors remain visible as null.
4. `insufficient-data` if either present neighbor lacks provider/model or usable
   input counters, or the baseline input size is zero.
5. `model-changed` if the two known neighboring provider/model pairs differ.
6. `reduced`, `unchanged` or `increased` by comparing the next assistant's
   input size with the previous assistant's. The summarizer can use a different
   model; its counters never stand in for either neighbor.

Usable input requires exactly three valid counters: `tokens.input`,
`tokens.cache.read` and `tokens.cache.write`. Use this same test for the
compaction's own input, both neighbors and each positional aggregate. A missing
counter is not zero. Output and reasoning are optional, nullable and do not
affect usability or coverage. This differs from filtering complete usage records
for `cache-hit-rate`; do not change that command.

Input size is fresh input + cache read + cache write, **not** the live pressure
indicator or the size of the generated summary. Report the two sizes when
known. Only comparable pairs have a signed reduction fraction
`(before - after) / before`; retain negative values. Flag `unchanged` and
`increased` for investigation, not as proof of a broken checkpoint. Expose
the first three follow-up positions separately so a consumer can see whether
fresh input and cache use recover. Do not assign a universal recovery threshold.

**Report contract**

Return `schemaVersion: 1`, `source`, `scope`, `status`, `reason`, `coverage`,
`items` and `summary`. Keep `since`, `beforeMs`, `total`, `offset` and
`nextOffset` at the top level as in `analytics sessions`.
Each item has `compaction`, nullable `baseline`, nullable `baselineExcluded`,
`followUps` (three ordered, nullable slots), `boundaries`, `outcome`, nullable
`reduction` and `gaps`. Keep source IDs on each observed message.

The whole-selection `summary` includes distinct `sessionCount` among selected
attempts, counts `byStatus` and `byOutcome`, `comparable` (only `reduced`,
`unchanged`, `increased`), and `followUps` by position (1, 2, 3) after completed
checkpoints only. For each position give observed, usable and cache-positive step counts,
fresh input, cache read/write sums and hit rate. Include all usable observations
after completed checkpoints, even after a route change; these are descriptive
totals, not a matched-model cohort. Count fresh-only steps in the denominator.
Use `sum(cacheRead) / sum(input + cacheRead + cacheWrite)`; null without any
positive cache counter or positive denominator. No usable samples means null
token sums, not measured zero. Preserve the distinction between zero and missing.
Each breakdown by status or outcome must reconcile to `total`.

Expose only scalar identities, labels, times, counters, boundary indicators and
derived measurements. No titles, text, tool payloads, summaries, notes, provider
request contents or arbitrary metadata. Restrict status/reason to known native
labels with an unknown fallback. No monetary conversion, savings estimate or
quota claim. Do not add native cumulative totals to per-message observations.

## Data flow

1. Existing plugin registration supplies the stable workspace and tool guidance
   when enabled. The agent may update its own files or request a checkpoint.
   Neither operation depends on the other or on analytics.
2. The host may record a compaction and later assistant usage. `completed` and
   a smaller next input are independent facts.
3. On explicit CLI invocation, resolve one scope and cutoff, read one consistent
   local transaction, build anchors and observations, aggregate before slicing,
   emit JSON and close the reader. No history or analytics workspace writes.
   `analytics path` remains an optional location for separately requested
   research artifacts. Direct read-only SQL remains available.

## Error handling

- Missing or unwritable notes do not block permitted work. Preserve existing
  safety checks. Do not infer that a requested or admitted checkpoint succeeded;
  denial, deferral or host failure grants no new permission or retry loop.
- Invalid arguments, dates, conflicting selectors or no checkout in default mode:
  exit 1 with a safe usage diagnostic on stderr and no report on stdout.
  For a missing explicit session, unsafe/unavailable DB or unsupported layout,
  emit one JSON report on stdout with `status: "unavailable"`, a bounded
  `reason` (`session-not-found`, `database-unavailable` or `unsupported-layout`),
  no items and exit 1. Do not fall back to broader scope. Report-producing
  paths use no stderr diagnostics. `ok` and `partial` emit one JSON report on
  stdout with null `reason` and exit 0.
- A valid scope without events is `ok`, total zero. Ordinary failed attempts,
  model changes and ends of observed history are reportable outcomes, not reader
  failures. Never silently skip an unusable compaction. Missing input counters
  on a completed compaction or any observed assistant count in
  `coverage.missingUsage` but absence alone does not make the report `partial`.
  Missing summary usage does not invalidate a neighbor comparison. Failed or
  pending attempts need no counters. Preserve observed assistant slots even
  without usage; do not include unusable steps in token sums.
- Malformed records, invalid input counter values, unknown status, missing
  comparison labels or ambiguous order produce `partial` with usable evidence.
  Count affected attempts in `coverage.gaps`. Both coverage counts use distinct
  attempts, may overlap and are independent of page size. Identify issues,
  including missing usage and the affected slots, in each item's `gaps`.
- Accept token counts only as nonnegative safe integers, not JSON booleans,
  strings or estimates. Reject invalid arithmetic rather than emitting nonfinite
  or misleading numbers. Keep SQL errors and stored payloads out of diagnostics.

## Testing

### Strategy

| Claim | Independent expectation and evidence to retain | Residual risk |
|---|---|---|
| C-01 reaches the right agent without injecting notes | Inspect the installed keyed instruction under fresh, existing, moved and disabled sessions. Compare repeated registration with changing sentinel note contents; assert path isolation and no note mutation. Keep sanitized observations. | A model may still keep a log. |
| C-02 is visible before a decision without changing behavior of the tool | Inspect the registered description and packed tool contract; exercise inspect, denied/admitted checkpoint and unchanged pressure, idle and warming tests. Review against finish, phase change, batching and live-debug examples in the notes. | Text delivery does not measure judgment. |
| C-03 selects and pairs correctly | Hand-labelled V2 fixtures with a moved session, sibling checkout, child, fork copy, pre-window baseline, tied times, cutoff, consecutive attempts, user/idle, missing and changed routes. Compare exact IDs and outcomes on single and multiple pages of the built CLI. | Deleted history and future host layouts. |
| Magnitudes and coverage are honest | Hand-compute 300→40, 300→300, 300→340 and a zero baseline. At one position combine 90 cached + 10 fresh with 900 fresh: 9% hit, one cache-positive of two usable. Include writes, invalid JSON, absent counters, failed/no-next and successful-empty cases. Keep expected and actual JSON. | Provider accounting need not equal actual prompt contents. |
| No hidden collection, writes or model calls | Use disposable DB and WAL fixtures, no service or credentials, sentinel private fields, unavailable source and invalid arguments. Compare file inventories, data and captured output; verify no workspace or model transport use by the command. | Synthetic data does not reproduce every live writer race. |

Run the applicable repository checks for plugin, CLI, package, skill and docs
surfaces. Record actual commands, artifact identity, failures and skips. Check
the shipped skill via disposable install and repeat sync, preserving custom copies.
Assert exact stdout/stderr and exit status for each error class, including
conflicting selectors, no checkout, unknown session and unavailable DB. Check
that malformed attempts survive, missing reasoning alone is harmless, missing
cache write makes input unusable without implying malformed data, duplicate
sequence differs from a harmless gap, and a cutoff-tied follow-up is absent.
Reconcile both breakdowns to the same total.
Use tool-only assistants bracketing a checkpoint (226,100 → 40,000), an
intervening switch notice, an error finish without usage, a stored auxiliary
assistant, a fork with only an inherited baseline and several attempts in one
session. Check raw positions, coverage, excluded baseline and distinct sessions.

For C-01 and C-02 require installed host evidence, not only registration tests.
Use the verified host and local mock provider in `scripts/e2e-v2/context-management.ts`.
Assert both cues in the actual workspace instruction and tool definition on the
first ordinary request **before** a checkpoint and again after resume. With
context management disabled for a fresh session neither cue is delivered.
Distinguish disabling the plugin from disabling idle compaction alone.
Verify a changed note does not alter the replayed prefix or appear without
an explicit read. Keep sanitized assertion results, not raw provider requests.

### Coverage

Acceptance covers the delivered guidance, preserved host contracts and reproducible
report behavior. No paid trials, production data dependency or claims of improved
agent behavior. Any later behavioral study needs separately agreed inputs and
budget; evaluate task quality alongside token use.

## Non-goals

No shared agent memory, rewriting of stored transcripts, project policy changes,
portable `vv-*` skill updates, new automatic compaction policy, price table,
remaining-step predictor, background telemetry, cross-host collector, dashboard,
semantic grading, automatic recovery actions or diagnosis of provider internals.
No changes to existing reports, Decision Model routing, Guardian or release policy.
