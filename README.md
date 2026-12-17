# @osovv/vv-opencode

**VVOC gives you a ready-to-use coding agent for OpenCode and matches tools to your models.** Discuss the design with one agent, then let it implement the change or bring in other models for implementation and independent review.

<p>
  <a href="https://www.npmjs.com/package/@osovv/vv-opencode"><img src="https://img.shields.io/npm/v/%40osovv%2Fvv-opencode?style=flat&label=npm&color=blue" alt="npm"></a>
  <a href="https://github.com/osovv/vv-opencode/actions/workflows/ci.yml"><img src="https://github.com/osovv/vv-opencode/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/osovv/vv-opencode/releases"><img src="https://img.shields.io/github/v/release/osovv/vv-opencode?style=flat&label=release" alt="release"></a>
  <a href="https://github.com/osovv/vv-opencode"><img src="https://img.shields.io/github/stars/osovv/vv-opencode?style=flat&color=yellow" alt="stars"></a>
  <a href="https://bun.sh"><img src="https://img.shields.io/badge/runtime-bun-%23f9f9f9?style=flat&logo=bun" alt="bun"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/osovv/vv-opencode?style=flat&color=green" alt="MIT"></a>
</p>

The `vvoc` CLI sets up nine server plugins, a TUI extension and two OpenCode-specific skills. Work directly from a conversation, supply a plan or bring your own workflow. No external skill collection is required. See [what VVOC adds to OpenCode](docs/product/positioning.md).

