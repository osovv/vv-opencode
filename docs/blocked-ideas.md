# Blocked Ideas

Date: 2026-04-20
Project: `@osovv/vv-opencode`

This file tracks ideas worth revisiting later that are blocked by OpenCode core, plugin APIs, or SDK/runtime limitations, and preserves the outcome when a blocker is later removed.

## How To Use

- Add new blocked ideas at the top.
- Capture the desired behavior, the exact blocker, and what would need to change upstream.
- When upstream capabilities remove a blocker, mark the entry `unblocked`, record the re-evaluation date and evidence, and retain any remaining limitations.
- Keep entries concrete enough that a future session can quickly re-evaluate them.

## Entry Template

### Idea: `<short-name>`

Status: blocked
Date: YYYY-MM-DD
Owner: vvoc

Desired behavior:

Why we want it:

Current blocker:

What would unblock it:

Notes:

## Entries

### Idea: builtin `websearch`/`webfetch` provider override

Status: blocked on feature parity
Date: 2026-12-14
Owner: vvoc

Use OpenCode's provider registry instead of owning separate web tools when
it can carry the full [VVOC web contract](plugins.md#web-tools).

On 2.5.1 a local fake provider registered via `ctx.websearch.transform` was
visible in the provider list. Posting `query`, `providerID`, `count: 3` and
`freshness: "week"` returned HTTP 200, but the provider saw **only `query`**.
The [registry call](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/websearch.ts#L203-L210)
confirms this. Registration alone does not preserve the requested result count,
recency filters or per-family provider routing. No paid provider was used.

The native [webfetch implementation](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/tool/plugin/webfetch.ts#L168-L174)
rejects non-text bodies. VVOC also serves PDFs and images and supports additional
fetch providers. Revisit search and fetch separately when both request options
and returned content can pass through without loss. A real-host probe must
observe the provider input and model-facing result, not just registration.

### Idea: `/btw` side-question command

Status: unblocked
Date: 2026-04-20
Re-evaluated: 2026-08-03
Owner: vvoc

Desired behavior:

Provide a Claude-Code-like `/btw "question"` command in OpenCode sessions for quick side questions.

Why we want it:

Keep short contextual questions out of the main conversation while still letting the user ask about what the agent already knows.

What changed:

Modern OpenCode 1.18.x exposes a TUI plugin API that is sufficient to implement the side-question workflow without changing OpenCode core. A TUI plugin can register `/btw`, read the active session's messages and parts, render an overlay through the top-level app slot, create and prompt a separate temporary session asynchronously, deny all tools, and delete that session when the overlay closes.

This supports the important user-facing behavior:

- access to a bounded snapshot of the exposed current session context
- no tool access
- no additions to the parent conversation history
- ephemeral overlay-style answer instead of a normal transcript turn
- ability to run independently while the main turn is still running

Remaining limitations:

- The stable OpenCode release does not yet include a native `/btw` command.
- A standalone plugin can snapshot the exposed session messages and tool parts, but it cannot reliably reuse the parent's exact model-visible system/instruction prefix or provider prompt-cache prefix.
- The practical implementation uses a temporary child session that exists in OpenCode storage until the plugin deletes it, while keeping the parent transcript unchanged.

Exact Claude Code parity would benefit from the narrow side-question endpoint proposed by upstream PR `#21002`, which reuses canonical parent context without adding the question or answer to session history.

Supported implementation direction:

- Add `/btw` to the existing `@osovv/vv-opencode/tui` module alongside `/context`.
- Open a dismissible overlay, snapshot bounded parent context, and run a tool-free `promptAsync` request in a temporary child session.
- Abort and delete the temporary session on cancellation or close so the parent session and its queue remain untouched.

Notes:

- The native OpenCode feature request remains open and is currently labelled for the 2.0 line.
- PR `#21002` is the active native proposal; PR `#18635` was an earlier closed background-session implementation.
- Community TUI plugins such as `opencode-mini-session`, `opencode-sidechat`, and `opencode-bytheway` demonstrate that overlay and temporary-session variants work on current OpenCode releases.
- Relevant upstream links:
  - `https://github.com/anomalyco/opencode/issues/16992`
  - `https://github.com/anomalyco/opencode/pull/21002`
  - `https://github.com/anomalyco/opencode/pull/18635`
