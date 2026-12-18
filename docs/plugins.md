# Plugins

Run `vvoc plugin list` to see your settings. For example, `vvoc plugin disable guardian`
turns off automatic permission reviews for new sessions. For a task already
underway, change the [session family](model-roles.md#session-families) instead.

## Edit format routing

VVOC chooses editing tools by model ID, not provider. In `vvoc.json`, use
`plugins.edit-routing.routing.rules` to override the choice. An exact rule
such as `"=deepseek-v4-flash": "str_replace_editor"` wins over the first
matching substring. Keep the other rules you still want.

Use `native` to let OpenCode choose. If an editor disappears, check
`vvoc explain tools`: VVOC can't restore a tool OpenCode filtered out.

## Guardian

OpenCode applies its permission rules first. For requests that still need
approval, Guardian can approve routine low-risk actions. If it can't reach
a verdict, you decide.

Guardian normally uses the `fast` role. Setting `guardian.decisionBackend`
to `native` sends action and history excerpts to the configured
[decision model](guides/context.md#decision-models). Both routes can cost money.

## Provider trust

VVOC does not filter secrets from messages, tool calls or results. Anything the agent can read, including files on remote machines over SSH, could reach a model provider. Limit the agent's access and remove credentials from logs at the source.

Your chat provider may not be the only recipient. These requests can use another provider without a separate prompt:

| Feature | What it can send | What to check |
|---|---|---|
| Guardian | The planned action and part of the session history | The [fast role](model-roles.md) by default, or the decision model with `guardian.decisionBackend: "native"` |
| [Idle decisions](guides/context.md#decision-models) | Recent dialogue | `decisionModel` and `idleCompaction` |
| [Retrospective analysis](guides/analytics.md#find-requests-for-your-input) | Excerpts from past exchanges, including sessions from before an upgrade | `decisionModel` and `decisionAnalytics` |

Set `decisionModel` to a trusted `provider/model` to prevent fallback, or `false` to disable native decisions. Neither setting changes Guardian's default `fast` route.

## Peak hours

VVOC warns about peak pricing using local provider schedules, not live
prices. `plugins.peak-hours.mode` set to `hard` blocks eligible requests.
Existing sessions can be exempt; subagents and background work aren't
blocked. VVOC never switches providers for you.

## More features

- [Manage context, cache warming and idle compaction](guides/context.md)
- [Review sessions and compare usage](guides/analytics.md)
- [Choose search and fetch providers](guides/web.md)
- [Connect Telegram](guides/telegram.md)
