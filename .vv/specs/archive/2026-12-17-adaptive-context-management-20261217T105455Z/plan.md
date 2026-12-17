# Implementation plan: Adaptive Context Management

**Status:** applied

**Approved by:** Project owner, 2026-12-17

**Spec:** [Specification](spec.md) · [Design context](design-context.md)

**Created:** 2026-12-17

## Overview

Three waves: deliver two stable instructions, reconstruct compactions from
local V2 history, then ship and verify the CLI and native skill. Moderate
complexity: the prompt changes are small, but the installed request, incomplete
history, isolation and aggregate denominators need independent evidence.
No runtime link between guidance and reporting.

## Architecture

### C-01: Workspace Guidance

Dependencies: none. Registration owns a stable path and advice, not file contents.

- **Modify** `src/plugins/context-management/workspace.ts` — keyed instruction.
- **Test** `src/plugins/context-management/workspace.test.ts` — authority and lifecycle.

### C-02: Adaptive Compaction

Dependencies: none. The registered tool consumes the owned contract directly.
Share the host probe and plugin documentation with C-01.

- **Modify** `src/plugins/context-management/pressure-contract.ts` — description only.
- **Test** `src/plugins/context-management/pressure.test.ts` — registered surface and permissions.
- **Modify** `scripts/e2e-v2/context-management.ts` — installed request assertions.
- **Modify** `scripts/e2e-v2/README.md` — scope and evidence of those assertions.
- **Modify** `docs/plugins.md` — guidance and later the report.

### C-03: Compaction Analytics

Dependencies: none. Reuse `withHistoryDatabase` in `src/lib/analytics/store.ts`,
not its complete-usage filter. Share checkout lineage, not the text episodes.
Use the arithmetic of `src/lib/analytics/metrics.ts` without manufacturing
complete usage records. No public library export or second database.

- **Modify** `src/lib/analytics/history.ts` — share existing lineage internally.
- **Create** `src/lib/analytics/compactions.ts` — scoped read, observations and report.
- **Create** `src/lib/analytics/compactions.test.ts` — SQLite and arithmetic oracles.
- **Modify** `src/commands/history.ts` — reuse interval and number validation, add command.
- **Modify** `src/commands/analytics.ts` — register under existing CLI group.
- **Test** `src/commands/analytics.test.ts` — subprocess contract and regression checks.
- **Modify** `templates/skills/vvoc-usage-analytics/SKILL.md` — discovery and workflow.
- **Modify** `src/lib/opencode/native-assets.ts` — recognize prior managed bytes.
- **Modify** `scripts/e2e-v2/core.ts` — delivered skill description in both catalogs.
- **Test** `src/lib/managed-skills.test.ts` — discovery and instructions.
- **Test** `src/lib/opencode.test.ts` — update and customization safety.
- **Modify** `README.md` — public CLI examples and defaults.
- **Modify** `docs/agents.md` — skill index.
- **Modify** `docs/plugins.md` — interpretation, scope, coverage and errors.

These are expected files, not an edit allowlist. `src/cli.ts` already registers
the parent. Keep the existing store guards, host pins and portable skills intact.
No new runtime dependencies or changes to package metadata or lockfiles.

## Wave 1: Deliver advice before the decision

Accept T-001 and T-002 together, starting before either change. T-002 verifies
both surfaces. Do not judge model behavior from a scripted provider.

### T-001: Update the two stable instructions

- **Status:** done
- **File:** `src/plugins/context-management/workspace.ts`
- **Depends on:** None

#### Contract

Apply the substance of both specification quotes to `workspaceInstructionValue`
and `contextManagementContract.description`. Update plugin documentation to
distinguish agent discretion from idle scheduling. No new runtime actions.

#### Acceptance

- A long task can resume from a current goal, decisions, open work and next actions.
  Replace stale log entries; keep useful evidence or links. Tidy only the agent's
  own current-workspace notes under existing permissions. Preserve resume reads,
  ordinary tools, location preference, isolation, distrust and secret exclusion.
- Neither a user path nor a note grants authority. No template, schedule, size
  rule, prerequisite note, content injection or migration. Missing or unwritable
  notes do not block work. Deletion and disposal preserve user files.
