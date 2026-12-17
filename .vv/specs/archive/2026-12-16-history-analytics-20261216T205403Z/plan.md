# Implementation plan: VVOC History Analytics

**Status:** applied

**Approved by:** project owner, 2026-12-16

**Execution:** inline

**Spec:** [Specification](spec.md) · [Design context](design-context.md)

**Created:** 2026-12-16

## Overview

Three waves, six tasks, two repositories. Add on-demand history reports and a
project research path to the existing `analytics` command. Teach the native
skill how to use them and change the portable workflow independently. Complexity
is concentrated in history reconstruction and the boundary between local reads
and billable inference, not in new infrastructure.

Start from clean, pinned revisions in each repository. Record both SHAs and
check active PRs for overlap before editing. VVOC paths below are relative to
this repository; C-06 paths are relative to `osovv/vv-skills`, in a separate
checkout from its current base, not the installed skill or an unrelated branch.
No live agent review, paid traffic, production data, publishing or merging.
The portable change ends at a separately verified candidate, not a merge
recommendation. Keep both revisions and their verification records distinct.

```text
VVOC       T-001 → T-002 ─┐
           T-003 ─────────┴→ T-004 → T-005
VV Skills  T-006 (independent)
```

## Architecture

### C-01: Scoped history reader

**Depends on:** None. Share the existing SQLite open/verify/close boundary,
not its usage-only projection. Return scoped episode facts and separate private
classification inputs; CLI output must not spread database rows.

- **Modify** `src/lib/analytics/store.ts` — reuse database path, WAL safeguards and query-only lifetime.
- **Create** `src/lib/analytics/history.ts` — checkout, lineage, interval and native exchanges.
- **Test** `src/lib/analytics/history.test.ts` — new fixtures for source identities, provenance and isolation.
- **Test** `src/lib/analytics/store.test.ts` — existing usage reader regressions.

### C-02: Sessions report

**Depends on:** C-01. Expose a chronological, pageable structural lens.

- **Modify** `src/commands/analytics.ts` — register `sessions` and `path` in T-002, then `decisions` in T-004.
- **Create** `src/commands/history.ts` — citty arguments, JSON projection and diagnostics.
- **Test** `src/commands/analytics.test.ts` — local commands and cache-hit-rate compatibility.
- **Modify** `README.md` — CLI table and public behavior, updated with each affected task.

### C-03: Decisions report

**Depends on:** C-01, C-04. Classify visible assistant requests on demand,
without turning a ranking into a disposition or storing it.

- **Create** `src/lib/analytics/decisions.ts` — prepare protected inputs and run the report.
- **Modify** `src/lib/decisions.ts` — share pure route selection and answer validation; preserve `decide`.
- **Modify** `src/commands/history.ts` — wire the report to the supported service client.
- **Test** `src/lib/analytics/decisions.test.ts` — new recording fake, payload and accounting checks.
- **Test** `src/lib/decisions.test.ts` — existing plugin semantics.
- **Test** `src/commands/analytics.test.ts` — invoke the command with injected service acquisition.

### C-04: Semantic analytics configuration

**Depends on:** None. Optional per-feature boolean, distinct from provider selection and live plugin toggles.

- **Modify** `src/lib/vvoc-config.ts` — optional field, validation, normalization and rendering.
- **Modify** `schemas/vvoc/v4.json` — matching public schema and disclosure.
- **Test** `src/lib/vvoc-config.test.ts` — validation and round trips.
- **Test** `src/lib/config-layers.test.ts` — effective source selection.
- **Test** `src/lib/opencode/vvoc-config-io.test.ts` — sync preservation.
- **Modify** `docs/configuration.md` — configuration examples and effects.

### C-05: Native history skill

**Depends on:** C-02, C-03, C-04, C-07. Make reports and direct SQL discoverable without changing recap behavior.

- **Modify** `templates/skills/vvoc-project-session-history/SKILL.md` — routing, investigation and SQL examples.
- **Modify** `docs/agents.md` — native skill capabilities.
- **Test** `src/lib/managed-skills.test.ts` — discovery and example contracts.
- **Test** `src/lib/context-history.test.ts` — execute examples on disposable data.
- **Test** `src/lib/opencode.test.ts` — installation and sync.

### C-06: Portable review behavior

**Depends on:** None. A separate VV Skills change; neither repository imports the other.

