# v2 real-host acceptance harness (`scripts/e2e-v2`)

Repeatable, isolated acceptance for the native OpenCode 2.x integration of
`@osovv/vv-opencode`. The core tier exercises the **actual packed package** on the
pinned host; it is not a fixture reimplementation of selection, policy, or
permission behavior.

## What it does

1. Builds the package and packs it with `bun pm pack --ignore-scripts` (only the
   declared `files` ship).
2. Installs the tarball and its declared dependencies in an isolated project.
   The package manager may use its cache; a cold install is not guaranteed offline.
3. Writes an isolated project (`opencode.json`, `.vvoc/vvoc.json`) and a fixture
   plugin that:
   - imports the packed `./plugins/model-roles` subpath and the packed
     `dist/runtime/context.js`;
   - calls the real `ModelRolesPlugin.setup(ctx)`;
   - exposes a nonce-protected `127.0.0.1` control plane that only forwards to
     the shared runtime for family/settings lookup, the client challenge and permission checks.
4. Starts the pinned host with an allow-listed environment and a loopback-only
   OpenAI-compatible provider, then drives cases through the native HTTP API and
   the control plane.
5. Writes machine-readable evidence and tears everything down by exact PID only.

The aggregate probes list native skills and agents on two separate hosts.
Both require the controller, reflector, hidden guardian and two working profiles
without retired agents. The host must report a delegation denial for both
`vv-implementer` and `vv-reviewer`, plus an edit denial for `vv-reviewer`. One
has only VVOC's two managed skills; it writes and reads deliberately malformed
XML in scratch and checks tool completion, returned content, persisted bytes
and absence of a guard verdict. The other loads one independently registered
synthetic `vv-spec`. The first checks native catalog markup; the second opts
into compact discovery and verifies all three entries on the wire. The context
probe checks compact prefix stability through warming and compaction. It checks
workspace and tool advice on the first ordinary request, resume, fork, move and
restart, and their absence on a fresh disabled host. For `--core`, inspect
`aggregateChecks` in `core-evidence.json`: require exactly one
`plugin.context-management` row with `ok: true`, not just exit code zero.
The installed Python session reader must resolve the
actual synthetic review parent and child. Python 3 is needed for this proof,
not for VVOC setup. Agent-only model selection is observed on the native
assistant message (a session override is optional); MiMo's thinking variant
comes from the installed Xiaomi provider patch.

## Pinned inputs

| Input | Value |
| --- | --- |
| Host version | `VVOC_HOST_VERSION`, defaulting to the newest verified version in `src/hosts.json` |
| Host binary | `VVOC_E2E_V2_HOST` or the version-specific default in `host.ts` |
| Host SHA-256 | `PINNED_HOST_SHA256` in `host.ts`; supply `VVOC_E2E_V2_HOST_SHA256` for a different binary |
| Host source commit | Not claimed by default; `VVOC_E2E_V2_SOURCE_COMMIT` when known |
| Evidence | `vvoc-e2e-evidence/core-evidence.json` under the scratch base (default `/tmp/opencode`), outside the workspace |
| Parity inventory | `scripts/e2e-v2/parity.json` |

Override the binary with `VVOC_E2E_V2_HOST`; override the scratch root with
`VVOC_E2E_SCRATCH`. A binary whose SHA-256 does not match the pin is refused.

## Built-plugin tests

Five tests under `src/plugins/` use the workspace build rather than the installed tarball. They run only with an explicit `VVOC_E2E_V2_HOST`. After selecting the verified binary:

```sh
bun run build
timeout 300 bun test scripts/e2e-v2.test.ts src/plugins/hashline-edit.integration.test.ts src/plugins/peak-hours/index.test.ts src/plugins/secrets-redaction/index.test.ts
```

`plugin-smoke.ts` checks the same binary hash as the installed harness. Each test acquires a private scratch directory, loopback provider and OpenCode service with `await using`. The fixture checks service readiness and waits for a new terminal record. Each suite controls the provider responses and checks the result, including denied writes, redaction across split replies or a peak block before primary dispatch. These tests do not replace installed parity.

## Modes

Aggregate probes retry session creation while the native registry starts.
The control-plane scenarios send their warm-up and tool prompts once each:
a missing HTTP response does not prove that the tool did not run. They check
the resulting provider trace or native session state separately. The focused
test is `timeout 300 bun test scripts/e2e-v2.test.ts -t "control probe retries"`.

```bash
bun run e2e:v2                  # full installed-artifact parity (core + real-PTY TUI + installed surface)
bun scripts/e2e-v2.ts --core     # packed core real-host tier
bun scripts/e2e-v2.ts --tui      # real-PTY TUI tier for the installed TUI export
bun scripts/e2e-v2.ts --installed # installed-surface tier (rows mapped to it by parity.json)
bun scripts/e2e-v2.ts --list     # print the parity inventory by phase/status
bun scripts/e2e-v2.ts            # same as --full
bun scripts/e2e-v2.ts --full --json --keep   # JSON summary, keep the scratch dir
```

