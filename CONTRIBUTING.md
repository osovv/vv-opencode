# Contributor guide

## Start here

Use the Bun version in `package.json`, Git and a `timeout` executable (GNU coreutils).
Run `bun install --frozen-lockfile` and `bun run build`. For a disposable installation
and TUI smoke test, see [local development](docs/development.md).

| If you're changing… | Start with |
|---|---|
| A server plugin | `src/index.ts` for registration and lifecycle, `src/plugins/` for the implementation, `package.json` for public exports. Check defaults, toggles, package tests and the installed-host inventory together. |
| Runtime ownership, session policy, caching or resource lifetime | [Runtime audit and measurements](docs/runtime-audit.md) for prior experiments and their limits. Check today's contracts and tests before reusing a conclusion. |
| A decision that depends on native behavior, even without a version bump | [Check host semantics](docs/host-updates.md#check-host-semantics). Distinguish an SDK type from a decision the host actually makes. |
| A host fixture, tool validator or package boundary | [Independent observations](scripts/e2e-v2/README.md#independent-observations) and [artifact checks](scripts/e2e-v2/README.md#check-which-artifact-ran). Decide what would expose a false pass before editing the fixture. |
| Native prompts or skills | `templates/`, the corresponding `src/lib/managed-*.ts` loader and `src/lib/opencode/agent-registrations.ts`. Test a clean install, a second sync and a customized copy. [Scope of the integration](docs/decisions/0001-independent-skills.md). |
| Commands and configuration | `src/cli.ts`, `src/commands/`, `src/lib/opencode/` and `schemas/vvoc/v3.json`. Test both scopes in isolated directories; never use a real profile as a fixture. |
| Host support | [Host update procedure](docs/host-updates.md) and [installed-package tests](scripts/e2e-v2/README.md). A local CLI version is not a verified build pin. |
| Releases | [Release and recovery procedure](docs/releases.md). Run release commands only with explicit permission. |

For behavior changes, get an approved spec and plan **before implementation** as described in
[AGENTS.md](AGENTS.md#before-changing-code) and [Working with GRACE](#working-with-grace).

For substantial changes, `gh pr list --state open --limit 1000 --json number,title,files`
can help spot overlap. Inspect likely PRs for shared decisions, not just identical paths:
two plugins can choose the same session model differently. If the list is incomplete
or unavailable, report the gap rather than assuming exclusive ownership.

## Checks by change

Use the rows that apply to your diff. Add a deterministic regression assertion for a bug fix when possible.

Use `timeout 300 bun test <file>` for narrow runs. `bun run test` bounds the full suite
at 900 seconds. A synchronous busy loop blocks Bun's own timeout.

| What changed | What to keep in sync | Minimum fresh checks |
|---|---|---|
| Documentation only | Check the diff against the named commands, paths and current code or schema. | Run `bun run docs:check` if plugin counts, host or pin versions, or the CLI table change. Code tests are optional unless the text makes an uncertain behavior claim. |
| Implementation helper | Its contract, module map and nearby tests. | `timeout 300 bun test <test-file>`; add `bun run typecheck` if types changed. |
| CLI command, flag, output or setup | `src/cli.ts`, command tests, README and the owning graph and verification entries. | Targeted command test, `bun run check`, `bun run build`. |
| Config paths, precedence, schema or data meaning | Config libraries, `schemas/vvoc/v3.json`, README, graph and verification. | Relevant config tests, `bun run check`; add `bun run release:check` for schema/version consistency. |
| Module, dependency, data flow or public export | Graph ownership and dependencies; for exports, `src/index.ts` and `package.json`. Keep the root, server, TUI and plugin subpaths importable. | `bun run check`, `bun run build`; add `bun run pack:check` for package surface changes. |
| Test strategy, critical scenario, verification command or log marker | The owning entry under `.grace/verification/`. | Targeted tests and the command recorded in that entry. |
| Managed agent or skill | Templates under `templates/`, their loader tests and README if user-facing behavior changes. | Agents: `timeout 300 bun test src/lib/managed-agents.test.ts`. Skills: `timeout 300 bun test src/lib/managed-skills.test.ts src/lib/opencode.test.ts` (includes install/sync file counts). Then `bun run check`. |
| Real-host parity scenarios, harness guards or installed-artifact evidence | `scripts/e2e-v2.ts`, `scripts/e2e-v2/`, `M-E2E-V2-HARNESS` and `V-M-E2E-V2-HARNESS`. Record which scenarios passed. | `timeout 300 bun test scripts/e2e-v2.test.ts`; also `bun run e2e:v2` when the host and pinned binary are available. |
| Native host window, dependency pins or live host contract check | `package.json`, `src/lib/opencode/plugin-registration.ts`, `.grace/context/technology.xml` and README. | Targeted config tests, `bun run check`, then `bun run contracts:host` against the verified host per `src/hosts.json`. For a candidate version, follow [the host update procedure](docs/host-updates.md) to select its exact binary. |
| Release behavior or package/schema versioning | Deployment policy, release scripts and tests, changelog, schema and package metadata. | `bun run release:check`, `bun run check`, `bun run pack:check`. Run all three before release. |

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
| OpenCode sees the built tool contract | [Native matrix](docs/development.md#native-checks) | The full `contracts:host` run reports the expected owned tools and no failures. A successful `--probe` is not the matrix. |
| A shipped plugin behaves correctly after installation | [Installed harness](scripts/e2e-v2/README.md#modes) | Find the affected scenario in this run's evidence. An inventory entry, a built-plugin smoke test or an accepted residual is not an observed pass. |

For example, a pressure calculation change starts with `pressure.test.ts`. If the
claim depends on how OpenCode selects an agent, also verify that selection on the
host. A spelling fix in the contributor guide needs neither a host nor a tarball.

## Working with GRACE

`.grace/context/` records project decisions. Historical Markdown under `docs/` is advisory;
legacy `docs/*.xml` is not GRACE 4 state. If GRACE 3 artifacts appear, use `grace-migrate`:
do not silently validate, convert or delete them.

**Plans.** `spec.xml` is normative; `design-context.xml` is not. For a plan that changes behavior,
use a machine-checkable content baseline. Use existence alone only if `PlanningNotes` explains why
no stronger drift check is meaningful. Before execution, inspect `BaselineAssertions`, `TargetAssertions`,
`DurableScope` and `ObservedWriteScope`. Apply graph and verification updates within the approved
change; don't use approved XML statuses to track a run.

**Assertions.** If the stable `grace` binary is missing, install it with `bun add -g @osovv/grace-cli`.
Run `grace lint --path . --assertions current` only before observed writes. For a selected change,
use `grace lint --path . --change C-ID --assertions PHASE --run-commands`, substituting its ID and
`baseline`, `target` or `final` as appropriate. Run lifecycle checks externally, never inside plan
assertions. A failed GRACE check blocks completion.

**Markup.** Follow the file's `LINKS:` to its `M-*` and `V-M-*` entries. Keep XML anchors as tags,
not attributes; put anchors owned by an index directly in the routed document. See the
[project principles](.grace/context/principles.xml) for ID conventions. Keep the module map aligned
with its `MAP_MODE` and block markers paired, unique and small enough to navigate. For a bug fix or
meaningful behavior change, update `START_CHANGE_SUMMARY` with the reason and outcome.