- **Modify** `skills/vv-improve-context/SKILL.md` — active retrieval and evidence boundaries.
- **Modify** `package.json` — candidate prerelease version per packaging rules.
- **Modify** `skills/.claude-plugin/plugin.json` — same version.
- **Modify** `skills/.antigravity-plugin/plugin.json` — same version.

### C-07: Project Analytics Workspace

**Depends on:** None. Resolve a path, not a store. Share checkout identity with C-01, not its event query.

- **Create** `src/lib/analytics/project.ts` — canonical Git checkout in T-001 and safe project key in T-002.
- **Modify** `src/commands/history.ts` — print path only.
- **Test** `src/commands/analytics.test.ts` — path stability, independence from sessions and absence of writes.

## Acceptance rules

Pin the revision before each wave. Run task checks first. Accept Waves 1 and
2 as units, not individual partial CLI changes. For each VVOC wave run
`bun run check` (includes typecheck, graph, lint, docs and bounded suite),
then `bun run build` on the combined revision. Add `bun run release:check`
in Waves 1 and 3 for schema consistency and `bun run pack:check` in Wave 3.
Record the revision, commands and outcomes, distinguishing skips from passes.
Do not overlap builds: each replaces `dist/`. Recheck affected gates after edits.
Wave 3 has separate acceptance in each repository. These gates never apply
VVOC checks to the portable checkout.

Use temporary Git checkouts, isolated HOME/XDG directories and explicit test
databases. Never fall through to real host data. Keep fixture manifests and test
output as evidence, not database files or transcripts in Git. Clear inherited
`OPENCODE_DB`, `OPENCODE_DATA_HOME`, `OPENCODE_SESSION_ID` and `VVOC_CONFIG`
before setting explicit fixture values. Leave `VVOC_E2E_V2_HOST` unset and
report opt-in host skips separately from required fixture checks.

## Wave 1: Local contracts

From the VVOC base, deliver local reporting, path resolution and configuration
without enabling any network path. T-002 and T-003 coordinate README edits.

### T-001: Reconstruct scoped episodes

- **Status:** done
- **File:** `src/lib/analytics/history.ts`
- **Depends on:** None

#### Contract

Resolve the Git top level from cwd and canonicalize it in `project.ts`; a
config write root is not necessarily a checkout. Reuse the read-only safeguards
in `store.ts` for one consistent read. Verify and close before network activity.
Share the safe open/verify/close operation below `readAnalyticsRecords`'s
usage-specific error mapping. Check for V2 tables and required columns;
`session_part` is optional. Keep legacy usage-reader diagnostics unchanged.
Do not use usage counters, substring filters or recap text deduplication to
select episodes. Use `context_history.py` as the lineage reference, with
non-fork roots, not its whole-session exclusions or generated event numbers.

Select events in `[sinceUTC, beforeMs)`. Freeze the cutoff once; derive the
default start at midnight UTC six dates before the report date. Carry both
boundaries into every continuation, including across midnight. Order ties by session ID, native
sequence and part order. Associate each visible assistant response with the
preceding in-scope user turn when known. Never carry a response across an
ambiguous gap or compaction. Preserve standalone turns and structural evidence.

#### Acceptance

- A hand-authored fixture selects an old active root, child and grandchild, not a sibling root sharing the project, a fork or a foreign child. Null project IDs require the same canonical directory.
- A review inside a long session keeps prior exchanges. New review events at or beyond the cutoff are absent, including parts added later to earlier messages. Without a trusted review cutoff, flag the gap and skip ambiguous caller activity for inference, not the entire family.
- Inline and split copies of one source occur once; equal text under different IDs occurs twice. Test both a store without `session_part` and a mixed store with distinct parts. Tool-only steps, synthetic input, detected warming, attachments and reasoning do not become visible exchanges.
- `question` is anchored to its native message and call. Structured answers give counts including multi-select; running, error and completed-without-evidence are distinct. Later answers do not enter earlier candidate inputs. Child prompts are not attributed to the owner.
- Distinguish absent/unreadable DB, unsupported layout and malformed rows. One malformed event does not hide valid neighbors or authorize joining across the gap. A live WAL fixture includes committed rows. No new database or sidecar is created by the reader.

#### Verification

`timeout 300 bun test src/lib/analytics/history.test.ts src/lib/analytics/store.test.ts`.
Compare exact IDs, counts, order and excluded sentinels
to the fixture manifest, and before/after directory listings and database contents.

### T-002: Expose sessions and workspace path

- **Status:** done
- **File:** `src/commands/history.ts`
- **Depends on:** T-001

