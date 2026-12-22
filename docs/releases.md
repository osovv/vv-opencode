# Release and recovery

**`bun run release:bump` publishes. Never use it to test a change.** Get explicit approval for the version and channel. Normal pushes do not publish.

## Before a release

1. Check the intended merged commit, clean branch, `origin`, latest reachable tag and `npm view @osovv/vv-opencode dist-tags --json`. Verify that the version and tag are unused.
2. Review changes since the last stable version, not just the previous RC. Test [migration](migrate-to-v3.md) and rollback with disposable profiles. For 3.0 include stock 2.14.2 and customized skills. Check for superseded instructions in commit footers; a consistency check cannot validate migration advice.
3. Run `bun run check` and review [host evidence](../scripts/e2e-v2/README.md). Confirm npm trusted publishing, branch and tag push access, `opencode` on `PATH` and a `gh` login that can dispatch and watch workflows and create releases. `gh run watch` does not support fine-grained PATs.

## Publish one target

Use `bun run release:bump VERSION --channel CHANNEL`, replacing both placeholders. Pair `X.Y.Z-rc.N` with `rc` or an accepted `X.Y.Z` with `latest`. Do not use a patch bump to test a candidate.

The [wrapper](../scripts/release-bump.ts) generates a summary through OpenCode, updates the version, schema ID and changelog, then commits and pushes. Check the model before sending release material. `VVOC_RELEASE_SUMMARY_MODEL` and `VVOC_RELEASE_SUMMARY_TIMEOUT_MS` override the [defaults](../scripts/release-summary.ts).

The wrapper dispatches [publish.yml](../.github/workflows/publish.yml) for that exact SHA. After CI publishes and npm reports the matching `gitHead`, the local wrapper pushes the annotated tag and creates the GitHub Release. Keep the local process running. Do not bypass the wrapper.

## If the session or runner stops

Do not bump again. Inspect local changes first. Set `VERSION` without `v` and `SHA` to the release commit, if created, before checking remote state.

```sh
git status --short --branch
git log -3 --oneline
git ls-remote origin refs/heads/main "refs/tags/v${VERSION}*"
gh run list --workflow publish.yml --commit "$SHA"
npm view "@osovv/vv-opencode@$VERSION" gitHead
npm view @osovv/vv-opencode dist-tags --json
gh release view "v$VERSION"
```

Watch an active run rather than resubmitting. Allow for registry lag. If a version or tag points to another SHA, stop. Never move a published tag. If npm reports the expected SHA, recover only the missing tag or release notes for that commit. Verify the annotated tag's peeled commit, the prerelease flag and that an RC left `latest` unchanged.

Deprecation needs separate approval and an explicit version range. Verify the stable replacement, upgrade and rollback first. Do not deprecate `latest` for a candidate or unpublish old versions as cleanup.
