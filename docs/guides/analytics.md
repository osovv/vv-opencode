# Analytics

Use `vvoc-project-session-history` to reconstruct a task and `vvoc-usage-analytics` to measure it. For example, after changing your controller instructions, check whether agents asked fewer unnecessary questions and how much comparable tasks cost.

## Reconstruct a task

Ask “Where did we leave off?” or “Why did we choose this approach?” For a local timeline, run `vvoc analytics sessions`. Follow the parent session and its subagents, then compare their reports with the commits and the current checkout. The command makes no model calls.

## Find requests for your input

`vvoc analytics decisions` asks a decision model to rank exchanges where an agent may have needed your answer. It can send excerpts from past sessions **without secret filtering** to [another provider](../plugins.md#provider-trust) and incur charges. Set `decisionAnalytics` to `false` in `vvoc.json` to disable this analysis without disabling local reports.

Read the surrounding messages before drawing conclusions. Did the agent need a product decision, or was the answer already in the repository? A high score suggests the agent needed an answer, not that asking was a mistake.

## Measure a change

Ask “How much did this task cost, including subagents?” or “Did cache reuse improve after the upgrade?” Compare similar tasks over equal time windows. Missing cost data does not mean a request was free.

```sh
vvoc analytics cache-hit-rate --since 14d --group-by day
vvoc analytics compactions
```

If cache reuse dropped, check when compactions happened and how much input the next few turns used. A change in model or workload can also explain the difference.
