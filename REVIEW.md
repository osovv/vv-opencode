# VVOC review risks

Use the risks that apply to the change. See [checks by change](CONTRIBUTING.md#checks-by-change) for verification.

## Setup and configuration

- Could a project operation change a global profile, follow an unintended link or replace a customized file? Trace reads and writes across both scopes.
- In disposable profiles, check invalid input, local edits and a second sync. Look for settings or user assets lost on retry or after partial failure.
- Keep credentials out of diagnostics and evidence. Check whether a model request can reach a different provider or incur charges despite an explicit opt-out.

## Native plugins and sessions

- Check both aggregate and standalone registrations. Look for stale state after moves, deletion, partial startup or disposal.
- Distinguish live settings from [recorded family policy](src/runtime/family-policy.ts). Inspection must not create the state it reports. Concurrent edits must not silently overwrite unrelated choices.
- A failed Guardian review must leave the decision to the user. Check the actual effect of denial, not just the returned error.
- Require [host evidence](docs/host-updates.md#check-host-semantics) for hook order, tool visibility or model selection. A mock cannot establish what OpenCode dispatched.

## Package and release

- Could workspace files hide a missing export or asset? Check the [installed artifact](scripts/e2e-v2/README.md#check-which-artifact-ran) without relying on separately installed portable skills.
- Normal pushes must not publish. Verify the channel, version and exact commit against [the release procedure](docs/releases.md).
