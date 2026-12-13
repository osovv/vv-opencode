# Working on `@osovv/vv-opencode`

This repository ships OpenCode plugins and the `vvoc` CLI, built with Bun and TypeScript.

VVOC owns native agents, tools and the two `vvoc-*` skills. Do not bundle, install or
update portable `vv-*` skills here. External workflows own their artifacts; this repo's
internal GRACE process is independent. See [the decision](docs/decisions/0001-independent-skills.md).

## Before changing code

- Run `git status --short` and preserve unrelated changes.
- Before substantial cross-module work and again before merging it, check open PRs
  for shared files or decisions when repository access is available. Coordinate
  material overlap; don't rewrite someone else's branch without permission.
  See [Start here](CONTRIBUTING.md#start-here) for the task-specific guides.
- Changing source behavior requires an approved `spec.xml` **and** `plan.xml` under
  `.grace/changes/active/C-*/`, unless the user explicitly requests a small direct fix.
  Keep the graph and verification current in either case. Never create a retroactive
  change bundle or edit archived specs and plans.
- Read the file's `MODULE_CONTRACT`, nearby tests, and the owning entries routed by
  the [graph index](.grace/graph/index.xml) and [verification index](.grace/verification/index.xml).
  Update the contract before changing the implementation or its tests.
- Edit source, never generated `dist/`. Keep config writes idempotent and preserve
  user-owned settings. If authoritative sources disagree, resolve the conflict before editing.

## Where to go for a specific change

- **GRACE plans or markup:** follow [Working with GRACE](CONTRIBUTING.md#working-with-grace).
  Use the installed stable `grace` binary; run `grace lint --path .` and
  `grace status --path .` when `.grace` artifacts change.
- **Config or setup:** use [README → Configuration](README.md#configuration) for the public
  contract and [the vvoc schema](schemas/vvoc/v3.json) for the `vvoc.json` format.
- **Public CLI, setup, examples, config paths or exports:** update `README.md` in the same
  change. `package.json` owns the exports and scripts; `src/` and its tests own runtime behavior.
- **Host compatibility or dependency pins:** use the [host update procedure](docs/host-updates.md);
  take verified versions from `src/hosts.json`, not from a copied version number.
- **Releases:** follow the [deployment policy](.grace/context/deployment.xml) and
  [release procedure](docs/releases.md). Package version, OpenCode compatibility and
  `vvoc.json` schema version are separate contracts. A test request never authorizes publishing.

## Choosing checks

Use the matching rows in [Checks by change](CONTRIBUTING.md#checks-by-change).
Run the narrow test first, then the required checks for the affected surfaces.
Report skipped or blocked checks; a previous run is not evidence for the current change.

Run `timeout 300 bun test <test-file>` for a narrow check or `bun run test` for the
bounded suite. Never run bare `bun test`: a blocked event loop defeats Bun's own timeout.
