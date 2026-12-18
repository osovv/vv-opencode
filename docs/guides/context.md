# Managing context

Open `/context` to see what's taking up space. **Overview** estimates the breakdown, **Tools** separates tool definitions from past results, **MCP** shows server status and **Inspect** shows what VVOC observed. These estimates aren't an exact copy of the provider request.

## Continue a long task

Ask the agent to save the goal, decisions and next steps in `state.md` before a checkpoint. Each session has its own workspace, normally under `~/.local/share/vvoc/workspaces/`. Notes survive restarts and session deletion. Keep secrets out and remove files you no longer need.

VVOC leaves earlier tool results intact to preserve the prompt prefix. When the window fills, the agent can request a checkpoint and continue after OpenCode summarizes the conversation. A request isn't a completed summary. To compact manually, use `/compact`.

## Background usage

Even while you're away, OpenCode can send requests to keep a prompt cached. VVOC can also assess whether a summary might save tokens when you return. **Both can incur charges.** To turn them off independently:

| Stop | Setting |
|---|---|
| Cache warming | `warming: false` in `opencode.json` |
| VVOC idle summaries and their model assessments | `idleCompaction: false` inside `plugins["context-management"]` in `vvoc.json` |

If the plugin entry is `true`, replace it with `{ "enabled": true, "idleCompaction": false }`. If it's already an object, edit just that field. OpenCode's own automatic compaction is separate.

## Decision models

By default, VVOC can send recent dialogue to a decision model to assess an idle session. It prefers the session provider but can use [another provider](../plugins.md#provider-trust) without a separate prompt. Excerpts can contain secrets.

Set `decisionModel` in `vvoc.json` to an exact `provider/model` to prevent fallback, or `false` to disable native decisions. This also affects [native Guardian](../plugins.md#guardian) and retrospective classification. It doesn't disable warming, ordinary compaction or Guardian's `fast` model.

To disable only retrospective classification, set `decisionAnalytics` to `false`. You can still [review local usage](analytics.md).