- The tool favors a boundary before substantial new work with obsolete context;
  finish or keep live evidence while space permits. No count, price, quota,
  forecast, threshold, compulsory inspect, extra reminder or policy override.
- `inspect` stays read-only, including unknown/estimated pressure and unborn
  families. Admission is pending, not success. Denial, deferral and failure
  confer no retries. Inputs, results, visibility and captured policy stay intact.

#### Verification

```sh
timeout 300 bun test src/plugins/context-management/workspace.test.ts src/plugins/context-management/pressure.test.ts
timeout 300 bun test src/plugins/context-management/
bun run contracts:check
```

Assert keyed value and actual registered description, not just constants.
Compare repeated registration around a changed sentinel file, two sessions,
disabled policy and failed file access. Retain sanitized assertions, unchanged
checkpoint/idle/warming results and a text review against finish, batch, debugging
and phase change in the design context.

### T-002: Prove delivery on the installed host

- **Status:** done
- **File:** `scripts/e2e-v2/context-management.ts`
- **Depends on:** T-001

#### Contract

Extend `runContextParity` using the packed aggregate and loopback provider.
Correlate requests by fresh turn marker and trace range, excluding title,
warming and summary requests. Inspect instruction messages separately from
`tools[].function.description` for the named tool, not an entire serialized trace.

#### Acceptance

- Before any tool response on the first ordinary turn with idle off, and on
  `RESUME_0` after a **completed** compaction, both cues and the correct path
  reach the model. Neither a failed summary nor the last tool result suffices.
- Restart an existing session, fork and move a session using the native move
  API (see `scripts/e2e-v2/core.ts` and `scripts/e2e-v2/cases.ts`); prompt at
  the destination. Check the current session's path and advice, not another
  session's keyed instruction. Preserve the original profile and fixture files.
- Changing a sentinel outside the agent leaves the replay prefix and tools
  stable and bytes untouched. Only explicit read results reveal note contents.
- Negative control: isolated new host/profile with plugin disabled, fresh family,
  observed ordinary request, neither instruction nor tool. Do not filter out
  requests with empty tools or accept a missing request. Keep existing allowed
  and denied checkpoint, restart, warming, idle and summary checks green.

#### Verification

```sh
set -eu
run=$(mktemp -d /tmp/opencode/adaptive-core.XXXXXXXX)
export VVOC_E2E_SCRATCH="$run"
timeout 300 bun test scripts/e2e-v2.test.ts
bun scripts/e2e-v2.ts --core
bun -e 'const e = await Bun.file(process.argv[1]).json();
const rows = e.aggregateChecks.filter(c => c.id === "plugin.context-management");
if (rows.length !== 1 || rows[0].ok !== true) process.exit(1)' \
  "$run/vvoc-e2e-evidence/core-evidence.json"
```

Use the pinned binary as in T-006. Core exit status alone checks cases, not
aggregate checks. A missing, duplicated or failing row blocks acceptance.
Retain the installed
artifact identity, `plugin.context-management` result and sanitized stage checks,
not provider payloads. Missing host evidence blocks wave acceptance.

## Wave 2: Reconstruct and measure recorded attempts

Independent of wave 1. Accept T-003 and T-004 together from the pre-reader
revision. Test against disposable SQLite rows, not production transcripts.

### T-003: Select attempts and pair raw neighbors

- **Status:** done
- **File:** `src/lib/analytics/compactions.ts`
- **Depends on:** None

#### Contract

Take a validated scope and window. Perform all reads inside one synchronous
`withHistoryDatabase` callback. Resolve checkout via `checkoutRoot` only for
default scope. Expose `lineage` internally from `src/lib/analytics/history.ts`
and reuse it including its null-project rule. Exact session
and all-local selection bypass checkout, not the window. Bind query parameters.
Do not load split parts or emit unfiltered data from message JSON.

Write the fixture expectations before the reader, independent of production
constants. Use these schema v1 encodings for the CLI and skill:

| Field | Expected representation |
|---|---|
| `scope` | `{kind:"checkout", checkout}` with canonical root, `{kind:"session", sessionID}` or `{kind:"all-projects"}` |
| `boundaries` | Distinct observed types in first-seen order: `user`, `idle`, `agent-switched`, `model-switched`, `location-switched` are the allowed values |
| `gaps` | Array of `{slot, code}`; slots `compaction`, `baseline`, `followUp1`, `followUp2`, `followUp3`; codes `missing-usage`, `malformed`, `invalid-input`, `unknown-status`, `missing-route`, `ambiguous-order`, `overflow`. Only `missing-usage` by itself leaves status `ok`. |

#### Acceptance

- Hand-labelled roots, same-project children, foreign child, sibling checkout,
  subdirectory root, moved session and fork produce the specified ID sets.
  Exact selection never expands; no cross-session pairing or parent lookup.
- Exclude inherited fork rows before fork creation; equality is local. When
  the prior assistant would be inherited, mark `baselineExcluded: "inherited"`
  without importing its counters. Respect intervening compactions.
- Select all attempts by creation in `[since,beforeMs)`. Exclude rows at or
  beyond cutoff even as stops; only backward search may precede `since`.
  Order observations by native sequence, stopping at any other attempt.
- Every assistant occupies a slot, including tool-only, auxiliary, synthetic,
  error and unmetered rows. Preserve one baseline and three nullable positions.
  Record boundaries only after the attempt and before position one or search end;
  `user` includes synthetic user rows and does not establish human input.
  Ignore other intervening types without gaps.
- Sequence holes are harmless. For duplicate, missing or fractional sequence
  that prevents ordering, retain attempts and determinate slots; mark affected
  gaps, never resolve adjacency by timestamp or ID.
- Allowlist IDs, sequence, creation time, route, counters and labels. Native
  `running` is pending work; retain `running`, `completed`, `failed`, otherwise
  `unknown`. Reasons are `manual`, `auto` or `unknown`, never an initiator.
  Corrupt JSON still yields an anchored row. No arbitrary metadata or payloads.

#### Verification

```sh
timeout 300 bun test src/lib/analytics/compactions.test.ts
timeout 300 bun test src/lib/analytics/history.test.ts src/lib/analytics/store.test.ts
```

Compare ordered IDs, slots and boundaries against a written fixture table.
Include tied times, pre-window baseline, exact cutoff, consecutive failed and
completed attempts, fork-only prior row and tool-only 226100 → 40000.
Insert synthetic `user`, `idle`, all three switch tags and repeated `user`
after the attempt and before the first reply; expect five types, no gap.
With `user` only before the attempt and `idle` only after the first reply,
expect empty boundaries. Put a stored auxiliary
assistant in position two. Use a relaxed fixture schema for missing and
duplicate sequence: defensive corruption tests, not verified host behavior.
Test empty, malformed layout, missing session and unsafe DB separately.
Keep expected and actual synthetic projections.

### T-004: Compute comparisons, coverage and whole-selection totals

- **Status:** done
- **File:** `src/lib/analytics/compactions.ts`
- **Depends on:** T-003

#### Contract

Produce the specification's schema v1 item and report fields. Aggregate before
slicing, sorted ascending by creation, session ID, sequence and message ID.
Keep a deterministic position for invalid sequence in display order only.
Apply the six outcome rules in specification order. Compare assistant routes
(`model.providerID`, `model.id`), never the optional summarizer route.

#### Acceptance

- Non-completed beats ambiguity; ambiguity affecting adjacency beats absence;
  missing baseline beats missing follow-up; present unusable or zero baseline
  beats changed route. Only comparable pairs have signed reduction. Keep known
  sizes independently and surface unchanged/increased for investigation.
- Require nonnegative safe integers for fresh input, cache read and write.
  Missing output/reasoning is harmless. Missing required counters on completed
  attempt or observed assistant mark missing usage, not corruption. Missing
  summary usage alone cannot invalidate a pair.
- Missing comparison labels means absent provider/model on a present comparison
  neighbor, not an absent row or optional summarizer model. Missing comparison
  labels, corruption, invalid inputs, unknown status or ambiguous order produce
  `partial` and count in `coverage.gaps`. Preserve per-slot
  issues; count distinct attempts once per coverage bucket, allowing overlap.
  Reject unsafe sums: null affected measurements. For aggregate overflow mark
  each contributing slot `overflow` to explain the unavailable total, not
  `invalid-input`; retain valid per-item values and comparisons.
