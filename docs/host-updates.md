# Updating the OpenCode host

The [supported range](../package.json) determines whether setup can proceed.
The [verified list](../src/hosts.json) records tested versions. A supported
but unverified patch produces a warning; it doesn't require a VVOC release.
Keep exact SDK build pins separate from host compatibility.

## Check host semantics

For changes involving model selection, hook order or lifecycle events:

1. Identify two explanations that predict different behavior. Check the SDK
   and, if necessary, the matching upstream release rather than upstream `main`.
2. Change one input on an isolated host. Observe the [actual effect](../scripts/e2e-v2/README.md#independent-observations)
   through another path, such as a loopback request. Avoid paid providers.
3. Record the binary, version, observation and limitations. Add a regression
   test beside the consumer. A fixture alone doesn't prove host behavior.

## Check an upstream patch

Run `bun run host:check`. Exit 1 can mean the latest release isn't verified.
Read `newestStable` and `nextStep`. To investigate, run
`bun run host:check --download VERSION` with the exact stable version.

Use the printed `run:` command **with all three environment assignments**.
Append `--probe` first. A bare probe selects the default binary instead.
If the download is a stub, inspect the package and `bun pm untrusted` in
the scratch directory. Don't change global trust settings or accept an
unverified binary. Stop if the probe fails.

## Bump train

1. Pin matching `@opencode/{ai,client,plugin,protocol,schema}` versions,
   the required `effect` peer and compatible `@opentui/*` packages.
   Update both dependency lists in `scripts/check-tool-contracts-host.ts`.
2. Run `bun install`, `bun run typecheck` and `bun run build`.
3. Repeat the probe, then run the printed command unchanged for the full
   matrix. Check [installed parity](../.vv/runbooks/native-checks.md) on
   the same binary. Record the three outcomes separately.
4. Update `src/hosts.json` only after verifying that binary and resolving
   mandatory failures. Run `bun run check`, `bun run pack:check` and
   `bun run release:check`. [Publication](../.vv/runbooks/release.md)
   needs separate permission.
