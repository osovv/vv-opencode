# What VVOC adds to OpenCode

VVOC is for developers who want to shape how their coding agents work
without maintaining an agent runtime. OpenCode runs the agent loop, connects
to model providers and stores sessions. VVOC focuses on what the model sees,
which tools it can use and how agents work together.

## Why change the harness?

Switching models changes more than the quality or price of a response. The
same editing task can look quite different to two models. One may work well
with a patch, while another expects a string replacement with different
argument names. A developer should be able to switch models without rewriting
the project instructions or teaching the agent a new editor in every session.

For example, VVOC's [edit routing](../plugins.md#edit-format-routing) can
present `old_string` to a DeepSeek model and translate it to `oldString`
for OpenCode. The host still checks permissions, matches the text and writes
the file. That's the kind of change we want to make: adapt the interface the
model uses while keeping the host's implementation.

## What the developer controls

- **The agent's working context.** VVOC ships a [controller prompt](../agents.md#managed-agents)
  and tools to [inspect context](../plugins.md#inspect-context). You can replace
  the controller prompt without VVOC appending sections from its template.
- **Who does the work.** Keep a task in one conversation or have another model
  implement or review a bounded change. [Model roles](../model-roles.md) let
  you change those assignments independently of the task.
- **The workflow.** Start with a request, bring a plan or use a skill collection.
  For example, a portable retrospective can use VVOC's OpenCode history tools
  to investigate a session. [VV Skills and VVOC can also run independently](../decisions/0001-independent-skills.md).

The everyday interface can be a conversation. A developer can ask why a
session got expensive; the agent can use the CLI to investigate and explain
what it found. The developer shouldn't have to learn the database schema or
operate a monitoring service to get an answer.

See [Product principles](principles.md) for how we weigh changes to VVOC.
