# VV OpenCode

[![npm rc](https://img.shields.io/npm/v/%40osovv%2Fvv-opencode/rc)](#installation)
[![CI](https://github.com/osovv/vv-opencode/actions/workflows/ci.yml/badge.svg)](https://github.com/osovv/vv-opencode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-18745c)](LICENSE)

> **Upgrading from VVOC 2.x or an earlier RC?** [Check the migration guide](docs/migrate-to-v3.md) first.

**An opinionated, provider-agnostic coding agent harness built on [OpenCode](https://opencode.ai/).**

Switch models without rebuilding your workflow. Take the same setup across
machines and keep it up to date with a single command.

I built VVOC for my own daily work. I have strong opinions about what coding
agents should see, what tools they should have and how much freedom they should
get. VVOC is where I put those ideas into practice.

[Why VVOC exists](docs/product/positioning.md) · [Product principles](docs/product/principles.md)

## What VVOC adds to OpenCode

**Build your workflow around roles.** The review agent refers to the `reviewer`
role, not a specific model. VVOC resolves that role to a model at runtime.
Change the [role assignment or preset](docs/model-roles.md) to switch models
or providers without rewriting your agents.

**Give each model familiar editing tools.** Some models work with patches,
others with exact text replacements. VVOC [selects the editor](docs/plugins.md#edit-format-routing)
based on the model, even when you use both through the same provider.

**Keep long tasks going.** As the context window fills up, the agent can
save working notes, [checkpoint the conversation](docs/guides/context.md#continue-a-long-task)
and continue on its own. Between checkpoints, VVOC keeps earlier tool results
stable so the provider can reuse the cached prompt prefix.

**Learn from past sessions.** Use a decision model to
[find where agents needed your input](docs/guides/analytics.md). Compare reported costs across models,
track cache hit rates and see how compaction affected the next few steps.

## Installation

VVOC 3.0 is currently a release candidate. You'll need [Bun](https://bun.sh/)
and [a supported OpenCode installation](docs/installation.md).

> **Before you install:** Global setup makes `vv-controller` the default agent
> and [disables some built-in tools](docs/installation.md#opencode-built-ins).
> [Background model calls](docs/guides/context.md#background-usage) can cost money.

> **Provider trust:** VVOC does not filter secrets from messages, files or command output. Guardian, idle decisions and history analysis can send excerpts to another provider without a separate prompt. [Check which providers can see your data](docs/plugins.md#provider-trust).

For a new global installation:

```sh
bun add -g @osovv/vv-opencode@rc
vvoc install
vvoc doctor --scope global
```

`Doctor: ok` confirms the installation, not access to the models. Check your [role assignments](docs/model-roles.md) before starting a new OpenCode session.

## Documentation

| I want to… | Read |
|---|---|
| Install VVOC for one project or upgrade an existing setup | [Installation](docs/installation.md) · [Migration and rollback](docs/migration.md) |
| Change defaults or diagnose a problem | [Configuration](docs/configuration.md) |
| Choose models for different jobs | [Roles and presets](docs/model-roles.md) |
| Understand how agents work together | [Agents and review](docs/agents.md) |
| Review past sessions and measure what changed | [Analytics](docs/guides/analytics.md) |
| Manage long sessions and background usage | [Context and caching](docs/guides/context.md) |
| Adjust editing tools and permissions | [Plugins](docs/plugins.md) |
| Connect external services | [Web tools](docs/guides/web.md) · [Telegram](docs/guides/telegram.md) |

For commands and flags, run `vvoc --help` or ask about a specific command with `vvoc analytics decisions --help`. For settings, open `vvoc.json` in an [editor with JSON Schema support](docs/configuration.md).

[Full guides on GitHub](https://github.com/osovv/vv-opencode/tree/main/docs) · [Contributing](CONTRIBUTING.md) · [Releases](https://github.com/osovv/vv-opencode/releases) · [MIT License](LICENSE)

VVOC is an independent project. It is not built by or affiliated with the OpenCode team.
