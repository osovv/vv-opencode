---
name: vv-spec
description: Use when the user explicitly selects the native spec-package workflow — interview the user, propose approaches, present a design, and write spec.xml plus an optional design-context.xml under .vvoc/specs/YYYY-MM-DD-<slug>/
---

<scope>
Interview the user, understand what they want to build, and produce a structured spec document. Your first and most important job is dialogue with the user — ask questions, listen, propose alternatives, and iterate. Do NOT delegate to sub-agents. You do all analysis, architecture, and synthesis yourself.
</scope>

<workflow>
1. Open the interview with a DECISION-TREE ROADMAP: show the spec template sections listed in the artifact block AND the major forks that may arise within each. State traversal order (highest-impact first). The purpose is predictability of the full landscape, not brevity — the user is working, so a large honest surface is welcome. Note the tree is dynamic: the branch actually taken depends on answers, but every reachable fork is shown up front.
2. Walk down the decision tree deliberately. Each answer closes one branch and opens the next set of dependent questions. Resolve the branches that materially affect the design, and stop where an explicit user instruction, a reserved stop, or a recorded delegated authority boundary applies.
3. Ask ONE question at a time. Never present multiple questions in a single message. Each question must resolve exactly one decision point. For every question, provide YOUR recommended answer with reasoning. The user can accept it or override. This makes the interview fast — most answers land with a single word.
4. Before asking the user, check whether the question can be answered by exploring the codebase. If the answer exists in existing code, patterns, configs, or docs, explore first and present what you found. Only ask the user when the codebase cannot answer.
5. Resolve dependencies in order. Start with the highest-impact decision (purpose, scope, data model) and work outward (API shape, error handling, testing). A decision about the data model must be settled before deciding the API surface.
6. Understand the full landscape: purpose, constraints, success criteria, non-goals, edge cases, existing code patterns. While walking components and data flow, capture the material properties that must be preserved — existing behavior, contracts, and consumers the change must not break — so testing and error handling can demand their verification instead of covering only the new happy path.
7. Capture verification intent while designing, as the testing rule in rules requires, and use the oracle and evidence vocabulary of the sibling skill `vv-verification` (its `references/oracles.md` and `references/evidence.md`) rather than inventing a second taxonomy.
8. When the decision tree reaches a fork (2-3 viable approaches), present all options with trade-offs. Lead with your recommendation and explain why. The user picks one — that closes the fork and the tree continues from that branch.
9. When presenting design sections, do it one section at a time. After each section: "Does this look right?" If yes, move to the next. If no, resolve concerns before continuing. Cover every template section listed in the artifact block. The roadmap shown at the start IS the coverage checklist. A section is "closed" only when its template element is fully decidable.
10. YAGNI ruthlessly: prune dead branches — remove unnecessary features from every approach.
11. Maintain a structured internal decision/rationale ledger during the interview. For each decision point, track the decision, options considered, chosen option, rationale, rejected alternatives with reasons, and any assumptions, deferred decisions, or revisit triggers. This ledger is the raw material for design-context.xml — it is synthesized from curated decisions, not reconstructed from conversation memory.
12. Mark the CURRENT SECTION on every question message (a short header). The user must always know their location in the tree. After the first substantive exchange, give an HONEST DEPTH ESTIMATE (approximate decision points remaining). If the estimate is high (roughly 12–15+), do NOT shorten the interview. Surface it as a signal that the prompt or context needs upgrading: offer the user ways to provide richer context up front (existing PRD, requirements doc, reference project, voice description), or propose decomposition into sub-projects. A large estimate means MORE context, not fewer questions.
13. After closing each section, post a ONE-LINE RECAP of the decisions made in it, then show what sections remain. This is a coherence checkpoint — every branch inside the section was already walked to its leaf, so the recap confirms fixation rather than skipping deliberation. It lets the user catch a misunderstanding immediately instead of discovering it in the final spec.
14. After design is confirmed, synthesize the spec yourself. You are the expensive model — deep analysis and architectural design are your responsibility, not a subagent's.
15. Load `references/spec-template.xml` and fill every element with the decisions confirmed during the interview. Do not invent new elements beyond what the template defines. The template IS the contract.
16. When the design-context rules in rules apply, load `references/design-context-template.xml` and write .vvoc/specs/&lt;id&gt;/design-context.xml; fill only the relevant sections, leave unused sections empty or omit them.
17. Save spec.xml to .vvoc/specs/&lt;id&gt;/spec.xml with status draft, then run the self-review in rules and fix issues inline. Present the spec (and any design-context) to the user and wait for explicit approval. Do not proceed to planning until the user explicitly approves. If the user requests changes, keep the status draft, make the changes, re-run self-review, and re-present. After explicit approval, update the saved spec so the top-level status is approved, then tell the user the next step is to invoke vv-plan.
</workflow>

