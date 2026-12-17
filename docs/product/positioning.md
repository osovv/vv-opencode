# What VVOC adds to OpenCode

VVOC gives you a ready-to-use coding agent and adapts its tools to the model
you choose. OpenCode runs the agent loop, connects to providers and saves sessions.

## Why adapt tools to the model?

Different models are familiar with different tools. Switching models shouldn't
mean teaching each one how to edit files in your project.

VVOC can [select an editor by model](../plugins.md#edit-format-routing).
For example, it can give DeepSeek a `str_replace_editor` like the one in
DeepSeek Harness. That single tool lets the model view, create and edit files.
Another model can use OpenCode's patch tool in the same project.

## How you work

With [vv-controller](../agents.md#managed-agents), you discuss the design
in one conversation. The controller can do the work itself or, with your
approval, delegate a specific change. It checks the result and brings
design questions back to you.

You can [choose different models](../model-roles.md) for implementation and
review, use another OpenCode agent or bring your own workflow.
[VV Skills and VVOC work together or independently](../decisions/0001-independent-skills.md).

[How we design VVOC](principles.md)