`--core` boots the pinned host against the packed package **installed with its
declared dependency graph** (no workspace `node_modules` symlinks) and exits
non-zero on a missing/invalid host or any failed case. `--tui` runs the actual
installed TUI export inside a real PTY against an isolated standalone host.
`--full` exits 0 only when every mandatory row is either verified against the
installed artifact or classified `residual-accepted` with a precise reason plus
cross-references (AC-11); a silently pending row or a `residual-accepted` row
missing a reason/cross-references counts as unverified and keeps `--full`
failing.
`--installed` verifies the installed package's root aggregate, every standalone
plugin subpath, the five-tool catalog census, presets/variants, managed
agent/skill assets, and the installed `vvoc` CLI lifecycle. The installed
**aggregate** tier (`--aggregate`) additionally drives the installed root
aggregate on the real host: native controller delivery and custom prompt isolation, provider-reported
native usage, prompt-version attribution without a separate log, peak-hours primary-dispatch gating, real WebSocket transport
observation, and a native tool control plane (scripted loopback tool calls plus
native permission deny/allow) for permission-before-network rows. `--full` runs
all tiers, resolves every parity row, writes `parity-evidence.json` under the
harness scratch base (`vvoc-e2e-evidence/`, never inside the workspace), and
exits non-zero while any mandatory parity row is unverified. A reduced matrix is
never reported as full parity.

## Independent observations

Choose the observation before writing the fixture. Could that read create, restore
or normalize the state being tested? If so, inspect a different boundary first.

