# Configuration and diagnostics

## Decision reports

`analytics decisions` alone triggers retrospective classification. It is enabled
by default and can send many masked exchanges to another provider at a cost.
Set top-level `"decisionAnalytics": false` to disable only this report's inference,
or `"decisionModel": false` to disable native decisions generally. A pinned
`decisionModel` is exclusive. Otherwise prefer the caller's provider, then the
first enabled decision model for this checkout. Local reports and SQL are independent.

## Configuration scopes

Mutating commands default to global scope for backward compatibility; add `--scope project` to write a project-local layer. Read and diagnostic commands accept `--scope global|project|effective`, where `effective` resolves in this order:

1. explicit env override (`VVOC_CONFIG` / `OPENCODE_CONFIG`, with `OPENCODE_CONFIG_DIR` selecting the native discovery root)
2. nearest project layer
3. global layer
4. built-in defaults when the command/runtime permits defaults

When both `opencode.json` and `opencode.jsonc` are present, OpenCode reads JSON
before JSONC. VVOC prefers an existing JSONC file for writes. Keep one managed
package registration across the two documents. If the pin is in the lower-priority
JSON file, move the entry **including its options** into JSONC before setup. This
check covers siblings, not separate installations at different directory levels.
A nearer `.opencode` directory
alone does not hide a parent `.vvoc/vvoc.json` during effective reads within
one repository. Explicit project reads and writes stay together at the nearest
setup layer. To edit an inherited profile, run the command at its root.

Canonical project-local paths:

```text
OpenCode config          → ./.opencode/opencode.json(c)
vvoc config              → ./.vvoc/vvoc.json
Managed agent prompts    → ./.opencode/agents/*.md
Managed skills           → ./.vvoc/skills/*/SKILL.md
```

Legacy root-level `./opencode.json` and `./opencode.jsonc` are not vvoc project layers. vvoc writes no `tui.json(c)`. The terminal UI reads its preferences from `cli.json` and can load vvoc through the server plugin inventory. The only `cli.json` setting vvoc updates is an existing managed package pin, as described below.

Global paths:

```text
OpenCode config          → $XDG_CONFIG_HOME/opencode/opencode.json
vvoc config              → $XDG_CONFIG_HOME/vvoc/vvoc.json
Managed agent prompts    → $XDG_CONFIG_HOME/opencode/agents/*.md
Managed skills           → $XDG_CONFIG_HOME/vvoc/skills/*/SKILL.md
Persisted data           → $XDG_DATA_HOME/vvoc/
Usage reports (read only) → $XDG_DATA_HOME/opencode/opencode.db
```

Native OpenCode 2.x discovers managed agent markdown from the `agents/` directory beside the config file, so vvoc writes `agents/*.md` there. Legacy pre-V2 `$XDG_CONFIG_HOME/vvoc/agents/*.md` files referenced by an inline `agents.<id>.system` are recognized as managed migration inputs: `vvoc sync` refreshes a managed file in place and reports user-owned inline sources without overwriting them.

## One pinned package in the native plugins array

OpenCode 2.x keeps one native config document per process. `opencode.json(c)` is loaded by the core/server plugin runtime and activates vvoc features such as model roles, Guardian, per-model edit routing, redaction, and web tools. The terminal UI process takes its own settings (tabs, keybinds, TUI-only plugin entries) from the native `cli.json`, and it also loads the TUI entrypoints of the plugins carried by the server inventory. vv-opencode uses that directly: the same pinned package entry (for example `@osovv/vv-opencode@X.Y.Z`) is registered once in the native `plugins` array, the host resolves its `./server` export for the server runtime and its `./tui` export for the terminal UI, and headless/server launches never load the UI module.

`vvoc install`, initial setup with `vvoc init`, and `vvoc sync` update the pinned base package
in the native `plugins` array as a string or `{ "package": …, "options": … }`.
They preserve comments, unrelated entries, settings and options. Malformed
entries fail without rewrite. Sync also replaces legacy `@osovv/vv-opencode/tui`
and older managed pins. OpenCode can migrate the V1 `tui.json(c)` plugin list
to `cli.json`. VVOC mirrors an existing managed client pin without adding
one or changing preferences. `doctor` and `status` warn about pin drift.

