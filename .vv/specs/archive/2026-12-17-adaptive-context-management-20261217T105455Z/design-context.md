# Design context: Adaptive Context Management

[spec.md](spec.md) defines the requirements. These notes explain the choices
behind it. The research describes one historical sample, not defaults for a
particular model, account or installation.

## Decisions

### Keep project memory in the project

The owner's distinction is between a personal assistant that benefits from
durable knowledge across domains and a coding agent whose shared knowledge lives
with the code. Checking out an earlier revision should recover its code, tests,
instructions and reasoning about project decisions. An unrelated memory backend
could leak a later solution into an evaluation of an earlier task.

| Source | Question it answers |
|---|---|
| Repository, specs, tests and decisions | What should contributors know at this revision? |
| Native OpenCode history | What actually happened, as far as the records show? |
| Host summary and retained tail | What conversation will the next request continue? |
| Session `state.md` | What is true now, what is unresolved and what should I do next? |
| Other session files | Where is the detailed evidence worth keeping? |
| History Analytics | What patterns merit investigation across episodes? |

The workspace is not a second source of permissions, a personal knowledge base
or a substitute for the plan. Advice to maintain it should eliminate repeated
owner requests to clean it up, not create a mandatory filing ritual. The owner
chose self-directed reorganization, including existing logs, over leaving old
notes untouched or forcing a review after every compaction. A short current
snapshot can link to an experiment or an unresolved alternative rather than
repeat it. No routine archive is needed just to duplicate history.

### One specification, three independent responsibilities

The owner chose one delivery covering workspace guidance, adaptive checkpoint
guidance and retrospective analytics. Measurements make later evaluation possible
without making agent behavior depend on a collector. Either instruction still
works without the other. A report can analyze old sessions regardless of plugin
version. Separate specs would duplicate the efficacy questions.

The current `workspaceInstructionValue` leaves format entirely open.
`registerCheckpoint` adds advice **while summarizing**, too late to influence
whether to request that summary. The tool description is already visible at
decision time. Reusing these stable surfaces avoids new per-step messages or
edits to prior tool results. A change to static instructions can itself shift
the prompt prefix on rollout; stable delivery is not a promise of a cache hit.

### Teach a decision, not a price or step threshold

The owner chose guidance over richer live signals or an active advisor. The
question is whether upcoming work justifies discarding context that would
otherwise be carried forward. The agent has a plan and knows which evidence it
still needs. It need not forecast an exact number of model calls. The useful
distinction is between finishing, entering another substantial phase and being
in the middle of an unresolved dependency. When uncertain, defer the choice to
a better boundary while there is headroom. This is not permission to postpone
required verification or ignore a host limit.

Cache hit rate is an important proxy, not the objective. A 99% hit rate on a
large repeated prefix can still consume substantial resources. Conversely,
one cold re-read may dominate several warm steps. A subscription can show zero
USD while consuming quota, or show API-equivalent prices that the user never
pays. Ratios such as 10:1, 20:1 and 50:1 matter more than whether an agent
considers five dollars expensive. Even the ratio may vary by route. Replacing
USD with a single invented currency would retain the same hidden assumption.

The decision is about **future** work until an equivalent outcome. For analysis:

```
advantage = sum(resource use if continuing)
          - summary generation
          - incremental cache rebuild and recovery work
          - sum(resource use for remaining useful work after compaction)
```

Avoid charging the same re-read twice. Additional material restored into the
prefix can also incur cache reads on every subsequent call. The comparison
changes if quality, the next user request, batching or the number of repair
loops changes. No universal break-even follows from the equation.

### What the December study did and did not show

Local read-only investigation on two machines, through 2026-12-17 07:30 UTC.
The figures below are rounded or aggregated. Raw sessions, private notes, host
paths and unpublished writing are not part of the repository. The study used
OpenCode V2, excluding inherited pre-fork records. IDs may represent temporary
or test projects. Multiple checkpoints from one session are not independent.

| Observation | Machine A | Machine B |
|---|---:|---:|
| All assistant + compaction records | 119,395 | 188,549 |
| All compaction records / with full counters | 70 / 70 | 111 / 73 |
| Sessions / project IDs with events from Dec 12 | 1,033 / 188 | 523 / 5 |
| Astra 6.3 calls with complete usage | 14,565 | 13,824 |
| Astra 6.3 compactions | 47 | 54 |

December 12 was a calendar boundary, not proof that every session ran one
VVOC release. The 28,389 measured Astra calls matched OpenCode's reported USD
using fresh/cached/generated weights of 8/0.4/40 per million below about 272k
input tokens and 16/0.8/60 above. Adjacent observations were 271,993 and
272,005. Cache writes were zero. This explains the owner's earlier practice of
asking for a checkpoint near 250k. It establishes neither a subscription limit
nor a universal price boundary. In a long session, cached reads accounted for
about 75% of measured message cost despite a 99% hit rate. An early estimate
of about seven calls to recover checkpoint cost assumed a stable reduction,
warm reads and no extra work. It was not an observed payback time.

