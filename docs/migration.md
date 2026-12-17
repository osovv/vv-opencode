# Upgrade problems and rollback

For a planned upgrade, start with [Move to VVOC 3.0](migrate-to-v3.md).
If an upgrade stopped, check `vvoc version` first. The CLI may already have
changed even if `sync` failed.

## Config replacement

Compare the reported file and backup before retrying. Sync can replace one
file before a later step fails. Stop other writers and use regular, writable
OpenCode files you own. A linked `vvoc.json` is validated but not rewritten.

## Mixed OpenCode settings

If sync reports conflicting keys, combine them in `opencode.json` or
`opencode.jsonc` before retrying. Keep one VVOC package registration,
including its options. Don't register a second copy for the terminal UI.

- Consolidate singular and plural keys such as `plugin` and `plugins`.
- Resolve duplicate provider IDs and agent definitions. Choose one of
  `prompt` and `system` for each agent.
- Move `vv-role:` references into [model intent](model-roles.md#custom-agents).
  Use native model IDs for commands. Recover lost assignments from backup.

## Working agents

Replace `vv-spec-reviewer` and `vv-code-reviewer` with `vv-reviewer`.
Choose which overrides to keep. For research, use `general` or `explore`
instead of `enhancer` or `investigator`.

VVOC no longer installs portable skills or provides `vvoc lint` or Spec Guard.
Replace dependent CI checks. Existing XML plans aren't converted.

## Verify the result

Run `vvoc doctor` in each installed scope. Check the package pin, any existing
`cli.json` pin and skipped custom files. Move unwanted skill copies outside
discovery paths after checking references. Don't remove same-named agents.
If the history reader is missing, run `vvoc sync`. Even `--force` preserves
unrecognized edits, so reconcile customized copies yourself.

## Roll back

Save newer edits separately. Reinstall the exact previous CLI with the original
package manager. Restore matching profiles, pins, links, prompts and skills
from your private backup before running the old CLI. Verify both scopes and
restart OpenCode. A single migration backup isn't a complete installation.
