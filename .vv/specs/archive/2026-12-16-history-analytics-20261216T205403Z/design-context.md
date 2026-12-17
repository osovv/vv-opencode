# Design context: VVOC History Analytics

[spec.md](spec.md) defines requirements. These notes explain the choices.

## Decisions

### Reports over existing data

The analyst already has a queryable history. Standard reports reduce repeated
work without limiting the analyst to predefined questions. Keep reports in
`vvoc analytics` alongside `cache-hit-rate`, not a second query language.
The owner uses natural language and skills; the CLI serves the agent.

```text
Project review agent
  ├─ read-only SQL ──────────────────── OpenCode history
  ├─ analytics sessions ─────────────── tree and native anchors
  ├─ analytics decisions ────────────── on-demand ranking
  └─ analytics path ─────────────────── project research across sessions
```

### Enabled is not scheduled

The owner wants useful additions to work without editing an existing profile.
The separate boolean defaults to true by absence. It gates the extra inference
operation, not data access. Reusing the plugin toggle would conflate a live
indicator and prompt labels with retrospective analysis. Reusing only the
global selector would force users to disable unrelated decisions. Enabling
the operation does not authorize implementation-time paid experiments.

### Evidence rather than verdicts

A necessary publication approval and a repeated request for an already-specified
file location can both score highly. The difference is in surrounding evidence.
Child sessions matter, but a follow-up may come from the parent agent. Structured
`question` answers may exist without a subsequent user message. A whole-family
exclusion or one result per session would hide work in long conversations.

Earlier masked RU/EN experiments support testing ranking, not a claim about
multilingual accuracy or agent productivity. Neither a fixed universal threshold
nor a second provider is justified for the first report.

### Durable location, not managed storage

PR #110 removed duplicate usage logs. PR #46 put family-owned settings in
native session metadata. A report spanning many sessions is not a property of
one session. Persisting thousands of scores inside it would couple unrelated
writes. The verified client also lacks a public historical message metadata
update operation. A project workspace lets agents retain exactly what is useful
without another database or modifying OpenCode history. Re-running inference
can change scores; use an explicitly saved result for exact comparisons.

## Assumptions

Native project identity can span multiple checkouts. A shared research location
does not imply shared report scope. Earlier results may use different windows,
routes or questions; compare their provenance before drawing conclusions.

## Deferred decisions

Revisit additional predicates after evidence on the relevant tasks. Evaluate
agent discovery, missed cases, false accusations, reviewer effort and actual
benefit only after sufficient new history exists, outside the current delivery.
Favorite Sessions is a separate idea, not part of this acceptance decision.

## External constraints

VVOC owns native capabilities and VV Skills owns the portable review procedure.
Neither package may assume the other is installed. A VVOC release alone cannot
change the behavior of an older portable skill.
