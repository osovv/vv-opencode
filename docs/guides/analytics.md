# Learn from past sessions

| Ask your agent | Use |
|---|---|
| What did we finish and where did we stop? | `vvoc-project-session-history` |
| Where did this task get stuck, including work delegated to subagents? | `vv-reflector` |
| Which models cost the most? How did compaction affect cache hits? | `vvoc-usage-analytics` |

## Where did the agent need my input?

`vvoc analytics sessions` lists local activity. `vvoc analytics decisions`
uses a model to rank exchanges where the agent likely needed your answer.
It can [send excerpts to another provider and incur charges](../configuration.md#decision-reports).

Read the original exchange before changing your workflow. If you keep
repeating the same test command, document it. If the agent asks before
using a shared database, you may want it to keep asking.
