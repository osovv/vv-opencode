# Developing VVOC

## Start here

Use the Bun version in [package.json](package.json), npm, Git and GNU `timeout`. Run `bun install --frozen-lockfile` with platform dependencies enabled. Check [change boundaries](AGENTS.md#before-changing-code) and [review risks](REVIEW.md) before editing.

| Change | Where to start | What could go wrong |
|---|---|---|
| Plugin | [Aggregate registration](src/index.ts), `src/plugins/` and package exports | A tool works through the aggregate but not the standalone plugin. Check both. |
| Session state | [Family policy](src/runtime/family-policy.ts), [inspection](src/plugins/model-roles.integration.test.ts), [concurrent edits](src/commands/session.test.ts), [cleanup](src/plugins/context-management/workspace.test.ts) | Reading creates state, concurrent edits overwrite each other or deleted sessions retain registrations. |
| Setup, agents or skills | `src/commands/`, `src/lib/opencode/`, `templates/` and `src/lib/managed-*.ts` | Test clean install, repeated sync, invalid inputs and customized files in both scopes. Use disposable profiles, never personal settings. |
| OpenCode compatibility | [Host updates](docs/host-updates.md) | The SDK permits a call but the host behaves differently. |
| Publication | [Release and recovery](docs/releases.md) | A test request never authorizes publishing. |

## Checks by change

| When | Run from the repository root |
|---|---|
| Before submitting code | `bun run check` checks sources, contracts, documentation, release metadata, tests and the packed build. It does not publish. |
| Also for host behavior, dependency pins or installed-package claims | `bun run verify:host` runs the [native checks](scripts/e2e-v2/README.md). Inspect the affected scenario in this run's evidence. CI does not run these live checks. |
| Documentation only | `bun run docs:check` plus a comparison with the actual code and commands. Test uncertain behavior. |

Run the two full commands sequentially in one checkout: both replace `dist/`. Start with `timeout 300 bun test <test-file>` for the behavior at risk. Never run bare `bun test`: a synchronous busy loop defeats Bun's timeout. When filtering logs, preserve the producer's exit status with `set -o pipefail` in Bash.

Test the effect through the consumer. For example, after a settings change, reopen the file and verify that unrelated keys survived. For a bug fix, add a deterministic regression case where possible. For a check or harness change, demonstrate a known failure and a valid control. Put tests beside their implementation and public plugin suites directly under `src/plugins/`.

## Local troubleshooting

- **CLI:** Run `bun run build`, then `bun dist/cli.js --help`. For setup experiments, use a temporary home, private XDG directories, no config overrides and a disposable project.
- **TUI:** `bun run tui:local` builds and launches the local extension with a temporary config. It reads your effective settings; it is not an isolated provider sandbox. Restart after edits.
- **Imports:** Keep dependencies pointing inward: CLI and UI → plugins → runtime → lib. Check [Oxlint](.oxlintrc.json) for static import rules. When adding a source root, check both TypeScript configs and [Knip entry points](knip.json). A test import alone must not keep production code alive.
- **Source analysis:** Run `timeout 300 bun test scripts/check-tool-contracts.test.ts scripts/report-clones.test.ts`. Compare `bun run contracts:check` and `bun run clones:report` with the base on identical inputs. Compare registrations and diagnostics, not only totals. `bun run graph:report` and clone matches are leads, not proof that code should be deleted or shared.

## Adding a vvoc.json setting

Update the type and schema in [vvoc-config.ts](src/lib/vvoc-config.ts). Plugin options live in [plugin-toggle-config.ts](src/lib/plugin-toggle-config.ts). Each field needs a description and either a runtime default or an explicit reason such as `$comment: noDefault.credential`. Never invent a secret or an inherited value.

For a new resolver, add a fixture to [the schema check](scripts/config-schema.ts). Run `bun run config:generate` and commit the generated `schemas/vvoc/v4.json` with the source. `bun run check` verifies it without rewriting it.

## Writing documentation

Keep CLI syntax in Citty definitions, configuration help in the schema and project decisions in [ADRs](docs/decisions/). Write each Markdown paragraph or list item on one source line. Let the editor wrap prose. Keep meaningful breaks in code, tables and nested lists.
