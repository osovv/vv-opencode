#!/usr/bin/env bun
// FILE: scripts/check-docs-sync.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify live registry claims and local Markdown routes in README, AGENTS and extracted guides.
//   SCOPE: Offline registry, CLI table, host, pin, plugin, file and anchor checks; ignore explicitly historical or illustrative guide sections.
//   DEPENDS: [node:fs, node:path, scripts/check-package]
//   LINKS: [M-RELEASE-AUTOMATION]
//   ROLE: SCRIPT
//   INVARIANT: Validate all public paths and names, counting the shared editor once for server claims.
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   DocsSyncIssueCode - Stable docs-sync failure codes.
//   DocsSyncIssue - File-aware docs-sync validation result.
//   DocsSyncRegistries - Live registries derived from repository code plus per-registry anchor issues.
//   NUMBER_WORDS - English count words accepted inside documented numeric claims.
//   COUNT_TOKEN_PATTERN - Alternation of accepted count tokens (digits or English words).
//   TUI_PLUGIN_EXPORT - Non-server plugin allowed in the documented export list.
//   COUNT_CLAIM_PATTERNS - Prose forms that state a server-plugin count.
//   HOST_CLAIM_PATTERNS - Prose forms that identify a verified host.
//   PIN_CLAIM_PATTERN - Dependency version in a documented SDK pin.
//   CLI_META_COUNT_PATTERN - Plugin count in the CLI description.
//   parsePluginSubpaths - Collect the ./plugins/* subpaths from manifest exports.
//   parseCliCommands - Collect the top-level command names from the src/cli.ts subCommands block.
//   parseVerifiedHostVersions - Read and sort the src/hosts.json verified-host list, newest first.
//   parseOpencodePins - Collect the exact @opencode/* dependency pins from the manifest.
//   parseRootPluginExports - Collect ROOT_PLUGIN_EXPORTS from scripts/e2e-v2/core.ts.
//   parseInstalledSubpathCount - Collect the standalone-subpaths count literals from scripts/e2e-v2/core.ts.
//   parseServerPlugins - Collect VVOC_SERVER_PLUGINS from src/index.ts.
//   extractBalancedBlock - Slice a braced registry body.
//   parseVersionParts - Split a stable version for numeric comparison.
//   pluginDisplayName - Derive the prose display name of one plugin export ("hashline-edit" -> "Hashline Edit").
//   countFromToken - Map a documented count token (digits or English word) to a number.
//   readMarkdownSection - Slice one markdown section by its heading line.
//   readDocsSyncRegistries - Derive every registry from the repository files under one root.
//   sortedNames - Sort a copy for deterministic comparisons.
//   sameNameSet - Compare sorted registry entries.
//   nameSetDelta - Describe missing and unexpected entries.
//   collectDocsSyncIssues - Assert README.md/AGENTS.md claims and cross-registry agreement, and return deterministic issues.
//   readDoc - Report a missing documentation file.
//   readFileIfPresent - Load optional text relative to the repository.
//   checkDocsSync - Print docs-sync diagnostics and return a process-style status code.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-003 - Separate export and server counts.]
// END_CHANGE_SUMMARY

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { pluginExportName } from "./check-package.ts";

export type DocsSyncIssueCode =
  | "REGISTRY_ANCHOR_MISSING"
  | "REGISTRY_MISMATCH"
  | "DOCS_COUNT_CLAIM"
  | "DOCS_HOST_CLAIM"
  | "DOCS_PIN_CLAIM"
  | "DOCS_LINK"
  | "DOCS_CLI_TABLE";

export type DocsSyncIssue = {
  file: string;
  code: DocsSyncIssueCode;
  message: string;
};

export interface DocsSyncRegistries {
  readonly pluginSubpaths: readonly string[];
  readonly pluginNames: readonly string[];
  readonly serverNames: readonly string[];
  readonly cliCommands: readonly string[];
  readonly verifiedHostVersions: readonly string[];
  readonly verifiedHostVersion: string | undefined;
  readonly opencodePins: readonly string[];
  readonly rootPluginExports: readonly string[];
  readonly serverPlugins: readonly string[];
  readonly installedSubpathCounts: readonly number[];
  readonly anchorIssues: readonly DocsSyncIssue[];
}

