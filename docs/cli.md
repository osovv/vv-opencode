# VVOC CLI reference

## CLI at a glance

| Command | Purpose |
|---|---|
| `vvoc init` | Guided setup; pass `--non-interactive` to skip prompts |
| `vvoc inspect [sessionID]` | Read context evidence with `--json` or `--section context\|system\|tools\|cache\|changes`. Use `--section history [--top 10]` for active tool estimates or `--tree` for native subtree usage. Add [`--group-by agent\|model\|provider`](plugins.md#inspect-the-session-tree) to compare recorded steps with tree totals. |
| `vvoc inspect diff [sessionID]` | Compare the last two reported prompts and cache counts. Show [intervening history estimates](plugins.md#compare-recent-prompts) and independent hook changes. Accepts `--json`. |
| `vvoc explain [topic]` | Compare selected, recorded and observed session settings. Topics: `model`, `agent`, `config`, `tools`, `permissions`. Accepts `--session <id>` and `--json`. |
| `vvoc install` | Non-interactive setup and scaffolding |
| `vvoc sync` | Refresh native plugins/agents/skills registrations, prompts, skills, config |
| `vvoc launch` | Launch OpenCode with deterministic runtime and vvoc config sources after a host-window preflight |
| `vvoc status` | Show current installation state, including the installed OpenCode version against the supported window and combined-package registration |
| `vvoc doctor` | Diagnose OpenCode version/window/runtime/vvoc setup problems and warn about stale managed prompts/skills, duplicate skills roots, and deprecated permission actions (exits non-zero on problems) |
| `vvoc config validate` | Validate canonical `vvoc.json` |
| `vvoc role list\|set\|unset` | Manage model role assignments |
| `vvoc preset list\|show\|<name>` | Inspect or apply named presets |
| `vvoc session set` | Change a family’s preset, role or plugin toggle, or pull defaults. Local writers coordinate through the [shared data home](configuration.md#session-families). |
| `vvoc guardian config` | Print or write the guardian section |
| `vvoc plugin list` | List configured OpenCode package entries, removal selectors and VVOC toggles |
| `vvoc plugin enable\|disable` | Toggle a vvoc-managed plugin on or off |
| `vvoc patch-provider stepfun-ai\|codex\|deepseek\|alibaba\|zai\|xiaomi\|all` | Patch OpenCode providers; `codex` adds real gpt-5.5/5.6/6 models with effort variants (also accepts `openai`), `deepseek`/`alibaba`/`zai`/`xiaomi` add `#variant` suffixes on real models, `stepfun-ai` sets the StepFun `.ai` baseURL, `all` patches every provider at once |
| `vvoc completion` | Install Bash, Zsh or Fish completions. Bash and Fish respect `XDG_CONFIG_HOME`. |
| `vvoc telegram status\|log` | Diagnose the Telegram bridge (config, token, topics) and print the tail of its plugin log |
| `vvoc upgrade` | Upgrade the global package and run follow-up sync; sync failure or an out-of-window host exits non-zero with best-effort method-aware host guidance |
| `vvoc analytics cache-hit-rate` | Read the cached share of local OpenCode message input, with separate step coverage. [Definition and sources](plugins.md#cache-hit-rate-analytics). |
| `vvoc analytics sessions --json` | Local checkout tree, chronological episodes and candidate count. Page with `--offset N --page-size N` (1–500). |
| `vvoc analytics compactions --json` | Compare input before and after checkpoints and cache use in the next three recorded steps. [Scope and limitations](plugins.md#compaction-analytics). |
| `vvoc analytics path` | Print the project research directory without creating it. Worktrees can share artifacts, not report scope. |
| `vvoc analytics decisions --json` | Rank possible requests for a user decision, not findings or approvals. One potentially billable request per eligible exchange. |
| `vvoc version` | Print installed version |

## Inspect a session

Run `vvoc inspect <sessionID>` or open `/context` and press **4** to [inspect context](plugins.md#inspect-context). Inside an OpenCode shell tool, `vvoc inspect --json` uses `OPENCODE_SESSION_ID`. Compare recent prompt and cache counts, see estimated instruction sources, and check which tools VVOC observed for the last model.

## Usage reports

For a walkthrough, see [Learn from past sessions](guides/analytics.md).

Usage reports now read OpenCode directly. `vvoc analytics cache-hit-rate` and
`vvoc inspect --tree --group-by model` use local OpenCode 2.x SQLite data, not a
separate VVOC log. Old JSONL files are neither read nor removed. The optional
`analytics` toggle controls the live cache indicator and a `vvocVersion` label
on new user prompts, not access to existing history. See [coverage and version limits](plugins.md#cache-hit-rate-analytics).

History defaults to seven UTC dates through report start. Pass `--since YYYY-MM-DD`
and `--before-ms MS` (exclusive review start), reusing both with `nextOffset`
until null. Restart after backdated imports or edits; the cutoff is not a snapshot.
Without a review boundary the invoking session's candidates are uncertain.

Compaction reports use the same seven UTC dates and pagination. JSON is the
default. They read local OpenCode history without making model calls.

```sh
vvoc analytics compactions --json                     # current checkout
vvoc analytics compactions --session "$session_id"     # one local session
vvoc analytics compactions --all-projects              # all local projects
```

**Retrospective inference is enabled by default, only on a decisions report request.**
Masked excerpts may go to another provider and incur charges. Auto prefers the caller's
provider, then the first enabled decision model. Pin `decisionModel` for an exclusive
route. Set `decisionAnalytics` to `false` in `vvoc.json` to disable retrospective
inference only, or `decisionModel` to `false` for all native decisions.
One report can send many exchanges. Estimate with `sessions` and narrow the
interval as needed. Check coverage, `knownCost` and `unknownCharges`; missing
charges are not zero. Scores rank within reported model groups. A null identity
means the provider did not supply a recognized model identifier.

## Guardian timeouts

Guardian duration overrides use positive whole milliseconds. Both `--timeout-ms` and `--review-toast-duration-ms` reject zero, negative, fractional, missing, or malformed values:

```bash
vvoc guardian config --print --timeout-ms 30000 --review-toast-duration-ms 5000
```
