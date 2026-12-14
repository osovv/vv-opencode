# Local development

Run from the root of a clean checkout. Use the Bun version from `package.json`
and a `timeout` executable. For host checks, follow [host updates](host-updates.md)
and use disposable profiles. Never run the release wrapper as a test.

`typecheck` and `build` use the pinned `tsrs` compiler in default mode. Install
optional platform packages so the native binaries for tsrs, OXC Parser, Oxlint
and Oxfmt are available. The tool-contract check and clone report use
`oxc-parser` directly; neither starts the TypeScript compiler. `typescript`
can still appear in the lockfile through peer dependencies.

`typecheck` reads `tsconfig.json`, which covers `src/**/*.ts`, `src/**/*.tsx`
and `scripts/**/*.ts` (harness code and its tests). `build` reads
`tsconfig.build.json`, emits only `src/**/*.ts` and `src/**/*.tsx`, and excludes
`*.test.ts`, `*.test.tsx` and `*.test-helpers.ts`. Harness code is checked but
never shipped; keep both configs in sync when adding a new source root.

```bash
bun install --frozen-lockfile # Install dependencies
bun run check                # Types, source graph, lint, formatting, tool contracts, docs and tests
bun run fmt                  # Auto-format source files
bun run contracts:check      # Read-only owned-tool contract completeness gate
bun run contracts:host       # Isolated live-host contract gate (see below)
bun run e2e:v2               # Installed-package real-host parity harness (see below)
bun run release:check        # Verify package/schema release consistency
```

`bun run test` and the test step in `bun run check` run the suites under `src/` and `scripts/`, excluding generated files in `dist/`. To run a single suite, use `timeout 300 bun test path/to/file.test.ts`.

`bun run contracts:check` is a repository-only, read-only gate. It counts owned tool registrations independently of the catalog, executes catalog fixtures through the real validators and result schemas, and fails on a fake tool, a missing fixture or result variant, an opaque known object, or a changed default. It runs as part of `bun run check` without a network or host process.

During a check, each source snapshot carries its own syntax tree. Discovery,
registration and dispatch checks reuse it. Parsing errors fail the check:
a broken source is not an empty registration list. When changing the analysis,
run `timeout 300 bun test scripts/check-tool-contracts.test.ts scripts/report-clones.test.ts`
and compare `bun run contracts:check` and `bun run clones:report` with the base
revision on identical `src/` inputs. Matching totals alone cannot detect
misattributed tools or lost diagnostics.

## Source graph and duplication

`bun run lint` uses Oxlint's `no-restricted-imports` to keep static imports
pointing inward. `lib` cannot import runtime, plugins or UI/CLI code; runtime
cannot import plugins or UI/CLI code; plugins cannot import UI/CLI code.
Tests may arrange cross-layer fixtures. These patterns check import specifiers,
not the resolved graph or dynamically loaded modules.

`bun run graph:check` runs Knip on the repository and then on production
sources alone. Both passes reject unreachable files, unresolved imports and
static import cycles. A test import alone must not keep a production file alive.
Keep the Bun test globs, standalone scripts and shipped entry points in
`knip.json` current. Knip maps the root `tui.js` forwarder's `./dist/tui.js`
back to itself; only that exact self-edge is allowed. `pack:check` checks the
built package separately.

Two reports are for investigation, not CI:

- `bun run graph:report` includes unused exports and dependencies and exits
  nonzero on findings. Compare with `bun run knip-bun --production --exports`
  to find test-only consumers. Check public exports, scripts and dynamic host
  loading before removing anything.
- `bun run clones:report` groups nontrivial block-bodied functions in TS and
  TSX by OXC syntax shape. It keeps static member names, operators and literal
  kinds but ignores local names and literal values. It cannot detect partial
  matches or prove equal behavior. Share a rule only if it has the same owner.

## Native checks

`bun run contracts:host` requires the [verified native OpenCode binary](../src/hosts.json), a current
`bun run build` and matching native dependencies. Start with `--probe`, then run
the full owned-tool matrix. The harness uses disposable profiles, synthetic data and
loopback providers. It writes `vvoc-contracts-host-evidence/compatibility-evidence.json`
under `VVOC_E2E_SCRATCH` (default `/tmp/opencode`) only on success. A missing
or incompatible binary is a failure, not a skip. The checks do not assess
remote providers or paid models. See [host selection](host-updates.md).

`bun run e2e:v2` verifies the host and tarball hashes, isolates `HOME` and XDG
state, then exercises the installed package with loopback providers. The matrix
in `scripts/e2e-v2/parity.json` lists scenarios, not results. Read `core-evidence.json`
and `parity-evidence.json` in `vvoc-e2e-evidence/` under the scratch base.
Every mandatory row needs a pass or an explicitly accepted residual.

### Keep runs separate

Two checkouts can write the same evidence filenames. The native matrix even removes
its previous success file before checking the build. Use a fresh directory per run.
In one checkout, serialize builds and host checks: `bun run build` replaces `dist/`.

From the repository root with dependencies installed and the [pinned host](../scripts/e2e-v2/README.md#pinned-inputs)
selected, use this Bash sequence for a full local comparison, not for a docs-only edit:

```bash
(
  set -eu
  run=$(mktemp -d "${TMPDIR:-/tmp}/vv.XXXXXXXX")
  export VVOC_E2E_SCRATCH="$run" VVOC_PROBE_TMP="$run/probes"
  printf 'Evidence: %s\n' "$run"
  git rev-parse HEAD
  git status --short
  bun run build
  bun run contracts:host --probe
  bun run contracts:host
  test -s "$run/vvoc-contracts-host-evidence/compatibility-evidence.json"
  bun run e2e:v2
  test -s "$run/vvoc-e2e-evidence/parity-evidence.json"
)
```

If a command fails, start with its diagnostic. For a pin mismatch, verify the binary
and version rather than trusting a new digest just to pass. For a parity failure,
inspect the failed row and its tier, not another run's JSON. Keep the revision,
local diff status, host identity and relevant outcomes with the review. Remove
only your own run directory after collecting the evidence. Never publish raw scratch
profiles or logs as a substitute for a sanitized result.

## CLI and TUI smoke tests

Git hooks are managed via `lefthook`.

Smoke-test the built CLI against an isolated config home:

```bash
tmpdir="$(mktemp -d)"
bun run build
bun dist/cli.js install --config-dir "$tmpdir"
bun dist/cli.js status --scope global --config-dir "$tmpdir"
```

Test the local TUI against a freshly built `dist/tui.js` without publishing or rewriting your selected configs:

```bash
bun run tui:local
bun run tui:local -- -s <session-id>
bun run tui:local -- --scope project
```

The command defaults to `effective` config resolution. It builds the package, creates a temporary isolated config home with a native `cli.json` whose plugin list points at a local directory forwarder re-exporting the freshly built `dist/tui.js`, dropping only the previously managed vv-opencode entry while preserving unrelated settings and comments, and forwards the remaining arguments to OpenCode. Your original OpenCode, cli, and vvoc config files are not modified, and the temporary config is removed after OpenCode exits. Restart the command after source changes because runtime plugins do not live reload.

Full release verification:

```bash
bun run release:check
bun run check
bun run pack:check
```

See [checks by change](../CONTRIBUTING.md#checks-by-change), [real-host scenarios](../scripts/e2e-v2/README.md) and [release procedures](releases.md).