/** English count words accepted inside documented numeric claims. */
export const NUMBER_WORDS: Readonly<Record<string, number>> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

/** Alternation of accepted count tokens (digits or English words). */
export const COUNT_TOKEN_PATTERN = String.raw`\d+|${Object.keys(NUMBER_WORDS).join("|")}`;

const TUI_PLUGIN_EXPORT = "ContextTuiPlugin";

// START_BLOCK_REGISTRY_PARSERS
/** Collect the `./plugins/*` subpaths from manifest exports. */
export function parsePluginSubpaths(exports: Record<string, unknown> | undefined): string[] {
  const subpaths = Object.keys(exports ?? {}).filter((subpath) => subpath.startsWith("./plugins/"));
  return subpaths.sort();
}

/**
 * Collect the top-level command names from the src/cli.ts `subCommands` block.
 * Both shorthand (`analytics,`) and quoted-key (`"patch-provider": x,`) entries count.
 */
export function parseCliCommands(cliSource: string): string[] | undefined {
  const open = /subCommands\s*:\s*\{/.exec(cliSource);
  if (open === null) return undefined;
  const block = extractBalancedBlock(cliSource, open.index + open[0].length - 1);
  if (block === undefined) return undefined;
  const names: string[] = [];
  for (const line of block.split("\n")) {
    const entry = /^\s+(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_]*))(?:\s*:)?[^,]*,?\s*$/.exec(line);
    if (entry === null) continue;
    names.push(entry[1] ?? entry[2]!);
  }
  return [...new Set(names)].sort();
}

/** Read and sort the src/hosts.json verified-host list, newest first. */
export function parseVerifiedHostVersions(hostsSource: string): string[] | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(hostsSource) as { verified?: unknown };
  } catch {
    return undefined;
  }
  const verified = (parsed as { verified?: unknown }).verified;
  if (!Array.isArray(verified) || verified.some((entry) => typeof entry !== "string")) {
    return undefined;
  }
  return [...(verified as string[])].sort((left, right) => {
    const a = parseVersionParts(left);
    const b = parseVersionParts(right);
    if (a === undefined || b === undefined) return right.localeCompare(left);
    for (let i = 0; i < 3; i++) {
      if (a[i] !== b[i]) return b[i]! - a[i]!;
    }
    return 0;
  });
}

/** Collect the exact `@opencode/*` dependency pins from the manifest dependencies. */
export function parseOpencodePins(manifest: {
  dependencies?: Readonly<Record<string, string>>;
}): string[] {
  return Object.entries(manifest.dependencies ?? {})
    .filter(([name]) => name.startsWith("@opencode/"))
    .map(([, version]) => version)
    .sort();
}

/** Collect ROOT_PLUGIN_EXPORTS names from scripts/e2e-v2/core.ts. */
export function parseRootPluginExports(coreSource: string): string[] | undefined {
  const start = coreSource.indexOf("export const ROOT_PLUGIN_EXPORTS");
  const end = coreSource.indexOf("] as const", start);
  if (start < 0 || end < 0) return undefined;
  const body = coreSource.slice(start, end);
  const names = [...body.matchAll(/^\s*"([A-Za-z0-9]+)",?\s*$/gm)].map((match) => match[1]!);
  return names.length > 0 ? names : undefined;
}

/** Collect the standalone-subpaths count literals (`subpaths.length === N`) from core.ts. */
export function parseInstalledSubpathCount(coreSource: string): number[] | undefined {
  const counts = [...coreSource.matchAll(/subpaths\.length === (\d+)/g)].map((match) =>
    Number(match[1]),
  );
  return counts.length > 0 ? counts : undefined;
}

