import { applyEdits, format, modify } from "jsonc-parser";
import { dirname } from "node:path";
import type { ResolvedPaths } from "./paths.js";
import {
  assertNativeOpenCodeDocument,
  ensureTrailingNewline,
  isJsonObject,
  mergeJsonObjects,
  OPENCODE_SCHEMA_URL,
  parseObjectDocument,
  readOptionalText,
  renderJson,
  writeText,
  type JsonObject,
  type NativeValidationContext,
  type WriteResult,
} from "./shared-utils.js";

const JSON_FORMAT = {
  insertSpaces: true,
  tabSize: 2,
  eol: "\n",
} as const;

export async function writeOpenCodeProviderObject(
  paths: Pick<ResolvedPaths, "opencodeConfigPath">,
  providerID: string,
  value: JsonObject,
): Promise<WriteResult> {
  const currentText = await readOptionalText(paths.opencodeConfigPath);
  const nextText = ensureProviderObjectConfigText(currentText, providerID, value, {
    configDir: dirname(paths.opencodeConfigPath),
  });

  if ((currentText ?? "") === nextText) {
    return { action: "kept", path: paths.opencodeConfigPath };
  }

  await writeText(paths.opencodeConfigPath, nextText);
  return {
    action: currentText ? "updated" : "created",
    path: paths.opencodeConfigPath,
  };
}

function readProviderMap(document: JsonObject, label: string): Record<string, JsonObject> {
  const raw = document.providers;
  if (raw === undefined) {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${label}: expected "providers" to be an object`);
  }

  const entries: Record<string, JsonObject> = {};
  for (const [name, value] of Object.entries(raw as JsonObject)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error(`${label}: expected "providers.${name}" to be an object`);
    }
    entries[name] = value as JsonObject;
  }
  return entries;
}

function ensureProviderObjectConfigText(
  text: string | undefined,
  providerID: string,
  value: JsonObject,
  context: NativeValidationContext = {},
): string {
  if (!text?.trim()) {
    return renderJson({
      $schema: OPENCODE_SCHEMA_URL,
      providers: {
        [providerID]: value,
      },
    });
  }

  const document = parseObjectDocument(text, "OpenCode config");
  assertNativeOpenCodeDocument(document, "OpenCode config", context);
  const currentProviders = readProviderMap(document, "OpenCode config");
  const currentValue = currentProviders[providerID];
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

  nextText = patchProviderFields(nextText, ["providers", providerID], currentValue, value);
  return ensureTrailingNewline(applyEdits(nextText, format(nextText, undefined, JSON_FORMAT)));
}

// Edit only the changed leaves of existing objects so sibling JSONC comments survive.
function patchProviderFields(
  text: string,
  path: string[],
  current: unknown,
  patch: unknown,
): string {
  if (isJsonObject(current) && isJsonObject(patch)) {
    for (const [key, value] of Object.entries(patch)) {
      text = patchProviderFields(text, [...path, key], current[key], value);
    }
    return text;
  }
  const next =
    path.length === 5 &&
    path[2] === "models" &&
    path[4] === "variants" &&
    Array.isArray(current) &&
    Array.isArray(patch)
      ? mergeModelVariants(current, patch)
      : patch;
  if (JSON.stringify(current) === JSON.stringify(next)) return text;
  return applyEdits(text, modify(text, path, next, { formattingOptions: JSON_FORMAT }));
}

/** Merges native model variant arrays by variant id; user variants and unowned fields survive. */
function mergeModelVariants(current: unknown[], patch: unknown[]): unknown[] {
  const merged: unknown[] = current.map((entry) => (isJsonObject(entry) ? { ...entry } : entry));
  const indexById = new Map<string, number>();
  merged.forEach((entry, index) => {
    if (isJsonObject(entry) && typeof entry.id === "string") indexById.set(entry.id, index);
  });

  for (const patchEntry of patch) {
    const variantId =
      isJsonObject(patchEntry) && typeof patchEntry.id === "string" ? patchEntry.id : undefined;
    const existingIndex = variantId === undefined ? undefined : indexById.get(variantId);
    if (existingIndex === undefined) {
      merged.push(isJsonObject(patchEntry) ? { ...patchEntry } : patchEntry);
      if (variantId !== undefined) indexById.set(variantId, merged.length - 1);
      continue;
    }
    const existing = merged[existingIndex];
    merged[existingIndex] =
      isJsonObject(existing) && isJsonObject(patchEntry)
        ? mergeJsonObjects(existing, patchEntry)
        : patchEntry;
  }
  return merged;
}
