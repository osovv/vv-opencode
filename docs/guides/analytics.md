# Learn from past sessions

Suppose your agent keeps asking how to run the tests. Did it miss a command
that was already in the repository, or did it need you to choose a test
environment? The same question can point to two different fixes.

## Pick up where you left off

Ask your agent: *What did we finish last time, what did we leave open, and
what has changed since then?*

The `vvoc-project-session-history` skill reads recent OpenCode sessions
with Python 3 and checks the answer against Git. A session can tell you
why someone proposed a change. The current checkout tells you whether
the change is still there. A recap doesn't run the decision classifier.

For a closer look at one task, ask `vv-reflector` to review the session
and its subagents. It suggests changes to your working environment without
applying them.

## Find where the agent needed you

Check `vvoc analytics --help` first. The `sessions`, `decisions` and
`compactions` reports were added after 3.0.0-rc.8. If your CLI lists only
`cache-hit-rate`, you can still [compare usage](#compare-usage).

From the project checkout, start with a local report:

```sh
vvoc analytics sessions --json
```

It lists sessions and events for the last seven UTC dates, including today.
`coverage.candidates` counts exchanges available for analysis, **not** the
number of times the agent asked for help. This command makes no model calls.

> **Before requesting a ranking:** VVOC can send a masked excerpt of each
> eligible exchange to a decision model, possibly at another provider.
> Masking can miss sensitive text. Each request may cost money. Check the
> candidate count, narrow the period with `--since YYYY-MM-DD` and review
> [provider selection and opt-outs](../cli.md#usage-reports) first.

To rank exchanges, pass the local report's `since` and `beforeMs` values
to `vvoc analytics decisions --json` as `--since` and `--before-ms`.
This keeps the [time window](../cli.md#usage-reports) the same.

The model estimates whether the agent needed a decision or clarification to proceed.
Check `coverage` for exchanges it didn't score.

Use `sessionID` and `messageID` to find a high-scoring exchange in the
original conversation. Read the instructions before it and your reply
after it. If you repeatedly supplied the same test command, document it
where the agent starts looking. If the choice depended on whether it was
safe to use a shared environment, you may want the agent to keep asking.

## Compare usage

| Question | Where to look |
|---|---|
| Which agent accounted for most of a task's reported cost? | Run [`vvoc inspect --tree --group-by agent`](../plugins.md#inspect-the-session-tree) from the session. Use `model` or `provider` for a different breakdown. |
| How much input came from cache? | `vvoc analytics cache-hit-rate --group-by model` covers local projects. Check [coverage](../plugins.md#cache-hit-rate-analytics) before comparing models. |
| Did compaction help? | `vvoc analytics compactions --json` shows [input sizes and subsequent cache use](../plugins.md#compaction-analytics). Compare steps on the same model and provider. |

The `vvoc-usage-analytics` skill can help interpret these numbers. A higher
cache hit rate can still mean more fresh input if the prompt grew. Compare
fresh tokens and reported cost for similar tasks before changing your setup.