| Claim | Observe | False pass to avoid |
|---|---|---|
| First work persisted family settings | Read native `vvoc:settings` metadata before runtime readback, as in [`cases.ts`](cases.ts) | `configFor` can initialize the missing record itself. |
| A checkpoint completed | Match the session's terminal compaction event and outcome | An inbox ID only shows admission. |
| Denial stopped dispatch | Check the relevant loopback request count, with an allowed neighbor that reaches the same recorder | A rejection alone doesn't prove no request left the plugin. |
| Deletion released session state | Count entries still held by the owning component after deletion and late callbacks | Similar heap or RSS totals can hide retained IDs. See [workspace lifetime](../../docs/runtime-audit.md#follow-up-warm-calls-and-workspace-lifetime). |

For example, start with a fresh root and verify the key is absent. Dispatch native
`generate` or synthetic work without pre-binding the family. Read metadata again,
then check the resolved settings. If the key first appears during readback, the
test has not established that dispatch wrote it.

## Installed artifact

`installPackedPackageWithDependencies` runs `bun install --ignore-scripts` in an
isolated project whose only dependency is the freshly packed tarball; dependency
resolution may use the local package-manager cache. `installedArtifactPathIssues`
proves every loaded package/dependency path resolves inside that isolated project
and never inside the workspace. Evidence records the tarball SHA-256, resolved
dependency versions, and loaded real paths.

### Check which artifact ran

When changing packaging, module loading or the verification harness, test that
the check would notice a broken package. This is a diagnostic procedure, not
another mandatory CI job.

1. Build with `bun run pack:check`. For an installed claim, use the installed
   harness and check its tarball hash and resolved paths. Repository fixtures
   are expected; the validators must come from the selected artifact.
2. Run the same fixtures against the clean artifact, a disposable copy with
   one changed behavior, then the clean artifact again. Use separate package
   paths or fresh processes so the module cache cannot mask the change.
   Never edit the checkout's `dist/` or a user's installation.
3. Expect pass → failure **for the changed behavior** → pass. A missing dependency,
   an unrelated exception or a smaller fixture count is not that failure.
   If the changed copy passes, trace the loader before trusting the check.
4. For completeness checks, compare registrations against an independent list.
   If the same grouped export supplies both sides, a missing member can disappear
   from the test too. See `OWNED_TOOL_IDS` and `loadBuiltContractContext` in
   [the native matrix](../check-tool-contracts-host.ts).

For a quick loader check, run this test from the repository root:

```bash
timeout 300 bun test scripts/check-tool-contracts.test.ts -t 'artifact checks fail'
```

The **test passes** when the loader rejects a missing schema and the temporary
module's rejecting validator produces the expected `web_search` mismatch without
reducing the fixture count. This uses synthetic modules, not a tarball. For the
actual installed gate, follow [Modes](#modes) and [keep runs separate](../../docs/development.md#keep-runs-separate).

## Core case matrix (`--core`)

| Case | What is asserted | Negative control |
| --- | --- | --- |
| `activation` | Packed import, real setup, mandatory guards and client challenge | Fresh family settings resolve from root metadata |
| `admission` | A valid prompt dispatches once; repeated settings resolution is stable | Rejected attachment preparation does not dispatch that input |
| `payload-variants` | Controller and child dispatch their native role variants | A fabricated variant is absent from `model.list` |
| `lineage-title` | A parented title child uses the fast role and resolves the root family | Extra non-title dispatches carrying the parent marker fail the case |
| `config-mutation` | Changed config binds new work; the already-bound family keeps its variant | Old family variant is unchanged after the change |
| `owned-generate-synthetic` | Native generate and synthetic calls complete and use family settings | No separate admission step is provided |
| `explicit-selection` | Explicit-at-create and explicit switch are preserved and dispatched | Explicit selection wins over the configured default |
| `implicit-first-turn` | A session created without an explicit agent or model can dispatch its first turn | An explicit selection is not replaced by the role default |
| `fork-worktree` | Native fork and worktree move preserve the root family settings | Moved fork resolves the root family, not a new one |
| `permission-guard` | Awaited guard runs zero effects on deny and one on allow, including a fast reply | Deny must run zero effects; fast reply must not lose the event |
| `settings-stability` | An explicit model switch during prompt preparation survives | The switch does not rewrite the recorded family roles |
| `hook-probe` | Which native hooks register on the pinned host | Availability only; no parity claim |
| `replay-restart` (in `core.ts`) | Root and auxiliary settings replay after a real host restart | Post-restart settings identity and native variants are checked against the pre-restart values |

## Isolation and safety

- The host child environment is allow-listed; inherited credentials, proxies, and
  user OpenCode config are dropped.
- The provider and the control plane bind `127.0.0.1` only; the fixture plugin
  refuses any non-loopback provider dispatch before it reaches the network.
- Provider traces never record authorization headers, so even fixture credentials
  stay out of evidence.
- Processes are signalled only by exact owned PID; foreign PIDs are refused and
  `pkill`/name matching is never used.
- The harness uses only `Service.discover`-style reads of the native registration
  password; it never calls service ensure/stop.
- No paid or public model requests are made.
- The packed package is the only source under test. It
  is installed into an isolated project **with its declared dependency graph**
  (`bun install --ignore-scripts`); see the
  Installed artifact section. Dependency resolution never falls back to
  symlinking the repository `node_modules`.

## Row classification (`parity.json`)

Every row ends the run as one of:

- **verified** — the mapped tier actually passed on the installed artifact in this run.
  `implemented-core` / `implemented-full` in the inventory identifies coverage, not a pass.
- **residual-accepted** (AC-11) — the behavior cannot be exercised offline
  against this host (or is proven instead by an accepted dedicated suite). The
  row MUST carry a precise `residual.reason` and non-empty `residual.crossReferences`;
  the meta row only counts rows whose reason AND cross-references are present.
- **pending / unverified** — no installed-artifact observation and no accepted
  residual. `--full` fails on these; they are never promoted.

## Honest coverage limits

See `parity.json` for the expected coverage and the run's `parity-evidence.json` for observed outcomes:

- **secrets live WebSocket**: the native session-WS gate
  (`core/src/session/model-request.ts:326-327`, `webSocket:'session'` in
  `runner/llm.ts`) was unreachable with a loopback provider (`wsOpened=false`);
  framing is proven at unit (`stream.test.ts`), HTTP-composition, and MID levels.
- **native-delivery**: the aggregate boots the installed root aggregate with the
  retired tracker absent and verifies native delivery on real records: a
  background vv-reviewer launched with a plain assignment (no work-item
  header) returns a plain finding that reaches the parent session's subagent
  tool part, the five retired tools are absent from the model-visible tool
  catalog on the fresh and resumed turns, a seeded unfinished
  workflow-state.json sentinel stays byte-identical with no new workflow
  directory, and the reviewed file is unchanged. Cancellation runs on a
  separate boot. Foreground execution requires a parent tool interruption.
  On background-only hosts, cancel the running implementer job and require
  the parent’s `cancelled` notification for its child ID. A successful HTTP
  response, a missing result or a completed finding cannot prove cancellation.

Other limits: same-model switches emit no native event and are not a
criterion. The `settings-stability` case exercises a same-session switch rather
than claiming to establish cross-session ordering. The `--tui` tier drives the
actual built TUI in a real PTY (a narrow fixture composing the actual built
`dist/tui.js` plus the actual server model-roles plugin as the RPC bridge) and
reports only observed scenarios: `/context` Overview/Tools/MCP navigation,
narrow resize, key-driven scrolling, close/reopen, a visible peak-hours banner,
cache indicator and branding footer, a controlled collection failure without the
server bridge, and explicit-disabled negative controls. `--full` aggregates all
installed tiers and writes machine-readable evidence; it fails while any
mandatory row is pending/unverified (a `residual-accepted` row counts only with
a precise reason and cross-references) and never promotes a pending row.

## Module map

| File | Responsibility |
| --- | --- |
| `../e2e-v2.ts` | CLI modes, inventory listing, exit codes |
| `host.ts` | Isolation, packing, packed install, owned PIDs, loopback guard, native API |
| `provider.ts` | Loopback OpenAI-compatible provider and redacted request trace |
| `fixtures/plugin.ts` | Real-context fixture plugin and bounded control plane |
| `fixtures/model-catalog.json` | Deterministic loopback model catalog |
| `cases.ts` | Core case descriptors and observable assertions |
| `core.ts` | Core orchestration, driver, and evidence writer |
| `full.ts` | Installed-artifact full runner: tiers, row resolution, evidence |
| `full-cases.ts` | Parity-row/tier mapping and parity-evidence assembly |
| `tui.ts` | Real-PTY TUI tier (actual built TUI, screen-buffer assertions) |
| `parity.json` | Baseline surface inventory with phase and status |
