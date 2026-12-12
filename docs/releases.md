# Release and recovery

This is a maintainer procedure. `release:bump` publishes; it is **not a dry run**.
Follow the [deployment policy](../.grace/context/deployment.xml). Never run publication as part of a test.

## Before a release

1. Use a clean checkout of the intended merged commit. Check the branch, remote, latest reachable tag, and `npm view @osovv/vv-opencode dist-tags --json`. A local `main` can include unpublished work.
2. Read the cumulative changes since the last **stable** release, not just the previous RC. Verify setup and rollback with disposable profiles. For 3.0, include both a default 2.14.2 profile and a profile with edited skills.
3. Run the [release checks](development.md) and review the host evidence. Confirm the intended version, immutable tag name and channel are available.
4. Check for duplicate `Unreleased` sections and for superseded migration instructions in commit footers. The summary and the conventional changelog can disagree. A passing `release:check` does not prove that the migration text is correct.

## Choose exactly one target

The following are examples, not a sequence to run. Use the actual authorized version.

| Intent | Example publication command |
|---|---|
| Next candidate after rc.2 | `bun run release:bump 3.0.0-rc.3 --channel rc` |
| Stable, only after acceptance | `bun run release:bump 3.0.0 --channel latest` |

Both the wrapper and the publication workflow reject mismatched channels.
Only `X.Y.Z` goes to `latest` and `X.Y.Z-rc.N` to `rc`. Other prereleases
are rejected. Do not dispatch the workflow manually to bypass the wrapper.
`release:check` requires a single top entry for the package version and rejects
`Unreleased` sections and the old manual Spec Guard removal instruction.

## What the wrapper does

1. Reject if the worktree is dirty
2. Bump `package.json` via `npm version --no-git-tag-version`
3. Generate a required AI release summary with `opencode run --standalone`
4. Prepend a `### Summary` section plus conventional commit details to `CHANGELOG.md`
5. Update `schemas/vvoc/v3.json` `$id` to the new version
6. Run `release:check` for consistency
7. Create a release commit without creating a tag
8. Push only the current branch to `origin`
9. Dispatch `publish.yml` through `gh` with the exact package version and release commit SHA
10. Wait for the dispatched CI run to finish successfully
11. Retry npm metadata propagation, then verify that npm reports the exact release commit as the published `gitHead`
12. Create and push the annotated tag locally, then create the GitHub Release through `gh`

### Local prerequisites

- `opencode` must be available from `PATH`.
- `gh` must be installed and authenticated with permission to dispatch/watch workflows and create releases in the repository. `gh run watch` does not support fine-grained PAT authentication; use a supported `gh` login such as OAuth or a classic token.
- The summary model defaults to `deepseek/deepseek-flash`; override with `VVOC_RELEASE_SUMMARY_MODEL=provider/model` and the per-attempt timeout with `VVOC_RELEASE_SUMMARY_TIMEOUT_MS=120000`.
- Run `release:bump` from a checked-out branch with branch and tag push access to `origin`. A normal branch push never publishes by itself; the wrapper explicitly dispatches the workflow for the exact pushed commit.

The GitHub Actions workflow checks out the requested commit SHA, verifies that its `package.json` version matches the dispatch input, and runs full validation (typecheck, lint, fmt check, tests, build, pack check, and `release:check`). Only after every gate passes does it publish to npm with provenance. The local wrapper waits for that CI result, retries registry metadata propagation, verifies npm `gitHead`, and only then uses the maintainer's authenticated `git` and `gh` clients to create the annotated `vX.Y.Z` tag and GitHub Release. This avoids GitHub App token restrictions on tagging commits that contain workflow changes while preserving verification-before-tagging.

The workflow uses npm provenance/trusted publishing (`id-token: write`) and read-only repository contents access. It can only publish through an explicit `workflow_dispatch` request; normal branch and tag pushes do not publish. Tag and GitHub Release creation happen locally only after the workflow succeeds. Configure npm trusted publishing for this GitHub repository/package, or adapt the publish step to use an `NPM_TOKEN` secret if token-based publishing is required.

`bun run release:check` verifies independently that `package.json` name, version, and `schemas/vvoc/v3.json` `$id` and config format version are all consistent; run it anytime.

## If the session or runner stops

Do not run another bump until you know which side effects happened.

```bash
git status --short --branch
git log -3 --oneline
git ls-remote origin refs/heads/main "refs/tags/v${VERSION}*"
gh run list --workflow publish.yml --commit "$SHA"
npm view "@osovv/vv-opencode@$VERSION" gitHead
npm view @osovv/vv-opencode dist-tags --json
gh release view "v$VERSION"
```

Set `VERSION` without a leading `v` and `SHA` to the release commit before these lookups.
If the run is active, watch that run. Registry metadata can lag publication.
If a version or tag exists with another SHA, stop. Never move a published tag.
If npm already reports the correct SHA, recover only missing tags or GitHub release notes
using the [deployment policy](../.grace/context/deployment.xml). Check the annotated tag's
peeled commit, the prerelease flag, and that an RC left `latest` unchanged.

## Retiring an old release

Deprecation is a separate maintainer decision. Do not deprecate the version served by
`latest` while the replacement is still a candidate. First verify stable installation,
upgrade from the previous stable version, rollback, and the migration guide. Decide
explicitly whether a warning should apply to one version or an entire line. Do not
unpublish old packages as a substitute for deprecation.
