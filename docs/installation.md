# Installing VVOC

> This guide describes VVOC 3.0. Check the current npm tags before installing.
> Coming from [2.14.2](https://github.com/osovv/vv-opencode/tree/v2.14.2)?
> Read [what changes when upgrading](#upgrading-from-vvoc-2x-to-30).

## Before installing

Global setup changes the [OpenCode defaults](configuration.md#opencode-built-ins).
Review [background model usage and provider routing](configuration.md#background-usage)
before starting a session.

`vvoc install` and `vvoc sync` default to global scope. Add `--scope project` to
configure the current project. `vvoc status --scope effective` shows which sources
are in use. The CLI version, OpenCode host window and `vvoc.json` schema version are
independent. VVOC uses schema v4 and requires stable OpenCode `>=2.5.1 <3.0.0`.
Upgrade older OpenCode installations before running setup. Newer stable 2.x versions
outside the [verified list](../src/hosts.json) run with a warning. VVOC's automatic
warming and idle compaction require the newest verified host. `vvoc status`
and `vvoc doctor` warn when the installed version disables those features.

Use Bun and a supported OpenCode 2.x host. Check the host you already have with
`opencode --version`. To install the verified host on a new machine:

```bash
bun add -g @opencode/cli@2.5.1
```

## Choose a channel

Check `npm view @osovv/vv-opencode dist-tags --json` first. If `latest` is still
2.x, follow the [2.x instructions](https://github.com/osovv/vv-opencode/tree/v2.14.2)
for stable or choose `rc` for 3.0. Install only one channel.

| Channel | Install |
|---|---|
| Stable | `bun add -g @osovv/vv-opencode@latest` |
| Release candidate | `bun add -g @osovv/vv-opencode@rc` |

Then run:

```bash
vvoc install
vvoc version
vvoc doctor --scope global
```

Check the version against `npm view @osovv/vv-opencode dist-tags --json`. Look for
`Doctor: ok` and review any warnings. Installation sets `vv-controller` as the default agent.
Start a fresh OpenCode session to try it. OpenCode loads the [controller prompt](agents.md)
directly. If you supply your own prompt, VVOC no longer fills in missing sections.

## Upgrading from VVOC 2.x to 3.0

**Before upgrading, [migrate your profiles](migrate-to-v3.md).** This build
requires `vvoc.json` version 4, including for users of 3.0.0-rc.7 and earlier.
Setup refuses incompatible files instead of rewriting them. Back up both scopes
before updating; `vvoc upgrade` can install the CLI before sync reports an error.
Use `vvoc sync --scope project` in each project with its own installation.

- VVOC no longer provides `vvoc lint`, Spec Guard or eleven portable skills.
  Existing files stay in place. Check for old skill copies that could shadow new ones.
- VVOC manages `vvoc-usage-analytics` and `vvoc-project-session-history`.
  The history skill includes read-only SQL examples for retrospectives. Ordinary recaps do not invoke decision models.
  You install and update other skills separately.

[Migration and rollback](migration.md) · [Release notes](https://github.com/osovv/vv-opencode/releases)

## What setup writes

Setup validates the selected VVOC profile before writing. Sync preserves valid
`vvoc.json` symlinks and leaves their targets unchanged. Project setup can still
mirror an existing global `cli.json` pin. The [migration guide](migrate-to-v3.md)
lists retired settings, plugin exports and controller policies.

`install`, `init` and `sync` share setup checks and the same registration and asset
order. A configured noninteractive `init` still leaves existing pins alone. Unknown
agent prompts and edited skills are skipped even with `--force`; a managed marker
alone doesn't establish ownership. Review skipped paths before replacing a local copy.
Use regular files for the native OpenCode server and CLI configs. Setup refuses
symbolic and hard links there; the linked `vvoc.json` sync policy above is separate.

After backup, native OpenCode migrations [stage a private replacement](migration.md#config-replacement)
and recheck the original before renaming. On POSIX, the OpenCode file must be
owned by you and writable by you.

When converting OpenCode V1, `vvoc sync` moves root, small-model and agent
roles into the VVOC plugin's `options.modelIntent`. Command models need native
`provider/model` selections. This does not migrate `vvoc.json`.
If `vvoc sync` reports [competing V1 and V2 settings](migration.md#mixed-opencode-settings)
in `opencode.json(c)`, consolidate the listed keys and rerun sync. For example,
`plugin` and `plugins` require a manual choice even if the lists match.