/** Collect VVOC_SERVER_PLUGINS identifiers from src/index.ts. */
export function parseServerPlugins(indexSource: string): string[] | undefined {
  const start = indexSource.indexOf("export const VVOC_SERVER_PLUGINS");
  const end = indexSource.indexOf("];", start);
  if (start < 0 || end < 0) return undefined;
  const body = indexSource.slice(start, end);
  const names = [...body.matchAll(/^\s*([A-Za-z0-9]+Plugin),\s*$/gm)].map((match) => match[1]!);
  return names.length > 0 ? names : undefined;
}

/** Extract the text of a `{ ... }` block whose opening brace sits at `openIndex`. */
function extractBalancedBlock(source: string, openIndex: number): string | undefined {
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const character = source[i];
    if (character === "{") depth++;
    else if (character === "}") {
      depth--;
      if (depth === 0) return source.slice(openIndex + 1, i);
    }
  }
  return undefined;
}

function parseVersionParts(version: string): [number, number, number] | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (match === null) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}
// END_BLOCK_REGISTRY_PARSERS

// START_BLOCK_NAME_DERIVATION
/** Derive the prose display name of one plugin export ("GuardianPlugin" -> "Guardian"). */
export function pluginDisplayName(pluginName: string): string {
  const stem = pluginName.replace(/Plugin$/, "");
  return stem.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

/** Map a documented count token (digits or English word) to a number. */
export function countFromToken(token: string): number | undefined {
  const lowered = token.toLowerCase();
  if (/^\d+$/.test(lowered)) return Number(lowered);
  return NUMBER_WORDS[lowered];
}
// END_BLOCK_NAME_DERIVATION

// START_BLOCK_DOCS_SCANS
const COUNT_CLAIM_PATTERNS: readonly RegExp[] = [
  new RegExp(`(?:^|[^\\w])(${COUNT_TOKEN_PATTERN})\\s+native server plugins\\b`, "gi"),
  new RegExp(`(?:^|[^\\w])(${COUNT_TOKEN_PATTERN})\\s+native server plugin entry points\\b`, "gi"),
  new RegExp(`(?:^|[^\\w])(${COUNT_TOKEN_PATTERN})\\s+server plugins\\b`, "gi"),
  new RegExp(`(?:^|[^\\w])all\\s+(${COUNT_TOKEN_PATTERN})\\s+plugins\\b`, "gi"),
];

const HOST_CLAIM_PATTERNS: readonly RegExp[] = [
  /pinned(?: native OpenCode)? (\d+\.\d+\.\d+) (?:host|binary)/g,
  /\((\d+\.\d+\.\d+), checked by exact version\)/g,
  /@opencode\/cli@(\d+\.\d+\.\d+)/g,
  /hosts\.json`, currently `(\d+\.\d+\.\d+)`/g,
];

const PIN_CLAIM_PATTERN = /@opencode\/\{[^}]*\}` `(\d+\.\d+\.\d+)`/g;

const CLI_META_COUNT_PATTERN = new RegExp(
  `(?:\u2014|--|\u2015)\\s*(${COUNT_TOKEN_PATTERN})\\s+plugins\\b`,
  "gi",
);

/** Slice one markdown section by its exact heading line. */
export function readMarkdownSection(markdown: string, heading: string): string | undefined {
  const lines = markdown.split("\n");
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start < 0) return undefined;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i]!)) {
      end = i;
      break;
    }
  }
  return lines.slice(start, end).join("\n");
}
// END_BLOCK_DOCS_SCANS

