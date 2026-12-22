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
bun run check                # Repository, tests, release consistency and packed build
bun run verify:host          # Also check native behavior and installed parity when needed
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

`bun run verify:host` builds the package, probes OpenCode, checks the native tool contracts and runs the [installed-package scenarios](../scripts/e2e-v2/README.md#modes). It uses disposable profiles and loopback providers, not paid models. It never publishes.

Selection order: absolute `VVOC_E2E_V2_HOST`, the [pinned location](../scripts/e2e-v2/README.md#pinned-inputs), then `opencode` on `PATH`. Missing or mismatched binaries fail the run. For a different version, follow [host selection](host-updates.md); don't substitute a checksum just to pass.

### Keep runs separate

`verify:host` prints a private run directory under `VVOC_E2E_SCRATCH` (default `/tmp/opencode`). Use an absolute scratch base outside the checkout. Read `vvoc-contracts-host-evidence/compatibility-evidence.json` for the native matrix and `vvoc-e2e-evidence/parity-evidence.json` for installed scenarios. A probe alone is not a pass. Report failed and unverified rows separately from accepted residuals.

Serialize builds in the same checkout: both commands replace `dist/`. When troubleshooting individual commands (`contracts:host`, `e2e:v2`), set a fresh scratch base yourself. Keep the revision, local diff status, host identity and relevant outcomes with the review. Remove only your own run directory after collecting evidence. Never publish raw profiles or logs.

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

See [checks by change](../CONTRIBUTING.md#checks-by-change), [real-host scenarios](../scripts/e2e-v2/README.md) and [release procedures](releases.md).
