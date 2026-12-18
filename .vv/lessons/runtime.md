# Measure the resource you expect to change

OpenCode 2.5.1 on Linux, December 2026. [Original measurements and method](https://github.com/osovv/vv-opencode/blob/c73ccef/docs/runtime-audit.md).

## Session reads

Three isolated hosts per revision ran four synthetic turns and a batch of 20 children against loopback providers. Compared with `b576a33`, the full plugin reduced `session.get` calls per batch from 580 to 351. Latency ranges overlapped. Fewer reads didn't establish a speedup.

On `95edc12`, each of nine repeat turns made 15 reads. The median sum of read times per turn was 3.8 ms. Different hooks can see different locations or policy changes. Don't cache across them on the strength of a call count.

When testing ownership, observe native metadata before asking VVOC to read it. An earlier test endpoint created the record it was meant to verify. Inspection must not choose a new family's settings.

## Workspace lifetime

One root stayed alive for 50 batches of 20 children. Each child ran a scripted turn and was deleted. After forced garbage collection:

| Owned instruction IDs | Start | After 1,000 deletions |
|---|---:|---:|
| `95edc12` | 1 | 1,001 |
| With deletion cleanup | 1 | 1 |

Both heaps ended near 113 MiB. Count retained IDs directly; neither heap size nor this result proves general leak freedom. Cleanup of instructions doesn't delete a user's workspace. See [workspace tests](../../src/plugins/context-management/workspace.test.ts).
