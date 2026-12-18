# A cache hit still has a price

One long task on OpenCode 2.5.1, 12–13 December 2026. [Full study and reproduction steps](https://github.com/osovv/vv-opencode/blob/c05d22e/docs/workflow-evidence.md). These are reported costs, not an invoice or a forecast for other models.

## Check the next prompt

Of 1,309 priced assistant steps in the root, 246 above 272,000 prompt tokens accounted for $82.18 of $171.94. Both input length and the model's price tier changed. Cache reads alone accounted for $130.40 including summaries.

After six compactions, the next reported prompt shrank three times and grew three times. Compare input size, cache use and subsequent work on the same model. Don't infer savings from a completed summary.

## Request narrower evidence

Shell output made up 94% of stored tool text. Exact duplicate shell results accounted for only 0.047% of shell text. Three of four repeated inputs produced different results. Reusing previous output could hide fresh evidence.

For a file inventory, `git diff --name-only 667e034^1 667e034` gave the same 12 paths as the full diff. Read the actual changes for a review. Stored character counts don't measure transmitted tokens.

## Keep totals separate

The root and 66 descendants had 2,107 priced observations worth $204.62. One session reported cumulative cost without a corresponding priced message. Check coverage and compare session totals with message counters; don't add the two or assign an unexplained difference to an agent.
