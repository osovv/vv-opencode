# Contributor guide

## Start here

Use the Bun version in `package.json`, Git and GNU `timeout`. Run `bun install --frozen-lockfile`. For a disposable installation and TUI smoke test, see [local development](docs/development.md).

| If you're changing… | Start with |
|---|---|
| A server plugin | `src/index.ts` for registration and lifecycle, `src/plugins/` for the implementation, `package.json` for public exports. Check defaults, toggles, package tests and the installed-host inventory together. |
| Runtime ownership, session policy, caching or resource lifetime | Start with [family policy](src/runtime/family-policy.ts). Check [inspection and concurrent reads](src/plugins/model-roles.integration.test.ts), [concurrent edits](src/commands/session.test.ts) and [workspace cleanup](src/plugins/context-management/workspace.test.ts). |
| A decision that depends on native behavior, even without a version bump | [Check host semantics](docs/host-updates.md#check-host-semantics). Distinguish an SDK type from a decision the host actually makes. |
| A host fixture, tool validator or package boundary | [Independent observations](scripts/e2e-v2/README.md#independent-observations) and [artifact checks](scripts/e2e-v2/README.md#check-which-artifact-ran). Decide what would expose a false pass before editing the fixture. |
| Native prompts or skills | `templates/`, the corresponding `src/lib/managed-*.ts` loader and `src/lib/opencode/agent-registrations.ts`. Test a clean install, a second sync and a customized copy. [Scope of the integration](docs/decisions/0001-independent-skills.md). |
| Commands and configuration | `src/cli.ts`, `src/commands/`, `src/lib/opencode/` and `schemas/vvoc/v4.json`. Test both scopes in isolated directories; never use a real profile as a fixture. |
| Host support | [Host update procedure](docs/host-updates.md) and [installed-package tests](scripts/e2e-v2/README.md). A local CLI version is not a verified build pin. |
| Releases | [Release and recovery procedure](docs/releases.md). Run release commands only with explicit permission. |

See [AGENTS.md](AGENTS.md#before-changing-code) for change boundaries and [REVIEW.md](REVIEW.md) for risks by surface.

For substantial changes, `gh pr list --state open --limit 1000 --json number,title,files`
can help spot overlap. Inspect likely PRs for shared decisions, not just identical paths:
two plugins can choose the same session model differently. If the list is incomplete
or unavailable, report the gap rather than assuming exclusive ownership.

## Checks by change

| When | Run | What it covers |
|---|---|---|
| Before submitting code | `bun run check` | Types, schema, graph, lint, formatting, tool contracts, docs, release consistency, bounded tests, build and packed artifact. No publication. |
| Also for host behavior, pins or installed-package scenarios | `bun run verify:host` | [Pinned OpenCode](docs/development.md#native-checks), native tool contracts and installed-package parity. Check the affected scenario, not just the exit code. |

For docs alone, `bun run docs:check` is enough if you also verify the claims against their sources. Test uncertain behavior. Both full commands replace `dist/`; run them sequentially in a checkout.

Start with `timeout 300 bun test <test-file>` for the affected behavior. Never use bare `bun test`: a synchronous busy loop defeats Bun's own timeout. Add a deterministic regression case for a bug fix when possible. For a check or harness change, demonstrate a known failure and a valid control. For parser changes, also compare [clone reports](docs/development.md#source-graph-and-duplication).

Place unit tests beside their implementation. Put plugin public-entry suites directly under
`src/plugins/`, e.g. `src/plugins/hashline-edit.integration.test.ts`. When filtering check output in Bash, use
`set -o pipefail` or inspect `${PIPESTATUS[0]}`: a successful `tail` or `grep` does not mean the check passed.

### What a green check proves

The [repository gate](.github/workflows/ci.yml) checks source and package shape. It does **not** run the native contract matrix or installed parity. Use the individual steps below to diagnose failures:

| Claim | Where to check | What to look for |
|---|---|---|
| An owned tool accepts the documented inputs | `bun run contracts:check` for source; `bun run pack:check` for the build and pack manifest | The expected registrations match and the fixtures pass against the intended validators. Neither command boots OpenCode. |
| OpenCode sees the built tool contract | [Native matrix](docs/development.md#native-checks) | The full `contracts:host` run reports the expected owned tools and no failures. A successful `--probe` is not the matrix. |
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