- Both breakdowns reconcile to total. Count distinct sessions and comparable
  outcomes only as defined. Position totals use completed attempts only,
  including changed routes. Distinguish observed, usable and positive read
  or write counts. No usable samples means null sums, not zero.
- Hit rate is ratio of sums over all usable inputs including fresh-only.
  No cache-positive sample or zero denominator yields null. No cumulative
  totals, money, recovery threshold or presumed cause.

#### Verification

```sh
timeout 300 bun test src/lib/analytics/compactions.test.ts src/lib/analytics/metrics.test.ts
bun run typecheck
bun run lint
bun run fmt:check
```

Use hand expectations 300→40 = 260/300, 300→300 = 0, 300→340 = −40/300;
zero baseline, changed provider, missing model, no next, failed and running
have null reduction. With one completed pair and valid counters, omit just
the baseline provider or first follow-up model: expect `insufficient-data`,
`partial`, one gap and zero missing usage. Check 90 reads + 10 fresh then
900 fresh at the same
position across attempts gives 9%, one positive of two. Test write-only cache,
measured zero, missing write, missing reasoning, strings, booleans, negative,
fractional, unsafe and overflowing sums. Check three positions and repeated
attempts in one session across page sizes. Retain expected/actual JSON.

Additional independent fixtures (otherwise valid completed pair, one attempt
per report unless stated):

| Variation | Expected evidence |
|---|---|
| Invalid compaction JSON | Same anchor, `unknown`, `not-completed`, `partial`, one affected attempt |
| Invalid first assistant JSON, valid second | First ID retained, second stays second, `insufficient-data`, `partial`, `malformed`, `gaps: 1`, `missingUsage: 0` |
| Error finish, valid route, no first usage | `insufficient-data`, `ok`, `missingUsage: 1`, `gaps: 0` |
| Missing summary usage plus missing baseline model | `partial`, `missingUsage: 1`, `gaps: 1` |
| Two attempts in A and one in B, page size one | Every page has `sessionCount: 2`, `total: 3` |
| Two first replies each with 2^52 fresh, one cache read token and zero writes | Both comparisons intact, position fresh sum and rate null, `partial`, two affected attempts |

Require independent review of the integrated wave before acceptance: check
scope isolation, read-only transaction, projection, outcomes and denominators
against the fixtures and specification. Resolve findings and rerun affected checks.

## Wave 3: Ship the command and investigation workflow

Accept together from completed waves 1 and 2. Verify the combined artifact
after the last change, not a prior wave's build.

### T-005: Expose and exercise the CLI

- **Status:** done
- **File:** `src/commands/history.ts`
- **Depends on:** T-004

#### Contract

```text
vvoc analytics compactions [--json] [--session <id> | --all-projects]
  [--since YYYY-MM-DD] [--before-ms <ms>] [--offset <n>] [--page-size <n>]
```

Reuse common flags and extract interval validation without invoking `history()`
for this report. Capture one cutoff at start. JSON is default. Register help
and update README and plugin docs with the command. No path creation, session
client acquisition, config mutation, model calls or remote collection.

#### Acceptance

- Default seven UTC dates including cutoff date, exclusive cutoff, inclusive
  since, offset 0, size 100 (1–500). Fixed bounds and unchanged rows give
  identical whole-selection summary and coverage, stable IDs and null final
  `nextOffset`. Include effective scope and top-level bounds.
- Invalid flags, dates, pagination, missing values, selector conflict or no
  default checkout: exit 1, safe stderr only. Reject unknown arguments even
  if citty tolerates them. No silent scope widening.
- Unknown explicit session, unsafe/missing DB and unsupported layout: exit 1,
  one `unavailable` JSON with `session-not-found`, `database-unavailable` or
  `unsupported-layout` respectively and empty items.
  `ok` (including empty) and `partial`: exit 0, one JSON with null reason.
  Report paths have empty stderr. Never expose SQL errors or private fields.
