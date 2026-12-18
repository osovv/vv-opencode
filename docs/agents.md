# Working with agents

Discuss the design with `vv-controller`. It usually does the work itself. When it delegates, decisions about scope, behavior and acceptance stay in the main conversation.

## Managed agents

| Agent | Responsibility |
|---|---|
| `vv-controller` | Coordinate the work and check the result against your request. |
| `vv-implementer` | Implement and verify an agreed change. |
| `vv-reviewer` | Independently check the change or confirm a fix. |
| `vv-reflector` | Investigate where a task got stuck and suggest improvements. |
| `guardian` | Review [permission requests](plugins.md#guardian). |

Asking for a review doesn't authorize edits. To recheck a fix, give the reviewer the earlier findings and the revision it reviewed. A clean review doesn't replace running the checks that demonstrate the change works.

## Customize the team

Use [roles](model-roles.md) to change models without editing prompts. If you supply your own controller prompt, it replaces the bundled instructions. `vvoc sync` skips unrecognized edits. Agent instructions aren't a filesystem sandbox; use OpenCode permissions to restrict access.

VVOC includes two [analytics skills](guides/analytics.md). You can use the agents without installing any other skills.