Run `vvoc inspect <sessionID>` or open `/context` and press **4** to [inspect context](docs/plugins.md#inspect-context). Inside an OpenCode shell tool, `vvoc inspect --json` uses `OPENCODE_SESSION_ID`. Compare recent prompt and cache counts, see estimated instruction sources, and check which tools VVOC observed for the last model.

For long tasks, [context management](docs/plugins.md#context-management) provides a working directory outside Git and keeps earlier tool results stable between checkpoints. Tool checkpoints let an active turn continue without another user message. **Starting with 3.0.0-rc.5, enabled sessions can incur background charges after upgrade:** VVOC supplies model-aware defaults for native warming and automatically evaluates idle compaction. No setup is required. See [timing and opt-outs](docs/plugins.md#automatic-cache-policy).

> This guide describes VVOC 3.0. Check the current npm tags before installing.
> Coming from [2.14.2](https://github.com/osovv/vv-opencode/tree/v2.14.2)?
> Read [what changes when upgrading](#upgrading-from-vvoc-2x-to-30).

## Quick start

Use Bun and a supported OpenCode 2.x host. Check the host you already have with
`opencode --version`. To install the verified host on a new machine:

```bash
bun add -g @opencode/cli@2.5.1
```

Choose **one** channel for a new installation:

| Channel | Install |
|---|---|
| Stable | `bun add -g @osovv/vv-opencode@latest` |
| Release candidate | `bun add -g @osovv/vv-opencode@rc` |

Then run:

```bash
vvoc install
vvoc version
vvoc doctor --scope global
```

Check the version against `npm view @osovv/vv-opencode dist-tags --json`. Look for
`Doctor: ok` and review any warnings. Installation sets `vv-controller` as the default agent.
Start a fresh OpenCode session to try it. OpenCode loads the [controller prompt](docs/agents.md)
directly. If you supply your own prompt, VVOC no longer fills in missing sections.

### Upgrading from VVOC 2.x to 3.0

**Before upgrading, [migrate your profiles](docs/migrate-to-v3.md).** This build
requires `vvoc.json` version 4, including for users of 3.0.0-rc.7 and earlier.
Setup refuses incompatible files instead of rewriting them. Back up both scopes
before updating; `vvoc upgrade` can install the CLI before sync reports an error.
Use `vvoc sync --scope project` in each project with its own installation.

- VVOC no longer provides `vvoc lint`, Spec Guard or eleven portable skills.
  Existing files stay in place. Check for old skill copies that could shadow new ones.
- VVOC manages `vvoc-usage-analytics` and `vvoc-project-session-history`.
  The history skill includes read-only SQL examples for retrospectives. Ordinary recaps do not invoke decision models.
  You install and update other skills separately.

[Migration and rollback](docs/migration.md) · [Release notes](https://github.com/osovv/vv-opencode/releases)

## Why vv-opencode?

- **Accountable delegation** — `vv-implementer` carries out an agreed design and `vv-reviewer` checks requirements and code independently. Neither delegates further by default. The controller owns acceptance. [Migrating older agent profiles](docs/migration.md#working-agents)
- **Portable model choices** — agents reference roles like `vv-role:smart` and `vv-role:fast`; you map roles to concrete models per machine or project and switch stacks with one preset command.
- **Per-model editing** — new routing tables use DeepSeek-style file arguments for DeepSeek, OpenCode's own editor selection for GPT and Codex, and native `edit` for Kimi, Qwen and GLM. [Override a family or a single model](docs/plugins.md#edit-format-routing) without changing providers.
- **Provider-neutral web tools** — agents use `web_search` and `web_fetch` with Exa, Brave, Z.AI, DeepSeek, native retrieval, or Spider. Native retrieval checks `web_fetch` permission for the initial URL and each redirect before contacting that destination.
- **Long-run safety** — Guardian can auto-approve routine low-risk permissions. Redaction masks configured credential patterns, not every possible secret.
- **Reproducible setup** — `vvoc install` / `vvoc sync` refresh the native integration on any machine or project.

---

## You just talk to OpenCode normally

Ask for the outcome you want. `vv-controller` follows the applicable approvals and boundaries without requiring a particular plan format:

```text
> Rename this field and update its tests.
→ handled directly

> Why does auth occasionally return 401 after a token refresh?
→ root-cause investigation first → targeted fix → verification

> Apply the approved plan in docs/access.md. Have a separate reviewer check the result.
→ follow the supplied plan, verify the changes and collect the review

> Review this diff for regressions. Do not edit anything.
→ report findings only
```

## Configuration

Usage reports now read OpenCode directly. `vvoc analytics cache-hit-rate` and
`vvoc inspect --tree --group-by model` use local OpenCode 2.x SQLite data, not a
separate VVOC log. Old JSONL files are neither read nor removed. The optional
`analytics` toggle controls the live cache indicator and a `vvocVersion` label
on new user prompts, not access to existing history. See [coverage and version limits](docs/plugins.md#cache-hit-rate-analytics).

`vvoc install` and `vvoc sync` default to global scope. Add `--scope project` to
configure the current project. `vvoc status --scope effective` shows which sources
are in use. The CLI version, OpenCode host window and `vvoc.json` schema version are
independent. VVOC uses schema v4 and requires stable OpenCode `>=2.5.1 <3.0.0`.
Upgrade older OpenCode installations before running setup. Newer stable 2.x versions
outside the [verified list](src/hosts.json) run with a warning. VVOC's automatic
warming and idle compaction require the newest verified host. `vvoc status`
and `vvoc doctor` warn when the installed version disables those features.

```text
                         Global (default)                    Project
VVOC settings            ~/.config/vvoc/vvoc.json            .vvoc/vvoc.json
OpenCode settings        ~/.config/opencode/opencode.json    .opencode/opencode.json
```

To shorten the initial skill list sent to the provider, set `compactSkillDiscovery: true`
in the `plugins["context-management"]` object in `vvoc.json`. The default `true`
plugin toggle keeps [OpenCode's native listing](docs/plugins.md#compact-skill-discovery).

New profiles use `plugins["edit-routing"]` for [per-model editor selection](docs/plugins.md#edit-format-routing).
Use `@osovv/vv-opencode/plugins/edit-routing` for the standalone plugin.
The tool is still `hashline_edit`; don't rename permission rules.

Setup validates the selected VVOC profile before writing. Sync preserves valid
`vvoc.json` symlinks and leaves their targets unchanged. Project setup can still
mirror an existing global `cli.json` pin. The [migration guide](docs/migrate-to-v3.md)
lists retired settings, plugin exports and controller policies.

`install`, `init` and `sync` share setup checks and the same registration and asset
order. A configured noninteractive `init` still leaves existing pins alone. Unknown
agent prompts and edited skills are skipped even with `--force`; a managed marker
alone doesn't establish ownership. Review skipped paths before replacing a local copy.
Use regular files for the native OpenCode server and CLI configs. Setup refuses
symbolic and hard links there; the linked `vvoc.json` sync policy above is separate.

After backup, native OpenCode migrations [stage a private replacement](docs/migration.md#config-replacement)
and recheck the original before renaming. On POSIX, the OpenCode file must be
owned by you and writable by you.

When converting OpenCode V1, `vvoc sync` moves root, small-model and agent
roles into the VVOC plugin's `options.modelIntent`. Command models need native
`provider/model` selections. This does not migrate `vvoc.json`.
If `vvoc sync` reports [competing V1 and V2 settings](docs/migration.md#mixed-opencode-settings)
in `opencode.json(c)`, consolidate the listed keys and rerun sync. For example,
`plugin` and `plugins` require a manual choice even if the lists match.

### OpenCode built-ins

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

## Documentation

- [Configuration, overrides and diagnostics](docs/configuration.md)
- [Agents, review and native skills](docs/agents.md)
- [Model roles and presets](docs/model-roles.md)
- [Editing, secrets, analytics, Telegram, web tools and TUI](docs/plugins.md)
- [OpenCode host compatibility](docs/host-updates.md)
- [Session family settings](docs/configuration.md#session-families) · [Runtime audit and measurements](docs/runtime-audit.md)
- [Development and verification](CONTRIBUTING.md) · [Releases](docs/releases.md)

Reading the npm package offline? The [full guides on GitHub](https://github.com/osovv/vv-opencode/tree/main/docs) are maintained separately from the installed runtime.

## CLI at a glance

| Command | Purpose |
|---|---|
| `vvoc init` | Guided setup; pass `--non-interactive` to skip prompts |
| `vvoc inspect [sessionID]` | Read context evidence with `--json` or `--section context\|system\|tools\|cache\|changes`. Use `--section history [--top 10]` for active tool estimates or `--tree` for native subtree usage. Add [`--group-by agent\|model\|provider`](docs/plugins.md#inspect-the-session-tree) to compare recorded steps with tree totals. |
| `vvoc inspect diff [sessionID]` | Compare the last two reported prompts and cache counts. Show [intervening history estimates](docs/plugins.md#compare-recent-prompts) and independent hook changes. Accepts `--json`. |
| `vvoc explain [topic]` | Compare selected, recorded and observed session settings. Topics: `model`, `agent`, `config`, `tools`, `permissions`. Accepts `--session <id>` and `--json`. |
| `vvoc install` | Non-interactive setup and scaffolding |
| `vvoc sync` | Refresh native plugins/agents/skills registrations, prompts, skills, config |
| `vvoc launch` | Launch OpenCode with deterministic runtime and vvoc config sources after a host-window preflight |
| `vvoc status` | Show current installation state, including the installed OpenCode version against the supported window and combined-package registration |
| `vvoc doctor` | Diagnose OpenCode version/window/runtime/vvoc setup problems and warn about stale managed prompts/skills, duplicate skills roots, and deprecated permission actions (exits non-zero on problems) |
| `vvoc config validate` | Validate canonical `vvoc.json` |
| `vvoc role list\|set\|unset` | Manage model role assignments |
| `vvoc preset list\|show\|<name>` | Inspect or apply named presets |
| `vvoc session set` | Change a family’s preset, role or plugin toggle, or pull defaults. Local writers coordinate through the [shared data home](docs/configuration.md#session-families). |
| `vvoc guardian config` | Print or write the guardian section |
| `vvoc plugin list` | List configured OpenCode package entries, removal selectors and VVOC toggles |
| `vvoc plugin enable\|disable` | Toggle a vvoc-managed plugin on or off |
| `vvoc patch-provider stepfun-ai\|codex\|deepseek\|alibaba\|zai\|xiaomi\|all` | Patch OpenCode providers; `codex` adds real gpt-5.5/5.6/6 models with effort variants (also accepts `openai`), `deepseek`/`alibaba`/`zai`/`xiaomi` add `#variant` suffixes on real models, `stepfun-ai` sets the StepFun `.ai` baseURL, `all` patches every provider at once |
| `vvoc completion` | Install Bash, Zsh or Fish completions. Bash and Fish respect `XDG_CONFIG_HOME`. |
| `vvoc telegram status\|log` | Diagnose the Telegram bridge (config, token, topics) and print the tail of its plugin log |
| `vvoc upgrade` | Upgrade the global package and run follow-up sync; sync failure or an out-of-window host exits non-zero with best-effort method-aware host guidance |
| `vvoc analytics cache-hit-rate` | Read the cached share of local OpenCode message input, with separate step coverage. [Definition and sources](docs/plugins.md#cache-hit-rate-analytics). |
| `vvoc analytics sessions --json` | Local checkout tree, chronological episodes and candidate count. Page with `--offset N --page-size N` (1–500). |
| `vvoc analytics compactions --json` | Compare input before and after checkpoints and cache use in the next three recorded steps. [Scope and limitations](docs/plugins.md#compaction-analytics). |
| `vvoc analytics path` | Print the project research directory without creating it. Worktrees can share artifacts, not report scope. |
| `vvoc analytics decisions --json` | Rank possible requests for a user decision, not findings or approvals. One potentially billable request per eligible exchange. |
| `vvoc version` | Print installed version |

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

**Idle decisions are automatic.** If the session provider has no enabled decision model, VVOC can send [recent dialogue](docs/plugins.md#idle-decisions) to another enabled provider and incur charges. In `vvoc.json`, set top-level `decisionModel` to `false` to disable native decisions, or pin an exact route such as `"typesafe/jev-latest"`. [Guardian](docs/plugins.md#native-decision-backend) shares this selector only when `guardian.decisionBackend` is `"native"`; its default stays `fast`. See [migration instructions](docs/migrate-to-v3.md) for old decision backends.

Guardian duration overrides use positive whole milliseconds. Both `--timeout-ms` and `--review-toast-duration-ms` reject zero, negative, fractional, missing, or malformed values:

```bash
vvoc guardian config --print --timeout-ms 30000 --review-toast-duration-ms 5000
```

## License

MIT — see [LICENSE](LICENSE).
