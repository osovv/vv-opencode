# VV OpenCode

**Switch models without rebuilding your workflow.** VVOC is an opinionated, provider-agnostic coding agent harness for [OpenCode](https://opencode.ai/).

I built VVOC for my own daily work. I want to try a new model, change providers or move to another machine without starting over with my agents, prompts and tools.

[Why VVOC exists](docs/product/positioning.md) · [Product principles](docs/product/principles.md)

## What changes in OpenCode

- **Assign models by job.** Try a different model for code review by changing the `reviewer` role. Keep the same review prompt and leave the controller and worker on their current models.
- **Delegate a problem or a specific fix.** `vv-worker` can choose an approach within the agreed boundaries. It reports changes, checks and obstacles in the requested format. `vv-reviewer` independently checks the change without fixing or accepting it.
- **Match editing tools to the model.** One model can apply patches while another replaces exact strings, even when both use the same provider.
- **Continue long tasks.** Ask “Refresh the session workspace, compact and continue.” [`vvoc-refresh-workspace`](templates/skills/vvoc-refresh-workspace/SKILL.md) guides the agent to keep current decisions and the next step in `state.md`, with links to details. A refresh alone doesn't request compaction. Between checkpoints, VVOC leaves earlier tool results intact so the provider can reuse the cached prompt prefix.
- **Review how a task went.** Ask where agents needed your input, compare reported costs across models or check how much context the next few turns used after a summary.

## Install VVOC 3.0

**Already using VVOC?** Back up global and project profiles and start with the [migration prompt](https://github.com/osovv/vv-opencode/blob/main/docs/migrate-to-v3.md). An upgrade can install the new CLI before sync rejects an incompatible profile.

**Upgrading from an earlier RC?** Replace `vv-implementer` with `vv-worker` in assignments, permissions and agent overrides before delegating again. There is no alias. The optional model role is still `implementer` and falls back to `default`. Sync retires recognized, unreferenced stock copies. Inspect any skipped files and transfer your customizations manually.

Global setup makes `vv-controller` the default agent. Unless you override the defaults, it enables Code Mode agents, hides model identity and disables built-in image generation, video generation, automation and classification. Guardian can approve low-risk actions automatically.

**Check provider access before you start.** VVOC does not filter secrets from messages, files or command output. Guardian, idle assessments and requested history analysis can send excerpts to another provider without a separate prompt. Cache warming, idle assessments, workspace preparation and summaries can incur charges while you're away.

For a new global installation of the release candidate, use [Bun](https://bun.sh/) and stable OpenCode `>=2.5.1 <3.0.0`. Compare `opencode --version` with the [verified hosts](src/hosts.json).

```sh
bun add -g @osovv/vv-opencode@rc
vvoc install
vvoc doctor --scope global
vvoc role list
```

Review warnings and confirm your provider supports the selected models before starting a new session. `doctor` does not test your provider account.

## Configuration

For project-only setup, use `vvoc install --scope project` instead of `vvoc install`. Run `vvoc status --scope effective` to locate the active files. Keep the `$schema` URL in `vvoc.json` for editor help and suggested values. Use `vvoc --help` to find commands and `vvoc role set --help` to see how to change an assignment.

Pin `decisionModel` to a trusted `provider/model` or set it to `false` to disable native decisions. This does not disable Guardian's default `fast` route or cache warming. For manual approvals, disable the Guardian plugin before starting a new session. To stop warming, set `warming: false` in `opencode.json`.

### Reading pages and making HTTP requests

Use `web_fetch` to read public pages and documentation through the configured VVOC provider. Use Code Mode `fetch()` for local services, APIs, raw responses and scripted processing. VVOC never redirects these HTTP requests to a reading provider. The permissions are separate: `web_fetch` for the VVOC tool and `webfetch` for native HTTP, even on OpenCode 2.7 where the standalone `webfetch` tool is gone.

OpenCode 2.7 uses `opencode_api` for `opencode://` requests. Stock VVOC subagents deny independent session creation, prompting and interruption. Workers, reviewers and reflectors also deny API writes; Guardian denies all `opencode_api` calls. These rules do not sandbox shell commands. If you manage agent permissions yourself, compare your rules with the [stock profiles](templates/agents).

### Cache usage

OpenCode 2.7 displays the cache percentage in the prompt footer. VVOC no longer adds a second percentage or provides a fallback on older hosts. `plugins.analytics` controls the VVOC version marker on prompts, not the footer or history reports.

Since OpenCode 2.6.5, Code Mode `llm()` charges usage to its parent without creating a message. `vvoc analytics cache-hit-rate` counts assistant and compaction messages, not these calls. Use native totals for overall usage; don't add the two figures.

### Idle compaction and workspace notes

VVOC enables automatic warming and idle compaction only on [verified host versions](src/hosts.json). On other supported versions, `vvoc doctor` warns that these features are inactive. OpenCode's own schedules are independent.

Before an eligible idle summary, VVOC gives the session agent one turn to save work that would be expensive to reconstruct. It skips this turn if `state.md` was just updated, the private workspace is unavailable or less than three seconds remain in the estimated cache window. The agent can leave notes alone or use `vvoc-refresh-workspace` to update top-level Markdown notes in its own workspace. Existing permissions still apply. The synthetic turn may appear in session history. New user activity cancels the pending checkpoint, not a file operation already underway.

**Preparation can cost more than the summary saves.** VVOC allows up to five model steps, requests at most 2,048 output tokens per step and stops admitting preparation work after one minute or shortly before the preparation turn's estimated cache expiry, whichever comes first. It rechecks cache reads before requesting the summary. These limits do not cap the bill. To disable both preparation and idle summaries, set `plugins.context-management.idleCompaction` to `false` in `vvoc.json`.

[Contributing](CONTRIBUTING.md) · [Releases](https://github.com/osovv/vv-opencode/releases) · [MIT License](LICENSE)