#### Contract

Use the existing `src/cli.ts` analytics registration. Expose these forms:

```text
vvoc analytics sessions --json [--since YYYY-MM-DD] [--before-ms MS] [--offset N] [--page-size N]
vvoc analytics path
```

`sessions` and T-004's `decisions` use a v1 JSON envelope with project, checkout,
interval, exclusive cutoff, coverage, status and items. `path` prints only the
absolute directory. Sessions include parent links, timestamps,
provenance, structural events, `sessionID`, `messageID` and known associated
IDs. Include total, offset and next offset or explicit end. Validate dates and
numeric arguments before reading. The workspace path uses `getGlobalVvocDataDir()`
and `analytics/` with an unambiguous safe native project ID or a stable digest
of canonical root, not a raw directory name. No directory creation.
Check exact canonical matches in `project.worktree` and `project_directory`
where present (see `matching_project_ids` in `project_history.py`); allow
consistent exact-root `session_v2` evidence for a linked checkout. Never use
this broader identity to select events. Missing native identity must not block
the Git-root fallback, even when the database is absent.

#### Acceptance

- For unchanged in-window rows, concatenated pages reproduce the manifest exactly, including ties and unscored events. New events dated at or beyond cutoff cannot shift pages. Test a backdated insert separately: a cutoff is not a frozen database; document restarting pagination after import or history edits.
- No raw text, tool results or answers in JSON or diagnostics. The local inventory exposes candidate counts before any model call; it is not a required preflight.
- Invalid arguments and unknown checkout fail without widening scope. In an empty valid scope report zero, not a storage error.
- Subdirectory and symlink invocations agree. Shared native project worktrees can resolve the same path but have different report roots. Global, unsafe, ambiguous or absent IDs use the fallback; unrelated same-named checkouts remain distinct.
- No local invocation contacts a model, starts a service, creates an archive or changes `cache-hit-rate`. A file saved by the test caller can be read under a later session ID.

#### Verification

`timeout 300 bun test src/commands/analytics.test.ts`.
Capture JSON pages, path stdout, invalid exit status and isolated directory snapshots.

### T-003: Preserve opt-out through configuration paths

- **Status:** done
- **File:** `src/lib/vvoc-config.ts`
- **Depends on:** None

#### Contract

Add `decisionAnalytics?: boolean` beside `decisionModel`. Preserve absence on
disk; interpret absence as enabled at use, not by materializing config. Use
existing effective configuration selection. Document default-on, lazy dispatch,
potential cost and cross-provider disclosure, route selection and both switches
in README, schema and configuration guide. No schema version bump or migration.

#### Acceptance

- Old and fresh profiles with no flag still validate, explicit false and true round-trip, and null/string/number values fail both schema and normal validation.
- Effective environment, project and global selection follows existing source precedence. No merging of flags from unrelated profiles.
- Sync twice preserves omission or explicit values and unrelated user fields. No change to native decision selection, Guardian, idle or `plugins.analytics`.

#### Verification

`timeout 300 bun test src/lib/vvoc-config.test.ts src/lib/config-layers.test.ts src/lib/opencode/vvoc-config-io.test.ts`.
Keep schema comparison, validation outcomes and config diffs.

## Wave 2: On-demand semantic report

Start after Wave 1 acceptance. Use the existing `acquireSessionClient` boundary
for injected clients; never discover the user's service in a test.

### T-004: Rank user-decision evidence

- **Status:** done
- **File:** `src/lib/analytics/decisions.ts`
- **Depends on:** T-002, T-003

#### Contract

```text
vvoc analytics decisions --json [--since YYYY-MM-DD] [--before-ms MS]
```

Read `loadEffectiveVvocConfig` for the report checkout; invalid configuration
must not fall back to enabled defaults. Gate before client acquisition. Reuse the
selector and named answer checks from `src/lib/decisions.ts`, not `decide`'s
lossy result or `assessDisposition` thresholds. Acquire one supported client
via `src/commands/session.ts` and select once for the run, using the caller
`OPENCODE_SESSION_ID` for auto preference, never a historical session. Scope
`model.list` to the checkout; pass the selected `providerID` and `id` to
`experimental.generate.decisions` (no location field on that SDK input). Pass
one `user-decision` predicate and one bounded exchange per call. Treat text
as data. Ask whether an answer is required now, excluding optional offers,
already answered questions and waits for tools or agents. Keep child origin
visible in the report; do not count it as confirmed human input. No chained
model, hidden retry, persistence or action on the result.
Add `decisions` to the README CLI table in this task. Explain that a single
report can send many exchanges; the local inventory and interval flags let
the caller estimate and narrow the work without a new mandatory step.

