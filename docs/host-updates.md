# OpenCode compatibility

Run `bun run host:check` to compare stable upstream releases with [the supported window](../src/lib/host-compat.ts) and [verified versions](../src/hosts.json). Read `newestStable` and `nextStep`: exit 1 can mean the newest version is not verified, not that setup is broken.

- **Verified:** the exact host has recorded live evidence.
- **Tolerated:** a stable version inside the window can run with a warning. A new patch alone does not require a VVOC release.
- **Unsupported:** setup rejects the host before writing configuration. Changing the supported window requires a compatibility decision, not just a new SDK pin.

## Check host semantics

When behavior depends on hook order, tool visibility or model selection, check the SDK and the matching upstream release. A type alone cannot tell you which model handled a request.

Exercise two cases that should produce different results on an isolated host. [Observe the effect independently](../scripts/e2e-v2/README.md#independent-observations), for example on the loopback provider rather than in the requested settings. Keep a regression case beside the consumer. If you cannot distinguish the alternatives, report the behavior as unverified.

## Select a candidate

Run `bun run host:check --download VERSION` with an exact stable version. It prepares the binary and prints a command without executing it. If Bun blocked `postinstall`, inspect the package and `bun pm untrusted` in the reported scratch directory. Trust `@opencode/cli` there only with approval, or provide an independently verified binary. Never change global trust settings to pass a check.

Check the source of the binary. Keep all three assignments from the printed `run:` line (`VVOC_HOST_VERSION`, `VVOC_E2E_V2_HOST`, `VVOC_E2E_V2_HOST_SHA256`). Replace the trailing `bun run contracts:host` with `bun run verify:host` when testing the candidate. A bare command can test a different host.

## Bump train

1. If moving build pins, update the exact `@opencode/*` SDK versions, compatible `effect` and TUI peers in `package.json` and the matching `NATIVE_PINNED_*` tables in [the native matrix](../scripts/check-tool-contracts-host.ts). Run `bun install` and `bun run typecheck`. Keep a single compatible `effect` for schema identity.
2. Run `bun run verify:host` with the candidate assignments. Review the probe, native contracts and [installed-package evidence](../scripts/e2e-v2/README.md#modes) separately. Stop on unresolved mandatory failures.
3. Only after verifying that exact binary, update `src/hosts.json`. If the default host changes, update the [binary pin](../scripts/e2e-v2/host.ts) and confirm the default selection works without candidate overrides. Keep `engines.opencode` and the runtime window consistent.
4. Run `bun run check`. Publish only with separate [release authorization](releases.md).
