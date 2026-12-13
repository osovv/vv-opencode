# Upgrading to VVOC 3.0

## System One

VVOC no longer calls `/v1/systemone` or resolves its API key. Existing v3 documents remain readable. A Guardian backend of `"systemone"` leaves requests for manual review, even if the old connection or toggle is disabled. To keep automated review:

1. Configure the decision provider and credentials in OpenCode. Verify that your chosen model is enabled as a decision model.
2. Set `guardian.decisionBackend` to `"native"` and top-level `decisionModel` to the exact `provider/model` if you want to restrict billing to that route. Keep `guardian.systemone.lowRiskThreshold` if customized. Alternatively select `"fast"` to use the normal auxiliary model.
3. Remove the obsolete top-level `systemone` connection and `plugins.systemone` toggle from your configs. The legacy toggle does not disable native calls. Disable Guardian itself if you want manual review only.

VVOC does not copy credentials. [Idle classification](plugins.md#idle-decisions) now runs automatically, independently of Guardian. Without a pin, the selector can send data to another enabled provider. Set top-level `decisionModel: false` to disable both native consumers; native Guardian will defer to manual approval.

## Before changing a working installation

```bash
vvoc version
opencode --version
npm view @osovv/vv-opencode dist-tags --json
vvoc status --scope effective
```

Check `--scope global` and `--scope project` separately when both are configured. Back up
your OpenCode and VVOC configuration, customized prompts and skills outside discovery roots
and outside Git. Check link targets separately. Snapshot active project work too.

For rc.1 and rc.2, add these patterns to your project's ignore rules **before** migration if
the project tracks files in either directory. The backups can contain credentials.
Ignore rules do not protect files already committed or staged.

```gitignore
.vvoc/*.vvoc-backup-*
.opencode/*.vvoc-backup-*
```

Finish XML-based plans on 2.x or transfer their requirements into a new draft and review
it again. Replace CI jobs invoking `vvoc lint` or importing `SpecGuardPlugin` before upgrading.
There is no automatic conversion or equivalent built-in Markdown gate.

## Update the CLI

For a global Bun installation, opt in with `vvoc upgrade --rc` during RC testing. Use
`vvoc upgrade` for stable releases. An already-current version does not run sync again.
For project-only setup, install the chosen CLI version explicitly and run
`vvoc sync --scope project` rather than triggering global setup.

`vvoc upgrade` runs `vvoc sync` after installing the CLI. Sync automatically removes `plugins.spec-guard`, even when disabled, from both the current project's `.vvoc/vvoc.json` and the global `$XDG_CONFIG_HOME/vvoc/vvoc.json` (`~/.config/vvoc/vvoc.json` by default), if present. Run `vvoc sync --scope project` in each other project that has its own installation. Install and confirmed or noninteractive init migrate only the selected profile. Status, doctor and config validation never edit files.

Before replacement, VVOC reports a private, byte-for-byte recovery copy. Project,
Git-managed and linked files use `$XDG_DATA_HOME/vvoc/backups/<profile-hash>/`
(default `~/.local/share/vvoc/backups/`). Ordinary global files retain sibling
backups. Keep the data directory outside repositories and projects. Existing
backups are not moved or deleted. Repeat sync creates no new backup unless
retired settings reappear.

### Config replacement

After backing up `opencode.json(c)` or `vvoc.json`, VVOC creates a new, private
file (`0600` on POSIX) beside the target. Before renaming it over the target,
VVOC checks that the original is still the same regular file with one hard link
and unchanged bytes. On POSIX, it refuses to replace an OpenCode file you do
not own or cannot write.

Avoid concurrent edits: these migrations do not lock files or roll back earlier
replacements if a later one fails. If replacement fails, compare the target and
backup at the reported paths. The recovery message omits configuration values.
Correct the cause and retry `vvoc sync`. The package may already be upgraded.

Run `vvoc status` or `vvoc doctor` for each installed scope. Old `vv-*` skills under `.vvoc/skills/` or `$XDG_CONFIG_HOME/vvoc/skills/` may shadow another copy, including through `$XDG_CONFIG_HOME/opencode/skills/vvoc`. Inspect the reported paths and link targets. Keep the copy you intend to use and manually move unwanted copies outside all discovery roots. VVOC neither removes nor refreshes those trees, even with `--force`. Update separately installed skills with their own distribution mechanism. Restart OpenCode after syncing.

The eleven portable skills, `vvoc lint`, the lint cache implementation, `SpecGuardPlugin` and its `./plugins/spec-guard` export are gone. VVOC does not validate plan syntax, annotate reads or block writes based on a workflow lifecycle. Your chosen workflow owns any validation of its artifacts. Old XML files and archived work are not converted or removed.

## Working agents

Replace requests for `vv-spec-reviewer` or `vv-code-reviewer` with `vv-reviewer` and
state which requirements or code paths to check. `enhancer` and `investigator` are
no longer bundled. For plain research you can use OpenCode's `general` or `explore`.

Run `vvoc sync` in each installed scope. Setup removes recognized, unchanged copies of
the four retired profiles from that scope's `agents/` directory and refreshes the
stock `vv-implementer`. Review any skipped paths: customized or linked profiles can
remain discoverable. Move unwanted copies outside discovery after checking for references
in other projects. If you had different model or prompt overrides for the former
reviewers, choose which to keep under `vv-reviewer` yourself. Setup does not merge them.
Check the new [worker role fallback](model-roles.md) if you already use `implementer`.

To roll back, reinstall the previous version and restore the saved profiles and
configuration. Remove the new `vv-reviewer.md` only if it was generated by this
upgrade and you have not customized it.

## Verify the result

```bash
vvoc version
vvoc config validate --scope global
vvoc status --scope global
vvoc doctor --scope global
```

Use `project` instead for a configured project. Compare the CLI and the server plugin
pin, and check any existing `cli.json` pin. The config field `version: 3` is not a check
of the installed CLI version. Read warnings even when the command exits successfully.

For reflection, check that `vvoc-project-session-history/scripts/session-graph.py` is
present, is not redirected and matches the installed reader. `doctor` fails for
an unusable reader. Run `sync` to repair missing or known older shipped files.
If the parent skill is customized, save and resolve it manually before retrying.
Even `--force` preserves unknown edits and links. The `.vvoc-native-assets.json`
receipt beside `skills/` records delivered hashes and package version; changing
it cannot authorize overwriting a file.

In a new session, check that the skills you chose load from their intended sources.
Keep `vv-*` agent files: they are not the former portable skill directories.

## Roll back

Save any edits made since the upgrade. Restore the exact previous CLI with its original
package manager, for example `bun add -g --exact @osovv/vv-opencode@2.14.2` if that was
your prior version. Restore matching config files, plugin pins, links and skill directories
from the private snapshot. A single migration backup does not restore the entire installation.
Resolve duplicate external skills before running an old sync. Validate both installed scopes
with the restored CLI. Never restore over newer work without comparing it first.

## Upgrading from vvoc 1.x with a V1 OpenCode host

Upgrade OpenCode to stable `>=2.5.1 <3.0.0` before upgrading VVOC. Earlier 2.x hosts, including 2.2.5, are no longer supported. `vvoc upgrade` updates VVOC, detects an unsupported host, prints a best-effort method-aware install command, and exits non-zero; it never installs or replaces OpenCode itself.

After you install the supported host, the next `vvoc sync` materializes the legacy `opencode.json(c)` into the native V2 shape, validates the result, and writes a private backup as described above before replacing the file. V1 fields that need a manual decision (provider filters, accepted-but-unsupported fields, `lsp`, or ambiguous provider/model shapes) abort the migration without writing and print a checklist. A legacy `tui.json(c)` is reported, never deleted; OpenCode migrates its own terminal client settings to `cli.json`.

### Mixed OpenCode settings

When settings compete, `vvoc sync` lists the keys without their values and stops
before backing up or replacing that `opencode.json(c)` file.

- Consolidate each top-level pair into one setting, even if the values match or
  the entries are disjoint: `plugin`/`plugins`, `command`/`commands`,
  `provider`/`providers`, `reference`/`references`, `snapshot`/`snapshots`,
  `attachment`/`media`, `autoshare`/`share` and `autoupdate`/`update`.
- Combine legacy provider entries that map to the same V2 provider ID.
- Sync merges distinct names across `agent`, `agents` and `mode`. Keep only one
  definition per repeated name. Within an agent, choose one of `prompt` and
  `system`. If `small_model` is not a role reference, choose between it and the
  `title` agent's `model`.

Save the edited file and rerun `vvoc sync`.

## Legacy orchestration migration

Earlier versions offered four session-wide orchestration profiles. They are no longer a CLI, config, preset, or session-settings choice: `vvoc orchestration`, `vvoc session set --profile`, and the `/vv-settings profile` action are gone, presets assign roles only, and completions and `vvoc status` never offer a profile.

Use `vvoc sync` to remove legacy root and per-preset `orchestration` sections. When a file also contains `plugins.spec-guard`, setup removes both in the same migration with one backup. Install and init do not migrate orchestration-only profiles. Migration checks the proposed documents before writing; malformed JSON and duplicate keys require manual resolution.

### Linked vvoc.json

`vvoc sync` accepts an absolute or relative link to a regular file in dotfiles.
It checks both profiles, leaves current linked files byte-for-byte unchanged and
never replaces the link. To remove retired settings, it backs up the original
in the private data directory, reports the backup path and updates the target.
Keep older `*.vvoc-backup-*` files out of Git: backups can contain secrets.
Check project links before syncing, even in global mode.

Repair broken or cyclic links first. Linked setup directories, hard-linked files
and two profiles pointing to the same file are rejected. This exception is for
`vvoc sync` only, not `install`, `init` or managed skills.

Run `vvoc sync` to update a managed controller body. If you rely on an inline or
custom prompt, include any guidance you need there: the plugin no longer adds
missing sections. An agent defined without a system prompt uses OpenCode's fallback.

With `system-context-injection` enabled, a family whose recorded `vvoc:settings`
already contains a profile keeps its policy at the request tail. It takes precedence
over the normal execution defaults without replacing the native system prompt.
This preserves guidance, not retired tools or enforcement. An explicit rewrite
through `vvoc session set` or `/vv-settings`, including `pull-defaults`, drops the
recorded profile.

## Removed workflow plugin (upgrade from ≤ 2.11.0)

vv-opencode no longer ships the WorkflowPlugin. The root `WorkflowPlugin` export, the `./plugins/workflow` subpath export, the five tools (`work_item_open`, `work_item_list`, `work_item_close`, `work_item_decide`, `work_checkpoint`), the managed `workflow` plugin toggle, and the tracked classic/delegated execution modes are removed. There is no compatibility shim, hidden toggle, or replacement tracker: subagent launch and delivery are owned by OpenCode, and reviews are plain native subagent calls (see below).

What you lose and how to upgrade:

- **Unfinished runs and saved state.** Existing `workflow-state.json` files under `$XDG_DATA_HOME/vvoc/workflow/` are neither read, migrated, resumed, nor deleted by this or future versions; they are inert history. Remove the directory manually if you no longer want it.
- **Old config stays valid.** An existing `vvoc.json` with `"workflow": true` (or `false`) in `plugins` remains valid: the key is inert, is not offered by `vvoc plugin enable/disable`, completion, or settings, and survives `vvoc sync` untouched. Delete it manually if you want a tidy file.
- **Custom prompts and agents.** A user-owned prompt override that still teaches the old protocol keeps working as text, but nothing enforces it and the retired tools do not exist; `vvoc doctor` flags stale managed prompts and gives manual instructions instead of overwriting your files.
