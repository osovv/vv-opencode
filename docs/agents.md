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

OpenCode loads `vv-controller` from its native agent definition. `vvoc sync` refreshes
the managed body from `templates/agents/vv-controller.md`. An explicit system prompt
is authoritative: VVOC no longer appends sections from the template, even if your
prompt contains only part of it. OpenCode still supplies project instructions,
available skills and tools.

## Managed skills

OpenCode discovers the two bundled skills by description or explicit invocation. Neither is required to implement or review a change.

| Skill | When to use it | What it gives you |
|---|---|---|
| `vvoc-usage-analytics` | You ask about token usage, cache hit rate, costs, or caching regressions | Read-only analysis of OpenCode session totals and local message counters |
| `vvoc-project-session-history` | You ask what was recently done in this project, where the work stopped, or want a recap before continuing | A read-only Python extractor over `opencode.db` (V2 `session_v2`/`session_message`/`session_part` with a legacy V1 fallback) listing recent sessions with deduplicated text messages — reasoning and tool transcripts excluded by design — plus a synthesis contract that reconciles them against fresh Git state |

Setup adds the managed path to OpenCode's `skills` array and, for global installs, creates the native discovery symlink if absent. Existing external registrations and foreign links are preserved.

`vvoc sync` installs missing native assets and can refresh a recognized, unmodified copy. A filename or managed marker alone doesn't prove ownership. Setup skips unknown agent prompt bodies, empty user files, linked files and edited skill files, scripts or references even with `--force`. Inspect skipped files and move any custom copies you want to keep outside the managed directory before syncing again. A linked VVOC or OpenCode setup root stops setup before writes; use a real directory at that path.

Setup does not require Python. For a recap, `vvoc-project-session-history` uses `scripts/project_history.py`. For separate requests, `vv-reflector` uses `scripts/session-graph.py` to analyze a session tree, and `scripts/context_history.py` lists project episodes for context review. All three are read-only Python 3 readers under the installed history skill. If the reader or database is unavailable, the reflector reports that limitation rather than guessing.

## Controller execution default

The controller works directly by default and offers delegation when helpful.
Requesting separate research or review does not authorize delegated implementation.
The controller requests independent review when required or requested and considers
the consequences of missed defects otherwise. Data isolation, irreversible changes
and shared contracts favor review; a routine local edit usually doesn't need one.

The `system-context-injection` toggle now controls only the transient policy appended
to the final user turn for a controller family with a [recorded legacy profile](migration.md#legacy-orchestration-migration).
It does not turn the native agent prompt on or off.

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

VVOC registers five tools. Session settings and permissions determine which are available.

- `hashline_edit` and `str_replace_editor` edit files according to the [model's routing rules](plugins.md#edit-format-routing).
- `web_search` and `web_fetch` search the web and retrieve documents.
- `context_management` accepts `inspect` to read context pressure or `checkpoint` to request compaction. [Admission is not completion](plugins.md#context-management).

All five publish closed input contracts. VVOC rejects unknown keys and conflicting values that reach its validators. OpenCode may normalize arguments before VVOC sees them. Omitted optional fields keep their documented defaults.

The edit tools keep their existing human-readable `text`/`Error` result surface plus apply warnings rather than a JSON envelope, and the web tools keep their `ToolResult` text/metadata/attachment delivery. Web structural validation throws the bounded `ContractInputError`; provider failures keep the existing `WebProviderError` behavior (a provider-named code and message with no universal bounded-payload or JSON-shape promise). The host is not promised to expose an output schema for any tool and edit/web output is not forced into JSON. Owned structural diagnostics never echo a full payload and never parse free-form message prose to recover a lost field path; edit text and web document or binary content stay opaque.

The [tool catalog](https://github.com/osovv/vv-opencode/blob/main/scripts/agent-tool-catalog.ts) checks examples against source, built and installed validators. The examples stay in the repository, outside the npm package. Passing input validation does not grant permission to execute a tool. A declared write scope in a delegated task is an edit boundary, not a filesystem sandbox.
