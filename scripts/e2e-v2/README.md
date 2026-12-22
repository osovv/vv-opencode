# Verify VVOC on OpenCode

Run `bun run verify:host` from the repository root after installing dependencies. It builds VVOC, probes OpenCode, checks native tool contracts, then runs the full installed-package harness. Use Python 3 for the installed session reader. A cold tarball install may need registry access. Model traffic uses loopback providers, not paid services.

## Pinned inputs

The wrapper selects an absolute `VVOC_E2E_V2_HOST`, then the [pinned location](host.ts), then `opencode` on `PATH`. The expected version defaults to the newest [verified host](../../src/hosts.json). A missing or mismatched binary fails the run. For a different version use the [candidate procedure](../../docs/host-updates.md#select-a-candidate); never change the digest just to pass. Set `VVOC_E2E_V2_SOURCE_COMMIT` only if known.

## Keep runs separate

Run builds sequentially in one checkout: both `check` and `verify:host` replace `dist/`. The wrapper prints a fresh directory under `VVOC_E2E_SCRATCH` (default `/tmp/opencode`). Use an absolute base outside the checkout. For individual commands below, set a fresh `VVOC_E2E_SCRATCH` yourself; otherwise a new run may replace earlier evidence.

Use synthetic inputs. The host runs with isolated profiles and an allow-listed environment. Traces can contain request bodies. Keep the revision, local changes, binary identity and relevant outcomes with the review, not raw logs or profiles. Stop only processes you own by exact PID. Remove only your own run directory after collecting evidence.

## Modes

Use `bun scripts/e2e-v2.ts --list` for the [scenario inventory](parity.json). It does not execute scenarios. For diagnosis, select the [pinned binary](#pinned-inputs) explicitly and run a narrower check:

| Question | Command | Evidence |
|---|---|---|
| Does the host see the built tools? | `bun run build`, then `bun run contracts:host` | `vvoc-contracts-host-evidence/compatibility-evidence.json` on success. `--probe` alone only checks the integration point. |
| Does the installed package work? | `bun run e2e:v2` | `vvoc-e2e-evidence/parity-evidence.json` for the full run. Inspect the affected rows, not just totals. |
| Which core operation failed? | `bun scripts/e2e-v2.ts --core` | `vvoc-e2e-evidence/core-evidence.json`. For context management check `aggregateChecks` for one successful `plugin.context-management` entry. |
| What does the terminal show? | `bun run build`, then `bun scripts/e2e-v2.ts --tui` | PTY observations from the built TUI and model-roles bridge. This is not a full installation test. |

Use `--json` for structured output and `--keep` only when you need scratch data. Installed surface and aggregate checks are part of the full run, not standalone CLI modes. A mandatory row must pass or have an accepted residual with a reason and cross-references. A residual is not an observed pass.

## Independent observations

Choose the observation before writing the fixture. Could that read create, restore or normalize the state being tested? If so, inspect a different boundary first.

| Claim | Observe | False pass to avoid |
|---|---|---|
| Work persisted family settings | Read native `vvoc:settings` metadata before dispatch and again before runtime readback, as in [the core cases](cases.ts). | `configFor` can initialize the missing record itself. |
| A checkpoint completed | Match the terminal compaction event and outcome. | An inbox ID only shows admission. |
| Denial stopped dispatch | Check loopback requests against an allowed case reaching the same recorder. | A rejection alone does not prove that no request left the plugin. |
| Deletion released session state | Count entries still owned after deletion and late callbacks. See [workspace tests](../../src/plugins/context-management/workspace.test.ts). | Similar heap or RSS totals can hide retained IDs. |
| A background job was cancelled | Match the parent's `cancelled` notification to the active child ID. | Interrupting the parent or getting HTTP success is insufficient. |

Retry discovery, not a prompt whose response went missing. The first request may already have run. Check the provider trace or native state before repeating an operation.

## Check which artifact ran

The core harness installs the packed tarball with its declared dependencies and scripts disabled. Inspect its SHA-256, dependency versions and resolved paths. Validators must load from the selected artifact, not the workspace. A built-plugin smoke test is not evidence of installed behavior.

For packaging or loader changes, test the clean artifact, a disposable copy with one changed behavior, then the clean artifact again. Use separate paths or processes to avoid module caching. Expect pass → failure for that behavior → pass, with the same fixture count. A missing dependency is not the expected failure. Never edit generated output or a user installation.

For a quick synthetic loader check, run `timeout 300 bun test scripts/check-tool-contracts.test.ts -t 'artifact checks fail'`. For registration completeness, compare against an independent list such as `OWNED_TOOL_IDS` in [the native matrix](../check-tool-contracts-host.ts).
