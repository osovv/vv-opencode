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

`bun run contracts:host` proves the same contract against the real host. It requires a locally installed `opencode` binary inside the supported window (2.2.5, checked by exact version), a current `bun run build` (it exercises the built `dist/` plugins), and pinned native manifests with no stale `@opencode-ai` dependency. Observed evidence is written under the harness scratch base (`VVOC_E2E_SCRATCH`, default `/tmp/opencode`) as `vvoc-contracts-host-evidence/compatibility-evidence.json`, and the runner creates that directory when missing; evidence never lands inside the workspace or the GRACE change tree, so a run leaves `grace lint` green. The runner never writes into an archive and never finalizes lifecycle state — approval and lifecycle are owned by the GRACE controller. It creates disposable HOME/XDG/config/workspace directories, uses only local built plugin URLs, synthetic agents/messages/credentials, and loopback OpenAI-compatible and Anthropic-compatible responders, and it sends no real provider or paid request. `bun scripts/check-tool-contracts-host.ts --probe` runs the minimal host-seam feasibility test, while the default full run executes the four-tool matrix and writes `compatibility-evidence.json` only on a full observed pass; a missing executable, an unsupported host version, or any failed scenario exits nonzero instead of recording a skipped success. The generated evidence is one of three distinct levels and never stands in for the separately executed pinned-native unit fixtures (the 2.0.18 schema projection plus OpenAI/Anthropic/Google lowering fixtures) or for real remote-provider acceptance and model quality — paid-provider effectiveness stays explicitly unverified.

`bun run e2e:v2` runs the installed-package parity harness (`bun scripts/e2e-v2.ts --full`): it verifies the pinned native OpenCode 2.2.5 binary and packed-tarball hashes, isolates `HOME`/`XDG_*`/scratch state, and exercises the installed artifact with loopback providers. `scripts/e2e-v2/parity.json` lists the scenarios, not their results. For observed passes, failures and accepted residuals from a particular run, read `core-evidence.json` and `parity-evidence.json` in `vvoc-e2e-evidence/` under the scratch base (`VVOC_E2E_SCRATCH`, default `/tmp/opencode`). A mandatory row without a pass or an accepted residual keeps the full run from passing.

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
