# Configuration

Start with the files `vvoc install` creates. Change only what you need.

| File | Global | Project |
|---|---|---|
| VVOC | `~/.config/vvoc/vvoc.json` | `.vvoc/vvoc.json` |
| OpenCode | `~/.config/opencode/opencode.json` | `.opencode/opencode.json` |

Use `vvoc.json` for roles, presets and plugins. In an editor with JSON Schema support, keep the `$schema` URL from your installation. Hover over a setting to see what it does, or request completions to see suggested values. The [schema](../schemas/vvoc/v4.json) describes defaults without writing them into your profile.

Providers, permissions and native agents belong in OpenCode. If you use `opencode.jsonc`, edit that file rather than creating a second copy.

For each file, an explicit `VVOC_CONFIG` or `OPENCODE_CONFIG` wins over the nearest project file, then the global file. `XDG_CONFIG_HOME` replaces `~/.config`. VVOC writes globally by default. Use `--scope project` for project changes.

## Common settings

| I want to… | See |
|---|---|
| Switch models or providers | [Roles and presets](model-roles.md) |
| Turn a feature on or off | [Plugins](plugins.md) |
| Keep permission requests manual | [Guardian](plugins.md#guardian) |
| Check who can receive messages and tool output | [Provider trust](plugins.md#provider-trust) |
| Limit background costs or data sharing | [Background usage](guides/context.md#background-usage) |
| Restore a built-in tool | [OpenCode defaults](installation.md#opencode-built-ins) |
| Search the web or connect Telegram | [Web tools](guides/web.md) · [Telegram](guides/telegram.md) |

## Diagnostics

- `vvoc status` shows which files VVOC found.
- `vvoc config validate` checks the selected profile.
- `vvoc doctor` checks the installation. Read warnings even if it reports success.

If a running session still uses the old settings, check [what it saved](model-roles.md#session-families).
