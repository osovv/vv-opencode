# Models and roles

An agent asks for a role. VVOC resolves it to a model at runtime. Change the assignment once and every agent using that role can follow it.

| Role | Default users |
|---|---|
| `smart` | Controller and planning agent |
| `default` | Implementation, build and general work |
| `fast` | Exploration and Guardian |
| `reviewer` | Independent review |
| `reflector` | Session retrospectives |

## Change one job or several

Connect your provider in OpenCode first. A fresh profile uses OpenAI models. If you use DeepSeek, for example, you can switch just the reviewer:

```sh
vvoc role set reviewer deepseek/deepseek-flash
```

To switch several roles, preview a preset with `vvoc preset show vv-deepseek`. Apply it with `vvoc preset vv-deepseek`. Roles it doesn't list stay unchanged. Check the result with `vvoc role list`.

For a separate implementation model, assign `implementer`. Remove that assignment to make `vv-implementer` use `default` again.

## Session families

A session, its subagents and forks share the roles and plugin switches recorded when work first needs them. Editing defaults or restarting OpenCode doesn't replace those choices. Credentials and editor rules still come from the current configuration.

Use `/vv-settings` to inspect the current family. `/vv-settings pull-defaults` replaces its saved choices with current defaults. For a single change, see `vvoc session set --help`.

## Custom agents

In the VVOC package entry in `opencode.json`, set an agent's role under `options.modelIntent.agents`, for example `"my-agent": "vv-role:reviewer"`. An explicit native agent model takes precedence. Native model fields and command models require a real model ID, not a role reference.
