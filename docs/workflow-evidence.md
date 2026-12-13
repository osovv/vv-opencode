# What would improve the next long coding session?

**Start with narrower reads. Don't rewrite tool output, infer that a repeated read is redundant, or schedule a checkpoint just because a counter crossed a threshold.** This is one long engineering task on OpenCode 2.5.1, not a population study. No model trials were run.

## What can the host answer?

| Question | Start here | Limit |
| --- | --- | --- |
| Which models or tools did a project use? | `opencode stats --project . --full` | Project and time range, not a selected delegation tree. |
| How much did this task report? | `vvoc inspect --tree` | Native cumulative counters; a session's current selection is not its history. |
| Which agents or models contributed? | `vvoc inspect --tree --group-by agent` or `--group-by model` | Reuses existing local observations; compare with native totals before drawing conclusions. |
| What got large recently? | `vvoc inspect diff` and `vvoc inspect --section history --top 5` | Active window only. Leading shell labels don't identify which command in a pipeline produced the bytes. |

No separate collector is needed for project totals or context size. There is a narrower reason to keep the existing Analytics data for now: it gives per-step attribution and version comparisons without pulling conversation bodies through a diagnostic command. The reader scans the monthly files, so use grouping on demand, not on every turn. If native metadata can answer the same questions without retrieving message bodies, revisit this dependency. No new store, background task or output filter is proposed here.

## Delegation: compare sources before optimizing roles

The fixed sample spans 2026-12-12 17:07 UTC to 2026-12-13 10:00 UTC (exclusive), root and 66 descendants. The host's assistant and compaction messages with token and cost data yielded 2,107 observations worth $204.62 at reported prices. Root assistant steps accounted for $171.94 (84%); six root summaries added $1.80. This says where work accumulated, not whether different delegation would have produced a better result.

For comparison, local JSONL began on 2026-10-08, and the first root observation was on 2026-12-12 at 17:07 UTC. We allowed six seconds after the cutoff for the last in-flight step to finish; the next root step started after that allowance. The local sample had 2,109 observations and $204.85. All 2,101 assistant rows matched local observations by session and message ID, attribution, counters and cost. Six compactions had matching amounts and counters but different IDs: the native projector can keep the starting ID while Analytics derives an ID from the terminal event. Two local records had no matching native message. We did not add the two data sources together or assume why those records differed.

The comparison took 222 paged reads of native messages, including empty pages. The API returns content even when only counters are wanted. One session had nonzero native cumulative cost but no priced assistant or compaction row. **Neither message history nor local events are interchangeable with native session totals.** The CLI therefore compares local observations with the native tree, not a second transcript scan. No session in the fixed sample switched models; the switching case is tested with a fixture.

## Context: a cache hit can still cost more than a shorter prompt

Root only. The table uses 1,309 assistant steps with counters and cost, excluding six summaries and three assistant rows without both fields. Cache tokens were reported on 1,304 steps.

| Host prompt tokens | Steps | Reported USD | Mean USD per step |
| --- | ---: | ---: | ---: |
| Below 100,000 | 288 | 14.92 | 0.052 |
| 100,000–199,999 | 491 | 40.41 | 0.082 |
| 200,000–272,000 | 284 | 34.42 | 0.121 |
| Above 272,000 | 246 | 82.18 | 0.334 |

Including summaries, $173.74 splits into $23.39 fresh input, $130.40 cache reads, $0 cache writes and $19.95 generated output including reasoning. The summaries' $1.80 is **already included**. This is catalog-equivalent USD, not an invoice. Applying the serving model's observed rates to each row reproduced its recorded amount within $0.0000001. Per million tokens, fresh/read/write/output were 8/0.4/10/40, rising to 16/0.8/20/60 above 272,000 prompt tokens. Don't assume these prices or this threshold for another model.

