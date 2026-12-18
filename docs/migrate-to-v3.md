# Move a VVOC installation to 3.0

**Use this guide with a build that ships `schemas/vvoc/v4.json`.** The package
version and the config version differ. VVOC 2.x and 3.0.0-rc.7 use older
documents. Don't point an older CLI or a running older plugin at a v4 file.

You can give this guide to your coding agent:

> Migrate my selected VVOC profiles to schema 4. Start with a read-only inventory
> and a private backup. Preserve my model selections, custom presets, credentials,
> agents and skills. Don't print secrets. Ask before resolving conflicting settings,
> enabling a new paid route or writing outside the selected scopes. Verify each
> profile twice and report skipped paths and recovery steps.

## 1. Inventory and back up

Record `vvoc version`, `opencode --version` and the package manager. Check
`vvoc status --scope global` and `vvoc status --scope project` separately in
each configured project. Note environment overrides, links and their targets.
The usual locations are `$XDG_CONFIG_HOME/vvoc/vvoc.json` (default
`~/.config/vvoc/vvoc.json`) and `.vvoc/vvoc.json`. Don't create a project
profile merely because you found a global one.

Close running clients using these profiles. Keep a private copy of the VVOC and
OpenCode directories, `cli.json`, plugin pins, custom prompts, agents and skills
outside Git and all discovery roots. Back up link targets separately. Never put
config contents or backups into a PR. Do not edit the OpenCode database.

## 2. Prepare the replacement before syncing

Use the [schema](../schemas/vvoc/v4.json) from the **target package**. For a
baseline, run the target CLI's `vvoc install` in a disposable home with isolated
XDG directories and no config overrides. Copy its `$schema` and `version: 4`.
Compare the old document with the new one; changing the number alone is not a
migration. Keep `roles`, `guardian`, `presets` and `plugins`.
Preserve custom presets under non-managed names; sync refreshes built-in presets.

| Old setting | Action |
|---|---|
| `plugins.spec-guard`, `plugins.workflow`, `plugins.system-context-injection`, `plugins.tool-history-compaction` | Remove these keys even when false. Remove their standalone imports and package registrations. No replacement history rewriter is needed. |
| Root or preset `orchestration` | Remove it. The controller's native prompt owns delegation policy. Put intentional custom instructions in your own prompt. |
| `secretsRedaction`, `plugins.secrets-redaction` | Remove both from the replacement and drop standalone plugin imports. VVOC no longer masks credentials, including in requests to other providers. [Review provider trust](plugins.md#provider-trust) before upgrading. |
| `plugins.hashline-edit` | Rename to `edit-routing`. If both exist, reconcile rules first. Rename old modes `hashline` → `hashline_edit`, `replace` or `passthrough` → `edit`. Use `native` to delegate selection to OpenCode. Do not rename `hashline_edit` tool permissions. |
| Editor imports and selectors | Use `EditRoutingPlugin`, `@osovv/vv-opencode/plugins/edit-routing` and `vvoc.edit-routing`. |
| `systemone` connection and `plugins.systemone` | Remove both. Do not copy connection credentials into a model ID. |
| `guardian.systemone.lowRiskThreshold` | Move the number to `guardian.lowRiskThreshold`, then remove the nested `systemone` object. |
| `guardian.decisionBackend: "systemone"` | For manual approval set `plugins.guardian: false` and remove the backend. Only with explicit intent select `"native"` or `"fast"`. |
| Other plugin names or fields | Use only the keys declared by the target schema. Stop and report anything you can't map. For example `peak-hours.mode` accepts `soft` or `hard`, not `warn` or `enforce`. |

Review the [background costs and provider selection](plugins.md#idle-decisions)
before resuming work. `decisionModel: false` turns off native decisions, not
warming or ordinary compaction. Preserve explicit opt-outs. Don't enable
`context-management` just to replace a disabled tool-history plugin.

## 3. Validate, then sync

Put each reviewed document in its original location, preserving access restrictions
and link ownership. With the new CLI, repeat for each selected scope:

```bash
vvoc config validate --scope global
vvoc sync --scope global
vvoc doctor --scope global
vvoc sync --scope global
```

Replace `global` with `project` in the project directory when applicable. Stop on
any failure. Confirm that the second sync does not change settings or assets,
review warnings and compare the selected roles and pins with the inventory.
Setup validates linked VVOC profiles but leaves their contents to the owner.
Direct config edits (`role set`, `preset`, `plugin enable` and similar commands)
refuse links. Edit the target manually rather than replacing a link. On POSIX a
changed regular `vvoc.json` is replaced with a private file (`0600`); check access
requirements before changing a shared profile. Run setup from the intended root:
if an ancestor already registers the package, inspect that pin and its options
before adding a nested installation.
Start a new session and check the controller, editor and skills. Existing OpenCode
families retain their recorded editor choice, including an explicit opt-out. The
old editor name is read only from session metadata, not accepted in v4 config.
Older file-based
session bindings are not imported or deleted. Existing families can use
`vvoc session set --session <id> --pull-defaults` **only if** you want to replace
their recorded choices with current defaults.

See [agent changes](migration.md#working-agents) and [rollback](migration.md#roll-back).
If sync failed after a CLI upgrade, the new binary may already be installed.
Roll back the CLI, profiles and plugin pins together; do not run the old sync
against a v4 file.
