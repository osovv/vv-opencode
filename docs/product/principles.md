# Product principles

These principles guide how we design [VVOC](positioning.md). For what ships
today, see [plugins](../plugins.md) and [settings](../configuration.md).

## What work can we save the developer or agent?

Start with what OpenCode already does. If it records the data, we may only
need a better report. If two plugins do the same job, can we retire one?
Sometimes all we need to change is the prompt or the tool's interface.

## Give the model what it needs

Give brief advice where the agent makes a decision. A smaller model may
need an example where another needs only a hint.

Let the agent search a PDF for a number or see the original diagram.
Silently replacing the page with a summary can cost another turn or lose
the very detail the agent needs.

## Keep design decisions in the main conversation

Let the developer challenge the design before work starts. The controller
brings scope changes back to the developer and checks the result. Workers
choose local details. Delegate when the benefit outweighs the coordination
cost, especially for independent review of risky changes.

An agent debugging a failure knows which traces it still needs. Let it
decide when to request a checkpoint. The host still enforces permissions
and limits. [Idle sessions](../plugins.md#idle-decisions) need a separate policy.

## Make defaults useful from day one

Avoid making users configure each new feature. Respect their choices on
upgrade. Explain what runs quietly in the background, what it may cost,
what providers receive and how to inspect or disable it.

Test both sides of a safeguard. [Redaction](../plugins.md#secrets-redaction)
should hide credentials and leave ordinary filenames and checksums readable.

## Keep project knowledge with the code

A clean checkout should explain the project at that revision. Keep shared
rules in tests and docs, major architectural decisions in ADRs and private
experiments out of Git.

History records what happened. [Session notes](../plugins.md#context-management)
say where things stand and what comes next. Neither grants approval.
When testing an old revision, exclude later notes and solutions unless the
experiment explicitly calls for them.

## Know what a measurement would change

Prefer on-demand reports to background collection. Include source IDs so
agents can investigate surprises with read-only queries.

A [completed checkpoint](../plugins.md#compaction-analytics) can leave the
next input larger. A high cache hit rate can hide a large repeated prompt.
Check how many sessions contributed before generalizing.
[API prices](../workflow-evidence.md#context-a-cache-hit-can-still-cost-more-than-a-shorter-prompt)
don't tell us how much subscription quota we used. Before claiming a gain,
compare quality, time, rework and resource use across similar tasks.