For 32 successful reductions starting at 190–272k on the same model (19 from
one session), median adjacent inputs were 226,418 and 40,780. Median fresh
input on return was 23,373. The illustrative budget used a $0.30 summary plus
23,500 tokens switched from cached to fresh at the lower rate, about $0.18
extra. Part of that input might have been needed anyway. With $0.20 and 10k
additional cached tokens for recovery, uniform growth from 250k to 280k and
400 generated tokens per call, the three-call example favored continuing
($0.80 vs $1.04), while twenty favored compacting ($3.45 vs $1.76).

For a separate replay, take the first crossing from below 250k into [250k,
265k) in an uninterrupted Astra segment ending at idle. Split at new user
input, model switch, compaction or unusable assistant. Of 41 segments, 39 had
future steps and sufficient cache for replacing the old prefix. Preserve fresh
input, output and subsequent growth; substitute 41k plus recovery material
for the starting prefix, charge the first rebuild and reprice each step.
These were counterfactuals, not two live runs of the same task.

| Future model calls | Segments | Compact cheaper: no extra work | +10k and $0.20 | +30k and $0.60 |
|---|---:|---:|---:|---:|
| 1–4 | 10 | 0 | 0 | 0 |
| 5–10 | 6 | 6 | 2 | 0 |
| 11–19 | 7 | 7 | 7 | 4 |
| 20+ | 16 | 16 | 16 | 16 |

The middle scenario favored compacting in 12/23 on A and 13/16 on B. All 16
on B came from one long session. In 36/39 the session resumed after idle.
Only seven segments met a separate, stricter last-answer proxy with a day of
inactivity and sufficient cache. Neither proxy proves task completion. No
short real example established that finishing at 280k in a couple of calls was
better. The model makes that possible; the sample does not estimate its odds.

To reproduce the 280k illustration for N calls, let `g = 30000 / N`.
At call `j` (starting at 1) use `g` fresh and `250000 + (j-1)g` cached.
After compaction use the same growth with `41000 + 10000` instead of 250000;
on the first call move 23500 from cached to fresh. Add $0.30 and $0.20 once,
not another $0.18. Select the higher weights for the entire call when fresh
plus cached exceeds 272000. The assumed rule at equality is not measured.

### Recovery and working notes

Across 69 cycles with immediate reduction and 30 subsequent usable Astra calls
in 11 sessions, 45 cycles came from one session. Compare calls 1–5 with 21–25.
Successful file reads and shell commands with read-like syntax mentioned
`state.md` in 58 vs 7 windows. Previously seen paths occurred in 68 vs 68.
Median result size for commands matching such paths was about 37k vs 15k
characters. Median fresh input excluding each window's first step was 9,734 vs
5,116; median paired difference +4,748. A path match is not proof of reading
an entire file, wasted effort or causation. These observations motivate better
notes, not parsing arbitrary shell commands in the report.

Only 15 notes survived in 875 workspace directories. Median size 11,074 bytes,
maximum 44,164. The long session showed at least 30 apparent append commands
as well as rewrites and edits. A current file is not a historical snapshot.
This supports the owner's repeated experience with logs without establishing
that most agents keep them.

### Why a successful checkpoint still needs a measured follow-up

Of 101 Astra compactions, ten had no subsequent assistant in the observation
period and one switched model. Of 90 comparable pairs, 78 shrank and 12 grew.
In those 12 the next cached input was within 923 tokens of the **whole** prior
input. Nine occurred on A, three on B; 12/40 on Dec 12–13 and 0/50 afterward.
The absence of later examples does not identify a fix.

| Consecutive attempts | Before | Next cached | Next fresh | After |
|---|---:|---:|---:|---:|
| 2 | 309,633 | 309,632 | 37,169 | 346,801 |
| 3 | 451,301 | 452,224 | 37,639 | 489,863 |
| 4 | 586,482 | 587,008 | 40,022 | 627,030 |

