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

The window is **major-bounded**: `>=2.0.18 <3.0.0` (`src/lib/host-compat.ts`,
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

After the cancellation fix, `bun run e2e:v2` passed on both 2.2.5 and 2.5.1:
40 verified rows, one accepted offline WebSocket residual and no failed or
unverified rows per host. Each combined run passed all 19 TUI scenarios.

The stable-readiness build uses `@opencode/{ai,client,plugin,protocol,schema}` `2.5.1`
and Effect 4.1.0. Both Linux x64 hosts passed the 26-assertion probe, 14 tool
checks and full parity with those dependencies. OpenCode 2.5.1 is the default
verified host; 2.2.5 remains verified. See `src/hosts.json`.

## Known observations on 2.2.5

Measured by `bun run contracts:host --probe` on 2026-11-04:

- `schemaArgumentDescriptions=dropped` — the host converts tool input schemas through a
  Standard Schema pass that does not carry per-argument `.describe()` text. Tool and
  argument names still reach the model; argument descriptions do not.
- `hostArgNormalization=host-normalized` — unknown keys are stripped and defaults are
  applied before the plugin tool sees the arguments. Type-invalid values are still
  rejected by the plugin contract layer (`INVALID_INPUT`), which the probe verifies.
- The historical nine-tool matrix predates removal of the workflow plugin.
  For VVOC 3.0.0-rc.1 the 2.2.5 matrix passed 14 checks across four owned tools
  and 12 definitions. The isolated harness must pin the vvoc role models to the cohort model
  and keep `./.vvoc/vvoc.json` at the host child's working directory: since 2.2 the host
  resolves the built-in role defaults instead of falling back to the session model.

## Where things live

| Concern | File |
|---|---|
| Window, classification | `src/lib/host-compat.ts` |
| Verified host list (data) | `src/hosts.json` |
| Drift reporter | `scripts/host-check.ts` (`bun run host:check`) |
| Live contract gate | `scripts/check-tool-contracts-host.ts` (`bun run contracts:host`) |
| Installed-package parity | `scripts/e2e-v2.ts` (`bun run e2e:v2`) |
| Runtime discovery predicate | `src/runtime/client.ts`, `src/runtime/types.ts` |
