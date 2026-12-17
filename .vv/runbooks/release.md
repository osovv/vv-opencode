# Release and recovery

**`release:bump` publishes. Never run it as a test.** Obtain explicit
authorization for the version and channel. Normal pushes don't publish.

## Before publishing

1. Check the clean branch, merged commit, `origin`, latest reachable tag
   and `npm view @osovv/vv-opencode dist-tags --json`. Confirm the version
   and tag are unused. Check `opencode` on `PATH`, Git push access and `gh`
   access to dispatch and watch workflows and create releases.
2. Review changes since the last stable release, including all RCs. Test
   [migration](../../docs/migrate-to-v3.md) and rollback on disposable
   profiles, including a stock 2.14.2 profile and one with edited skills for 3.0.
3. Check the changelog and commit footers for contradictory migration steps.
   `release:check` checks version consistency, not instructions. It requires
   one matching top entry and no `Unreleased` section.
4. Review [host evidence](native-checks.md). Run `bun run release:check`,
   `bun run check` and `bun run pack:check`. Stop on failure.

## Publish once

Run `bun run release:bump VERSION --channel CHANNEL` with the approved values.
Use `rc` for `X.Y.Z-rc.N` and `latest` for `X.Y.Z`. A patch bump can promote
a candidate to stable. Don't bypass the wrapper with a manual dispatch.

The wrapper generates a summary via `opencode run --standalone`, updates
the package, schema ID and changelog, checks consistency, commits and pushes.
It dispatches [publish.yml](../../.github/workflows/publish.yml) for the
exact release SHA. CI verifies and publishes to npm. The wrapper waits for
matching npm `gitHead` before pushing the annotated tag and creating the
GitHub Release locally.

## Recover an interrupted release

**Don't bump again.** Set `VERSION` without `v` and `SHA` to the release
commit. Find the last completed step:

```sh
git status --short --branch
git log -3 --oneline
git ls-remote origin refs/heads/main "refs/tags/v${VERSION}*"
gh run list --workflow publish.yml --commit "$SHA"
npm view "@osovv/vv-opencode@$VERSION" gitHead
npm view @osovv/vv-opencode dist-tags --json
gh release view "v$VERSION"
```

Watch an active run. Registry metadata can lag. If a version or tag points
elsewhere, stop. Never move a published tag. If npm matches, recover only
missing tags or release notes for that SHA. Verify the peeled tag, prerelease
flag and, for an RC, that `latest` didn't move.

Deprecation needs separate approval. Don't deprecate `latest` while its
replacement is a candidate. Verify stable install, upgrade and rollback
first. Don't unpublish as a substitute.