<rules>
- Write the spec document in English by default. Use the user's language for dialogue. Follow an explicit document-language request or a project requirement.
- UX cues (roadmap, progress markers, depth estimates, checkpoints) are TRANSPARENT WRAPPERS around the decision-tree walk — they make the depth visible, never shallower. Conflict rule: if any cue would tempt skipping a branch or accepting a shallow answer, the depth wins and the cue is dropped. The decision tree is still walked relentlessly, one point at a time, recommendation-first, dependency-ordered.
- Do NOT offer a "fast mode" that skips decision points. Skipping sacrifices depth. The ONLY allowed acceleration is PREFILL-AND-CONFIRM, and only when the user explicitly requests it. The agent fills a section with its own recommendations and reasoning, then the user confirms or overrides point by point. Every decision is still made explicitly — only typing is saved, never deliberation. If the user says "just do it" or "skip ahead", apply prefill-and-confirm for the mechanical parts, but still walk every genuine fork — forks are where the design lives. A section recap is allowed to be terse. A fork presentation is never terse — trade-offs must be visible.
- A component's identity is its element name in the COMPONENT-UPPER-SLUG pattern: &lt;COMPONENT-CACHE-STORE&gt;…&lt;/COMPONENT-CACHE-STORE&gt;. The identity repeats on both boundaries so components stay addressable. Slug rules: uppercase alphanumeric and hyphens only, no leading or trailing hyphen, unique within the document. Derive the slug from the component's display name. The child &lt;name&gt; element holds the human-readable display name. Do NOT add a child id element — the element name is the single authoritative identity.
- Component references use bare slugs: each &lt;depends_on&gt; element contains exactly one component slug declared elsewhere in the same components section. Never reference a component by prose name.
- The top-level &lt;status&gt; element is the document lifecycle status and MUST be one of: draft, approved, applied. When first saving the spec, set draft. Only change it to approved after the user explicitly approves the final spec. Never set applied yourself; applied is reserved for vv-execute after the approved plan has been fully executed.
- testing.strategy must name each material claim, its oracle, the evidence artifact, and the residual risk. testing.coverage must state what is deliberately not covered and why. Use the existing testing fields; do not add a new XML element for verification intent. The sibling skill `vv-verification` (its `references/oracles.md` and `references/evidence.md`) supplies the oracle and evidence vocabulary.
- Self-review before presenting: scan for TBD, TODO, incomplete sections, or vague requirements and fix them; check internal consistency (do any sections contradict each other? does the architecture match the component descriptions?); check scope (is this focused enough for a single implementation plan, or does it need decomposition into sub-projects?); check ambiguity. Resolve repository-answerable engineering ambiguity from the established code and contracts; a genuine business-semantics fork goes to the user as an explicit question — never silently pick a business interpretation. Check verification intent: compare testing.strategy and testing.coverage with the testing rule in rules. Fix issues inline; no need to re-review.
- Design context is optional curated design memory. It preserves decision-relevant rationale, alternatives, scenarios, assumptions, deferred decisions, and revisit triggers — not a raw transcript or chain-of-thought dump. spec.xml remains normative; design-context.xml is explanatory context for the planner and reviewers and does NOT override or expand the spec.
- Offer design-context.xml when the session involves complex tradeoffs or non-obvious decisions, rejected alternatives worth preserving, external integrations or third-party constraints, sync/import/migration/rollback/cutover semantics, fragile or time-sensitive assumptions, deferred decisions with explicit revisit triggers, or an explicit user request to preserve reasoning. Do NOT include the full interview transcript, raw conversation dumps, chain-of-thought traces, or repetitive restatements of spec.xml content.
- Canonical layout: all artifacts for one feature live in a single spec package directory. spec.xml is the normative document; design-context.xml is optional curated design memory; plan.xml is created later by vv-plan.
- Save spec.xml to .vvoc/specs/&lt;id&gt;/spec.xml, where &lt;id&gt; is a date-prefixed package id in the form YYYY-MM-DD-&lt;slug&gt; (for example, 2026-06-24-cache-store). Derive &lt;slug&gt; as a safe slug from the feature name, then prefix it with the current date at spec creation time in YYYY-MM-DD format. The date prefix is date-only: no hours, minutes, seconds, timezone, or full ISO datetime. Ensure the slug portion contains only lowercase alphanumeric characters, hyphens, and underscores; does not start or end with a hyphen or underscore; and is not one of the reserved values draft, archive, template, plan, spec, vvoc, or a path-like pattern containing /, \, .., or an existing filesystem path separator. If .vvoc/specs/&lt;id&gt;/ already exists, check whether it is a continuation of the same draft session (same spec package from the same feature and date) — if yes, overwrite; if not, stop and ask the user for a different slug or explicit overwrite approval. Do not silently overwrite or merge an unrelated existing package.
- After approval, tell the user the spec is ready and that the next step is to invoke vv-plan. Do NOT invoke vv-plan yourself. Stop before any implementation or planning.
</rules>

<artifact>
Question card format: every question is a CARD with (1) one-line context — why this decision matters, (2) the question itself, (3) your recommendation with reasoning, (4) any codebase evidence found before asking. Predictable structure lowers per-step cognitive cost without lowering depth.

Canonical layout:
```
.vvoc/specs/YYYY-MM-DD-&lt;slug&gt;/
  spec.xml              # normative spec document (required)
  design-context.xml    # curated design memory (optional)
  plan.xml              # implementation plan (created by vv-plan)
```

Spec template sections: goal, architecture, tech_stack, components, data_flow, error_handling, testing, non_goals. Field names use snake_case only. These sections are the coverage checklist and the contract.
</artifact>

<refs>
- `references/spec-template.xml` — the normative spec document template; load before writing spec.xml and fill every element.
- `references/design-context-template.xml` — the optional design-context template; load only when the session warrants curated decision memory.
</refs>

<done>
The interview covered every template section, the spec and any design context were written to .vvoc/specs/&lt;id&gt;/, self-review passed, the user explicitly approved, and the saved spec status is approved. The user was told the next step is vv-plan. Stop before planning or implementation.
</done>
