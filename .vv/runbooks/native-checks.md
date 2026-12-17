# Verify a built package on OpenCode

Use the [pinned host](../../scripts/e2e-v2/README.md#pinned-inputs) for the
current revision. For a candidate binary, follow [host selection](../../docs/host-updates.md)
instead. Use disposable profiles and loopback providers only.

## Keep runs separate

Use a fresh scratch directory per run. The matrix clears its previous
success file. Serialize builds and host checks in one checkout: a build
replaces `dist/`.

```bash
(
  set -eu
  run=$(mktemp -d "${TMPDIR:-/tmp}/vv.XXXXXXXX")
  export VVOC_E2E_SCRATCH="$run" VVOC_PROBE_TMP="$run/probes"
  printf 'Evidence: %s\n' "$run"
  git rev-parse HEAD
  git status --short
  bun run build
  bun run contracts:host --probe
  bun run contracts:host
  test -s "$run/vvoc-contracts-host-evidence/compatibility-evidence.json"
  bun run e2e:v2
  test -s "$run/vvoc-e2e-evidence/parity-evidence.json"
)
```

## Read the evidence

- The probe checks the connection to the host, not the full tool matrix.
  Check the matrix for all expected tools and no failures.
- Check `core-evidence.json` and `parity-evidence.json` in `vvoc-e2e-evidence/`.
  Match each mandatory scenario to a pass or an explicitly accepted residual.
  A residual isn't an observed pass.
- For a pin mismatch, verify the binary and version. Don't accept a new hash
  just to pass. For a scenario failure, inspect the failed row in this run.

Report the revision, local changes, host identity and relevant outcomes.
Keep raw logs and scratch profiles private. Remove only your own run directory.