- Preserve existing commands. A live WAL shows committed data consistently,
  not uncommitted changes. Unsafe sidecars do not trigger a stale fallback.

#### Verification

```sh
timeout 300 bun test src/commands/analytics.test.ts
bun run graph:check
bun run lint
bun run build
bun dist/cli.js analytics compactions --help
VVOC_TEST_BUILT_CLI=1 timeout 300 bun test src/commands/analytics.test.ts
```

Run the production graph check here: T-005 adds the reader's first production
import. Test-only reachability in wave 2 does not satisfy Knip.
By default the subprocess cases use only `src/cli.ts`, even if `dist` exists.
In the test file only, `VVOC_TEST_BUILT_CLI=1` selects the absolute `dist/cli.js`
path for those same cases after build; no fallback. CI and `bun run check`
must work on a clean checkout without a build.
Use temporary Git siblings, non-Git cwd, isolated HOME/XDG, explicit `OPENCODE_DB`,
no credentials and a recording loopback transport trap. Compare exact streams,
exit codes, IDs, outcomes, page concatenation and totals to hand expectations;
include default and explicit dates, sizes 0/1/500/501 and offset past end.
Use clean DB, held WAL writer, nonempty WAL without SHM, unsupported schema
and private sentinels. Compare file inventory, main data and logical contents
before/after; expect no new sidecars, workspace, transport hits or sentinel leaks.
Retain sanitized JSON and file comparisons.

### T-006: Teach the skill and verify the shipped package

- **Status:** done
- **File:** `templates/skills/vvoc-usage-analytics/SKILL.md`
- **Depends on:** T-002, T-005

#### Contract

Update discovery, workflow and skill index. Check pre-change template bytes
against the base revision; retain the verified prior managed digest in native
asset history for upgrades, never trust an installed receipt. Keep skill count,
custom copies, unrelated settings and portable workflows unchanged.

#### Acceptance

- Describe checkout, exact and all-local scopes separately from cache-hit-rate.
  Demonstrate weekly review, fixed bounds across pages, source ID follow-up
  and comparing windows without exporting transcripts. Check status, both
  coverage counts, session concentration, magnitude, early positions and
  cache denominators. Stored assistants may include auxiliary calls and omit
  provider requests; neither growth nor missing follow-up establishes cause.
- In disposable profiles a new install and sync of the previous managed version
  deliver updated discovery and content. Repeated sync is stable; customized
  bytes and unrelated settings survive. No real profile or publishing.
- Final repository, packed contract and installed-host checks pass on the same
  source. Require independent integrated review before wave acceptance for CLI
  privacy, skill upgrade safety and installed instruction evidence.

#### Verification

```sh
timeout 300 bun test src/lib/managed-skills.test.ts src/lib/opencode.test.ts src/commands/sync.test.ts
bun run check
bun run build
bun run pack:check
VVOC_TEST_BUILT_CLI=1 timeout 300 bun test src/commands/analytics.test.ts
```

In isolated HOME and XDG roots outside the
checkout run `bun dist/cli.js install --config-dir "$profile"` using an absolute
CLI path for three separate profiles. Verify fresh delivery. **After** install,
leave one untouched, seed one with the base revision's managed skill and one
with customized bytes. Verify all three starting hashes immediately before
`sync --scope global --config-dir "$profile"`. Check the first sync upgrades
only the old copy; compare hashes and unrelated settings again after a second
sync. In `runIndependentDiscovery` compare SHA-256 of
`templates/skills/vvoc-usage-analytics/SKILL.md` under `input.packageDir`
(installed tarball) and `input.workspaceRoot`. Require equal digests for
discovery success and retain the hashes with the tarball ID. In both discovery probes
assert that the delivered `vvoc-usage-analytics` description itself mentions
compactions (native XML entry and compact listing), not just its name or body.

Run serially from repository root with the verified host in `src/hosts.json`
and pin in `scripts/e2e-v2/host.ts`, following `docs/development.md`:

