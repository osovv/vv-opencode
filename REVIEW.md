# VVOC review risks

Use the sections that apply to the diff. [Checks by change](CONTRIBUTING.md#checks-by-change) lists the commands and explains what a passing check proves.

## Setup and configuration

Trace which file is read and which file is written, including the other scope if sync visits it. Verify the second run, a customized profile and an invalid input. Check that unrelated settings and user-owned assets survive. Diagnostics and evidence must not include credentials. Exercise migrations in disposable profiles.

## Native plugins and sessions

Check the aggregate and standalone entry points affected by a registration change. Look for stale state after a move, deletion, partial startup or disposal. Distinguish live settings from [recorded family policy](docs/model-roles.md#session-families). An inspection must not create the state it reports. A failed Guardian review must not turn a manual decision into approval.

For decisions that depend on hook order, tool visibility or model selection, use [host evidence](docs/host-updates.md#check-host-semantics). A matching mock proves only that the caller and mock agree.

## Package and release

Check the [installed artifact](scripts/e2e-v2/README.md#check-which-artifact-ran) when a claim depends on packaged files, not just paths in this checkout. Keep portable workflows independent of installation. Normal pushes must not publish; check channel, version and exact commit against [the release procedure](.vv/runbooks/release.md).