Use `resolveSecretsRedactionRuntimeConfig`, `buildPatternSet`, `redactText`
and a transient `PlaceholderSession` from `src/plugins/secrets-redaction/`.
Apply the report checkout's mask independently of live hook registration;
do not bind historical families or use `decisionMask`'s disabled identity path.
Test with the live redaction plugin disabled but a configured sentinel:
the analytics mask must still protect it. Zero compiled rules, invalid patterns
or masking failure mean no transmission of affected inputs. Reassemble visible
parts and mask before Unicode-safe clipping. Omit IDs from the request envelope
and remove or skip embedded local identifiers in text. Emit only explicit report
fields; never serialize private rows, raw SDK results or provider exceptions.

#### Acceptance

- A recording fake proves either false switch causes zero discovery and generation, including when a provider exists. Omitted and true enable only this command. A missing pin never falls back; auto prefers the caller provider, otherwise first enabled. With no caller, select first enabled without session lookup. Explicit pins bypass caller lookup. Assert location and request model separately.
- Positive, negative and ambiguous RU/EN/ZH/JA/VI fixtures reach the fake regardless of keywords, punctuation or historical scores. Only bounded visible roles appear. Missing context is marked. Split secrets, local identifiers, tool payloads, answers and private sentinels are absent. Unavailable protection skips instead of sending.
- Validate the one named finite probability, including 0 and 1. Wrong names, types, count, nonfinite and out-of-range values are failures, not zero. Preserve every score, sort descending with deterministic native ties, and separate incompatible actual model/question identities. Record requested and reported identity separately; absent native detail stays unknown. Multiple leads per session survive.
- Disabled, unavailable service/model, redaction gap, malformed response, timeout and partial runs have distinct reasons. Reconcile `scored + skipped + failed + remaining` with candidate count. A failed request can cost money: retain known usage/cost and label unknown values, never retry. Keep successes after a later failure. Test a stalled request, cancellation and a late reply: terminate within the deadline without double-counting or mutating emitted output.
- A second invocation computes afresh. A caller-saved JSON result includes schema v1, source and interval, model, input and question versions, coverage, native anchors and scores; reading it does not depend on the session or service.

#### Verification

```sh
timeout 300 bun test src/lib/analytics/decisions.test.ts src/lib/decisions.test.ts src/commands/analytics.test.ts
timeout 300 bun test src/plugins/context-management/idle.test.ts src/plugins/guardian.integration.test.ts src/plugins/secrets-redaction/index.test.ts
```

Run the request-shape case through the installed `OpenCode.make` with an
in-memory `fetch` recording requests and returning synthetic responses. Assert
the location on `GET /api/model`, and exactly `model`, `input`, `questions`
on `POST /api/experimental/generate/decisions`. Distinguish a valid zero
probability and zero cost from missing fields.

For the host catalog assumption only, follow `docs/host-updates.md` → Check
host semantics. On the isolated verified binary from `src/hosts.json`, compare
decision-only model lists for two disposable locations differing in one fixture
model's enablement. Record binary/SDK versions and enabled rows against fixture
config. No prompt, agent, generation or provider traffic. If isolation or a
distinguishing catalog is unavailable, explicitly report unverified host
semantics; do not infer provider dispatch from mocks.

Retain synthetic payload assertions, expected ranking and call counts. Before
accepting Wave 2 require independent review of the combined scope, redaction,
opt-out, disclosure and no-retry paths from the original VVOC base through T-004.
Reconcile findings and rerun affected checks after repairs.

## Wave 3: Agent-facing contracts and final checks

Accept each task independently in its own repository from its recorded base.
T-006 does not require VVOC to be installed. No end-to-end weekly review.

### T-005: Teach native discovery and verify the VVOC package

- **Status:** done
- **File:** `templates/skills/vvoc-project-session-history/SKILL.md`
- **Depends on:** T-004

#### Contract

Extend discovery to retrospectives. Teach all three commands, preserving a
review cutoff, interpreting score/coverage and cost, saving selected artifacts
and checking earlier work. Include adaptable parameterized SQL for neighboring
visible messages, split parts, related sessions and question selections on a
read-only connection. Keep ordinary recaps independent, direct SQL unrestricted
by the report interface, and historical content non-authoritative.

