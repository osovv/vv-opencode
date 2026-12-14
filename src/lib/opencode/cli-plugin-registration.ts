import { applyEdits, format, modify } from "jsonc-parser";
import { getPinnedPackageSpecifier } from "../package.js";
import type { ResolvedPaths } from "./paths.js";
import { isManagedPackageTarget, normalizePluginEntries } from "./plugin-registration.js";
import {
  ensureTrailingNewline,
  parseObjectDocument,
  readOptionalText,
  readPluginEntries,
  writeText,
  type JsonObject,
  type OpenCodePluginEntry,
} from "./shared-utils.js";

/** Hosted cli.json schema URL; cli documents are never created or schema-tagged by vvoc. */
export const CLI_CONFIG_SCHEMA_URL = "https://opencode.ai/v2/cli.json";

/** File name of the native TUI client config inside the global OpenCode config home. */
export const CLI_CONFIG_FILE_NAME = "cli.json";

const CLI_LABEL = "OpenCode cli config";
const JSON_FORMAT = {
  insertSpaces: true,
  tabSize: 2,
  eol: "\n",
} as const;

/** The first managed vvoc entry target in a plugins array, or undefined. */
export function managedPinOf(entries: readonly OpenCodePluginEntry[]): string | undefined {
  for (const entry of entries) {
    const target = typeof entry === "string" ? entry : entry.package;
    if (isManagedPackageTarget(target)) return target;
  }
  return undefined;
}

/**
 * Rewrite an existing managed vvoc entry in cli.json text to the requested
 * specifier. Mirror-only: the TUI also loads plugin entrypoints from the
 * server inventory, so a fresh machine needs no client pin, and vvoc never
 * creates a cli.json document or injects a plugins array. Comments, unrelated
 * keys, unrelated plugin entries, their order, and the managed entry's options
 * are preserved; conflicting managed entries fail loudly like in opencode.json.
 */
export function ensureCliPackageConfigText(
  text: string | undefined,
  packageSpecifier: string,
): string | undefined {
  if (text === undefined || !text.trim()) return undefined;
  const document: JsonObject = parseObjectDocument(text, CLI_LABEL);
  if (!Object.hasOwn(document, "plugins")) return text;
  const currentPlugins = readPluginEntries(document, CLI_LABEL);
  if (managedPinOf(currentPlugins) === undefined) return text;

  const nextPlugins = normalizePluginEntries(currentPlugins, packageSpecifier);
  if (JSON.stringify(nextPlugins) === JSON.stringify(currentPlugins)) return text;

  const edited = applyEdits(
    text,
    modify(text, ["plugins"], nextPlugins, { formattingOptions: JSON_FORMAT }),
  );
  return ensureTrailingNewline(applyEdits(edited, format(edited, undefined, JSON_FORMAT)));
}

/** Persist the mirrored cli.json pin when a managed entry exists; never creates the file. */
export async function ensureCliPackageInstalled(paths: ResolvedPaths): Promise<{
  path: string;
  changed: boolean;
}> {
  const currentText = await readOptionalText(paths.cliConfigPath);
  const nextText = ensureCliPackageConfigText(currentText, await getPinnedPackageSpecifier());
  if (currentText === undefined || nextText === undefined || nextText === currentText) {
    return { path: paths.cliConfigPath, changed: false };
  }
  await writeText(paths.cliConfigPath, nextText);
  return { path: paths.cliConfigPath, changed: true };
}

/** Bounded read of the cli.json managed pin state; a parse failure never throws. */
export function readCliPluginPin(text: string | undefined): {
  exists: boolean;
  parseError: string | undefined;
  managedPin: string | undefined;
} {
  if (text === undefined) return { exists: false, parseError: undefined, managedPin: undefined };
  try {
    const document = parseObjectDocument(text, CLI_LABEL);
    const entries = Object.hasOwn(document, "plugins")
      ? readPluginEntries(document, CLI_LABEL)
      : [];
    return { exists: true, parseError: undefined, managedPin: managedPinOf(entries) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { exists: true, parseError: message.slice(0, 200), managedPin: undefined };
  }
}

/** Compare the server and TUI client managed pins for drift reporting. */
export function comparePluginPins(
  serverPlugins: readonly OpenCodePluginEntry[],
  cliText: string | undefined,
): {
  serverPin: string | undefined;
  cliExists: boolean;
  cliParseError: string | undefined;
  cliPin: string | undefined;
  mismatch: boolean;
} {
  const serverPin = managedPinOf(serverPlugins);
  const cli = readCliPluginPin(cliText);
  const mismatch =
    cli.parseError === undefined &&
    cli.managedPin !== undefined &&
    serverPin !== undefined &&
    cli.managedPin !== serverPin;
  return {
    serverPin,
    cliExists: cli.exists,
    cliParseError: cli.parseError,
    cliPin: cli.managedPin,
    mismatch,
  };
}
