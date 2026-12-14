import { applyEdits, format, modify } from "jsonc-parser";
import { lstat, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { getPinnedPackageSpecifier, PACKAGE_NAME, PACKAGE_VERSION } from "../package.js";
import {
  assertNativeOpenCodeDocument,
  ensureTrailingNewline,
  OPENCODE_SCHEMA_URL,
  parseObjectDocument,
  readOptionalText,
  readPluginEntries,
  renderJson,
  type NativeValidationContext,
  writeText,
  type JsonObject,
  type OpenCodePluginEntry,
} from "./shared-utils.js";
import type { ResolvedPaths } from "./paths.js";

export {
  MIN_SUPPORTED_OPENCODE_VERSION,
  MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE,
  SUPPORTED_OPENCODE_VERSION_RANGE,
  isSupportedOpenCodeVersion,
} from "../host-compat.js";

/** The combined base package is registered once in native `plugins` for both server and TUI consumption. */
export const TUI_PACKAGE_SPECIFIER = `${PACKAGE_NAME}@${PACKAGE_VERSION}`;

const JSON_FORMAT = {
  insertSpaces: true,
  tabSize: 2,
  eol: "\n",
} as const;

const GLOBAL_REMOVALS = [
  "opencode.prompt.identity",
  "opencode.tool.image-generate",
  "opencode.tool.video-generate",
  "opencode.tool.automation",
  "opencode.tool.classify",
];

function missingGlobalRemovals(entries: OpenCodePluginEntry[]): string[] {
  // OpenCode treats only negative strings as removals; object packages are additions.
  const selectors = entries.map((entry) =>
    typeof entry === "string" ? entry.replace(/^-/, "") : entry.package,
  );
  return GLOBAL_REMOVALS.filter(
    (id) =>
      !selectors.some(
        (s) => s === "*" || s === id || (s.endsWith(".*") && id.startsWith(s.slice(0, -1))),
      ),
  ).map((id) => `-${id}`);
}

function appendRemovals(text: string, removals: string[]): string {
  for (const removal of removals) {
    text = applyEdits(
      text,
      modify(text, ["plugins", -1], removal, { formattingOptions: JSON_FORMAT }),
    );
  }
  return text;
}

/** A configured batch rerun is not permission to normalize or repin the installation. */
export function planGlobalPluginDefaults(
  paths: ResolvedPaths,
  text: string | undefined,
): string | undefined {
  if (paths.scope !== "global") return;
  const path = paths.opencodeConfigPath;
  if (!text?.trim()) return;
  const document = parseObjectDocument(text, path);
  assertNativeOpenCodeDocument(document, path, { configDir: dirname(path) });
  const entries = readPluginEntries(document, path);
  if (!entries.some((e) => isManagedPackageTarget(typeof e === "string" ? e : e.package))) return;
  const removals = missingGlobalRemovals(entries);
  if (!removals.length) return;
  const next = appendRemovals(text, removals);
  const updated = readPluginEntries(parseObjectDocument(next, path), path);
  if (JSON.stringify(updated) !== JSON.stringify([...entries, ...removals])) {
    throw new Error(`${path}: cannot safely append built-in defaults; inspect the plugins array`);
  }
  return next;
}

export async function ensureGlobalPluginDefaults(paths: ResolvedPaths): Promise<void> {
  const path = paths.opencodeConfigPath;
  const next = planGlobalPluginDefaults(paths, await readOptionalText(path));
  if (next === undefined) return;
  const server = await lstat(path);
  const client = await stat(paths.cliConfigPath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (
    !server.isFile() ||
    server.nlink !== 1 ||
    (client && client.dev === server.dev && client.ino === server.ino)
  ) {
    throw new Error(`${path}: cannot add server defaults to a linked or non-regular file`);
  }
  await writeText(path, next);
}

export function ensurePackageConfigText(
  text: string | undefined,
  packageSpecifier = PACKAGE_NAME,
  context: NativeValidationContext & { scope?: ResolvedPaths["scope"] } = {},
): string {
  if (!text?.trim()) {
    const removals = context.scope === "global" ? missingGlobalRemovals([]) : [];
    return renderJson({
      $schema: OPENCODE_SCHEMA_URL,
      plugins: [{ package: packageSpecifier }, ...removals],
    });
  }

  const document = parseObjectDocument(text, "OpenCode config");
  assertNativeOpenCodeDocument(document, "OpenCode config", context);
  const currentPlugins = readPluginEntries(document, "OpenCode config");
  const nextPlugins = normalizePluginEntries(currentPlugins, packageSpecifier);
  const removals = context.scope === "global" ? missingGlobalRemovals(currentPlugins) : [];
  let nextText = text;

  if (!Object.hasOwn(document, "$schema")) {
    nextText = applyEdits(
      nextText,
      modify(nextText, ["$schema"], OPENCODE_SCHEMA_URL, {
        formattingOptions: JSON_FORMAT,
        getInsertionIndex: () => 0,
      }),
    );
  }

  if (JSON.stringify(nextPlugins) !== JSON.stringify(currentPlugins)) {
    nextText = applyEdits(
      nextText,
      modify(nextText, ["plugins"], [...nextPlugins, ...removals], {
        formattingOptions: JSON_FORMAT,
      }),
    );
  } else {
    // A defaults-only sync must not replace a user's commented plugin array.
    nextText = appendRemovals(nextText, removals);
  }

  return ensureTrailingNewline(applyEdits(nextText, format(nextText, undefined, JSON_FORMAT)));
}

export async function ensurePackageInstalled(paths: ResolvedPaths): Promise<{
  path: string;
  changed: boolean;
}> {
  const currentText = await readOptionalText(paths.opencodeConfigPath);
  const nextText = ensurePackageConfigText(currentText, await getPinnedPackageSpecifier(), {
    configDir: dirname(paths.opencodeConfigPath),
    scope: paths.scope,
  });

  if (currentText === nextText) {
    return { path: paths.opencodeConfigPath, changed: false };
  }

  await writeText(paths.opencodeConfigPath, nextText);
  return { path: paths.opencodeConfigPath, changed: true };
}

export function isManagedPackageTarget(value: string): boolean {
  return (
    isBasePackageSpecifier(value) ||
    value === `${PACKAGE_NAME}/tui` ||
    (value.startsWith(`${PACKAGE_NAME}@`) && value.endsWith("/tui"))
  );
}

export function normalizePluginEntries(
  currentPlugins: OpenCodePluginEntry[],
  packageSpecifier: string,
): OpenCodePluginEntry[] {
  const nextPlugins: OpenCodePluginEntry[] = [];
  let managedIndex = -1;

  for (const entry of currentPlugins) {
    const target = typeof entry === "string" ? entry : entry.package;
    if (!isManagedPackageTarget(target)) {
      nextPlugins.push(entry);
      continue;
    }

    const options = typeof entry === "string" ? undefined : entry.options;
    if (managedIndex !== -1) {
      // Multiple managed entries with divergent options are ambiguous; refuse
      // instead of silently keeping the first and dropping the user's later one.
      const existing = nextPlugins[managedIndex];
      const existingOptions = typeof existing === "string" ? undefined : existing.options;
      if (JSON.stringify(existingOptions) !== JSON.stringify(options)) {
        throw new Error(
          `OpenCode config: conflicting managed plugin entries for ${PACKAGE_NAME}; keep exactly one`,
        );
      }
      continue;
    }
    managedIndex = nextPlugins.length;
    nextPlugins.push(
      options === undefined
        ? { package: packageSpecifier }
        : { package: packageSpecifier, options },
    );
  }

  if (managedIndex === -1) {
    nextPlugins.push({ package: packageSpecifier });
  }

  return nextPlugins;
}

function isBasePackageSpecifier(value: string): boolean {
  if (value === PACKAGE_NAME) return true;
  const prefix = `${PACKAGE_NAME}@`;
  return value.startsWith(prefix) && !value.slice(prefix.length).includes("/");
}

export type { JsonObject };
