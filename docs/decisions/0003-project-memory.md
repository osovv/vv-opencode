# 0003. Version durable project knowledge with the code

Status: proposed.

## Context

An agent evaluating an old revision should not silently receive the solution
from a later session. The same problem affects everyday collaboration: a
maintainer working from a clean checkout should be able to discover why a
constraint exists without access to another contributor's private notes.

## Decision

Keep knowledge that future contributors need in the repository, alongside
the revision it describes. Use a test for a behavior that must survive,
documentation for a public contract and a decision record for the reasoning
behind a trade-off.

Keep the other sources distinct:

| Question | Source |
| --- | --- |
| What happened during a session? | Recorded OpenCode history, where available |
| What is the agent working with now? | The active context, including any summary and retained messages |
| What needs attention on resume? | A current `state.md` in the [session workspace](../plugins.md#context-management) |
| Where are the supporting experiments? | Separate session files linked from the snapshot |

## Consequences

- Replace stale working notes rather than duplicating the session log. A note
  can point to evidence, but cannot grant permission or approve a change.
- When a discovery matters beyond the session, propose the smallest appropriate
  repository change for review. Keep private history and scratch data out of Git.
- For historical evaluations, pin the revision and control any additional
  inputs explicitly. A checkout alone cannot isolate a run that also reads
  later notes, current history or a shared memory service.
