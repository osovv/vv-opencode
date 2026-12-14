# Runtime ownership audit

## Model choices during session creation

`model-registry.ts` decides whether a child inherited its agent model and which
model the family selected. `context.ts` owns host reads and `switchModel`.
The creation event is a hint: the runtime reads the child. An explicit choice
ends reconciliation without recording family defaults. For an inherited model
it resolves the family, then verifies the child's identity, location, lineage, agent, model and current
role override before switching. A move, a manual selection or disabling role
overrides during lookup must win. Exercise these races with
`timeout 300 bun test src/plugins/model-roles.integration.test.ts -t "while resolving its root"`.

## Family settings and inspection

The main change is that inspecting a session no longer chooses its future settings. The first work that needs family policy, or an explicit edit, can still create the record. The other changes address lost edits and resource lifetime. This is not a claim that all prompts run faster.

## What changed and how to check it

| Question | Decision and evidence |
| --- | --- |
| Who owns settings? | OpenCode stores the root record. The CLI and TUI share `runtime/session-actions.ts`; neither owns another copy. Five pairs of separate CLI processes changed different toggles on one server. Both changes and the unrelated `foreign: "keep"` field survived every pair. In a separate baseline replay both processes reported success but the host still had `analytics: true`. |
| Which operations can write? | `runtime/family-policy.ts` separates observation from `configFor` work admission. The old registered RPC issued a metadata update on an empty root in the fake host. The standalone `vvoc inspect` CLI did not reproduce that write on either revision. On the isolated candidate host it left the key absent in all five trials. A registered-hook test includes the redaction interceptor before tool inspection. |
| Which rules need one implementation? | Runtime and client reads use the same parent-before-fork traversal. It returns the checked root, rejects missing or mismatched IDs, cycles and excessive depth. A child moved or manually switched during policy lookup is not switched back. |
| Which state can go? | The process-wide coordinator table and retained lock promises are gone. The runtime shares only reads queued before host dispatch. A test with 20 callers requesting one child observed 2 host reads instead of 40. A later move must still be visible. Peak Hours no longer keeps a decision after a family toggle. |
| Who cleans up? | The acquiring plugin owns each successful registration. Rollback preserves the setup error; teardown attempts all callbacks in reverse order. Twenty acquire/release cycles verified one shared runtime per pair, a new instance on the next cycle and no remaining inspection handlers. Deletion retires editor state, family auxiliary targets, redaction timers and dependent frame restorers. |
| Where are the boundaries? | A scan of 164 pre-change production source files found no cycles in explicit local imports. The TUI settings command no longer imports the CLI. Exact plugin-context identity still controls runtime sharing, not directory equality. |
| Which types are necessary? | Keep checked native interfaces where OpenCode and the test host differ. Remove unused fork/log methods from the runtime import client, unused identity and model projections and test-only event decoders. Native editor and hook types remain checked at build time. |
| Can checking a result create it? | The old test endpoint initialized settings itself. The installed harness now checks host metadata independently. This exposed native `generate` skipping the normal context hook. The runtime now handles that work directly; the fixture verifies both `generate` and synthetic dispatch without pre-binding. |

## Isolated measurements

Baseline `b576a33` and this change, Linux, pinned OpenCode 2.5.1. Three fresh hosts per mode and revision, rotating mode order, private home and data directories and a loopback-only network namespace. The driver used `bootAggregateHost` with no plugin, just Model Roles, or the full package. After opening a root it sent four sequential synthetic turns, created 20 siblings under that root, then sent one turn to each concurrently. A wrapper counted plugin-context `session.get` calls, not database or HTTP requests. It recorded setup inside the plugin and polled for the scripted reply every 10 ms. The batch excludes child creation. Values are medians, baseline → candidate.

| Mode | Setup ms | First turn ms | Repeat ms | 20-child batch ms | Batch reads | RSS after batch MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| OpenCode alone | — | 553 → 509 | 46 → 43 | 552 → 600 | — | 340 → 341 |
| Model Roles | 21 → 15 | 928 → 932 | 50 → 64 | 630 → 629 | 61 → 40 | 376 → 364 |
| Full VVOC | 34 → 29 | 1107 → 1255 | 99 → 106 | 990 → 1000 | 580 → 351 | 445 → 439 |

The full package made 16 reads on the first turn in both runs. The repeat count went from 14 to 15 because the peak-hours decision must follow current family policy. The batch saved 229 calls in each of three trials. Full batch latency ranges overlapped (925–1111 vs 881–1052 ms). Logging was synchronous and host background turns can vary. The observed first-turn slowdown deserves further measurement; three runs cannot establish a latency or memory improvement.

A separate run kept one host alive for ten batches of 20 new children, deleting each batch after the replies. Post-deletion process RSS samples went from 414 to 525 MiB with VVOC and from 332 to 417 MiB without it. Both series fell and rose again. This short run is not a heap-retention test or proof of leak freedom. The deterministic checks target resource ownership rather than a noisy RSS threshold.

## Limits and reproduction

- See [session families](configuration.md#session-families) for the local writer boundary. Host reads and subsequent writes are not a transaction against external writers.
- `timeout 300 bun test src/index.test.ts src/runtime src/plugins/model-roles.integration.test.ts src/commands/session.test.ts` exercises the deterministic boundaries. `bun run e2e:v2` uses the installed package and the pinned host; see [the harness](../scripts/e2e-v2/README.md). The timing wrapper was a disposable experiment, not part of the shipped plugin or CI.
- The audit traced the listed paths, not every possible OpenCode version or schedule. It used scripted local responses, not model evaluations. Live Telegram and a live session WebSocket provider were not used.

## Follow-up: warm calls and workspace lifetime

On `95edc12`, a temporary wrapper in an isolated build captured the caller before each queued read, then timed the actual `session.get` promise. Nine repeat turns after one initial turn each made 15 reads. The median of the per-turn sums was **3.8 ms**. This includes scheduling, excludes configuration projection and is not a measurement of end-to-end time saved by caching.

| Reads | Consumer |
| ---: | --- |
| 5 | Workspace, warming, pressure policy, pressure model lookup and analytics during prompt handling |
| 7 | Runtime context, redaction, editor routing, web tools, system context, history compaction and pressure visibility |
| 3 | Peak Hours, another redaction check and idle scheduling |

These are different decision points. A shared cross-hook cache could retain an old toggle or session location. This follow-up does not add one.

A separate test kept one OpenCode 2.5.1 host and root alive per run. It created 20 children concurrently, sent each a scripted loopback turn, waited for replies, deleted all 20 and repeated 50 times. A temporary probe counted the workspace plugin's owned instruction IDs after each batch, with forced Bun garbage collection. No probe or collection call ships in VVOC.

| Deleted children | 0 | 200 | 400 | 600 | 800 | 1,000 | After 2.5 s idle |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `95edc12` | 1 | 201 | 401 | 601 | 801 | 1,001 | 1,001 |
| With native deletion cleanup | 1 | 1 | 1 | 1 | 1 | 1 | 1 |

The final JS heap was about 113 MiB in both runs. The direct count exposed stale IDs that would otherwise each trigger an unnecessary removal attempt on shutdown. This result concerns instruction bookkeeping only. Session deletion does not delete local workspace directories or user notes. `workspace.test.ts` also delays policy resolution and instruction writes across cleanup to exercise the handoff to a replacement plugin.
