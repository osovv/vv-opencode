# 0004. Measure outcomes before automating an optimization

Status: proposed.

## Context

A checkpoint can complete successfully and the next recorded model input
can still be larger. A high cache hit rate can also hide a large volume of
repeated input. Neither observation tells us whether the agent finished the
task correctly with fewer resources.

## Decision

Before introducing an optimization policy, name the outcome it should improve
and an observation that would contradict the claim. Start with existing
OpenCode records and on-demand analysis. Add collection only when a specific
question cannot be answered from those records and justifies the extra
data, cost and retention.

## Consequences

For example, separate these questions when evaluating a checkpoint:

| Question | Evidence | Limit |
| --- | --- | --- |
| Did it complete? | Recorded status | Admission alone is insufficient. |
| Did the input shrink? | Comparable inputs immediately before and after | A missing measurement is not zero. |
| Did the cache recover? | Fresh and cached volumes and hit rates across subsequent steps | A high ratio can coexist with a large input. |
| Did the policy help? | Comparable tasks with and without the policy, including quality, rework and resource use | A historical association cannot establish the alternative outcome. |

Use [compaction analytics](../plugins.md#compaction-analytics) to find cases
worth investigating. Check how many distinct sessions contributed before
generalizing. Reported API prices do not establish subscription usage, and
[one model's price boundary](../workflow-evidence.md#context-a-cache-hit-can-still-cost-more-than-a-shorter-prompt)
does not justify a universal trigger.
