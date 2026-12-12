# Local development

Run from the root of a clean checkout. Use the Bun version from `package.json`
and a `timeout` executable. For host checks, follow [host updates](host-updates.md)
and use disposable profiles. Never run the release wrapper as a test.

```bash
bun install --frozen-lockfile # Install dependencies
bun run check                # Typecheck + lint + format check + GRACE markup + tool-contract check + docs-sync check + test
bun run fmt                  # Auto-format source files
bun run contracts:check      # Read-only four-tool contract completeness gate
bun run contracts:host       # Isolated live-host contract gate (see below)
bun run e2e:v2               # Installed-package real-host parity harness (see below)
bun run release:check        # Verify package/schema release consistency
```

`bun run test` and the test step in `bun run check` run the suites under `src/` and `scripts/`, excluding generated files in `dist/`. To run a single suite, use `timeout 300 bun test path/to/file.test.ts`.

`bun run contracts:check` is a repository-only, read-only gate. It counts owned tool registrations independently of the catalog, executes catalog fixtures through the real validators and result schemas, and fails on a fake tool, a missing fixture or result variant, an opaque known object, or a changed default. It runs as part of `bun run check` without a network or host process.

`bun run contracts:host` requires the pinned native OpenCode 2.5.1 binary, a current
`bun run build` and matching native dependencies. Start with `--probe`, then run
the four-tool matrix. The harness uses disposable profiles, synthetic data and
loopback providers. It writes `vvoc-contracts-host-evidence/compatibility-evidence.json`
under `VVOC_E2E_SCRATCH` (default `/tmp/opencode`) only on success. A missing
or incompatible binary is a failure, not a skip. The checks do not assess
remote providers or paid models. See [host selection](host-updates.md).

`bun run e2e:v2` verifies the host and tarball hashes, isolates `HOME` and XDG
state, then exercises the installed package with loopback providers. The matrix
in `scripts/e2e-v2/parity.json` lists scenarios, not results. Read `core-evidence.json`
and `parity-evidence.json` in `vvoc-e2e-evidence/` under the scratch base.
Every mandatory row needs a pass or an explicitly accepted residual.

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