// START_BLOCK_REGISTRY_ASSEMBLY
/** Derive every registry from the repository files under one root. */
export function readDocsSyncRegistries(root: string): DocsSyncRegistries {
  const anchorIssues: DocsSyncIssue[] = [];
  const read = (path: string): string | undefined => {
    const absolute = join(root, path);
    if (!existsSync(absolute)) {
      anchorIssues.push({
        file: path,
        code: "REGISTRY_ANCHOR_MISSING",
        message: "registry file is missing",
      });
      return undefined;
    }
    return readFileSync(absolute, "utf8");
  };

  const manifestSource = read("package.json");
  let manifest: { exports?: Record<string, unknown>; dependencies?: Record<string, string> } | undefined;
  if (manifestSource !== undefined) {
    try {
      manifest = JSON.parse(manifestSource) as typeof manifest;
    } catch {
      anchorIssues.push({
        file: "package.json",
        code: "REGISTRY_ANCHOR_MISSING",
        message: "manifest is not valid JSON",
      });
    }
  }

  const pluginSubpaths =
    manifest !== undefined ? parsePluginSubpaths(manifest.exports) : [];
  if (manifest !== undefined && pluginSubpaths.length === 0) {
    anchorIssues.push({
      file: "package.json",
      code: "REGISTRY_ANCHOR_MISSING",
      message: "no ./plugins/* subpath exports found",
    });
  }
  const pluginNames = pluginSubpaths.map((subpath) => pluginExportName(subpath));
  const editorPaths = ["./plugins/edit-routing", "./plugins/hashline-edit"];
  const hasEditor = editorPaths.some((path) => pluginSubpaths.includes(path));
  if (hasEditor) {
    for (const path of editorPaths) {
      const target = manifest?.exports?.[path] as { import?: unknown; types?: unknown } | undefined;
      if (target?.import !== "./dist/plugins/hashline-edit/index.js" ||
          target.types !== "./dist/plugins/hashline-edit/index.d.ts") {
        anchorIssues.push({
          file: "package.json",
          code: "REGISTRY_MISMATCH",
          message: `${path} must export the shared hashline-edit runtime and declarations`,
        });
      }
    }
  }
  const serverNames = pluginSubpaths
    .filter((path) => path !== "./plugins/hashline-edit")
    .map(pluginExportName);

  const cliSource = read("src/cli.ts");
  const cliCommands = cliSource !== undefined ? parseCliCommands(cliSource) : undefined;
  if (cliCommands === undefined) {
    anchorIssues.push({
      file: "src/cli.ts",
      code: "REGISTRY_ANCHOR_MISSING",
      message: "top-level subCommands block not found",
    });
  }

  const hostsSource = read("src/hosts.json");
  const verifiedHostVersions = hostsSource !== undefined ? parseVerifiedHostVersions(hostsSource) : undefined;
  if (verifiedHostVersions === undefined) {
    anchorIssues.push({
      file: "src/hosts.json",
      code: "REGISTRY_ANCHOR_MISSING",
      message: "no parsable verified host list",
    });
  }

  const opencodePins = manifest !== undefined ? parseOpencodePins(manifest) : [];
  if (opencodePins.length === 0) {
    anchorIssues.push({
      file: "package.json",
      code: "REGISTRY_ANCHOR_MISSING",
      message: "no @opencode/* dependency pins found",
    });
  }

  const coreSource = read("scripts/e2e-v2/core.ts");
  const rootPluginExports = coreSource !== undefined ? parseRootPluginExports(coreSource) : undefined;
  if (rootPluginExports === undefined) {
    anchorIssues.push({
      file: "scripts/e2e-v2/core.ts",
      code: "REGISTRY_ANCHOR_MISSING",
      message: "ROOT_PLUGIN_EXPORTS list not found",
    });
  }
  const installedSubpathCounts = coreSource !== undefined ? parseInstalledSubpathCount(coreSource) : undefined;
  if (installedSubpathCounts === undefined) {
    anchorIssues.push({
      file: "scripts/e2e-v2/core.ts",
      code: "REGISTRY_ANCHOR_MISSING",
      message: "no `subpaths.length === N` installed-surface count literal found",
    });
  }

  const indexSource = read("src/index.ts");
  const serverPlugins = indexSource !== undefined ? parseServerPlugins(indexSource) : undefined;
  if (serverPlugins === undefined) {
    anchorIssues.push({
      file: "src/index.ts",
      code: "REGISTRY_ANCHOR_MISSING",
      message: "VVOC_SERVER_PLUGINS list not found",
    });
  }

  return {
    pluginSubpaths,
    pluginNames,
    serverNames,
    cliCommands: cliCommands ?? [],
    verifiedHostVersions: verifiedHostVersions ?? [],
    verifiedHostVersion: verifiedHostVersions?.[0],
    opencodePins,
    rootPluginExports: rootPluginExports ?? [],
    serverPlugins: serverPlugins ?? [],
    installedSubpathCounts: installedSubpathCounts ?? [],
    anchorIssues,
  };
}
// END_BLOCK_REGISTRY_ASSEMBLY

