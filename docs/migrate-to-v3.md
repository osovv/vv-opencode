# Migrate to VVOC 3.0

Give this prompt to your coding agent:

> Migrate only my selected VVOC installations to 3.0. First inventory versions, scopes, overrides and link targets without writing. Close clients with my permission. Back up profiles, pins, agents, skills and link targets privately outside Git and discovery paths. Never print secrets.
>
> Use the target package's CLI help and `schemas/vvoc/v4.json`. Convert each profile before sync; changing the version alone is not enough. Preserve roles, custom presets, permissions, credentials and opt-outs. Rename `plugins.hashline-edit` to `edit-routing` without renaming `hashline_edit` permissions. Remove retired System One, Secrets Redaction, system-context-injection and tool-history-compaction settings from the replacement. VVOC does not mask secrets. Stop and ask before losing custom behavior, resolving conflicts, changing provider access or enabling new charges.
>
> If the target ships `vv-worker`, update references to `vv-implementer` in assignments, permissions and agent overrides. Keep the optional `implementer` model role. Check both agent names for customizations before sync. Stop on conflicts rather than overwriting either profile.
>
> For each installed scope, run `vvoc config validate`, `vvoc sync`, `vvoc doctor` and `vvoc sync` again with the matching `--scope`. Stop on failure. Confirm the second sync left files unchanged. Report warnings, skipped files and how to restore the previous CLI, pins and profiles together.
