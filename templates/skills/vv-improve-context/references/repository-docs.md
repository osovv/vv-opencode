# Repository prose: what job does this passage do?

A long runbook that an operator opens during recovery has a different cost from one sentence loaded on every edit. Review the **passage**, not its extension. Name the reader, the question they came to answer, how they find it, and whether it describes current behavior, a proposal, a released version or a past decision. If part of the text is injected as standing guidance, also assess that part as standing instructions.

## Choose the structure from the reader's task

| Reader's question | What to write or preserve | What to verify |
|---|---|---|
| “How do I get my first working example?” (README entry or tutorial) | A known starting state, shortest working path, and a visible result. Route advanced variants elsewhere. | Try the example in its intended environment or fixture. Can a newcomer tell success from an empty or failed run? |
| “How do I do or recover from X?” (how-to or runbook) | Trigger, prerequisites/permissions, steps in execution order, success signal, and the stop or recovery decision where a mistake matters. | Walk a normal case and an applicable exception. Validate non-destructively; a production command in a document is not permission to run it. |
| “Which value or behavior is supported?” (reference or generated API page) | Exact meaning, units/defaults, applicable version and exceptions. Give an example where two similar cases behave differently. | Compare with the authoritative schema, help or test for **that version**. Fix a generator or docstring at its source, not the generated output. |
| “Why this design, or what must become true?” (architecture note, ADR or spec) | For a decision, retain constraints, alternatives and consequences; for a spec, distinguish intended behavior from shipped behavior. Preserve status and supersession links. | Compare claims about *today* with current contracts. Earlier rationale can remain correct after the code changes. A mismatch with an approved target may be an implementation gap, not stale prose. |

A page can serve more than one job. Split only if readers need independent routes or different owners must update it. Keep a working tutorial intact when its ordered repetition is what teaches the task.

## When the input is a pile of notes

Take the passages relevant to the task and separate observed facts, adopted decisions, temporary workarounds and open questions. Compare facts with their owners; for a proposed rule, look for a decision, not just a mention. Put verified instructions where their reader would look. Preserve the source of a decision when its reason or historical scope matters.

For example: “During rollout v1 clients needed the old header. Maybe remove it next week.” That records an observation and a suggestion, not a deadline or permission to remove support. Check the supported client range. If v1 is still supported, record the condition in the compatibility guide; if retirement is undecided, bring the question to the maintainer. Do not turn either sentence into a permanent rule for every edit.

## Pick a disposition, not a word target

- **Keep or add** the knowledge code cannot supply: why a fallback exists, which operator owns a decision, or what a business term excludes. “No read this week” says nothing about a yearly recovery procedure.
- **Correct or reroute** a stale claim at the maintained source. From a changed implementation, search for the old name or behavior in examples and linked guides. If several documents copy the same volatile fact, keep one owner and route the other readers there; check incoming links and anchors before moving anything.
- **Enforce** a recurring mechanical invariant with a type, test or lint that runs at the appropriate boundary. Keep human-facing instructions on how to recover. A test does not teach a first-time user the workflow, and a test for the presence of a sentence does not enforce the behavior it describes.
- **Archive or remove** only after identifying replacements, readers and dependencies (onboarding links, package contents, setup tooling, historical or approval records). Distinguish “superseded for new work” from “safe to delete”. If ownership or policy is unresolved, record a decision for the maintainer.

## Worked review: one paragraph, three decisions

Suppose a setup guide says: “Run `tool init`. The default timeout is 10 seconds. Don't edit the generated settings.” The public CLI contract for the guide's stated release now calls the command `tool setup`. The schema owns the default. Operators still need to know where to fix invalid settings.

1. **Correct** the example to `tool setup` and name the observable success result from a disposable fixture. If only the unreleased branch renamed it, leave the released instructions alone or label the version.
2. **Link or keep** the timeout. In a setup guide that does not use it, link to the configuration reference. In an offline operator reference the value may belong inline; check it against that release's schema.
3. **Separate prevention from repair.** If the project must reject manual changes to generated settings, propose a check that rejects a hand edit but accepts regeneration. Keep the instruction naming the editable source and regeneration procedure. Do not remove the warning until the replacement works and readers can find the repair.

The finding should say which reader would otherwise make which wrong decision. Cite the passage and its owning evidence; validate the route from the reader's entry point. Whether a shorter version improves model performance is a separate, untested claim unless measured.

Design sources (optional): [Diátaxis](https://diataxis.fr/) distinguishes reader needs; [OpenAI Agents SDK docs-sync](https://github.com/openai/openai-agents-python/blob/main/.agents/skills/docs-sync/SKILL.md) checks code against docs in both directions. Neither requires imposing a new directory layout on an existing project.
