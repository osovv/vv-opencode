# Updating to a new OpenCode host

This document is the operating procedure for keeping vv-opencode compatible with the
current OpenCode 2.x line without publishing a package release for every upstream patch.

## Compatibility model

Three levels, evaluated in order:

| Level | Meaning | User-visible behavior |
|---|---|---|
| `verified` | The exact version is listed in `src/hosts.json` with live-host evidence; see the release notes for which gates ran | No warning |
| `tolerated` | Inside the supported window but without fresh evidence | One warning on install/init/sync/launch; `vvoc status` shows `tolerated` |
| `unsupported` | Outside the window (1.x, 3.x, prereleases) | Fail closed before any config write |

The window is **major-bounded**: `>=2.5.1 <3.0.0` (`src/lib/host-compat.ts`,
`package.json` `engines.opencode`). A 3.x host is never accepted implicitly; it needs a
migration change like the one that produced the native v2 plugin line.

Two different pins must not be confused:

- **Build pins** (`dependencies` / `devDependencies`) are exact. They are the SDK the
  bundle is compiled against and guarantee one copy of `effect` for schema identity.
  They move in a bump train, not per upstream patch.
- **Host acceptance** is the window above plus the verified list. It is what decides
  whether an already-installed host is allowed to run vvoc.

`tolerated` exists so an upstream patch never bricks an installation: the plugin still
loads, the CLI still reports, and config writes proceed best-effort.

## Routine: upstream published a patch (2.x.y)

1. Run `bun run host:check`. Exit 1 also means the newest release is not yet verified.
   Read `newestStable` and `nextStep` before diagnosing an installation failure.
2. If it prints `newestStable=<version> (verified)` — nothing to do.
3. If it prints `(tolerated)`, the release can already be used. No vvoc release is required.
   To investigate or promote it, run `bun run host:check --download VERSION` with the exact
   stable version. This prepares the version directory and **prints**, but does not execute,
   a `run:` command. Copy the command after `run:` **including all three environment
   assignments**, and append `--probe`. A bare `bun run contracts:host --probe` would
   select the default host instead.
   If Bun blocked the package's `postinstall`, the path may contain a placeholder.
   The reporter refuses to print a gate command for that stub. Inspect the package
   and `bun pm untrusted` inside the reported scratch directory. Only if you
   approve that package's script, run `bun pm trust @opencode/cli` there and retry;
   otherwise use an independently verified binary. Do not change global trust settings.
4. If the probe fails, leave the version unverified and investigate before promotion.

## Bump train: a new minor (2.N.0) or a promoted patch

1. `bun add --exact @opencode/{ai,client,plugin,protocol,schema}@<version> effect@<peer>`
   (match `@opencode/schema` dependencies and the `@opencode/client` peer), and the matching `@opentui/*`
   versions when their peer floors move.
2. Update `NATIVE_PINNED_DEPENDENCIES` / `NATIVE_PINNED_DEV_DEPENDENCIES` in
   `scripts/check-tool-contracts-host.ts` to the same versions.
3. `bun install && bun run typecheck` — fix compile breaks (host API changes).
4. `bun run build`.
5. Run the live gates against the exact host:
   Use the command printed by `host:check --download` above, first with `--probe`
   for the host seam and then unchanged for the full tool matrix on the same binary.
6. Record the results of the probe, full tool matrix and installed-package parity
   separately. Do not promote a version with unresolved failures in mandatory rows.
   Update `src/hosts.json` only after reviewing the evidence for that exact binary.
7. `bun run check && bun run pack:check && bun run release:check`.
8. For an authorized release, follow the [channel and recovery procedure](releases.md).
   Do not use a patch bump as a test: it can promote a candidate to stable.

## Verified host: 2.5.1

On 2026-12-12, the 3.0.0-rc.1 runtime passed 26 probe assertions and 14 tool
contract checks with OpenCode 2.5.1. The initial full run did **not** pass:

- Subagents now run in the background. Interrupting the idle parent did nothing,
  and the first child could be an auxiliary session. The corrected probe cancels
  the running implementer job and checks the parent's `cancelled` notification
  for that job's child ID. The isolated delivery checks passed on both hosts.
- Both TUI rows initially failed with zero scenarios recorded. The startup
  cause was not captured. The failure did not recur in the isolated full run.

OpenCode 2.5.1 is now the minimum and the only entry in `src/hosts.json`.
The installed-package harness requires a cancellation notification for the exact
active background child. An HTTP success or interruption of the parent does not count.
Keep the role models pinned to the loopback cohort and `./.vvoc/vvoc.json` in the
host child's working directory so the test does not use built-in role defaults.

## Where things live

| Concern | File |
|---|---|
| Window, classification | `src/lib/host-compat.ts` |
| Verified host list (data) | `src/hosts.json` |
| Drift reporter | `scripts/host-check.ts` (`bun run host:check`) |
| Live contract gate | `scripts/check-tool-contracts-host.ts` (`bun run contracts:host`) |
| Installed-package parity | `scripts/e2e-v2.ts` (`bun run e2e:v2`) |
| Runtime discovery predicate | `src/runtime/client.ts`, `src/runtime/types.ts` |
