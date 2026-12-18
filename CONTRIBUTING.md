# Contributor guide

## Start here

Use the Bun version in `package.json`, Git and a `timeout` executable (GNU coreutils).
Run `bun install --frozen-lockfile` and `bun run build`. Keep optional native
dependencies enabled. Edit `src/`, never `dist/`.

| If you're changing… | Start with |
|---|---|
| A server plugin | `src/index.ts` for registration and lifecycle, `src/plugins/` for the implementation, `package.json` for public exports. Check defaults, toggles, package tests and the installed-host inventory together. |
| Runtime or caching | [Session ownership](.vv/lessons/runtime.md) and [context costs](.vv/lessons/context-cost.md). Check current code before reusing a result. |
| Web providers | [What to verify beyond registration](.vv/lessons/web-tools.md). |
| A decision that depends on native behavior, even without a version bump | [Check host semantics](docs/host-updates.md#check-host-semantics). Distinguish an SDK type from a decision the host actually makes. |
| A host fixture, tool validator or package boundary | [Independent observations](scripts/e2e-v2/README.md#independent-observations) and [artifact checks](scripts/e2e-v2/README.md#check-which-artifact-ran). Decide what would expose a false pass before editing the fixture. |
| Native prompts or skills | `templates/`, the corresponding `src/lib/managed-*.ts` loader and `src/lib/opencode/agent-registrations.ts`. Test a clean install, a second sync and a customized copy. [Scope of the integration](docs/decisions/0001-independent-skills.md). |
| Commands and configuration | `src/cli.ts`, `src/commands/`, `src/lib/opencode/` and `schemas/vvoc/v4.json`. Test both scopes in isolated directories; never use a real profile as a fixture. |
| Host support | [Host update procedure](docs/host-updates.md) and [installed-package tests](scripts/e2e-v2/README.md). A local CLI version is not a verified build pin. |
| Releases | [Release and recovery](.vv/runbooks/release.md). Publish only with explicit permission. |

See [AGENTS.md](AGENTS.md#before-changing-code) for change boundaries and [REVIEW.md](REVIEW.md) for risks by surface.

For substantial changes, `gh pr list --state open --limit 1000 --json number,title,files`
can help spot overlap. Inspect likely PRs for shared decisions, not just identical paths:
two plugins can choose the same session model differently. If the list is incomplete
or unavailable, report the gap rather than assuming exclusive ownership.

## Local development

Test the built CLI with a disposable profile, never your personal settings:

```sh
profile=$(mktemp -d)
bun dist/cli.js install --config-dir "$profile"
bun dist/cli.js status --scope global --config-dir "$profile"
```

`bun run tui:local` builds and loads the local TUI using temporary configuration.
Restart it after edits. For installed-package tests use the [native runbook](.vv/runbooks/native-checks.md).

Keep imports pointing inward: `lib` doesn't import runtime, plugins or UI/CLI;
runtime doesn't import plugins or UI/CLI; plugins don't import UI/CLI.
Test fixtures can cross layers. Check both the full and production graphs.
Tests alone must not keep a production file reachable. `tsconfig.json`
checks scripts too; `tsconfig.build.json` ships production sources only.

Use `graph:report` and `clones:report` to investigate, not as gates. A syntax
match doesn't prove shared behavior. For parser changes compare registrations
and diagnostics on identical inputs, not just totals.

## Where documentation belongs

Keep the [README](README.md) focused on why someone would use VVOC, what
installation changes and how to try it. Update it when those answers change.
Document what works on `main`, not when each feature shipped. Keep guides
short and focused on the user's task. Put upgrade steps in the migration guide.

Write each Markdown paragraph or list item on one source line. Let the editor wrap prose to the window width. Keep line breaks that carry meaning, such as those in code blocks, tables and nested lists.

Describe commands and flags in their Citty definitions. `vvoc --help` and
`vvoc <command> --help` are the CLI reference. Use `helpModes` for positional
forms such as `inspect diff`. Don't duplicate the command list in Markdown.

Update the relevant guide when the workflow changes:

- [Installation](docs/installation.md) covers prerequisites, setup and OpenCode defaults.
- [Configuration](docs/configuration.md) covers defaults, paths, overrides and diagnostics.
- [Agents](docs/agents.md), [model roles](docs/model-roles.md) and
  [plugins](docs/plugins.md) explain behavior, examples and limitations.

Use the [schema](schemas/vvoc/v4.json) for fields and defaults. Explain
choices and consequences in guides rather than copying option lists.
Keep measured findings in `.vv/lessons/` and procedures in `.vv/runbooks/`.

For product decisions, start with [why VVOC exists](docs/product/positioning.md)
and the [product principles](docs/product/principles.md).

## Checks by change

Use the rows that apply to your diff. Add a deterministic regression assertion for a bug fix when possible.

Use `timeout 300 bun test <file>` for narrow runs. `bun run test` bounds the full suite
at 900 seconds. A synchronous busy loop blocks Bun's own timeout.

| What changed | What to keep in sync | Minimum fresh checks |
|---|---|---|
| Documentation only | Check the diff against the named commands, paths and current code or schema. | Run `bun run docs:check` for links, plugin counts, host and pin versions. Code tests are optional unless the text makes an uncertain behavior claim. |
| Implementation helper | Its callers and nearby tests. | `timeout 300 bun test <test-file>`; add `bun run typecheck` if types changed. |
| Source roots, entry points or import edges | `knip.json`, `.oxlintrc.json`, package entry points and [import boundaries](#local-development). | `bun run graph:check` and `bun run lint`; also run `bun run pack:check` for package entry points. |
| Source analysis or parser | [Local development](#local-development), `scripts/tool-source.ts` and the scripts that consume OXC. | `timeout 300 bun test scripts/check-tool-contracts.test.ts scripts/report-clones.test.ts`, `bun run contracts:check`, `bun run clones:report`, `bun run typecheck`. |
| CLI command, flag, output or setup | `src/cli.ts`, command tests, built-in help and applicable guides. | Targeted command test, `bun run check`, `bun run build`. |
| Config paths, precedence, schema or data meaning | Config libraries, `schemas/vvoc/v4.json` and applicable configuration guides. | Relevant config tests, `bun run check`; add `bun run release:check` for schema/version consistency. |
| Module, dependency, data flow or public export | Callers, dependency boundaries and tests; for exports, `src/index.ts` and `package.json`. Keep the root, server, TUI and plugin subpaths importable. | `bun run check`, `bun run build`; add `bun run pack:check` for package surface changes. |
| Test strategy, critical scenario, verification command or log marker | This table and the guide for the affected check. | Targeted tests and the affected check, including a negative control. |
| Managed agent or skill | Templates under `templates/`, their loader tests and agent guide if user-facing behavior changes. | Agents: `timeout 300 bun test src/lib/managed-agents.test.ts`. Skills: `timeout 300 bun test src/lib/managed-skills.test.ts src/lib/opencode.test.ts` (includes install/sync file counts). Then `bun run check`. |
| Real-host parity scenarios, harness guards or installed-artifact evidence | `scripts/e2e-v2.ts`, `scripts/e2e-v2/`, the [harness guide](scripts/e2e-v2/README.md). Record which scenarios passed. | `timeout 300 bun test scripts/e2e-v2.test.ts`; also `bun run e2e:v2` when the host and pinned binary are available. |
| Native host window, dependency pins or live host contract check | `package.json`, `src/lib/opencode/plugin-registration.ts`, `src/hosts.json` and installation guide. | Targeted config tests, `bun run check`, then `bun run contracts:host` against the verified host per `src/hosts.json`. For a candidate version, follow [the host update procedure](docs/host-updates.md) to select its exact binary. |
| Release behavior or package/schema versioning | [Release procedure](.vv/runbooks/release.md), release scripts and tests, changelog, schema and package metadata. | `bun run release:check`, `bun run check`, `bun run pack:check`. Run all three before release. |

Place unit tests beside their implementation. Put plugin public-entry suites directly under
`src/plugins/`, e.g. `src/plugins/hashline-edit.integration.test.ts`. When filtering check output in Bash, use
`set -o pipefail` or inspect `${PIPESTATUS[0]}`: a successful `tail` or `grep` does not mean the check passed.

### What a green check proves

The [repository gate](.github/workflows/ci.yml) checks source and package shape.
It does **not** run the native contract matrix or installed parity. Choose evidence
for the claim you're making, in addition to the applicable rows above:

| Claim | Where to check | What to look for |
|---|---|---|
| An owned tool accepts the documented inputs | `bun run contracts:check` for source; `bun run pack:check` for the build and pack manifest | The expected registrations match and the fixtures pass against the intended validators. Neither command boots OpenCode. |
| OpenCode sees the built tool contract | [Native matrix](.vv/runbooks/native-checks.md) | The full `contracts:host` run reports the expected owned tools and no failures. A successful `--probe` is not the matrix. |
| A shipped plugin behaves correctly after installation | [Installed harness](scripts/e2e-v2/README.md#modes) | Find the affected scenario in this run's evidence. An inventory entry, a built-plugin smoke test or an accepted residual is not an observed pass. |

For example, a pressure calculation change starts with `pressure.test.ts`. If the
claim depends on how OpenCode selects an agent, also verify that selection on the
host. A spelling fix in the contributor guide needs neither a host nor a tarball.

## Adding a vvoc.json setting

Update the TypeScript type and schema in `src/lib/vvoc-config.ts`. Plugin
options live in `src/lib/plugin-toggle-config.ts`. Each named field needs a
short `description` and either a `default` or an explicit reason such as
`$comment: noDefault.credential`. Never invent a secret or an inherited value.

Reuse the runtime default. For a new resolver, add a fixture to
`scripts/config-schema.ts`. Run `bun run config:generate` and commit the
generated `schemas/vvoc/v4.json` with the source. `bun run config:check`
checks types, defaults and the file without rewriting it.
