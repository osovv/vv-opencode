# Product principles

These are preferences for designing [VVOC](positioning.md). Revise them as
we learn from actual use. For current behavior and settings, see the
[plugin guide](../plugins.md) and [configuration reference](../configuration.md).

## Start with the work, not a new feature

What will the developer or agent no longer have to do? Before adding a plugin,
command or data store, try the host's existing capabilities. If OpenCode
already records the evidence, a useful report may be all that's missing.
If two plugins now solve the same problem, consider retiring one.

Reuse of the host need not mean accepting its defaults. Changing a prompt,
tool interface or provider choice can be the whole point of a feature.

## Give the model the right interface

Use guidance short enough to keep the task visible and specific enough for
the models we support. A smaller model may need an example that a stronger
one can infer. Put advice where the agent makes the decision, rather than
repeating it throughout the conversation.

Preserve access to the evidence. An agent looking up one number in a long
PDF can search extracted text. An agent checking a diagram may need the
original page. Silently substituting a summary or forcing an extra round trip
for every read can make the task harder even if one response gets shorter.

## Keep consequential choices in the conversation

The developer should be able to question a design before a worker implements
it. Keep changes of scope and acceptance with the controller. Let a worker
choose local details within an agreed task. Independent review helps when
a missed defect matters; a separate agent for every step adds coordination
even when the work cannot usefully be split.

Likewise, an active agent can judge whether it still needs two conflicting
debug traces. Give it context pressure and a way to request a checkpoint.
Keep permissions and hard limits enforceable regardless of its judgment.
[Idle decisions](../plugins.md#idle-decisions) need a different policy because
there is no active agent to ask.

## Make useful defaults easy to live with

Aim for a useful installation without a new setup ritual for each release.
Make recurring work quiet, show how to inspect or disable it, and explain
background costs and data sent to providers before users are surprised.
Preserve explicit choices on upgrade.

Test the ordinary case as carefully as the exceptional one. A credential
filter that routinely hides filenames or checksums makes both the developer
and the model work around it. [Redaction](../plugins.md#secrets-redaction)
needs examples of what must remain readable as well as what must be hidden.

## Keep project knowledge with the code

A clean checkout should explain the project at that revision. Put shared
constraints in tests and documentation, and record consequential architectural
trade-offs in decision records. Keep private experiments out of Git.

Use [session notes](../plugins.md#context-management) for what is true now
and what to do next. Replace stale entries and link to supporting evidence.
OpenCode history records what happened; neither history nor notes grant
approval. When evaluating an older revision, exclude later notes and solutions
unless they are explicit inputs to the experiment.

## Measure the outcome that matters

Name the decision a measurement would change. Give agents ready-made reports
for recurring questions, stable source IDs to investigate surprising results
and room to query the underlying records read-only. Prefer analysis on demand
to another background collector.

For [compaction](../plugins.md#compaction-analytics), distinguish completion,
input reduction and cache recovery. Check how many sessions contributed.
Cache hit rate matters when fresh input is expensive, but a high percentage
can hide a large repeated prefix. [Reported API prices](../workflow-evidence.md#context-a-cache-hit-can-still-cost-more-than-a-shorter-prompt)
don't establish subscription usage. To claim an improvement, compare the
quality of the finished work, time, rework and resource use on comparable tasks.
