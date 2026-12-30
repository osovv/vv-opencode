import hosts from "../hosts.json" with { type: "json" };

/** Oldest native OpenCode host vvoc accepts. */
export const MIN_SUPPORTED_OPENCODE_VERSION = "2.5.1";

/** First native OpenCode major version vvoc refuses: majors are never tolerated implicitly. */
export const MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE = "3.0.0";

/** Human-readable hard supported window. */
export const SUPPORTED_OPENCODE_VERSION_RANGE = `>=${MIN_SUPPORTED_OPENCODE_VERSION} <${MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE}`;

// Sorting more than one verified host invokes the parser at module initialization.
const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

/** Host versions with fresh live-host evidence, newest first. */
export const VERIFIED_HOST_VERSIONS: readonly string[] = Object.freeze(
  [...(hosts.verified ?? [])].sort(compareVersionStrings),
);

/** Newest verified host version, or the window floor when no evidence is recorded. */
export const VERIFIED_HOST_VERSION = VERIFIED_HOST_VERSIONS[0] ?? MIN_SUPPORTED_OPENCODE_VERSION;

/** Support classification for one host version. */
export type OpenCodeHostSupport = "verified" | "tolerated" | "unsupported";

export function parseOpenCodeVersion(
  version: string,
): readonly [number, number, number] | undefined {
  const match = version.trim().match(VERSION_PATTERN);
  if (!match) return undefined;
  // Prerelease builds are outside the supported stable window.
  if (match[4] !== undefined) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])] as const;
}

function compareVersions(
  left: readonly [number, number, number],
  right: readonly [number, number, number],
): number {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}

/** Order two version strings newest first; unparsable versions sort last. */
function compareVersionStrings(left: string, right: string): number {
  const a = parseOpenCodeVersion(left);
  const b = parseOpenCodeVersion(right);
  if (a === undefined) return b === undefined ? 0 : 1;
  if (b === undefined) return -1;
  return compareVersions(b, a);
}

export function isSupportedOpenCodeVersion(version: string): boolean {
  const current = parseOpenCodeVersion(version);
  if (current === undefined) return false;
  return (
    compareVersions(current, parseOpenCodeVersion(MIN_SUPPORTED_OPENCODE_VERSION)!) >= 0 &&
    compareVersions(current, parseOpenCodeVersion(MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE)!) < 0
  );
}

export function isVerifiedOpenCodeVersion(version: string | undefined): boolean {
  if (!version) return false;
  const normalized = version.trim().replace(/^v/, "");
  return VERIFIED_HOST_VERSIONS.includes(normalized);
}

export function openCodeHostSupport(version: string): OpenCodeHostSupport {
  if (!isSupportedOpenCodeVersion(version)) return "unsupported";
  return isVerifiedOpenCodeVersion(version) ? "verified" : "tolerated";
}