When the server plugin is registered and `vvoc.json` exists, `vvoc init --non-interactive`
validates the selected profile without migrating old VVOC settings. In global scope
it then adds the [Code Mode agents default](#opencode-built-ins) if unset
and appends built-in removals not covered by an exact or wildcard selector in
`opencode.json(c)`. This defaults-only write
refuses linked server files and aliases of `cli.json`. Project reruns skip this step.
Neither rerun updates server or client pins, agents, routing or managed files.
Use `vvoc sync` for those updates. Interactive init asks before repeating setup.

On supported hosts `sync` validates the planned V2 document and [backs up the
original](migration.md) before replacing it. Ambiguous V1 settings are refused.
Legacy `agents.<id>.system = {file:...}` references to managed prompts are
refreshed in place. User-owned inline systems are reported, not overwritten.

Example for the first 3.0 release candidate. Keep the exact package pin written by your installed CLI:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "default_agent": "vv-controller",
  "plugins": [
    { "package": "@osovv/vv-opencode@3.0.0-rc.1", "options": { "modelIntent": { "model": "vv-role:smart" } } }
  ],
  "agents": { "vv-controller": {} },
  "skills": ["./.vvoc/skills"],
  "providers": {},
  "permissions": {}
}
```

`plugins` is an array of package strings or `{package, options}` objects (plus `-target` removal directives); `agents` holds per-agent overrides while agent prompts live as discovered markdown; `skills` is a string array of discovery paths; `providers` carries patched provider/model objects; `permissions` carries host permission rules. There is no `plugin`/`agent`/`provider`/`command` singular key, no `small_model`, and no `tools` key.

Put `vv-role:*` references in the pinned package entry's `options.modelIntent`
(`model`, `smallModel`, `agents`). The verified host has no
`small_model` field and rejects role references as native model literals.
An explicit native model in the same document takes precedence over that intent.
The root `model` controls the server default, not an agent-specific choice.
If the referenced root role has no assignment, VVOC keeps using `roles.default`.
For example, `vv-controller` still uses `smart` unless it has its own override.
Set `agents.vv-controller.model` to a native selection or use
`options.modelIntent.agents.vv-controller` for another role.
For commands, use native `commands.<name>.model` selections. Inspection can
read legacy `modelIntent.commands`, but it does not set the command's model.

Role assignments live in `vvoc.json`. `vvoc role set` and preset application
edit only that file. For new sessions the runtime combines these assignments
with OpenCode intent to resolve a concrete `provider/model#variant` selection
such as `xiaomi/mimo-v2.6-flash#thinking`.

### Session families

A root, its subagents and forks share the root's `vvoc:settings` metadata. The first work that needs family policy records resolved roles and plugin toggles. Creating a tab or inspecting it does not freeze defaults. The recorded settings survive restarts and later config edits. Provider credentials and plugin details such as routing tables still come from live configuration.

A family changes only when you explicitly ask: run `vvoc session set --session <id>` with one of `--preset <name>`, `--role <id>=<model>` (or `--role unset:<id>`), `--plugin <name>=on|off`, or `--pull-defaults` (re-record the current defaults), or run `/vv-settings` in the OpenCode TUI with the same one-line actions (`preset <name>`, `role <id> <model>`, `role unset <id>`, `plugin <name> on|off`, `pull-defaults`) — with no argument it shows the current family settings.

OpenCode replaces the whole metadata object. VVOC checks the root again under a per-family lock, applies the change to fresh settings and merges unrelated fields before writing. Run the server, CLI and TUI as the same user with the same local `XDG_DATA_HOME` and PID namespace. Writers temporarily create `.family-<hash>.lock` under the VVOC data directory. They wait up to five seconds for contention and can reclaim a lock if the owning process is gone. A busy error is a reason to check for another writer and retry, not to delete a live lock. This does not serialize older clients, unrelated plugins or processes using another data home.

Applying a preset to a session updates only its listed roles. Existing session
metadata remains authoritative for recorded roles and current toggles. Old
orchestration profiles are ignored. File-based binding stores are left untouched.

## Strict schema, loud failures

Use [schema 4](../schemas/vvoc/v4.json). Plugin names are closed, and each plugin
accepts only its own settings. Role, preset, Guardian and toggle edits validate
the document before and after the edit, without writing unrelated runtime defaults.
Setup can create a missing config. For an incompatible document, follow the
[migration guide](migrate-to-v3.md) before syncing.

Setup validates a linked `vvoc.json` but does not refresh its target. Direct
edits such as `vvoc role set` require a regular, unlinked file or create a new
profile if none exists. Confirm the scope before running them. A changed
document is written privately and checked against the original before
replacement. Avoid concurrent edits; this is not a lock or a multi-file transaction.

