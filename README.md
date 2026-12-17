# VV OpenCode

[![npm](https://img.shields.io/npm/v/%40osovv%2Fvv-opencode)](https://www.npmjs.com/package/@osovv/vv-opencode)
[![CI](https://github.com/osovv/vv-opencode/actions/workflows/ci.yml/badge.svg)](https://github.com/osovv/vv-opencode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-18745c)](LICENSE)

**An opinionated, provider-agnostic coding agent harness built on [OpenCode](https://opencode.ai/).**

Switch models without rebuilding your workflow. Take the same setup across
machines and keep it up to date with a single command.

I built VVOC for my own daily work. I have strong opinions about what coding
agents should see, what tools they should have and how much freedom they should
get. VVOC is where I put those ideas into practice.

[Why VVOC exists](docs/product/positioning.md) · [Product principles](docs/product/principles.md)

## What VVOC adds to OpenCode

- **Switch models by role.** Keep your favorite model for code review while
  trying a new one for implementation. Switch several roles at once with a preset.
- **Give each model familiar tools.** VVOC selects an editor for the model
  you're using. You can override that choice for a whole family or a single model.
- **Work with one agent or several.** Discuss the design with `vv-controller`.
  It can implement the change itself or delegate the work and ask a separate
  agent to review it. You stay in the same conversation.
- **Keep long tasks going.** The agent can keep working notes outside your
  repository, checkpoint its context and continue without waiting for you to
  send another message.
- **Spend less time approving routine operations.** Guardian can handle
  low-risk permission requests and leave uncertain ones for you.
- **Take your setup to another machine.** Bring your VVOC profile and run
  `vvoc install` to set up the agents, tools and presets together.

## Installation

This README describes VVOC 3.0, currently a release candidate.
For stable 2.x, see the [2.x README](https://github.com/osovv/vv-opencode/tree/v2.14.2).
Already using VVOC? [Check the migration steps](docs/migrate-to-v3.md) before upgrading.

You'll need [Bun](https://bun.sh/) and [a supported OpenCode installation](docs/installation.md).

> **Before you install:** Global setup makes `vv-controller` the default agent
> and [disables some built-in tools](docs/configuration.md#opencode-built-ins).
> Background model calls can cost money. Idle decisions can send recent
> conversation excerpts to another provider.
> [Review the defaults and opt-outs](docs/configuration.md#background-usage).

For a new global installation:

```sh
bun add -g @osovv/vv-opencode@rc
vvoc install
vvoc doctor --scope global
```

Look for `Doctor: ok` and review any warnings. To update on the release
candidate channel, run `vvoc upgrade --rc`.

## Using VVOC

Start a fresh OpenCode session in your project. Talk to the controller as
you normally would. You don't need a particular plan format or a separate
collection of skills.

```text
Add a --dry-run flag to the import command. Show me what would change
without writing anything. Have a separate reviewer check that the dry
run leaves the database untouched.
```

Want a different model to review the next change? Set the `reviewer` role
without changing the implementation model. For example, if you already
use DeepSeek in OpenCode:

```sh
vvoc role set reviewer deepseek/deepseek-flash
```

Start a new session to use the new reviewer.

## Documentation

| I want to… | Read |
|---|---|
| Install VVOC for one project or upgrade an existing setup | [Installation](docs/installation.md) · [Migration and rollback](docs/migration.md) |
| Change defaults or diagnose a problem | [Configuration](docs/configuration.md) |
| Choose models for different jobs | [Roles and presets](docs/model-roles.md) |
| Understand how agents work together | [Agents and review](docs/agents.md) |
| Explore context management, web search, analytics and Telegram | [Plugins](docs/plugins.md) |
| Look up a command | [CLI reference](docs/cli.md) |

[Full guides on GitHub](https://github.com/osovv/vv-opencode/tree/main/docs) · [Contributing](CONTRIBUTING.md) · [Releases](https://github.com/osovv/vv-opencode/releases) · [MIT License](LICENSE)
