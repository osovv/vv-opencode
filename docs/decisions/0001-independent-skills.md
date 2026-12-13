# 0001. Keep VVOC independent of portable skills

Status: accepted in [PR #80](https://github.com/osovv/vv-opencode/pull/80).

## Context

VVOC 2.x shipped both OpenCode extensions and a development workflow. Installing
a second copy of a skill could leave an older version discoverable under the same
name. Even the native reflector depended on a reader inside a portable skill.

## Decision

VVOC manages OpenCode plugins, agent prompts, model roles and the two native
skills for analytics and session history. OpenCode discovers other skills through
its normal mechanisms. VVOC neither vendors a portable collection nor invokes a
third-party installer. A user's chosen workflow owns its files and validation.

This distinction applies to skills, not prefix matching across the whole project.
For example, [`vv-reviewer`](../agents.md#managed-agents) is a native agent, not a portable skill.
The repository itself uses GRACE XML for
development; that is not a user-facing dependency on the old spec workflow.

## Consequences

- A new native feature must work without any external skill installed. Put its
  runtime resources in the package that consumes them.
- A portable procedure can be updated separately. Its users choose how and when
  to upgrade it. They may keep a different workflow entirely.
- The installer cannot infer ownership from a name. Preserve unrecognized files
  and report possible collisions. See [migration and rollback](../migration.md).

See the [current requirements](../../.grace/context/requirements.xml) for the product
contract and the [approved change](../../.grace/changes/archive/C-VVOC-3-INDEPENDENT-SKILLS/spec.xml)
for the original scope. If a later decision changes this boundary, link the new decision here.
