# Working on `@osovv/vv-opencode`

This repository ships OpenCode plugins and the `vvoc` CLI, built with Bun and TypeScript.

VVOC owns native agents, tools and the two `vvoc-*` skills. Do not bundle, install or
update portable `vv-*` skills here. See [the decision](docs/decisions/0001-independent-skills.md).

## Before changing code

- Run `git status --short` and preserve unrelated changes.
- Before substantial cross-module work and again before merging it, check open PRs
  for shared files or decisions when repository access is available. Coordinate
  material overlap; don't rewrite someone else's branch without permission.
  See [Start here](CONTRIBUTING.md#start-here) for the task-specific guides.
- Trace the affected behavior through its callers and nearby tests. Agree on scope
  and observable acceptance criteria. Use [`.vv/`](.vv/README.md) for shared VV
  work artifacts when needed; no extra paperwork for a direct change.
- Check [review risks](REVIEW.md) for the surfaces you change.
- Edit source, never generated `dist/`. Keep config writes idempotent and preserve
  user-owned settings. If authoritative sources disagree, resolve the conflict before editing.

## Where to go for a specific change

- **Product design:** use [positioning](docs/product/positioning.md) and
  [product principles](docs/product/principles.md) to weigh new features and defaults.
- **Config or setup:** use [Configuration](docs/configuration.md) and
  [Installation](docs/installation.md) for the public
  contract and [the vvoc schema](schemas/vvoc/v4.json) for the `vvoc.json` format.
- **Public CLI, setup, examples, config paths or exports:** document CLI syntax in
  Citty and update [affected guides](CONTRIBUTING.md#where-documentation-belongs).
  `package.json` owns the exports and scripts; `src/` and its tests own runtime behavior.
- **Host compatibility or dependency pins:** use the [host update procedure](docs/host-updates.md);
  take verified versions from `src/hosts.json`, not from a copied version number.
- **Releases:** follow the [release procedure](.vv/runbooks/release.md).
  Package version, OpenCode compatibility and
  `vvoc.json` schema version are separate contracts. A test request never authorizes publishing.

## Choosing checks

Use the matching rows in [Checks by change](CONTRIBUTING.md#checks-by-change).
Run the narrow test first, then the required checks for the affected surfaces.
Report skipped or blocked checks; a previous run is not evidence for the current change.

Run `timeout 300 bun test <test-file>` for a narrow check or `bun run test` for the
bounded suite. Never run bare `bun test`: a blocked event loop defeats Bun's own timeout.