The summaries existed and each retained-tail boundary advanced. The first
post-checkpoint requests already had the large counters before their note-read
results could return. After six assistant calls following #4, input fell from
631,534 to 47,820 without another compaction or user message. Only 24 ms
separated completion of the previous call and creation of the next one.
This contradicts the note-size explanation for the initial jump. It does not
establish which bytes the model saw. See the host's [checkpoint replay](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/session/compaction.ts#L748-L779)
and [continuation checks](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/ai/src/protocols/open-responses-continuation.ts#L115-L168).
Cache accounting, prompt assembly and continuation state cannot be distinguished
from these counters alone. Hence the descriptive comparison, not a fault alarm.

### Why a local report instead of monitoring

The owner wants to investigate when interested, including a weekly review,
without provisioning a metrics server. A versioned JSON report retains anchors
for follow-up SQL or later visualization. Checkout scope mirrors History Analytics;
explicit local-wide and exact-session views handle multiple projects and moved
sessions. A full trace, heuristic file attribution and a dashboard would add
cost and privacy surface without being necessary for first-pass triage. The
first three calls show immediate and early behavior, not the whole recovery.
An investigator can follow anchors beyond them. Keep incomplete attempts:
the ordinary usage reader intentionally skips malformed or missing counters
and cannot alone supply the denominator.

The episode reader also omits tool-only replies and hides some synthetic
exchanges. Reusing it would measure conversation text rather than consecutive
recorded model inputs. Counting all stored assistant rows avoids guessing which
calls were interactive. Missing usage is a separate coverage signal because
otherwise ordinary unmetered history could obscure malformed rows. Conversely,
an observed but unmetered first reply cannot be replaced by a later good one.
An inherited fork baseline is marked, not charged or treated as the fork's own
prior request. These choices trade a smaller matched cohort for explicit limits.

## Assumptions

- A short cue at the point of action may improve judgment. The evidence supports
  trying it, not promising a gain on the installed models.
- Native message sequence describes stored order. Counters are provider reports,
  not a reconstruction of the prompt, a bill or a time-travel snapshot.
- The same recorded route is a practical comparison filter, not proof of equal
  provider behavior, quota rules or task phase.
- Existing summary and workspace boundaries suffice. Reconsider if instructions
  are not delivered on resume or if controlled trials show loss of decisions.

## Deferred decisions

- Revisit richer signals or a learned predictor only if the simple guidance
  repeatedly fails in held-out tasks. Compare against a no-prediction baseline.
- Revisit quota modeling only with reliable route-specific evidence; assess
  sensitivity to different fresh/cache ratios before promoting any heuristic.
- Investigate repeated anomalies with separately authorized, content-free
  request-size and full-vs-incremental transport evidence. Do not infer a
  provider bug or force another checkpoint from a usage delta.
- Consider a local dashboard, later-step recovery curves, file-level study or
  semantic review if repeated manual analysis identifies a specific missing
  decision. None needs an always-on telemetry service today.
- For a future funded trial, compare continuation from the same repository and
  session prefix, with no future notes or solutions available. Score correctness,
  preserved constraints, unnecessary rework, verification and token use. Separate
  terminal tasks from pauses; hold out sessions rather than individual steps.

## Scenarios

- **Batch:** 80 of 100 edits remain but one script and one check may finish them.
  A checklist is not a model-call forecast.
- **Debugging:** two contradictory traces still matter. A forced summary can
  discard the difference and trigger expensive re-investigation.
- **Phase change:** a long search resolved the design. Keep decisions, risks
  and evidence links; consider a checkpoint before substantial implementation.
- **Resume:** a long dated log buries a correction. Rewrite the current snapshot,
  retaining useful details separately; verify claims against the current checkout.
- **Review:** a completed checkpoint has no next request or a larger one.
  Inspect coverage and anchors before concluding anything about savings.

## External constraints

The following are evidence and analogies, not requirements or direct evaluations
of VVOC. Reported study results were not independently reproduced.

- [BAGEN](https://arxiv.org/abs/2606.00198) separated task success from remaining
  budget interval calibration. SWE-bench interval hits ranged from 6.5% to
  44.3% across five models, not a measurement of remaining calls on Astra 6.3.
  [Cost prediction](https://arxiv.org/abs/2604.22750) found large run-to-run
  variance; [AgentTime](https://arxiv.org/abs/2610.09944) studies time, not tokens.
  [Termination Lag](https://arxiv.org/abs/2611.14960) distinguishes first correct
  patch from stopping; verification after a patch is not necessarily waste.
- [SelfCompact](https://arxiv.org/abs/2606.23525) paired a tool with a short
  timing rubric in math and search. [AutoCompact](https://arxiv.org/abs/2610.02163)
  trained coding agents on timing, preserved state and continuation. Training
  results do not transfer automatically to prompt edits.
- [FreeHand](https://arxiv.org/abs/2612.02442) exposes a meter and an
  [editable transcript](https://github.com/microsoft/FreeHand/blob/main/src/freehand/prompt.md).
  Removing self-management increased cumulative input on two benchmarks, but
  also changed the prompt and meter. Adopt discretion, not mutable source history.
- [TokenCast](https://arxiv.org/abs/2609.35760) models repeated prefix cost
  with learned forecasts. [Compact-Bench](https://arxiv.org/abs/2610.31710)
  compares paired continuations; preserving details is not the same as finishing
  successfully. Neither supports optimizing token use alone.
- [Anthropic's memory study](https://www.anthropic.com/research/components-of-agent-memory)
  describes rewriting goal-oriented notes. [Copilot CLI](https://docs.github.com/en/copilot/how-tos/copilot-cli/cli-best-practices)
  separates plans, checkpoints and files. [Codex ExecPlans](https://developers.openai.com/cookbook/articles/codex_exec_plans)
  are living project plans, not templates for transient session notes.
- [OpenAI Enterprise](https://help.openai.com/en/articles/20001415) and
  [Z.AI Coding Plan](https://docs.z.ai/devpack/overview) illustrate route-specific
  rules. Neither establishes how the owner's subscription is metered.
