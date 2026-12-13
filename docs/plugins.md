# Plugin reference

## The server plugins and the native TUI

The server plugins run inside the OpenCode server process; **ContextTuiPlugin** runs in the terminal UI through the same pinned package's `./tui` export.

| Plugin | What it does |
|---|---|
| **ModelRolesPlugin** | Semantic model roles (`vv-role:smart`, `vv-role:fast`, …) instead of hardcoded model IDs in agents, subagents, and commands — resolved from the family settings recorded in the root session's metadata (with the live configuration as the fallback) each time a session or its children are created. A model chosen explicitly when a child session is created (for example the subagent tool's `model` parameter) always wins and is never rewritten by role resolution. |
| **GuardianPlugin** | Auto-approves bounded low-risk requests using the captured `fast` auxiliary model by default or an explicitly selected [native decision model](#native-decision-backend). |
| **EditRoutingPlugin** | Selects an [edit mode](#edit-format-routing) per model. Native tool availability depends on OpenCode. |
| **SystemContextInjectionPlugin** | Replays a recorded legacy work policy on the final user turn of a `vv-controller` request. It does not modify the system prompt or stored messages. |
| **SecretsRedactionPlugin** | Redacts credentials before messages reach the model, restoring them only where local execution needs the originals. Defaults cover known credential formats plus `Authorization: Bearer` values and JWTs; privacy masking (emails, UUIDs, IPs) and broad generic-token heuristics are opt-in builtins. Base64/data-URL media in tool payloads is preserved byte-for-byte, and a tool whose secret reference no longer resolves fails with an actionable error before running. |
| **WebToolsPlugin** | Two provider-neutral tools — `web_search` and `web_fetch` — over Exa, Brave, Z.AI, DeepSeek, native retrieval, or Spider, with permission checks and normalized output. |
| **ContextManagementPlugin** | Provides session workspaces, pressure notices and cache-stable replay with host checkpoints. |
| **ToolHistoryCompactionPlugin** | Shrinks old tool outputs when context management is off or when loaded standalone. |
| **AnalyticsPlugin** | Marks new user prompts with the VVOC version when enabled. No usage collector. |
| **PeakHoursPlugin** | Warns or blocks models whose provider is in peak-priced hours right now, suggests connected off-peak providers, and shows a persistent orange banner in the TUI. |
| **TelegramBridgePlugin** | Runs a single-owner Telegram bot inside the OpenCode server process: one private-chat DM topic per active session with a live status emoji in the topic title, a General control topic, manual permission and question buttons, and durable state that survives `opencode service restart`. |
| **ContextTuiPlugin** | The `/context` inspector: an honest, scrollable TUI dialog showing context-window usage by category, tool, and MCP server. |

## Edit format routing

`EditRoutingPlugin` matches the session model ID, not the provider name. Matching ignores case. An exact `=model-id` rule wins regardless of position. Otherwise the first matching substring wins, then `routing.default`.

The policy is `edit-routing`; `hashline_edit` is one of its tools. Older profiles use the key `hashline-edit`. Leave that key in place if older servers or CLIs share the profile. An old CLI can add the legacy key even when the new one is present. Upgrade all readers and writers before renaming the key. If both keys exist, compare the rules and keep one entry; VVOC won't guess which to use.

CLI and session toggles accept either spelling. VVOC keeps the v1 family storage key and native registration ID `vvoc.hashline-edit` so existing families and native selectors still work. `HashlineEditPlugin` and the old package subpath are aliases, not additional plugins.

- `native` — leave OpenCode in charge of native editor selection (default for `gpt` and `codex`).
- `dsh` — expose DeepSeek-style fields on compatible direct `read`, `write` and `edit` tools (default for `deepseek`).
- `edit` — select OpenCode's native string replacement tool (default for `kimi`, `qwen` and `glm`).
- `apply_patch` — select OpenCode's native `patch` tool.
- `str_replace_editor` — VVOC's `view`/`create`/`str_replace`/`insert` tool with exact matching.
- `hashline_edit` — the plugin's hash-anchored tool with `LINE#HASH#ANCHOR` references and anchored read output (default for unmatched models).

The `dsh` profile adapts [DeepSeek Harness argument names](https://github.com/deepseek-ai/deepseek-harness/blob/bb6cdc38265d7e445b9ae6e18ff025cc918a9b87/packages/fs/tool-fs/README.md): `file_path` instead of `path`, and `old_string`, `new_string`, `replace_all` instead of `oldString`, `newString`, `replaceAll`. VVOC translates these fields before native execution. OpenCode still performs matching, permission checks, writes and result formatting. This is not a full DSH implementation. Code Mode's internal catalog and incompatible schemas keep their native fields.

**If the editor is missing:** OpenCode filters tools before VVOC runs. VVOC never restores a missing tool from another request. On OpenCode 2.5.1 with matching session and provider model IDs, `native` gives `gpt-5` the `patch` tool, but `gpt-4o`, `gpt-oss-20b` and bare `codex` get `edit` and `write`. Forcing `apply_patch` for those last three leaves only `write`; forcing `edit` on `gpt-5` leaves no editor. Model aliases can change the host's decision.

**Existing installations:** sync does not rewrite a saved routing table. Change previous `gpt` and `codex` entries to `native` and `deepseek` to `dsh` to adopt the new defaults. A custom table replaces the built-in rules. This `vvoc.json` example keeps `str_replace_editor` for just `deepseek-v4-flash`:

```json
"plugins": {
  "edit-routing": {
    "enabled": true,
    "routing": {
      "default": "hashline_edit",
      "rules": {
        "deepseek": "dsh",
        "=deepseek-v4-flash": "str_replace_editor",
        "kimi": "edit",
        "qwen": "edit",
        "glm": "edit",
        "gpt": "native",
        "codex": "native"
      }
    }
  }
}
```

Test in a new root session so you don't reuse an existing family's saved settings. To leave native editor selection entirely to OpenCode, run `vvoc plugin disable edit-routing` in the intended scope. This changes the toggle without deleting the routing table.

`hashline_edit` and `str_replace_editor` publish closed input contracts and reject conflicting or malformed fields before touching a file, without changing literal edit behavior: `replace` keeps its optional inclusive `end` (the `replace_range` alias still works), `lines` accepts a string, a string array, or `null` (an empty array or `null` deletes the range), `append`/`prepend` perform boundary insertion, `new_str` may be intentionally empty to delete, and `view_range` may end at `-1` to view to end of file. Supplying conflicting anchors, an unknown field, or a malformed range is a structural error that leaves file content, paths, freshness metadata, and the metadata sink unchanged, and the existing current-file and stale-anchor checks stay authoritative before any mutation.

Native `str_replace_editor` calls targeting the same canonical path are serialized across sessions in one process, including the read, freshness check, mutation, and cache update; calls for different files remain independent. Native reads and editor views share session-isolated canonical freshness records, so aliases cannot bypass an existing observation. Writes stage and verify the complete UTF-8 payload before atomic publication instead of truncating the destination, preserving ordinary file modes, POSIX ownership, and existing symlink targets. Multi-hardlink targets and files with setuid, setgid, or sticky mode bits are refused; inability to preserve uid/gid also fails without changing the original file. Publication requires a writable parent directory and does not preserve extended ACLs or xattrs. Removing a restrictive ACL can widen effective access: use a metadata-preserving editor for files with extended ACLs. Separate calls are not an all-or-nothing batch: a rejected replacement does not undo earlier successful calls. This coordination does not lock out other editing tools or external processes, and it does not add support for arbitrary text encodings.

## Secrets redaction

`SecretsRedactionPlugin` keeps credentials out of provider-bound model requests and restores them only where local tool execution needs the originals. Redaction and restoration are family-scoped, in-memory, and bounded (TTL and a mapping cap); the mapping secret comes from `secretsRedaction.secret` (commonly `${VVOC_SECRET}`) and a random per-process fallback is used with a startup warning when it is unset.

**Credentials-first defaults.** The default builtin list covers known credential formats — `openai_key`, `anthropic_key`, `github_token`, `aws_access_key`, `stripe_key`, `syn_key` — plus two context-scoped patterns: `bearer_auth` (the token after an `Authorization: Bearer` prefix; only the token is redacted, the prefix stays) and `jwt` (compact JWS). Ordinary long identifiers stay usable: directory names, dated slugs, module IDs, environment-variable names, checksums, UUIDs, IPs, MACs, and emails are **not** redacted by default.

**Opt-in builtins.** Every legacy builtin keeps its exact prior semantics and can be listed under `secretsRedaction.patterns.builtin`: `email`, `uuid`, `ipv4`, `mac` (privacy masking) and `bearer_token`, `bearer_dot`, `hex_token` (broad generic-token heuristics that match any sufficiently long identifier-shaped string — and therefore also ordinary filenames and directories). Enable them explicitly if your threat model wants privacy masking or aggressive token matching.

```json
"secretsRedaction": {
  "secret": "${VVOC_SECRET}",
  "ttlMs": 3600000,
  "maxMappings": 10000,
  "patterns": {
    "keywords": [{ "value": "${MY_API_KEY}", "category": "WEB_API_KEY", "caseSensitive": true }],
    "regex": [],
    "builtin": ["openai_key", "anthropic_key", "github_token", "aws_access_key", "stripe_key", "syn_key", "bearer_auth", "jwt"],
    "exclude": []
  },
  "debug": false
}
```

**Upgrading an existing installation.** A config that already persists a `patterns.builtin` array keeps exactly the list it stored — the new defaults do not silently replace or repair it (existing behavior is never clobbered). Freshly generated configs get the new list. If your stored list still contains `bearer_token`/`bearer_dot`/`email`/`uuid`/`ipv4`/`mac`/`hex_token`, those patterns keep masking identifiers until you edit the list yourself.

**Keyword rules.** `keywords` are substring rules; they are case-insensitive unless `"caseSensitive": true`. Auto-generated rules from the web tools' configured `apiKey` values are always exact and case-sensitive. Regex rules compile as user-provided patterns; the exclude list is case-insensitive.

**Media integrity.** Structured tool-call inputs and tool-result values preserve opaque media leaves byte-for-byte: `data:image/*`, `data:application/pdf`, `data:audio/*`, `data:video/*` base64 URLs and bare base64/base64url blobs of 512+ characters are never rewritten into placeholders, so image/PDF/audio payloads survive every subsequent provider request. Textual leaves, small values, and metadata still redact. Honest limits: long base64-encoded secrets hidden inside media-like payloads are not scanned, and media content itself is not OCR-scanned for secrets.

**Strict restoration.** Placeholders flow back into tool arguments before local execution (read/write/edit, shell, nested MCP calls, Code Mode). If a tool argument still contains a well-formed placeholder with no mapping in the session's family — expired, evicted, from another session family, or invented by the model — the plugin refuses the tool with a `SECRETS_REFERENCE_UNRESOLVED` error naming the tool, session, and the safe placeholder token before any side effect. There is no fuzzy matching and no borrowing of another family's mappings. To write about placeholders literally (docs, tests), use a single leading underscore: `_VVOC_SECRET_…__` never matches the reference grammar and passes through untouched. Text that merely contains the prefix also passes; only full well-formed references are treated as credentials.

**Policy errors.** `SECRETS_POLICY_UNBOUND` means no trustworthy policy is bound to the session's family and provider-bound requests are refused (fail-closed). The error names the reason — an unresolvable settings lineage or a configuration load failure — and recovery guidance (`vvoc doctor`, config repair + restart, or an explicit plugin disable for the scope). Disabling the plugin via `vvoc plugin disable secrets-redaction` is the supported explicit bypass.

If an imported or forked session references a missing parent, `vvoc doctor`
can check your configuration but cannot restore that parent. Restore the
missing lineage from a trusted backup or start a new root session and transfer
only the context you need. A subsequent request retries policy resolution.
Do not disable redaction to work around missing history.

## Context management

New session families use `plugins["context-management"]` by default. Families with a recorded toggle map from before this feature keep their old replay policy until explicitly enabled. In the aggregate, context management takes priority over tool-history compaction, even with both toggles on. Turning off idle summaries alone doesn't activate pruning. Disabling context management restores the family's tool-history settings. The standalone tool-history plugin is unchanged; do not load a second copy alongside the aggregate.

Each session has a directory under `$XDG_DATA_HOME/vvoc/workspaces/<sessionID>/` (normally `~/.local/share/vvoc/workspaces/<sessionID>/`). Ask the agent to keep `state.md` there for long tasks or name your own file. No template is required. VVOC advertises the path through a keyed session instruction, not the contents. The agent uses ordinary file tools and permissions. Notes are not approvals. Keep secrets out of them. Files survive restarts and are not automatically deleted; remove them yourself when no longer needed. Forks and children get distinct paths, not a filesystem sandbox or a new permission grant.

Use `/context` in the TUI. The agent can call `context_management` with `{"action":"inspect"}` for measured and estimated usage or `{"action":"checkpoint"}` to request compaction subject to permission. Admission is not completion. Tool checkpoints use native `steer` delivery between steps so an active turn can continue with the summary without a new user prompt. This does not restart a stopped turn or override step limits. Manual `/compact` and idle scheduling are unchanged. An upward pressure transition at 70%, 90% or the reported compaction trigger can attach a reminder to the next user turn. Replays use the same reminder, not a changing counter.

The aggregate avoids pruning previously sent tool results as they age. This can increase window occupancy. Checkpoint guidance is appended after the transcript; OpenCode owns the summary template, retention, recovery and model selection. Text summaries are portable across model changes. Explicit provider-native settings are not overridden and do not provide that guarantee. Prefix stability cannot guarantee provider cache hits.

### Inspect context

`context_management inspect` uses the session's explicit model or the model of its selected agent, including the default agent. If the agent has no preference or its preferred model is unavailable, the last measured model can still supply the window. An unrelated change to the server default does not replace that measurement. For example, 45,000 measured tokens occupy 90% of a 50,000-token destination window even if the previous model allowed 200,000. Estimates can inform the indicator but never qualify a session for automatic idle compaction.

Inspection reads existing family settings only. Before a family's first work, its recorded policy may be unavailable. Neither the inspection RPC nor `context_management` with `action: "inspect"` initializes or migrates that policy. The tool requires an enabled family. Requesting a checkpoint is a separate action.

Run `vvoc inspect` in an OpenCode shell tool, or pass an explicit session ID from another terminal. The explicit ID wins over `OPENCODE_SESSION_ID`. The command discovers the running OpenCode service and uses the session's project directory, not the shell's working directory. It does not start a service or request the raw transcript.

```sh
vvoc inspect "$OPENCODE_SESSION_ID"
vvoc inspect --section cache
vvoc inspect --json --section tools | jq '.tools.observed'
vvoc inspect --json | jq '{sessionID, model, observation, changes}'
```

`--json` writes one versioned object to stdout. Version `1` includes `sessionID`, the selected `model`, the last hook's `observation` (model and timestamp in milliseconds), and `context`, `system`, `tools`, `cache`, `changes`. `--section` keeps the common fields and just the named section. The host's `context.windowModel` and the observed model can differ from the selected model after a switch. `measuredPromptTokens` is prompt usage, not the TUI Overview's sum including generated tokens. Cache rows run oldest to newest.

Missing evidence is `null` or absent, not a measured zero. A partial report succeeds, including when a previous server plugin has no observation. A missing ID, unavailable session or service, or no usable evidence exits nonzero with a diagnostic on stderr. Reports can include session, model and tool identifiers and instruction filenames; review them before sharing.

In the TUI, open `/context` and press `4` for **Inspect**. Reopen the dialog to refresh it. The three sections answer different questions:

- **Last primary context hook:** Which model and direct tools did VVOC see after applying its request changes? Compare the ordered system text and tool definitions with the preceding observation. A schema or order change can change the tool block without adding or removing names. `execute` represents Code Mode, not every nested tool. The **Tools** tab shows the registered catalog instead. Later plugins, permissions and provider conversion can still affect delivery and execution.
- **Reported steps:** How did prompt tokens, cache reads and cache writes change across the last two steps with usage in the current context? A delta appears only with two steps. A hook can run without a completed step. These numbers cannot identify why a provider missed its cache.
- **Host estimates:** Which sources contribute to the context? OpenCode reconstructs the prompt from available sources, including some built-in transformations, or falls back to estimates. Source rows, tool definitions and category totals overlap. Do not sum them or equate them to the hook's UTF-16 lengths.

The repeat count compares whole nonempty blocks, not meaning. Where host instruction boundaries still match the text, VVOC compares individual bodies without file headers. Otherwise it compares the intact block. The dialog shows up to 16 system sources and 32 names per tool list.

The inspector does not send a model request. With both `context` and `context-management` enabled, each runtime keeps the latest observation for up to 64 sessions in memory: model and tool identifiers, counts, time, change flags and private keyed fingerprints. It does not keep copies of prompt text, message history or tool schemas for comparison. Oversized drafts, moves, deletion, eviction and restart can make comparisons unavailable. The host report can still work without the VVOC observation.

### Compare recent prompts

```sh
vvoc inspect diff
vvoc inspect diff "$OPENCODE_SESSION_ID" --json | jq '.diff | {delta, history, hookChanges}'
```

`diff` compares the last two steps with reported prompt usage in the active window. It takes an optional session ID and `--json`, not `--section`, `--top` or `--tree`. The JSON v1 envelope contains `sessionID` and `diff`. Compare the three sources separately:

- `previous`, `latest` and `delta` use the host's reported prompt and cache counts. Deltas can be negative. A new window after compaction might have only one reported step. In that case `previous` and `delta` are `null`, not a comparison with zero.
- `history` estimates the indexed parts between those prompts, including the previous assistant answer and tool results but excluding the latest answer. It is `null` if the index changed between reads or either boundary cannot be identified. The estimates need not add up to the measured delta. `window` compares the most recent measurement with a current reconstruction, which may include newer activity.
- `hookChanges` compares model, system and tool definitions at the last two VVOC primary hooks. These aren't necessarily the same requests as the two reported steps. An unavailable observation is `null`; a change doesn't prove a cache miss.

### Profile active tool history

```sh
vvoc inspect --section history --top 5
vvoc inspect --section history --json | jq '.history.shellFamilies'
```

This opt-in report reads the active context index with prompt text disabled. It doesn't intercept commands, change their output or store a transcript. It joins requests and result parts, including media, by message and tool call. It ranks tools, individual calls and shell families by **estimated tokens**. `--top` limits each ranking independently (1–50, default 10). Percentages use all attributed tool tokens, not the entire prompt or just the top rows.

Only recognized tool names and command prefixes appear; the rest are grouped under `other`. OpenCode can shorten labels. A script beginning with `git status` counts as one call under that prefix even if later commands produce most of its output. Code Mode counts as `execute`. Ordinals refer to this active window, not stable message IDs. `partial` indicates skipped parts; `omitted` counts rows outside the rankings. Equal sizes don't establish duplicate output or recoverable savings.

### Inspect the session tree

```sh
vvoc inspect --tree
vvoc inspect "$OPENCODE_SESSION_ID" --tree --json | jq '.tree | {traversalComplete, totals}'
vvoc inspect --tree --group-by agent
vvoc inspect --tree --group-by model --json | jq '.tree.grouping'
```

`--tree` is separate from `--section`. Both special reports use JSON v1 with `sessionID` and just `history` or `tree`, rather than the ordinary inspection fields. The tree starts at the selected session and follows `parentID` links including archived children, not fork links. It can include auxiliary sessions. These are cumulative session counters, not active context size. Model and agent labels are selections, not a breakdown by every model used. Reported USD is not a bill; a zero may reflect unreported usage.

Cache read ratio is read tokens divided by input plus cache reads and writes. Traversal stops at 128 sessions, 256 pages or 15 seconds. Incomplete traversal withholds totals. Missing counters suppress the corresponding total; missing labels can mark a tree partial even when traversal is complete. Reads are not an atomic snapshot.

For project-wide statistics, start with `opencode stats --project . --full`. For one task, plain `--tree` needs no Analytics plugin. Add `--group-by agent`, `model` or `provider` only when you need attribution by step. This reads scalar counters from the local OpenCode database for the selected session IDs only. Use the same data home as the running server. Grouping cannot fetch a remote database.

The grouped text replaces the session listing. JSON retains the native tree and adds `tree.grouping`. It matches session and current project IDs, counts each native assistant or compaction message with valid usage once, and shows up to 50 groups by recorded USD. Shares use **all recorded USD** including omitted and unknown groups. A session can appear in several groups. A model key is `provider/model`, not a variant. Missing or unsafe labels become `null` (`(unknown)` in text); compactions can lack an agent.

`recordedSessions` counts sessions with observations. `matchedSessions` requires all five token counters and USD to agree per session. `reconciled` also requires a complete traversal and matching totals (USD tolerance below $0.000001). Agreement doesn't prove complete attribution. Zero-cost records may have no price. Missing files, moves, unavailable labels, concurrent updates and different host event coverage can leave gaps. An empty query or failed read yields unavailable attribution, **not** zero spend. Native totals remain separate. See [the workflow study](workflow-evidence.md) for when the distinction matters.

### Explain a session

```sh
vvoc explain
vvoc explain model --session "$OPENCODE_SESSION_ID" --json
vvoc explain tools
```

`--session` overrides `OPENCODE_SESSION_ID`. Omit the topic for all sections. JSON v1 includes `sessionID` and the requested topics:

- `model` and `agent`: compare the current selection with the built-in role binding and recorded family candidate. A matching model doesn't prove that a role set it.
- `config`: recorded family plugin toggles only. The CLI doesn't assume the local checkout's configuration matches the server.
- `tools`: registered count versus direct names at the last available VVOC hook, not a permission grant.
- `permissions`: counts of static session rules by effect, not a decision for an action or path. The command doesn't request permissions to probe access.

Unavailable evidence stays `null`. These reports don't modify family settings or send prompts.

### Compact skill discovery

To shorten the initial skill list sent to the provider, use this setting in `vvoc.json`:

```json
{
  "plugins": {
    "context-management": { "enabled": true, "compactSkillDiscovery": true }
  }
}
```

VVOC keeps OpenCode's introduction and `<available_skills>` wrapper. Each entry becomes
`- id (name): description` in the original order, with the full description and no
parentheses when the name matches the ID. If VVOC cannot safely match the entire
catalog (for example, after redaction or a layout change), it leaves the text untouched.

Only the initial provider-facing text changes. OpenCode still controls skill visibility,
permissions, loading and subsequent updates. Providers that rebuild instructions from
metadata may still send the native listing. The boolean plugin toggle alone, an omitted option or `compactSkillDiscovery: false`
keeps the native format. The session family must have context management enabled.
Unlike that family toggle, this option follows the current configuration, so changing
it can alter an existing session's prompt prefix after reload.

### Automatic cache policy

Starting with 3.0.0-rc.5, `context-management: true` (including an existing RC.4 setting) enables both native warming defaults and idle checkpoint evaluation. **Both can consume tokens and quota while you are away.** Use `vvoc upgrade --rc` on the candidate channel or `vvoc upgrade` on stable. The upgrade syncs the selected installation. No model table needs to be installed by hand.

| Provider ID | Model | Scheduling lifetime | Default warming in 30 minutes |
|---|---|---:|---|
| `openai` | GPT-6.1, 6.2 and 6.3 Astra, Sol and Terra, including Fast | 30 min | Once at 27 min |
| `anthropic` | All | 5 min | Every 4 min 30 s |
| `deepseek`, `zai-coding-plan`, `xiaomi`, other unlisted routes | All | Unknown or long-lived | No automatic pings |

These are local estimates, not provider retention requests. VVOC trusts the provider ID and model name even behind a proxy. It does not change `baseURL`, `cache.ttl` or the provider's cache write tier. If your proxy behaves differently, override that route or disable it.

OpenCode 2.5.1 schedules the pings. VVOC supplies defaults to its location-wide model catalog at prompt admission, with a separate guard for disabled session families. Explicit OpenCode `warming` settings (including `false`, at global, provider or model level) take precedence. VVOC creates no second loop. Without the required native APIs or readable settings it skips the defaults.

Idle checkpoint evaluation is on by default. VVOC queues an eligible checkpoint through OpenCode's manual compaction path. Setting `compaction.auto: false` in OpenCode alone does not disable it. To disable idle summaries only, set `idleCompaction: false`. To disable warming only, set `warming: false` in OpenCode. To exclude a route from both VVOC defaults, use `false` in the optional `cacheTtl` table in `vvoc.json`. This does not cancel a manually configured OpenCode schedule. For example:

```json
{
  "plugins": {
    "context-management": {
      "enabled": true,
      "idleCompaction": false,
      "cacheTtl": {
        "openai": "30m",
        "openai/gpt-6.3-astra-fast": false,
        "local-provider/chat": "10m"
      }
    }
  }
}
```

Use whole durations `5s`–`59s`, `1m`–`59m` or `1h`–`24h`. Model entries take precedence over provider entries. An explicit native TTL takes precedence over duration estimates. Defaults are not copied into your config. VVOC schedules at most seven pings per idle window, fewer for short overrides, and skips reminders that would fall outside the window.

Only idle root sessions with measured cache reads and known prices qualify for a summary. For example, after a confirmed warm read at minute 27, a 30-minute lifetime moves evaluation to about minute 54, not minute 30. A matching request plus increased cache-read counters is indirect evidence, not a per-request receipt. Activity, configuration changes and model switches can invalidate pending work.

`resumeProbability` (0–1, default 0.5) estimates the chance of returning. Separately, the forecast assumes an even chance of a warm or cold return, not guaranteed eviction at expiry. It compares that baseline with a summary plus a later cold read of the shortened context. Nonpositive savings skip the request. This is a heuristic, not measured savings. Normal host compaction remains independent.

### Idle decisions

**Automatic by default.** The top-level `decisionModel` in `vvoc.json` controls both idle decisions and [native Guardian](#native-decision-backend). It is not a chat role.

| Value | Selection |
|---|---|
| Omitted or `"auto"` | Prefer an enabled decision model from the session's provider, then the first enabled decision model in OpenCode's catalog, even from another provider. |
| `"provider/model"` | Only that exact route. No substitution, even if unavailable or out of credit. |
| `false` | No native decision calls. Standard idle policy; native Guardian defers. |

For example, to spend only direct TypeSafe credits on decisions, merge this into `vvoc.json`:

```json
{ "decisionModel": "typesafe/jev-latest" }
```

**Privacy and cost:** auto can send recent dialogue to a different provider and incur charges. VVOC sends the ends of up to six user and assistant messages (800 characters each, selected from the last 32 entries), excluding attachments, synthetic messages, tool parts and reasoning. Before truncation and JSON encoding, idle and native Guardian apply the session family’s redaction rules. Missing policy blocks the decision request; explicitly disabling redaction allows unmasked text. Content not matched by a rule can still be sensitive. VVOC doesn't log the dialogue or model responses. Provider charges are separate from the checkpoint estimate.

VVOC schedules at most one assessment per eligible idle period before the first managed ping or, without one, only when a checkpoint could pay off at full reuse. It starts 60 seconds early or halfway through the remaining wait if shorter, skipping windows under one second. `idleCompaction: false` disables this assessment too.

OpenCode owns retries. VVOC allows up to 15 seconds, ending at least 100 ms before the action deadline. Neither warming nor compaction waits for a decision. If discovery finds nothing, billing fails, the network drops or the reply is late, VVOC keeps the standard policy without switching providers or using a chat model. The next eligible idle period can try again.

| Uncontested signal | VVOC-managed warming | Idle checkpoint |
|---|---|---|
| Explicit closure or handoff to another thread | Skip | Skip |
| Same thread, explicitly returning hours or days later | Skip | Evaluate against the last real cache read |
| Waiting for user input now | Unchanged | Raise a positive reuse estimate to at least 0.8, then check savings |
| Ambiguous, conflicting, unavailable or timed out | Unchanged | Standard policy |

A signal requires probability ≥0.95 and competing signals ≤0.2. These are heuristics, not calibrated return rates. A completed task alone is not closure. VVOC never suppresses explicit OpenCode schedules. OpenCode 2.5.1 has no ping ID: VVOC checks its own schedule, time, idle session, model and exact keep-alive prompt. An ordinary prompt cancels the forecast, even with that exact text. A direct `session.generate` call identical to a scheduled ping during the same idle window is indistinguishable and may also be declined. A declined ping can appear as a failed warming attempt in host logs.

For a confirmed delayed return, the economic check runs independently of the ping. With a 5-second lifetime, VVOC targets 4 seconds even if the 4.5-second ping never arrives. A veto does not refresh cache evidence.

Reproduce the synthetic cases with `timeout 300 bun test src/plugins/context-management/idle.test.ts -t "native idle decisions"`. These tests inject scores; they verify policy, not provider accuracy or actual savings.

## Tool history compaction

`ToolHistoryCompactionPlugin` can shorten old completed tool results in the outgoing request. It does not rewrite the stored conversation. Saved-output recovery can write a separate local copy. The native session `context` hook changes only `output`, not inputs, call IDs, types or order.

| Loading mode | Family policy | Result |
| --- | --- | --- |
| Aggregate | Context management on (default), even with idle summaries off | Stable replay; no tool-history rewrites |
| Aggregate | Context management off, tool-history compaction on | Prune eligible old outputs |
| Aggregate | Both off or family unavailable | No rewrite |
| Standalone tool-history plugin | Bound family with tool-history compaction on | Pruning is independent of the aggregate guard |

Don't load the standalone plugin alongside the aggregate. Pruning can reduce replay size but changes a previously sent prefix. A checkpoint changes the window at a distinct boundary instead. Choose one policy rather than making both compete.

The recent working context is never touched: the newest message and the last `protectRecentMessages` messages (default 8, measured by message recency time with array-order fallback) are always replayed verbatim, regardless of call count, output size, tool class, or parallel batching. Compaction only applies to messages older than that window.

Compaction is tool-classified, not blanket:

- **Retained (never compacted):** results that stay relevant for the whole session — `webfetch`/`web_fetch`/web readers, web/search tools, `skill`, and subagent (`task`/`agent`) outputs. Retained tools also never consume the per-call protection budget.
- **Old reads** collapse to `[Read <file>, lines X-Y]` (range recovered from the line-numbered output; missing file or range falls back to head/tail pruning, never a fabricated summary).
- **Other ephemeral outputs** (`bash`, `grep`, `glob`, …) past `outputMaxChars` are pruned to `headChars` + a fixed marker + `tailChars`. With `savePrunedOutput` (default on), the full output is written once to `$XDG_DATA_HOME/vvoc/tool-output/tool-<callID>.txt` and the marker embeds `Full output saved to: <path>`, so the model can re-read the full content instead of reconstructing it from fragments.

Outside the recent window, the last `protectLastCalls` completed calls are also protected; error parts and parts already compacted by OpenCode are skipped. Rewrites are deterministic and idempotent (each part is rewritten at most once, and the saved path is deterministic per callID), and a `minSavingsChars` guard skips rewrites that would churn the prompt cache for a tiny gain.

Config lives in `vvoc.json` under `plugins["tool-history-compaction"]` (boolean or object). Initial setup and `vvoc sync` fill in missing defaults:

```json
"plugins": {
  "tool-history-compaction": {
    "enabled": true,
    "protectLastCalls": 3,
    "protectRecentMessages": 8,
    "savePrunedOutput": true,
    "minSavingsChars": 2000,
    "outputMaxChars": 2048,
    "headChars": 1200,
    "tailChars": 400,
    "readSlim": true,
    "retainTools": ["webfetch", "web_fetch", "web-reader", "webreader", "search", "brave", "skill", "task", "agent"]
  }
}
```

Set `outputMaxChars` to `0` to disable pruning, `protectRecentMessages` to `0` to disable the message window (only the newest message stays protected), `savePrunedOutput` to `false` to skip disk persistence, or `"enabled": false` to disable the plugin entirely. Changes require an OpenCode restart.

## Cache hit rate analytics

For project usage, start with `opencode stats --project . --full`. `vvoc inspect --tree` reads native session counters. Neither needs local VVOC history. The `/context` dialog reads native session state and combines it with VVOC's current catalog and in-memory hook evidence, not the analytics files.

`vvoc analytics cache-hit-rate` reads the local OpenCode 2.x database in read-only mode. It includes assistant messages and compactions with complete usage, excludes inherited fork history and groups by message creation time (UTC). Without filters it spans local projects. `--project` matches a directory substring. Only `--group-by session` requests session titles. Deleted messages are not retained separately. Old VVOC analytics JSONL files are ignored and left untouched.

The default database is `$XDG_DATA_HOME/opencode/opencode.db` (usually `~/.local/share/opencode/opencode.db`). An absolute `OPENCODE_DB` path takes precedence. A relative filename resolves inside `OPENCODE_DATA_HOME` or the XDG OpenCode data directory, not the current project. For isolated tests `VVOC_ANALYTICS_DATA_HOME` overrides these with a data root containing `opencode/opencode.db`. An unavailable or incompatible database fails the analytics command; a grouped tree still reports native session totals.

`AnalyticsPlugin` adds only `metadata.vvocVersion` on an incoming user prompt when the family permits it and the key is absent. It doesn't change prompt text or send the field to the provider. `--group-by vvoc` uses the most recent user marker in that turn, not the current installation or a verified execution version. Idle boundaries, old or unmarked prompts and malformed labels produce `unknown`. `--group-by opencode` uses the stored session version, which may come from session creation, a fork parent or an import. It does not track upgrades within a session. Neither label proves causality. Setting `"plugins": { "analytics": false }` disables the marker and hides the indicator, not OpenCode's own accounting or read-only reports.

The TUI's `cache NN%` indicator uses the latest cumulative OpenCode usage event for that session. Replaying a snapshot doesn't change the rate. It stays hidden without positive cache reads or writes. The sidebar version footer is independent of analytics.

The host can charge a session for work that isn't a conversation step. For example, a warming ping uses `session.generate` and can increase native totals without adding an assistant message. Message-based groups don't count these pings. A difference between native and recorded totals isn't by itself proof of a missed event.

Retrospective analysis lives in the CLI:

```bash
vvoc analytics cache-hit-rate --group-by day                       # daily trend
vvoc analytics cache-hit-rate --group-by vvoc --since 30d         # compare vvoc releases
vvoc analytics cache-hit-rate --group-by opencode --since 30d     # group by recorded session version
vvoc analytics cache-hit-rate --group-by session                   # also: model, provider, project, week, month
vvoc analytics cache-hit-rate --project my-repo --order hit-rate --limit 10 --json
```

The hit rate is `sum(cacheRead) / sum(cacheRead + cacheWrite + input)` over **all recorded steps** in a group. `COVERAGE` is the fraction with positive reads or writes. With no such steps the CLI reports `n/a`. For example, 90 cached and 10 fresh tokens followed by 900 fresh tokens give 9% hit rate and 50% coverage. `--since`/`--until` accept `Nd`/`Nw`/`Nm` or `YYYY-MM-DD`; `--order` accepts `date`, `steps`, or `hit-rate`.

Agents can run this analysis conversationally too: the managed `vvoc-usage-analytics` skill answers usage, cache, and cost questions inside a session — including historical comparisons from `opencode.db` that predate the analytics plugin.

## Peak hours

Several providers (DeepSeek, Z.AI, Qwen) bill higher rates during daily or weekday peak windows. `PeakHoursPlugin` matches the provider of each outgoing message against local schedules and either warns or blocks — it never switches the model for you and never fetches pricing from the network.

Behavior per mode:

- **soft** (default): the message goes through and the TUI shows a persistent orange banner in the bottom slot: `⚠ PEAK deepseek until 10:00 UTC · elevated pricing · off-peak now: z-ai, qwen`.
- **hard**: the LLM request is rejected with the window end, the wait time, and the connected providers that are currently outside peak (`PEAK_HOURS_BLOCK: provider "deepseek" is in peak hours until 10:00 UTC (about 3 h). … Connected providers outside peak hours right now: z-ai, qwen. …`). The block fires in the native `model.request` hook, after your message has been admitted into the session and before any provider request: your message stays in the session history and the block renders as a regular error entry, not a dropped message.

Nothing already in flight is ever killed:

- a session created before the current window started is grandfathered to soft for its lifetime (`graceActiveSessions`, on by default — decisions come from persisted session data, so they survive restarts);
- subagent sessions, managed subagents, and `guardian` are always soft — the decision to work was already admitted at the parent level;
- internal OpenCode agents (`compaction`, `title`, `summary`) and auxiliary request kinds (title, compaction, generate) are exempt entirely.

Schedules match **providers, not models**. Subscription plan provider ids from the OpenCode catalog (models.dev) are gated: `zai-coding-plan` and `zhipuai-coding-plan` map to the `z-ai` schedule, `alibaba-token-plan` and `alibaba-token-plan-cn` map to the `qwen` schedule. Bare pay-per-token API providers (`zai`, `zhipuai`, `alibaba`, `alibaba-cn`, `openai`, …) publish no peak surcharge and are never gated. Unknown providers are never warned about or blocked, and a malformed schedule logs a warning and disables that provider's schedule instead of blocking anything (fail-open).

Config lives in `vvoc.json` under `plugins["peak-hours"]`. Initial setup and `vvoc sync` fill in missing defaults without overwriting your edits. The built-in defaults carry a revision date because providers move these clocks (verified 2026-08-21: DeepSeek ×2 surcharge effective 2026-08-16; Z.AI weekday coding-plan clock; Qwen 22:00–08:00 UTC+8 off-peak plan window):

```json
"plugins": {
  "peak-hours": {
    "enabled": true,
    "mode": "soft",
    "graceActiveSessions": true,
    "schedules": {
      "deepseek": { "windows": [{ "start": "01:00", "end": "04:00", "tz": "UTC" }, { "start": "06:00", "end": "10:00", "tz": "UTC" }] },
      "z-ai": { "windows": [{ "start": "06:00", "end": "10:00", "tz": "UTC", "days": [1, 2, 3, 4, 5] }] },
      "qwen": { "windows": [{ "start": "00:00", "end": "14:00", "tz": "UTC" }] }
    }
  }
}
```

Windows use `HH:MM` in an explicit timezone (default UTC), may cross midnight (`"start": "22:00", "end": "02:00"`), and accept an optional `days` restriction (0=Sunday … 6=Saturday, default all days). A provider entry may override the global mode with `"mode": "hard"`. Set the top-level `"mode": "hard"` to enforce blocking everywhere, or `"enabled": false` to disable the plugin entirely. Changes require an OpenCode restart, like other runtime plugin settings.

## Telegram bridge

`TelegramBridgePlugin` runs a single-owner Telegram bot inside the OpenCode server process — no second process, no exposed ports. Enable forum topics for the bot in @BotFather first; the bridge uses the private chat between you and the bot only.

The layout is one Telegram DM topic per **top-level** session, with a fixed **General** topic as the control lane. Child sessions and helper sessions — subagents, and the auto-title `vvoc title` session — never get a topic; their activity renders as a bounded card inside the parent topic. Topic titles carry a live status emoji (⚙️ running, 💤 idle, ❓ question, 🔐 permission, ‼️ error, ⏹ aborted) ahead of the session title. The surface is capped at General plus the `maxTopics` (default 20) most recent top-level sessions: when a newer session pushes an older one out, that topic is **deleted** — the Bot API rejects closing a topic in a private chat, so deletion is the only way to bound the surface, and the evicted thread and its history are removed. New sessions are adopted immediately on creation and a periodic reconcile keeps the surface in sync; `/sync` reconciles on demand.

Commands:

| Command | Where | What it does |
|---|---|---|
| `/new` | General | Pick a project from an inline list; the session is created with that project's default agent and gets its own topic |
| `/sync` | General | Idempotent reconciliation: create topics for top-level sessions missing one, delete evicted ones, report counts |
| `/status` | General or session topic | Active sessions with context usage, or the current session's state |
| `/help` | anywhere | Command list |
| plain text | session topic | Prompt for that session; consecutive texts inside the merge window join into one prompt |
| `/model` | session topic | Inline provider and model picker; the current model is applied through the session model switch |
| `/rename <title>` | session topic | Rename the session and its topic |
| `/messages` | session topic | Browse user messages; Revert rolls the session back, Fork branches a new session that gets its own topic |
| `/abort` | session topic | Interrupt the session |
| `/settings` | anywhere | Toggle reasoning visibility, tool-call detail, and markdown/raw reply format |

Permissions and agent questions arrive as inline-button prompts in the owning session topic — `✅ Once / ♾ Always / ❌ Reject` for permissions, the offered options plus `✍️ Custom` for questions. Choosing Custom holds the topic's input gate so your next plain message becomes the answer (`/cancel` aborts); nothing is ever auto-approved and no decision is fabricated when a prompt is resolved outside Telegram. Subagent activity renders as bounded cards in the parent topic. Images, PDFs, and text files (bounded, albums included) can be attached to prompts; oversized files are rejected with an explicit notice.

Configuration is an optional top-level section of `vvoc.json` (schema v3). The bot never starts without it:

```json
"telegram": {
  "enabled": true,
  "botToken": "${TELEGRAM_BOT_TOKEN}",
  "allowedUserIds": [123456789],
  "activityWindowMinutes": 240,
  "maxTopics": 20,
  "apiRoot": "https://tg.example.com"
}
```

- `botToken` — a literal or `${VAR}` placeholder resolved from the OpenCode process environment at startup; an unset variable disables the gateway with a value-free diagnostic naming the variable. Prefer the environment or the global vvoc layer; never commit a token.
- `allowedUserIds` — the numeric Telegram user ids allowed to talk to the bot (get yours from @userinfobot). This is the entire access boundary: single owner, private chat, non-owner messages are ignored.
- `activityWindowMinutes` — how long a session counts as active after its last update (default 240).
- `maxTopics` — how many session topics stay live beside General (default 20, 1..100); older topics are deleted.
- `apiRoot` or `proxyUrl` — mutually exclusive connectivity modes for restricted corporate networks: a custom Bot API root behind your own reverse proxy, or an outbound proxy URL for `api.telegram.org`.
- `settings` — delivery defaults: `showReasoning` (default false), `showToolCalls` (default true), `formatMode` (`markdown` default or `raw`), `codeFileMaxKb` (default 100; larger code blocks arrive as file documents), `mergeWindowMs` (default 1500).

Durable state (update offset, topic and session map, message mirror, pending finals, settings) lives in the OpenCode plugin storage, scoped to the plugin, and survives `opencode service restart`; a changed bot token resets the stored maps instead of reusing stale bindings. Assistant output streams through draft previews with a throttled edit fallback, finals are delivered exactly once per message across restarts, and all topics share one chat rate budget, so streaming is throttled adaptively. Telegram configuration changes require an OpenCode restart, like other runtime plugins; the `telegram` plugin toggle (`plugins["telegram"]`) is a kill-switch that registers nothing.

Diagnose the bridge without opening the server: `vvoc telegram status` reports the resolved toggle and section, a value-free disabled reason (including unresolved `${VAR}` names), live `getMe` token liveness, the bot fingerprint, the General topic id, topic/session/mirror counts, the update offset age, whether the config is newer than the last gateway boot, and a verdict (`--json` for machine output). The plugin also appends token-free diagnostics to `$XDG_DATA_HOME/vvoc/telegram/telegram.log`, readable with `vvoc telegram log [--lines N]` or `vvoc telegram log --path`.

## Web tools

`WebToolsPlugin` exposes exactly two canonical model-facing tools:

- `web_search` requests the `web_search` permission and returns ranked titles, URLs, snippets, and publication dates. Search uses Exa by default, Brave when configured, the direct Z.AI/Zhipu Tool API for an explicitly selected region, or the direct DeepSeek Search Tool API.
- `web_fetch` requests the `web_fetch` permission and retrieves a known HTTP or HTTPS URL as Markdown, text, raw HTML, or a direct JPEG, PNG, GIF, WebP, or PDF attachment. Fetch uses local native retrieval by default, Spider for configured textual extraction, the direct Z.AI/Zhipu Reader Tool API, or the direct DeepSeek Fetch Tool API, which always returns Markdown.

For native retrieval only, `web_fetch` resolves relative redirects, normalizes each HTTP or HTTPS URL (including the initial URL), strips fragments, and rejects embedded credentials. It checks `web_fetch` permission for each normalized URL before sending the request. The timeout starts after initial approval and covers the entire request chain, including permission checks for up to ten redirects.

The `web-tools` vvoc plugin toggle is enabled by default. Provider selection belongs to `vvoc.json`, not to individual model calls:

```json
"web": {
  "search": { "provider": "zai", "region": "international" },
  "fetch": { "provider": "zai", "region": "china" }
}
```

Supported search providers are `exa` (default), `brave`, `zai`, and `deepseek`. Supported fetch providers are `native` (default, no credential required), `spider`, `zai`, and `deepseek`. A `zai` section must set `region` to either `international` or `china`; the plugin never guesses or falls back to another region. The `deepseek` provider requires no region.

Both tools validate a closed caller contract before any provider dispatch. `web_search` accepts `query`, an optional `count` (1–20), and an optional `freshness`; `web_fetch` accepts a URL, an optional `format`, and an optional `timeout` in seconds greater than 0 and at most 120 (fractional values such as `0.5` are allowed). Unknown keys, an invalid URL scheme or shape, or an out-of-range provided value are rejected before the permission prompt or any provider request, so no provider is dispatched and no network call is made. Provider credentials are resolved from configuration once at startup as described below; structural validation only prevents the permission prompt, provider dispatch, and network use, and does not re-resolve or override that startup resolution. Document text, binary/media content, and per-call provider or credential selection are never part of the caller contract. Defaults are applied at execution time even when OpenCode forwards raw, unparsed arguments, so the effective behavior is unchanged: an omitted `count` is 8, an omitted `format` is `markdown`, and an omitted `timeout` is 30 seconds (bounded at 120). Provider and credential configuration is still resolved once at startup from `vvoc.json`; changing it takes effect only after restarting OpenCode through the same `vvoc sync` and restart flow as before.

Direct Z.AI endpoint routing:

| Region | Search | Reader | Search engine |
|---|---|---|---|
| `international` | `https://api.z.ai/api/paas/v4/web_search` | `https://api.z.ai/api/paas/v4/reader` | `search-prime` |
| `china` | `https://open.bigmodel.cn/api/paas/v4/web_search` | `https://open.bigmodel.cn/api/paas/v4/reader` | `search_pro` |

The `zai` provider calls these documented REST Tool APIs directly. It does not use MCP, install or manage Z.AI MCP servers, or consume GLM Coding Plan MCP quota. Direct requests require ordinary Z.AI/Zhipu API entitlement and may use paid API balance. For fetch, supported image and PDF URLs still return direct attachments; textual targets are sent to the selected regional Reader endpoint.

The `deepseek` provider likewise calls the documented DeepSeek Tool APIs directly — search at `https://api.deepseek.com/v1/tools/search` and fetch at `https://api.deepseek.com/v1/tools/fetch` — with bearer authentication using the same API key as the DeepSeek chat completions API, and it does not use MCP. The search query is forwarded verbatim, including operators such as `site:` and quoted phrases, `freshness` maps to the documented `after:` operator, and search requests snippets only, so full pages go through `web_fetch`, whose DeepSeek route returns Markdown content. Only documented rate-limit responses are retried, with bounded backoff. Direct requests require ordinary DeepSeek API entitlement and may use paid API balance.

Credentials resolve in this order:

1. `EXA_API_KEY`, `BRAVE_API_KEY`, `SPIDER_API_KEY`, `ZAI_API_KEY`, or `DEEPSEEK_API_KEY` for the selected provider
2. `web.search.apiKey` or `web.fetch.apiKey` in the effective `vvoc.json`

Environment variables win when both sources exist; config changes take effect after restarting OpenCode. Config `apiKey` values may be literal or use `${VAR}` placeholders resolved from the OpenCode process environment at startup, matching `secretsRedaction.secret`; a placeholder referencing an unset or empty variable logs a startup warning naming the config field and the missing variable names, never values. Placeholder-resolved `apiKey` values become exact-match SecretsRedactionPlugin rules for provider-bound message flows, and WebToolsPlugin diagnostics report only the credential source (`env` or `config`), never the value. If a project-layer `.vvoc/vvoc.json` containing an `apiKey` is tracked by Git, startup logs warn with the file name only. Prefer environment variables or the global vvoc layer; do not commit credentials.

While `web-tools` is enabled for a bound session family, the plugin publishes `web_search` and `web_fetch` instead of the native `websearch`/`webfetch` builtins. When disabled, it leaves only the native web tools OpenCode offered for that request. It cannot restore a tool the host omitted. An unknown policy exposes neither set. This changes tool visibility, not permission entries, OpenCode files or MCP servers. For an existing family use `vvoc session set --session <id> --plugin web-tools=off`; changing the config default and restarting does not overwrite that family's saved choice. To change the default for new families:

```bash
vvoc plugin disable web-tools
```

Unrelated MCP search or reader tools are not removed automatically; disable those separately if you want only the two canonical tools visible.

## Reviewing repeated permission prompts

OpenCode 2.5.1 evaluates rules before Guardian sees a request. Guardian can resolve an `ask` before a prompt is displayed. The host's `permission.asked` and `permission.replied` events are ephemeral; “Allow always” can save a project rule, not a complete decision log. Neither the number of tool calls nor the list of saved rules tells you how many times a person was asked.

`vvoc explain permissions` reports static session rule counts only. To reduce a recurring prompt, start from an action and resource you actually observed. Check the applicable agent, session and project policies. Review a narrowly scoped change with the user, including a neighboring action that must remain protected. Don't infer consent from successful calls. VVOC doesn't record a second permission history.

## Native decision backend

Guardian defaults to the captured `fast` auxiliary model. To send bounded action and history context to the [globally selected decision provider](#idle-decisions) instead, merge these fields into `vvoc.json`:

```json
{ "guardian": {
  "decisionBackend": "native",
  "systemone": { "lowRiskThreshold": 0.95 }
} }
```

Both checks must pass: the low-risk predicate meets `lowRiskThreshold` (default 0.95) and the ordered risk score scaled to 0–100 is below `approvalRiskThreshold`. An unavailable route, timeout or malformed verdict leaves the request for manual review. Neither Guardian nor idle decisions require enabling the agent-facing `classify` tool. See [System One migration](migration.md#system-one) for legacy settings.

## `/context` inspector

Run `/context` inside an active session. Its bounded host-owned dialog has three tabs: **Overview**, **Tools**, and **MCP**. Use left/right arrows or `1`, `2`, and `3` to switch tabs and up/down to scroll long detail; the measured header remains visible on every tab. Top-line used/remaining values come from the latest assistant turn's provider-reported input, cache-read, and output token counts when OpenCode exposes them.

Overview category rows are provider-neutral estimates derived from observable native state: system instructions, skill catalog, loaded skills, tool schemas, user and assistant messages, tool calls and results, files, and the latest compaction summary. Percentages are always `estimated tokens / current model contextLimit`; if OpenCode does not expose a positive current limit, the percentage is shown as an em dash rather than using another denominator. Numeric percentages may exceed 100% when estimates drift, while visual bars clamp only their fill at 100%.

The Tools tab separates each observable current tool's persistent **schema** estimate from its active **history** estimate, call count, combined total, source, and percentages. When a schema catalog is unavailable, the row says `schema unavailable` and labels the history-only subtotal as `known total` rather than presenting a false zero. History includes only tool parts in the active context: the latest compaction summary and subsequent turns. The `skill` tool remains visible in detail, but its history belongs to Overview's `Loaded skill results` category so it is not double-counted.

The MCP tab lists the native MCP server inventory exactly as the host reports it — server name, `connected`/`pending`/`disabled`/`failed` status, and any server error — and groups registered external or plugin tools without a known owner under **Other external/plugin tools**. Tool namespace is only a registration hint, not authoritative MCP server provenance: instead of guessing ownership from names, vvoc discloses the registered tool catalog as `unavailable` or `partial` (with warnings) when the host cannot expose it, and unattributed tools stay unattributed.

The plugin does **not** claim to reconstruct the exact final provider request or provide provider-exact tokenization. Hidden provider transformations, plugin-added data, or otherwise unattributable content appears as `Unknown/provider-only`; when visible estimates exceed provider usage, the dialog reports estimation drift instead of forcing totals to match. Collection reads the selected session's location-scoped native state (messages, agents, skills, MCP server list, model metadata, compaction summaries) plus one read-only, versioned context-inspection RPC for the registered tool catalog and allowlisted policy, marks failed or mismatched reads explicitly as unavailable instead of empty, and issues no extra MCP requests.

The `context` vvoc plugin toggle defaults to enabled. Disable it with `vvoc plugin disable context`, then restart OpenCode.
