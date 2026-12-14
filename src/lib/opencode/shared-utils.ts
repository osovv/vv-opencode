import { Config as NativeConfig } from "@opencode/schema/config";
import { parse, type ParseError } from "jsonc-parser";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { PACKAGE_NAME } from "../package.js";

export const OPENCODE_SCHEMA_URL = "https://opencode.ai/config.json";
/** Option key on the vvoc `plugins` entry that carries root/agent/command role intent. */
export const MODEL_INTENT_OPTION_KEY = "modelIntent";
export type JsonObject = Record<string, unknown>;

export type WriteResult = {
  action: "created" | "updated" | "kept" | "skipped" | "deleted";
  path: string;
  reason?: string;
};

/** Native `plugins` entry: a package target string, a `-target` removal directive, or a package object with options. */
export type OpenCodePluginEntry =
  | string
  | {
      package: string;
      options?: JsonObject;
    };

/** Top-level fields that V1 used but native OpenCode removed or renamed. */
const LEGACY_TOP_LEVEL_FIELDS: readonly { key: string; replacement: string }[] = [
  { key: "plugin", replacement: "plugins" },
  { key: "agent", replacement: "agents" },
  { key: "provider", replacement: "providers" },
  { key: "command", replacement: "commands" },
];

/** V1 agent fields that native `agents.<id>` rejects. */
const LEGACY_AGENT_FIELDS = ["prompt", "permission", "tools"] as const;

