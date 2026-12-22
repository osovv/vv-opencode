# @osovv/vv-opencode

VVOC is an opinionated, provider-agnostic coding agent harness built on [OpenCode](https://opencode.ai/). Switch models, providers and machines without rebuilding your workflow.

[Why VVOC exists](docs/product/positioning.md) · [Product principles](docs/product/principles.md) · [Contributing](CONTRIBUTING.md)

## Before you install

**Upgrading an existing installation?** Start with the [VVOC 3.0 migration prompt](https://github.com/osovv/vv-opencode/blob/main/docs/migrate-to-v3.md). Back up both global and project profiles first. The CLI can update before sync rejects an incompatible profile.

Global setup makes `vv-controller` the default agent, enables Code Mode agents, hides model identity and disables built-in image generation, video generation, automation and classification unless explicitly configured otherwise. Guardian can approve low-risk actions automatically.

**Provider access and costs:** VVOC does not filter secrets from messages, files or command output. Guardian, idle assessments and requested history analysis can send excerpts to another provider without a separate prompt. Cache warming and idle assessments can incur charges while you're away.

## Quick start

For a new global installation of VVOC 3.0, use [Bun](https://bun.sh/) and stable OpenCode `>=2.5.1 <3.0.0`. Check `opencode --version` against the [verified hosts](src/hosts.json).

```sh
bun add -g @osovv/vv-opencode@rc
vvoc install
vvoc doctor --scope global
vvoc role list
```

Review warnings and confirm your provider supports the selected models before starting a new session. `doctor` does not test your provider account.

## Configuration

Setup defaults to global scope. Use `--scope project` for a project installation. Run `vvoc status --scope effective` to locate the active files. Keep the `$schema` URL in `vvoc.json` for editor help and suggested values. Run `vvoc --help` or append `--help` to a command for its options.

Pin `decisionModel` to a trusted `provider/model` or set it to `false` to disable native decisions. This does not disable Guardian's default `fast` route or cache warming. For manual approvals, disable the Guardian plugin before starting a new session. To stop warming, set `warming: false` in `opencode.json`.

[Releases](https://github.com/osovv/vv-opencode/releases) · [MIT License](LICENSE)