The optional schema-v4 `web` section follows the same layer precedence and is omitted from generated defaults — see [Web tools](plugins.md#web-tools) for provider selection:

```json
"web": {
  "search": { "provider": "exa", "apiKey": "optional-exa-key" },
  "fetch": { "provider": "native" }
}
```

## Diagnostics never mutate

`vvoc doctor` reports problems separately from warnings. A missing, changed or
linked `session-graph.py` is a problem, not a warning.
See [verification after upgrade](migration.md#verify-the-result).

`vvoc status` and `vvoc doctor` report the installed OpenCode version, the supported window (`OpenCode supported range: >=2.5.1 <3.0.0`) and the verified host list, selected runtime/vvoc config paths, plugin registration, and validation problems without normalizing or rewriting files. `vvoc doctor` additionally warns when a managed agent prompt or managed skill body is stale relative to the installed package, when two `skills` entries resolve to the same real path, or when a permission rule uses a deprecated action such as `apply_patch`; those warnings do not change the exit code, while a missing `{file:...}` reference remains a problem.

If package installation succeeds but the follow-up sync fails, `vvoc upgrade` reports a partial upgrade. Sync is not a transaction: a migration may already have written a file and its timestamped backup. Check the reported paths, correct the remaining problem, then rerun `vvoc sync`.

Install, init, sync, and launch refuse a host outside the supported window before touching config. Guardian evaluates permissions through the native `permission.evaluate` hook, hashline edit refs must use current hash/context anchors, and sync writes current managed agents without deleting old pre-rename user or command entries.

## Deterministic local launch

Use `vvoc launch` to select the VVOC and OpenCode config sources for this run. This does not isolate native discovery or the filesystem:

```bash
vvoc install --scope project
vvoc launch --scope project -- run "hello"
```

`vvoc launch --scope project` is strict and non-mutating: if `.opencode/opencode.json` or `.vvoc/vvoc.json` is missing, it fails with a hint to run `vvoc install --scope project`. Launch pins `OPENCODE_CONFIG` and `VVOC_CONFIG` (plus the native `OPENCODE_CONFIG_DIR` discovery root when the selected config sits outside the default one) and never synthesizes missing files. `--scope effective` follows the layered lookup order, and `--scope global` uses the global config paths.

## Tools and skill discovery

To shorten the initial skill list sent to the provider, set `compactSkillDiscovery: true`
in the `plugins["context-management"]` object in `vvoc.json`. The default `true`
plugin toggle keeps [OpenCode's native listing](plugins.md#compact-skill-discovery).

New profiles use `plugins["edit-routing"]` for [per-model editor selection](plugins.md#edit-format-routing).
Use `@osovv/vv-opencode/plugins/edit-routing` for the standalone plugin.
The tool is still `hashline_edit`; don't rename permission rules.

## OpenCode built-ins

Global `vvoc install`, `vvoc init` and `vvoc sync` add these defaults to the server's
`opencode.json` or `opencode.jsonc`, including on existing installations:

```json
{
  "experimental": { "codemode_agents": true },
  "plugins": [
    "-opencode.prompt.identity",
    "-opencode.tool.image-generate",
    "-opencode.tool.video-generate",
    "-opencode.tool.automation",
    "-opencode.tool.classify"
  ]
}
```

The experimental flag enables OpenCode's `agent()`, `agent.start()` and `llm()` in
Code Mode. For parallel work that needs one combined result, a script can await
multiple `agent()` calls with `Promise.allSettled`. Each call can select an agent
and a `provider/model#variant` and incurs its own model usage. The native
`codemode-agents` skill explains the API. Use regular `subagent` for background
reports and follow-ups after the script ends. Set `experimental.codemode_agents`
to `false` to opt out; setup preserves either explicit value. This does not enable
`full_codemode`. Apply changes between sessions: the host's skill list can change.

The plugin entries hide model identity from the prompt and disable image generation,
video generation, automation and classification for all agents using that profile.
Project setup and `cli.json` mirroring do not add these defaults.

To turn a feature back on, **remove the leading minus**, e.g. change
`"-opencode.tool.automation"` to `"opencode.tool.automation"`. Deleting the entry
instead lets the next global install, init or sync restore the default. VVOC respects existing
selectors in that file, including `*` and namespace wildcards such as `opencode.tool.*`.

On an already configured global profile, `vvoc init --non-interactive` validates
the profile and adds only missing server defaults above. Use `vvoc sync` to refresh
package pins, managed presets, agents and skills. Existing routing rules stay yours.

## Background usage

For long tasks, [context management](plugins.md#context-management) provides a working directory outside Git and keeps earlier tool results stable between checkpoints. Tool checkpoints let an active turn continue without another user message. **Starting with 3.0.0-rc.5, enabled sessions can incur background charges after upgrade:** VVOC supplies model-aware defaults for native warming and automatically evaluates idle compaction. No setup is required. See [timing and opt-outs](plugins.md#automatic-cache-policy).

**Idle decisions are automatic.** If the session provider has no enabled decision model, VVOC can send [recent dialogue](plugins.md#idle-decisions) to another enabled provider and incur charges. In `vvoc.json`, set top-level `decisionModel` to `false` to disable native decisions, or pin an exact route such as `"typesafe/jev-latest"`. [Guardian](plugins.md#native-decision-backend) shares this selector only when `guardian.decisionBackend` is `"native"`; its default stays `fast`. See [migration instructions](migrate-to-v3.md) for old decision backends.