export function parseObjectDocument(text: string, label: string): JsonObject {
  const errors: ParseError[] = [];
  const value = parse(text, errors, {
    allowEmptyContent: false,
    allowTrailingComma: true,
    disallowComments: false,
  }) as unknown;

  if (errors.length > 0) {
    throw new Error(`${label}: failed to parse JSONC (${errors.length} error(s))`);
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label}: expected a top-level object`);
  }

  return value as JsonObject;
}

/** True when a plugins target is the vvoc base package (including legacy `/tui`). */
export function isManagedPluginTarget(value: string): boolean {
  return (
    value === PACKAGE_NAME ||
    (value.startsWith(`${PACKAGE_NAME}@`) && !value.slice(PACKAGE_NAME.length + 1).includes("/")) ||
    value === `${PACKAGE_NAME}/tui` ||
    (value.startsWith(`${PACKAGE_NAME}@`) && value.endsWith("/tui"))
  );
}

/** Source context a native document may need to validate `{file:...}` tokens. */
export type NativeValidationContext = { configDir?: string };

const ENV_TOKEN = /\{env:([^}]+)\}/g;
const FILE_TOKEN = /\{file:([^}]+)\}/g;

function hasToken(value: string): boolean {
  return ENV_TOKEN.test(value) || FILE_TOKEN.test(value);
}

/** Replaces native `{env:}`/`{file:}` tokens in one string, mirroring the host substitution. */
function substituteTokenString(
  value: string,
  label: string,
  context: NativeValidationContext,
): string {
  let substituted = value.replace(ENV_TOKEN, (_match, name: string) => process.env[name] ?? "");
  substituted = substituted.replace(FILE_TOKEN, (_match, filePath: string) => {
    if (typeof context.configDir !== "string" || !context.configDir) {
      throw new Error(
        `${label}: cannot validate a {file:} reference without the declaring config directory`,
      );
    }
    const expanded = filePath.startsWith("~/") ? join(homedir(), filePath.slice(2)) : filePath;
    const resolved = isAbsolute(expanded) ? expanded : resolve(context.configDir, expanded);
    try {
      return readFileSync(resolved, "utf8").trim();
    } catch {
      // Value-free diagnostic: never echo resolved paths or file contents.
      throw new Error(`${label}: unresolved {file:} reference`);
    }
  });
  return substituted;
}

/** Builds a substitution-only view; the original document is never rewritten. */
function buildSubstitutedView(
  value: unknown,
  label: string,
  context: NativeValidationContext,
): unknown {
  if (typeof value === "string") {
    return hasToken(value) ? substituteTokenString(value, label, context) : value;
  }
  if (Array.isArray(value))
    return value.map((entry) => buildSubstitutedView(entry, label, context));
  if (value !== null && typeof value === "object") {
    const out: JsonObject = {};
    for (const [key, entry] of Object.entries(value as JsonObject)) {
      out[key] = buildSubstitutedView(entry, label, context);
    }
    return out;
  }
  return value;
}

let nativeConfigDecoder: ((input: unknown) => void) | undefined;

/**
 * Decodes a document with the pinned schema package's own Effect 4 codec
 * (resolved through `createRequire` so the schema-owned Effect wins over the
 * root Effect 3 copy). The decoder output is intentionally discarded: native
 * normalization strips unknown user fields, and validation must not serialize it.
 */
function getNativeConfigDecoder(): (input: unknown) => void {
  if (nativeConfigDecoder !== undefined) return nativeConfigDecoder;
  const schemaRequire = createRequire(import.meta.resolve("@opencode/schema/config"));
  const { Schema } = schemaRequire("effect") as {
    Schema: { decodeUnknownSync: (schema: unknown) => (input: unknown) => unknown };
  };
  const decode = Schema.decodeUnknownSync(NativeConfig.Info);
  nativeConfigDecoder = (input: unknown): void => {
    decode(input);
  };
  return nativeConfigDecoder;
}

/**
 * Validate a substituted view against the pinned native codec without leaking
 * values. Substitution is applied first so structural errors (for example a
 * `providers` array) are still rejected even when an unrelated token exists.
 */
function assertNativeSchema(
  document: JsonObject,
  label: string,
  context: NativeValidationContext,
): void {
  const view = buildSubstitutedView(document, label, context);
  try {
    getNativeConfigDecoder()(view);
  } catch {
    // Never surface decoder input/value text; it may contain user secrets.
    throw new Error(`${label}: document does not satisfy the pinned native OpenCode config schema`);
  }
}

/**
 * Normalizes a native model selection (string, or `{providerID, model, variant}`)
 * to the canonical `provider/model#variant` form. Invalid selections are
 * rejected rather than silently defaulted.
 */
export function normalizeNativeModelSelection(
  value: unknown,
  label = "model selection",
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) throw new Error(`${label}: expected a non-empty model selection`);
    return trimmed;
  }
  if (!isJsonObject(value)) {
    throw new Error(`${label}: expected a model selection string or object`);
  }
  const provider = value.providerID;
  const model = value.model;
  if (typeof provider !== "string" || !provider.trim()) {
    throw new Error(`${label}: expected model selection providerID`);
  }
  if (typeof model !== "string" || !model.trim()) {
    throw new Error(`${label}: expected model selection model id`);
  }
  const variant = value.variant;
  if (variant !== undefined && (typeof variant !== "string" || !variant.trim())) {
    throw new Error(`${label}: expected model selection variant to be a non-empty string`);
  }
  return variant === undefined
    ? `${provider.trim()}/${model.trim()}`
    : `${provider.trim()}/${model.trim()}#${variant.trim()}`;
}

/**
 * Refuse an existing OpenCode document that still uses V1 shapes or fields the
 * pinned native host does not accept, or that the pinned native codec rejects.
 * Called before any config or asset write so an unsupported document is never
 * silently rewritten or migrated.
 */