// START_BLOCK_ISSUE_COLLECTION
function sortedNames(names: readonly string[]): string[] {
  return [...names].sort();
}

function sameNameSet(left: readonly string[], right: readonly string[]): boolean {
  return JSON.stringify(sortedNames(left)) === JSON.stringify(sortedNames(right));
}

function nameSetDelta(expected: readonly string[], actual: readonly string[]): string {
  const missing = sortedNames(expected).filter((name) => !sortedNames(actual).includes(name));
  const extra = sortedNames(actual).filter((name) => !sortedNames(expected).includes(name));
  const parts: string[] = [];
  if (missing.length > 0) parts.push(`missing [${missing.join(", ")}]`);
  if (extra.length > 0) parts.push(`unexpected [${extra.join(", ")}]`);
  return parts.join("; ");
}

/** Assert README.md/AGENTS.md claims and cross-registry agreement, and return deterministic issues. */
export function collectDocsSyncIssues(root: string): DocsSyncIssue[] {
  const registries = readDocsSyncRegistries(root);
  const issues: DocsSyncIssue[] = [...registries.anchorIssues];
  const pathCount = registries.pluginSubpaths.length;
  const pluginCount = registries.serverNames.length;
  const hostVersion = registries.verifiedHostVersion;
  const pinVersions = [...new Set(registries.opencodePins)];

  // Root exposes every public name; the server registers only canonical names.
  if (pathCount > 0) {
    if (registries.rootPluginExports.length > 0 && !sameNameSet(registries.pluginNames, registries.rootPluginExports)) {
      issues.push({
        file: "scripts/e2e-v2/core.ts",
        code: "REGISTRY_MISMATCH",
        message: `ROOT_PLUGIN_EXPORTS disagrees with package.json ./plugins/* exports (${pathCount}): ${nameSetDelta(registries.pluginNames, registries.rootPluginExports)}`,
      });
    }
    if (registries.serverPlugins.length > 0 && !sameNameSet(registries.serverNames, registries.serverPlugins)) {
      issues.push({
        file: "src/index.ts",
        code: "REGISTRY_MISMATCH",
        message: `VVOC_SERVER_PLUGINS disagrees with canonical plugins (${pluginCount}): ${nameSetDelta(registries.serverNames, registries.serverPlugins)}`,
      });
    }
    for (const count of new Set(registries.installedSubpathCounts)) {
      if (count !== pathCount) {
        issues.push({
          file: "scripts/e2e-v2/core.ts",
          code: "REGISTRY_MISMATCH",
          message: `standalone-subpaths check asserts subpaths.length === ${count}, but package.json exports ${pathCount} plugin subpaths`,
        });
      }
    }
    if (pinVersions.length > 1) {
      issues.push({
        file: "package.json",
        code: "REGISTRY_MISMATCH",
        message: `@opencode/* pins disagree with each other: [${[...registries.opencodePins].join(", ")}]`,
      });
    } else if (pinVersions.length === 1 && !/^\d+\.\d+\.\d+$/.test(pinVersions[0]!)) {
      issues.push({
        file: "package.json",
        code: "REGISTRY_MISMATCH",
        message: `@opencode/* pin ${pinVersions[0]} is not an exact version`,
      });
    }
  }

  const guides = existsSync(join(root, "docs"))
    ? readdirSync(join(root, "docs")).filter((name) => name.endsWith(".md"))
    : [];
  const docs: readonly (readonly [string, string | undefined])[] = [
    ["README.md", readDoc(root, "README.md", issues)],
    ["AGENTS.md", readDoc(root, "AGENTS.md", issues)],
    ...guides.map((name) => [`docs/${name}`, readDoc(root, `docs/${name}`, issues)] as const),
  ];

  for (const [file, raw] of docs) {
    if (raw === undefined) continue;
    const prose = raw.replace(/^```[^\n]*\n[\s\S]*?^```[ \t]*$/gm, "");
    for (const match of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
      const href = match[1]!;
      if (/^(?:[a-z]+:|\/\/)/i.test(href)) continue;
      const [path, anchor] = href.split("#");
      const target = resolve(root, path ? join(dirname(file), path) : file);
      if (relative(root, target).startsWith("..") || !existsSync(target) ||
          relative(realpathSync(root), realpathSync(target)).startsWith("..")) {
        issues.push({ file, code: "DOCS_LINK", message: `missing or external local target: ${href}` });
      } else if (anchor && target.endsWith(".md") && statSync(target).isFile()) {
        const headings = readFileSync(target, "utf8").matchAll(/^#{1,6}\s+(.+)$/gm);
        const slugs = [...headings].map((heading) =>
          heading[1]!.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-"));
        if (!slugs.includes(anchor))
          issues.push({ file, code: "DOCS_LINK", message: `missing local anchor: ${href}` });
      }
    }
    const text = raw.split(/(?=^#{1,6} )/m)
      .filter((section) => !/^#{1,6} (?:historical|history|illustrative|example|known observations)\b/i.test(section))
      .join("");

    for (const pattern of COUNT_CLAIM_PATTERNS) {
      pattern.lastIndex = 0;
      for (const match of text.matchAll(pattern)) {
        const claimed = countFromToken(match[1]!);
        if (pluginCount > 0 && claimed !== pluginCount) {
          issues.push({
            file,
            code: "DOCS_COUNT_CLAIM",
            message: `"${match[0].trim()}" claims ${String(claimed)} server plugins, but package.json exports ${pluginCount} distinct plugins`,
          });
        }
      }
    }

    if (pluginCount > 0) {
      const enumeration = /native server plugins \(([^)]*)\)/.exec(text);
      if (enumeration !== null) {
        const listed = enumeration[1]!
          .split(",")
          .map((item) => item.replace(/\s+/g, " ").trim())
          .filter((item) => item.length > 0);
        const expected = registries.serverNames.map((name) => pluginDisplayName(name));
        if (!sameNameSet(listed, expected)) {
          issues.push({
            file,
            code: "DOCS_COUNT_CLAIM",
            message: `plugin enumeration disagrees with package.json exports (${pluginCount}): ${nameSetDelta(expected, listed)}`,
          });
        }
      }

      const boldPlugins = [...new Set([...text.matchAll(/\*\*([A-Za-z0-9]+Plugin)\*\*/g)].map((match) => match[1]!))];
      const unexpected = boldPlugins.filter(
        (name) => !registries.pluginNames.includes(name) && name !== TUI_PLUGIN_EXPORT,
      );
      if (unexpected.length > 0) {
        issues.push({
          file,
          code: "DOCS_COUNT_CLAIM",
          message: `documented plugin entries not exported by package.json: [${unexpected.join(", ")}]`,
        });
      }
    }

    for (const pattern of HOST_CLAIM_PATTERNS) {
      pattern.lastIndex = 0;
      for (const match of text.matchAll(pattern)) {
        if (hostVersion !== undefined && match[1] !== hostVersion) {
          issues.push({
            file,
            code: "DOCS_HOST_CLAIM",
            message: `"${match[0].trim()}" claims host version ${match[1]}, but src/hosts.json verifies ${hostVersion} (newest)`,
          });
        }
      }
    }

    if (pinVersions.length === 1) {
      PIN_CLAIM_PATTERN.lastIndex = 0;
      for (const match of text.matchAll(PIN_CLAIM_PATTERN)) {
        if (match[1] !== pinVersions[0]) {
          issues.push({
            file,
            code: "DOCS_PIN_CLAIM",
            message: `"${match[0].trim()}" claims @opencode/* pin ${match[1]}, but package.json pins ${pinVersions[0]}`,
          });
        }
      }
    }
  }

  // README CLI table must mirror the src/cli.ts command registry exactly.
  if (registries.cliCommands.length > 0) {
    const readme = docs[0]?.[1];
    if (readme !== undefined) {
      const section = readMarkdownSection(readme, "## CLI at a glance");
      if (section === undefined) {
        issues.push({
          file: "README.md",
          code: "DOCS_CLI_TABLE",
          message: '"## CLI at a glance" section not found, but src/cli.ts registers commands',
        });
      } else {
        const documented = [
          ...new Set([...section.matchAll(/`vvoc ([a-z][a-z0-9-]*)/g)].map((match) => match[1]!)),
        ];
        const missing = sortedNames(registries.cliCommands).filter((name) => !documented.includes(name));
        const stale = documented.filter((name) => !registries.cliCommands.includes(name));
        for (const name of missing) {
          issues.push({
            file: "README.md",
            code: "DOCS_CLI_TABLE",
            message: `CLI table has no row for the registered command \`vvoc ${name}\``,
          });
        }
        for (const name of stale) {
          issues.push({
            file: "README.md",
            code: "DOCS_CLI_TABLE",
            message: `CLI table documents \`vvoc ${name}\`, which src/cli.ts does not register`,
          });
        }
      }
    }
  }

  // The CLI meta description carries its own plugin-count claim.
  const cliSource = registries.cliCommands.length > 0 ? readFileIfPresent(root, "src/cli.ts") : undefined;
  if (cliSource !== undefined && pluginCount > 0) {
    CLI_META_COUNT_PATTERN.lastIndex = 0;
    for (const match of cliSource.matchAll(CLI_META_COUNT_PATTERN)) {
      const claimed = countFromToken(match[1]!);
      if (claimed !== pluginCount) {
        issues.push({
          file: "src/cli.ts",
          code: "DOCS_COUNT_CLAIM",
          message: `CLI meta description "${match[0].trim()}" claims ${String(claimed)} plugins, but package.json exports ${pluginCount} distinct plugins`,
        });
      }
    }
  }

  return issues.sort((left, right) =>
    left.file === right.file
      ? left.code.localeCompare(right.code)
      : left.file.localeCompare(right.file),
  );
}

function readDoc(root: string, path: string, issues: DocsSyncIssue[]): string | undefined {
  const text = readFileIfPresent(root, path);
  if (text === undefined) {
    issues.push({ file: path, code: "REGISTRY_ANCHOR_MISSING", message: "documentation file is missing" });
  }
  return text;
}

function readFileIfPresent(root: string, path: string): string | undefined {
  const absolute = join(root, path);
  return existsSync(absolute) ? readFileSync(absolute, "utf8") : undefined;
}
// END_BLOCK_ISSUE_COLLECTION

// START_BLOCK_CLI
/** Print docs-sync diagnostics and return a process-style status code. */
export function checkDocsSync(root = process.cwd()): number {
  const issues = collectDocsSyncIssues(root);
  if (issues.length === 0) {
    const registries = readDocsSyncRegistries(root);
    console.log(
      `✓ docs-sync check passed. plugins=${registries.serverNames.length} paths=${registries.pluginSubpaths.length} commands=${registries.cliCommands.length} verifiedHost=${registries.verifiedHostVersion ?? "none"} pins=${[...new Set(registries.opencodePins)].join(", ") || "none"}`,
    );
    return 0;
  }

  console.error(`✗ docs-sync check failed with ${issues.length} issue(s):`);
  for (const issue of issues) {
    console.error(`  ${issue.file} [${issue.code}] ${issue.message}`);
  }
  return 1;
}

if (import.meta.main) {
  process.exitCode = checkDocsSync();
}
// END_BLOCK_CLI
