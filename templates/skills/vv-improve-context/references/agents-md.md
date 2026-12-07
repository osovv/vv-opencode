# AGENTS.md: what belongs in the agent's starting context?

For each instruction, finish this sentence: **“When doing X here, the agent needs Y before it can choose Z.”** If you cannot name the decision, look for a consumer or a failure before proposing more text.

## Fill an empty file from the project, not a template

1. Establish where the file applies. Check the host's discovery/configuration, existing parent and package instructions, and whether the file is generated or mirrored. A filename alone does not establish what is injected or which rule wins. Edit the owning source, not a managed copy.
2. Start with the project's purpose if it changes how to approach the work. Add the unusual entry point, command or convention a contributor needs before making the first meaningful edit. Verify identifiers against the checkout. Skip headings for which there is nothing project-specific to say.
3. Keep an unexpected, project-wide constraint inline if the agent must know it **before acting**. For a task-specific procedure, give the trigger, exact destination and reason to open it. For a package-only rule, use the narrowest instruction scope the host actually delivers. If nested delivery is uncertain, provide a conditional route from a known entry point.

Illustration, not a starter file to install. Suppose these paths and policies have been verified:

```markdown
# Billing SDK
Public client types come from the API schema; edit `schema/api.yaml`, not generated clients.
When changing a public response field, follow `docs/compatibility.md` for the compatibility check.
Publishing requires release-owner approval.
```

The first line of guidance prevents an edit at the wrong layer. The second gets a schema author to the right check without assigning a compatibility review to someone fixing a typo. The third preserves a permission boundary; shortening the file is not grounds to hide it.

## Review an existing file

| If a passage… | Smallest useful edit |
|---|---|
| Says “Before every edit, read the release manual” | If the manual applies only to release preparation, write “When preparing a release, use `docs/release.md` for the sign-off sequence.” Confirm that this narrower trigger preserves the actual policy. |
| Copies a changing list of versions, flags or directories | Point to the manifest, help command or index **if the reader can get the needed answer there**. Keep the exception or rationale that the lookup does not reveal. |
| Lists every build script | Keep the non-obvious choice, e.g. “For a single adapter change, use the adapter contract suite”; put invocation details at their maintained owner. A verified short command may be cheaper than a chain of pointers. |
| Repeats a rule differently from a package file | Compare scope, exceptions and approval boundaries before merging. “Required for releases” and “optional for local previews” can both be true. If two owners disagree for the same case, ask which policy should govern it. |

On a recurring pass, start with what changed **outside** this file. If CI renamed a gate, search the standing instructions for the old name even if nobody edited them this week. Check that the replacement runs the same check in the stated working directory; a command with a similar name is not necessarily a substitute.

**Acceptance:** walk a relevant task and an unrelated neighbor. Can the first reach the current procedure from its actual entry point? Can the second skip it? Check the link/anchor, command and critical exceptions. A successful lookup establishes reachability, not that every model will follow the pointer. Concision is a default, not a line quota; zero edits is valid.

Design sources (no network needed to use this guide): [Matt Pocock on AGENTS.md](https://www.aihero.dev/a-complete-guide-to-agents-md) for conditional pointers; [Anthropic's claude-md-improver](https://github.com/anthropics/claude-plugins-official/blob/main/plugins/claude-md-management/skills/claude-md-improver/SKILL.md) for checking currency and proposing targeted diffs. Host-specific Claude discovery and numeric quality grades are not assumed here.
