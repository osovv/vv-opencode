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

## Secrets redaction

VVOC masks recognized credentials before sending text to the model. It
doesn't scan inside media or mask every identifier. Don't rely on it to
make sensitive files safe to share.

If a secret reference expires, VVOC stops the tool rather than guessing
the value. Have the agent reread the original source. If VVOC can't resolve
the session's policy, check `vvoc doctor` and the session's parent history.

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
