# Install VVOC

Already have a profile? Check [migration](migrate-to-v3.md) before updating.

Before giving an agent access to files or commands, [check which providers can receive the results](plugins.md#provider-trust). VVOC does not filter secrets.

You'll need [Bun](https://bun.sh/) and stable OpenCode `>=2.5.1 <3.0.0`.
Check `opencode --version`. For the [verified host](../src/hosts.json), run
`bun add -g @opencode/cli@2.5.1`. Other supported versions may lack
[automatic cache management](guides/context.md#background-usage).

## Choose where to install

Install the CLI with `bun add -g @osovv/vv-opencode@rc`. Then choose **one**:

| Where | Set up | Verify |
|---|---|---|
| All projects | `vvoc install` | `vvoc doctor --scope global` |
| This project only | `vvoc install --scope project` | `vvoc doctor --scope project` |

Setup registers the package in OpenCode and makes `vv-controller` the default
agent. Check that your provider supports the [selected models](model-roles.md)
before starting a new session. `doctor` doesn't test your provider account.

## OpenCode built-ins

Global setup enables Code Mode agents and hides model identity from the prompt.
It disables image and video generation, automation and classification for agents
using that profile. Project setup doesn't add these defaults.

To restore a tool, remove the leading `-` from its entry in `opencode.json`,
for example `"-opencode.tool.automation"` → `"opencode.tool.automation"`.
Deleting the entry lets the next global sync disable it again. To opt out of
Code Mode agents, set `experimental.codemode_agents` to `false`.

## Updates

`vvoc upgrade --rc` updates the global package and syncs global settings.
Run `vvoc sync --scope project` in each project with its own installation.
For project-only use, update the CLI with Bun instead of running global setup.
Check skipped files before replacing customizations. Restart OpenCode.
