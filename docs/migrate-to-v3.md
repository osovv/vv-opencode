# Move to VVOC 3.0

VVOC 3.0 uses `vvoc.json` **version 4**. `sync` can migrate OpenCode settings,
but it won't convert a VVOC profile. Changing the version number alone won't work.

## Before you start

1. Record the CLI version, package manager and [active files](configuration.md).
   Check global and project installations separately. Close running clients.
2. Back up both configuration directories, agent prompts, skills, pins and
   link targets outside Git and all discovery paths. Backups may contain secrets.
3. Check [OpenCode compatibility](installation.md). Install the target CLI
   with Bun before syncing. Don't run an older plugin against the new profile.

## If you used Secrets Redaction

VVOC does not mask credentials, even in existing sessions. [Review provider access](plugins.md#provider-trust) before upgrading. Stored history is not rewritten. Old secret placeholders are now literal text, so start a fresh session if your work depends on them.

Remove standalone imports and registrations of `SecretsRedactionPlugin` or `@osovv/vv-opencode/plugins/secrets-redaction`. Remove `secretsRedaction` and `plugins["secrets-redaction"]` from `vvoc.json`. Existing v4 profiles can still contain these keys, but VVOC ignores them. Unset `VVOC_SECRET` if nothing else uses it.

## Convert each profile

Use the [v4 schema](../schemas/vvoc/v4.json) shipped with the target package.
For a clean example, run its installer in a disposable home with isolated XDG
directories and no config overrides. Copy `$schema` and `version` from it.
Keep your role assignments, custom presets, permissions and explicit opt-outs.

| Previous setting | Change |
|---|---|
| `plugins.hashline-edit` | Rename to `edit-routing`. Reconcile conflicting rules. Rename `hashline` to `hashline_edit` and `replace` or `passthrough` to `edit`. Keep `hashline_edit` tool permissions. |
| Standalone editor | Use `EditRoutingPlugin`, `@osovv/vv-opencode/plugins/edit-routing` and `vvoc.edit-routing`. |
| `spec-guard`, `workflow`, `system-context-injection`, `tool-history-compaction` | Remove plugin keys even if disabled, plus standalone imports and registrations. |
| Root or preset `orchestration` | Remove it. Put custom instructions in your controller prompt. |
| `guardian.systemone.lowRiskThreshold` | Move to `guardian.lowRiskThreshold`. Remove the nested `systemone` object. |
| `guardian.decisionBackend: "systemone"` | Remove the backend and set `plugins.guardian` to `false` for manual review. Choose `fast` or `native` only if intended. |
| `systemone` and `plugins.systemone` | Remove both. Never put credentials in a model ID. |

Stop on unmapped settings. Review [agent changes](migration.md#working-agents)
and [background costs](guides/context.md#background-usage) before continuing.

## Validate and sync

Keep the original locations and permissions. Edit linked profiles at their
targets. Run this sequence only for installed scopes, replacing `global`
with `project` in each configured project. Stop on the first failure.

```sh
vvoc config validate --scope global
vvoc sync --scope global
vvoc doctor --scope global
vvoc sync --scope global
```

The second sync should leave settings and assets unchanged. Compare pins and
roles with your backup. Check skipped files, then test a fresh session.
Existing sessions [keep their saved choices](model-roles.md#session-families).

If anything fails, [check the installation or roll back](migration.md).