The upper band contained 19% of assistant steps but 48% of their reported cost. Both longer inputs and the price change matter. This is not a measured benefit from compaction. As a sensitivity check, removing 30,000 cached tokens for one subsequent step at the lower rate would avoid $0.012, **if** everything else stayed equal. A $0.30 summary alone would take 25 such steps to offset, before rebuilding cache or recovering lost context. Crossing a price tier changes that calculation.

In the six observed cases, the first subsequent reported prompt shrank three times and grew three times. A separate local fixture with a scripted summary reduced serialized message length from about 142,000 to 8,700 characters for both ordinary and synthetic continuation. This tests history construction, not the live provider's accounting. **Check the next reported window before assuming a reset worked.** No threshold change follows from these data.

## Tools: request the right evidence the first time

The root had 1,261 tool calls. Of 1,254 completed calls with nonempty text, 831 were shell calls. Shell accounted for 3,765,647 of 4,011,938 UTF-16 code units (94%). These are stored results, not tokens transmitted on each subsequent request.

| Observation | Result | Implication |
| --- | ---: | --- |
| Successful shell results at least 10,000 characters long | 103 calls, 1,546,503 characters (41% of shell text); one marked truncated | The host's large-output cap alone doesn't address broad reads. |
| Exact repeated shell results after the first occurrence | 2 calls, 1,773 characters (0.047%) | Whole-result deduplication has little opportunity here. Partial overlaps were not measured. |
| Exact repeated shell inputs | 4 calls, 3 different results | Reusing an earlier answer could hide changed state. |
| Direct `read` requests for a previously seen path and range | 1 of 7, with changed output | Too few to generalize; a range is not a file version. |
| Repeated identical skill results | 11 of 21; none within the same checkpoint interval | Reloading guidance after a reset can be appropriate. |
| Successful shell commands containing a recognizable Bun check | 119 calls, 273,688 characters; 2 large results | Only a heuristic for compound commands, not a reason to suppress successful logs. |

**A small experiment with an explicit success criterion.** To identify the changed files in PR #106, both commands below gave the same 12 paths on this checkout. We compared the full diff's file headers to the name list in order. Raw stdout was 73,702 bytes versus 341. The name list cannot replace reading the patch for review.

```sh
git diff 667e034^1 667e034
git diff --name-only 667e034^1 667e034
```

For a file inventory, ask for names. For a specific implementation question, locate the symbol and read the relevant range. For a correctness review, read the full relevant change. For checks, preserve exit status and diagnostic output; use an existing log rather than rerunning a check just to see a different excerpt. These are choices made **before** the call, not hidden transformations of its result.

## How to repeat the investigation

1. Select one authorized root, fix an end time and enumerate its tree including archived children but not fork links. Record whether traversal completed. Compare the live native and grouped reports close together; they are not atomic snapshots.
2. Only for an authorized study, page the native client's `message.list` separately for `assistant` and `compaction` (64 per page, ascending). Repeat the type filter on each cursor request, omit order after the first page, and reject duplicate IDs. Filter by creation time. Never publish transcripts, paths, IDs, commands, raw tool labels or fingerprints. This step is **not** part of the CLI.
3. Compare local usage after project/session filtering and last-record deduplication by `partID`. Account for the difference between message creation and event delivery times. For pricing, sum input plus cache reads and writes to choose the tier; charge output plus reasoning at the generation rate. Check against each observed cost before using a split.
4. For text-only completed tool calls, compare serialized input and result arrays separately, keyed by tool name, using ephemeral keyed digests in memory. Count repeats after the first; also reset the comparison at completed checkpoints. Count successful shell calls by `exit === 0`, and identify candidate checks by `bun [run]` followed by `test`, `check`, `typecheck`, `lint`, `e2e:v2` or `pack:check`. Do not infer sameness from length or repeat count alone.

Stop when a workflow decision is possible. This sample supports narrower retrieval, not a new diagnostics command or a blanket policy for other projects.