```sh
set -eu
run=$(mktemp -d /tmp/opencode/adaptive.XXXXXXXX)
export VVOC_E2E_SCRATCH="$run" VVOC_PROBE_TMP="$run/probes"
bun run contracts:host --probe
bun run contracts:host
test -s "$run/vvoc-contracts-host-evidence/compatibility-evidence.json"
bun run e2e:v2
test -s "$run/vvoc-e2e-evidence/parity-evidence.json"
```

Check actual matrix and parity rows including T-002, not just file existence.
Repeat the T-002 JSON assertion on this run's core evidence for each of
`plugin.context-management`, `managed.discovery-native` and `managed.discovery-external`.
Do not overlap builds or share scratch profiles. Record revision, diff state,
artifact and binary identities, commands, observed results, skips, review and
rechecks. Missing mandatory evidence blocks completion. No live paid trials,
release, publication or claim of behavioral improvement.

## Execution evidence

### Wave 1 — 7946ad0 (base 3783d9d)

Only the active Markdown package was untracked at start. Ran the T-001 commands:
48 focused tests, 127 context tests, 67 contract fixtures passed. The stable
description distinguishes phase changes from finishing, batch counts and
reconstructing live evidence. No policy or summary hook changed.

T-002 on verified OpenCode 2.5.1 (binary SHA-256
`68a16c6e3c1ee6d1872bfdc8d5f42aeedfed863cfff3fc4a69e895678d9e025b`):
the first core run returned zero despite a failing fork assertion. The host
retains the system prefix and supersedes its path with a keyed update. The
model switch can trigger another summary, so probe restart separately before
switching. After correcting the probe, 42 harness tests and 13 core cases
passed with the explicit pinned binary. One successful context aggregate:
first ordinary request, resume, fork, move, restart, disabled control, prefix,
note isolation, warming, idle and allowed/denied checkpoint. Packed SHA-256
`95544b339b14878fdf7a9d0bcbe0e0a870903514cf3d1d7b74fd6f846a98d1ac`.

### Wave 2 — 63d7933 (base 7946ad0)

Independent review found an unscoped active-session query and loss of
determinate positions after sequence ties. Added a rejecting parent SQL view
and positional fixtures; reproduced both failures before correction. Recheck
identified ID-dependent boundary attribution on a tie. Both ID orders now
give `partial`, preserving the measurable pair. Scoped rechecks cleared all
blockers. Final T-003/T-004 commands: 33 focused tests, 10 history/store,
47 reader/metrics passed, typecheck, lint and formatting passed.

### Wave 3 — ca172bb (base 63d7933)

Direct implementation, independent integrated review: no blockers. Executed
the T-005 and T-006 commands, including strict argument, WAL and transport
controls. Source and built CLI: 18 tests each. On a separate synthetic example,
expected and actual JSON projection (ID, before, after, outcome, session count,
follow-up IDs) matched:

```json
["m1",226100,40000,"reduced",1,["m2","m3","m4"]]
```

No private sentinel in output. A cold Bun process created its transpiler cache,
also observed with `version`; after that control the report left file inventory
and bytes unchanged. Clarified the non-shipped plugin guide and reran docs:check.

Skill and sync tests: 108 passed. Fixed a test-only type mismatch before the
final gate. `bun run check`: 2141 passed, 6 skipped, zero failures. Build and
pack checks passed. With the verified host selected explicitly, harness tests
passed 42/42. Probe and matrix passed (16/16, five owned tools). Full parity:
42 verified, zero failed, one pre-existing accepted residual for native
secrets-redaction WebSocket transport, not a verified pass. Each required
aggregate row was unique and successful. Package 3.0.0-rc.8, packed SHA-256
`aa7dec7af54ce2f235ea36437a9470a705404c657b98894e5512b39c04241c71`.
Both host catalogs delivered the compactions cue; source and installed
skill SHA-256 `dd35710baf51900328c483ce9f71574f601900d0963049e83e9ef67b3aaef99a`.

Disposable install and two syncs (digest prefixes): fresh stayed `dd35710baf51`,
managed `1c687767d27b` became `dd35710baf51` once, custom stayed `7f16b0979ddd`.
Both config files stayed byte-identical. Review note: the previous-template
test reconstructs old bytes by reversing text edits; revisit when editing
this template. No paid behavior trial or release.