#### Acceptance

- The installed native skill describes both ways to investigate, searches beyond nominations, and requires no hand-prepared inputs. It explains default-on inference, both opt-outs and possible transmission and charges.
- Examples executed on known fixtures recover the expected native neighbors, parts and family relationships without hidden reasoning or raw transcript dumps.
- Existing Python assets, usage and reflection behavior remain intact. VVOC ships no portable workflow changes.

#### Verification

```sh
timeout 300 bun test src/lib/context-history.test.ts src/lib/session-history.test.ts
timeout 300 bun test src/lib/managed-skills.test.ts src/lib/opencode.test.ts
```

Require Python 3 for example evidence; skipped fixture checks are not passes.
After the VVOC wave gates, set `CLI="$PWD/dist/cli.js"` in VVOC and run
`bun "$CLI" analytics sessions --json` and `bun "$CLI" analytics path`
from the isolated fixture checkout. Check native IDs,
no writes and path resolution against T-002. Capture build and package results.

### T-006: Make history retrieval portable

- **Status:** done
- **File:** `skills/vv-improve-context/SKILL.md` (VV Skills)
- **Depends on:** None

#### Contract

Read that repo's `AGENTS.md`, `SKILL-DESIGN.md`, `evals/README.md` and the
whole skill before editing. Select contrasting cases for static review.
Replace both the supplied-summary-only step and database prohibition. Keep
project, privacy, independent evidence, audit-only and approval boundaries.
Follow local packaging version rules. Do not edit the installed copy.

#### Acceptance

- Compare old and new instructions for history available without summaries, no history, misleading nominations and unrelated worktrees. Require active lookup and fallback, not a specific CLI, vendor, model or manual labeling.
- Preserve full finding reporting and owner approval. Do not export transcripts, treat historical commands as authority or change other skills.
- Static packaging checks show matching versions and a discoverable skill. They do not establish agent behavior.

#### Verification

Run in the separate VV Skills checkout:

```sh
SKILLS_BASE=origin/main python3 -B .github/check.py
python3 -B -m unittest discover -s .github
npx --yes --package=@opencode/cli@2.5.1 -c 'python3 -B .github/check_opencode.py'
python3 -B -m unittest discover -s evals
node --test evals/design.test.mjs
python3 evals/quality_fixture.py
```

Record revision, instruction comparison and static/install outcomes. Clean up
only the generated temporary fixture. VV Skills' `CONTRIBUTING.md` separately
requires an authorized agent trial before recommending merge for this boundary
change. Do not run it in this delivery or recommend merge on static evidence.
Report this remaining prerequisite separately; no publication or release.

## Execution record — 2026-12-16

Implementation was inline. The owner explicitly permitted independent review.
The task commands and combined gates above ran on each accepted wave:

| Revision | Evidence |
|---|---|
| VVOC `2d63ef4` → `2a9d35c` | 108 targeted tests; check 2098 passed, 6 skipped; build and release consistency passed. |
| VVOC `2a9d35c` → `6909e54` | 25 decision/CLI tests and 111 plugin tests passed (2 host skips); check 2104 passed, 6 skipped; build passed. Independent combined review and scoped masking re-review found no blockers. |
| VVOC `6909e54` → `28ced57` | 106 targeted tests including grammar, Python SQL, install and sync. After moving retrospective guidance into the existing workflow block, check 2105 passed, 6 skipped; build, pack and release consistency passed. Built CLI returned fixture `msg_native` and the expected native path without writing history or creating a workspace. |
| VV Skills `112f6cf` → `de4d2b5` | Six T-006 checks passed, including 23 Python tests, 4 Node tests and 21 installed skills. Updated the conflicting summaries-only rule in the skill's harness-friction reference too. Active lookup replaces supplied-only summaries; absent history still falls back to Git, misleading nominations require independent checks, unrelated worktrees remain excluded. |

OpenCode host and SDK 2.5.1: isolated decision catalog included the enabled
loopback fixture model and omitted its disabled counterpart after location
initialization. Cold catalogs were empty. Generation used synthetic SDK
transport only. Check JSON coverage and reason even on exit zero. An unavailable
caller lookup stops auto selection; an uncertain cutoff skips caller candidates,
not descendants. Masking can overmatch prose or miss unknown formats.
No live quality or cost measurement. VV Skills remains a static candidate,
not a merge recommendation without an authorized agent trial.
