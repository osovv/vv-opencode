# 0002. Leave task-dependent decisions to the active agent

Status: proposed.

## Context

Two sessions can have the same amount of free context and need opposite
actions. An agent that has finished exploring a design may be ready for a
checkpoint. An agent comparing two conflicting traces may need both traces
on its next step. A token counter cannot tell those situations apart.

## Decision

When a choice depends on the work ahead, start by giving the active agent
guidance where it makes that choice. If the agent lacks a fact, expose the
fact. If it lacks a way to act, provide a tool with a clear permission boundary.
Before adding an automatic policy or another model, identify what the active
agent cannot do reliably with those resources.

Keep enforcement outside the agent's discretion. The user sets the task and
constraints. The host and plugins enforce permissions and technical limits.
Work that must happen while no agent is active, such as an
[idle decision](../plugins.md#idle-decisions), needs its own policy.

## Consequences

- Put checkpoint advice in the tool description. Advice delivered only to the
  summarizer arrives after the decision to compact.
- Let the agent inspect context pressure when useful. A measurement alone
  does not establish how much work remains.
- Test that the host delivers the advice and enforces the boundary. Whether
  the advice improves judgment is a [separate question](0004-observability-before-optimization.md).