export function assertNativeOpenCodeDocument(
  document: JsonObject,
  label: string,
  context: NativeValidationContext = {},
): void {
  for (const { key, replacement } of LEGACY_TOP_LEVEL_FIELDS) {
    if (Object.hasOwn(document, key)) {
      throw new Error(
        `${label}: unsupported V1 field "${key}"; native OpenCode uses "${replacement}"`,
      );
    }
  }

  if (Object.hasOwn(document, "small_model")) {
    throw new Error(
      `${label}: unsupported V1 field "small_model"; native OpenCode has no small-model config`,
    );
  }

  if (Object.hasOwn(document, "tools")) {
    throw new Error(
      `${label}: unsupported V1 field "tools"; native OpenCode configures tool access through agent permissions`,
    );
  }

  if (Object.hasOwn(document, "skills")) {
    readSkillsArray(document, label);
  }

  if (Object.hasOwn(document, "plugins")) {
    readPluginEntries(document, label);
  }

  const agents = readNativeAgents(document, label);
  for (const [name, entry] of Object.entries(agents)) {
    for (const legacyField of LEGACY_AGENT_FIELDS) {
      if (Object.hasOwn(entry, legacyField)) {
        throw new Error(
          `${label}: unsupported V1 field "agents.${name}.${legacyField}"; use native agent fields`,
        );
      }
    }
    const model = entry.model;
    if (typeof model === "string" && model.trim().startsWith("vv-role:")) {
      throw new Error(
        `${label}: unsupported role reference in "agents.${name}.model"; use the vvoc plugins modelIntent envelope`,
      );
    }
  }

  const rootModel = document.model;
  if (typeof rootModel === "string" && rootModel.trim().startsWith("vv-role:")) {
    throw new Error(
      `${label}: unsupported role reference in "model"; use the vvoc plugins modelIntent envelope`,
    );
  }

  assertNativeSchema(document, label, context);
}

export function readPluginEntries(document: JsonObject, label: string): OpenCodePluginEntry[] {
  const raw = document.plugins;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${label}: expected "plugins" to be an array`);
  }

  return raw.map((entry, index) => {
    if (typeof entry === "string") return entry;
    if (isJsonObject(entry)) {
      const packageName = entry.package;
      if (typeof packageName !== "string" || !packageName.trim()) {
        throw new Error(`${label}: expected "plugins[${index}].package" to be a non-empty string`);
      }
      if (entry.options !== undefined && !isJsonObject(entry.options)) {
        throw new Error(`${label}: expected "plugins[${index}].options" to be an object`);
      }
      return entry.options === undefined
        ? { package: packageName }
        : { package: packageName, options: entry.options };
    }
    throw new Error(
      `${label}: expected "plugins[${index}]" to be a package string or {package, options} object`,
    );
  });
}

export function readSkillsArray(document: JsonObject, label: string): string[] {
  const raw = document.skills;
  if (raw === undefined) return [];
  return readStringArray(raw, `${label}: skills`);
}

export function readNativeAgents(document: JsonObject, label: string): Record<string, JsonObject> {
  const raw = document.agents;
  if (raw === undefined) return {};
  if (!isJsonObject(raw)) {
    throw new Error(`${label}: expected "agents" to be an object`);
  }

  const entries: Record<string, JsonObject> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (!isJsonObject(value)) {
      throw new Error(`${label}: expected "agents.${name}" to be an object`);
    }
    entries[name] = value;
  }
  return entries;
}

function readStringArray(value: unknown, label: string): string[] {
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new Error(`${label}: expected an array of strings`);
  }
  return value.slice();
}

export function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function mergeJsonObjects(current: JsonObject, patch: JsonObject): JsonObject {
  const merged: JsonObject = { ...current };

  for (const [key, patchValue] of Object.entries(patch)) {
    const currentValue = merged[key];
    merged[key] =
      isJsonObject(currentValue) && isJsonObject(patchValue)
        ? mergeJsonObjects(currentValue, patchValue)
        : patchValue;
  }

  return merged;
}

export function renderJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function stripMarkdownFrontmatter(text: string): string {
  const normalized = text.replaceAll("\r\n", "\n");
  return normalized.replace(/^---\n[\s\S]*?\n---\n?/, "");
}

export function ensureTrailingNewline(text: string): string {
  return text.endsWith("\n") ? text : `${text}\n`;
}

export async function readOptionalText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw error;
  }
}

export async function writeText(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, "utf8");
}
