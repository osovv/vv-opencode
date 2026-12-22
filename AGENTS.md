# Working on `@osovv/vv-opencode`

VVOC ships OpenCode plugins and a CLI built with Bun and TypeScript. For product choices, use [why VVOC exists](docs/product/positioning.md) and [product principles](docs/product/principles.md). VVOC owns native agents, tools and two `vvoc-*` skills. [Do not bundle, install or update portable `vv-*` skills here](docs/decisions/0001-independent-skills.md).

## Before changing code

- Run `git status --short` and preserve unrelated changes.
- Check open PRs before substantial cross-module work and again before merging it. Coordinate overlapping files or decisions. Report access gaps and never rewrite someone else's branch without permission.
- Agree on scope and observable results. Follow the [affected code](CONTRIBUTING.md#start-here) through its callers and tests. Check [review risks](REVIEW.md) before choosing an approach.
- Use the implementation and tests for current behavior. Archived specs can explain past decisions, not impose current requirements. Resolve conflicting current contracts before editing. Use [`.vv/`](.vv/README.md) for shared VV work; a direct change needs no paperwork.
- Edit source, never `dist/`. Preserve user-owned settings and keep repeated setup idempotent.

## Contracts

- **Public CLI, setup, examples, config paths or exports:** update [README](README.md#configuration) in the same change. Keep command help in Citty, [settings in the typed schema](CONTRIBUTING.md#adding-a-vvocjson-setting) and exports and scripts in `package.json`.
- **Host compatibility or pins:** follow [host updates](docs/host-updates.md). Get verified versions from `src/hosts.json`.
- **Releases:** follow [release and recovery](docs/releases.md). Package version, OpenCode compatibility and config format are separate. Never publish without explicit permission.

## Choosing checks

Start with `timeout 300 bun test <test-file>`, never bare `bun test`. Run `bun run check` for code and `bun run verify:host` for host or installed behavior. Follow [checks by change](CONTRIBUTING.md#checks-by-change) for scope and docs-only edits. Report fresh results and any skipped or blocked checks.
