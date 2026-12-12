# Agents and native skills

## Managed agents

All prompt files are scaffolded by `vvoc install` / `vvoc sync`:

| Agent | When it helps |
|---|---|
| `vv-controller` | Primary agent that applies the stable controller default, or the legacy recorded policy for a family that kept one |
| `vv-implementer` | Implements and verifies a bounded task within the agreed design |
| `vv-reviewer` | Independently checks code, requirements or a correction against the assigned scope |
| `vv-reflector` | Reflects on a session and its subagent tree to propose environment improvements, lessons, and runbooks; read-only, and runs the bundled `session-graph` extractor |
| `guardian` | Supports GuardianPlugin by reviewing permission requests and auto-approving only routine low-risk ones |

The controller keeps design and acceptance in the main conversation. The worker chooses
local implementation details, checks affected consumers and returns decisions about a change
of scope, behavior or design. Both working profiles deny nested subagent calls by default.
The reviewer also denies `edit` and is instructed not to run mutating commands. This is
not a filesystem sandbox. [Model roles](model-roles.md) can select a different model for
each job.

The controller template is `templates/agents/vv-controller.md`. The plugin reads it at startup and adds only sections missing from the host-supplied `vv-controller` prompt. For a session family without a recorded profile it includes `work_policy_default` in the system prompt; for a family with a legacy profile it appends the recorded policy to the last user message instead. `build`, `explore` and custom agents keep their own instructions.

## Managed skills

OpenCode discovers the two bundled skills by description or explicit invocation. Neither is required to implement or review a change.

| Skill | When to use it | What it gives you |
|---|---|---|
| `vvoc-usage-analytics` | You ask about token usage, cache hit rate, costs, or caching regressions | Read-only analysis across `vvoc analytics`, the analytics JSONL, and historical `opencode.db` data |
| `vvoc-project-session-history` | You ask what was recently done in this project, where the work stopped, or want a recap before continuing | A read-only Python extractor over `opencode.db` (V2 `session_v2`/`session_message`/`session_part` with a legacy V1 fallback) listing recent sessions with deduplicated text messages — reasoning and tool transcripts excluded by design — plus a synthesis contract that reconciles them against fresh Git state |

Setup adds the managed path to OpenCode's `skills` array and, for global installs, creates the native discovery symlink if absent. Existing external registrations and foreign links are preserved.

`vvoc sync` installs missing native assets and can refresh a recognized, unmodified copy. It skips edited or unrecognized skill files, scripts and references even with `--force`. Inspect skipped files and move any custom copies you want to keep outside the managed directory before syncing again. A linked VVOC or OpenCode setup root stops setup before writes; use a real directory at that path.

Setup does not require Python. For a recap, `vvoc-project-session-history` uses `scripts/project_history.py`. For separate requests, `vv-reflector` uses `scripts/session-graph.py` to analyze a session tree, and `scripts/context_history.py` lists project episodes for context review. All three are read-only Python 3 readers under the installed history skill. If the reader or database is unavailable, the reflector reports that limitation rather than guessing.

## Controller execution default

The controller prompt carries one short stable default: repository exploration, investigation, planning, implementation, and verification happen in the current session unless you explicitly request delegation or a selected plan calls for it. Bounded search assistance does not select an execution mode. An independent reviewer is used when you explicitly request review or when a materially risky completed change benefits from it — one review round by default, findings validated personally, confirmed fixes applied by the controller, and fresh verification. Review-only requests report findings and stop before fixes unless you confirm them.

The default stays in the cached system prefix. New families receive no session-wide profile policy at the request tail. Optional repository lessons and runbooks are advisory, not a workflow trigger.

## Independent review without a tracker

The controller gives `vv-reviewer` the revision, scope, requirements and desired report
format. One reviewer can cover both code and requirements. For corrections, supply the
previous findings and revision. The reviewer follows the assigned method; `vv-review`
is optional. It distinguishes confirmed defects from missing evidence. A review-only
request ends with the findings. Missing, cancelled or incomplete reviews never count as passes.

The worker receives the contract, acceptance criteria, checks, dependencies and write
scope. `DONE` and `DONE_WITH_CONCERNS` report an attempt, not acceptance. The controller
checks the actual change and evidence. `NEEDS_CONTEXT` and `BLOCKED` return the decision
to the controller, which respects any stops required by the chosen workflow.

### Public tool contracts and strict input

The four vvoc-owned tools are `hashline_edit`, `str_replace_editor`, `web_search`, and `web_fetch`. Every one publishes a closed public input contract and rejects invalid or contradictory calls before it edits a file or dispatches a provider request. Unknown keys in a vvoc-controlled request object are rejected instead of being stripped, and a supplied value that conflicts with the selected operation is diagnosed instead of being silently ignored. Missing optional fields keep their documented defaults; only *invalid supplied* fields are refused.

The edit tools keep their existing human-readable `text`/`Error` result surface plus apply warnings rather than a JSON envelope, and the web tools keep their `ToolResult` text/metadata/attachment delivery. Web structural validation throws the bounded `ContractInputError`; provider failures keep the existing `WebProviderError` behavior (a provider-named code and message with no universal bounded-payload or JSON-shape promise). The host is not promised to expose an output schema for any tool and edit/web output is not forced into JSON. Owned structural diagnostics never echo a full payload and never parse free-form message prose to recover a lost field path; edit text and web document or binary content stay opaque.

The [tool catalog](https://github.com/osovv/vv-opencode/blob/main/src/lib/agent-tool-catalog.ts) checks examples against the actual validators. Passing input validation does not grant permission to execute a tool. A declared write scope in a delegated task is an edit boundary, not a filesystem sandbox.
