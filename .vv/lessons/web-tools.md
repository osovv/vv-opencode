# Check provider inputs, not just registration

On OpenCode 2.5.1 (14 December 2026), a fake search provider registered through `ctx.websearch.transform` appeared in the catalog. A request with `query`, `providerID`, `count: 3` and `freshness: "week"` returned HTTP 200. The provider saw only `query`. The [registry call](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/websearch.ts#L203-L210) explains why. No paid provider was used.

Before switching [VVOC web tools](../../docs/guides/web.md) to the native registry, check the actual provider input, per-session routing and the model-facing result. Test fetch separately: the [native implementation](https://github.com/anomalyco/opencode/blob/v2.5.1/packages/core/src/tool/plugin/webfetch.ts#L168-L174) rejected non-text bodies. Include an image and a PDF in the comparison.
