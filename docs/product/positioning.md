# What VVOC adds to OpenCode

VVOC lets you choose how your coding agents work without building your own
runtime. OpenCode runs the agent loop, connects to providers and saves sessions.

## Why adapt tools to the model?

You shouldn't have to rewrite project instructions every time you switch
models. One model works well with patches. Another expects to replace a string.
VVOC can [adapt the editor](../plugins.md#edit-format-routing) to each model.
For example, it can translate DeepSeek's `old_string` to OpenCode's `oldString`.
OpenCode still checks permissions, finds the text and writes the file.

## What you control

- **Context.** [Inspect the agent's context](../plugins.md#inspect-context).
  Replace the [controller prompt](../agents.md#managed-agents) without VVOC
  adding its template back.
- **Roles.** Work with one agent or [choose different models](../model-roles.md)
  for implementation and review.
- **Workflow.** Start with a request, bring a plan or use skills.
  [VV Skills and VVOC work together or independently](../decisions/0001-independent-skills.md).

You can just ask, “Where did all those tokens go?” The agent can use the
CLI to investigate. You don't need to learn SQL or run a monitoring service.

[How we design VVOC](principles.md)
