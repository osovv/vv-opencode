import { commitConfigFile, readConfigInput } from "./migration-backup.js";
import {
  createDefaultVvocConfig,
  createDefaultVvocPresets,
  createGuardianConfig,
  parseVvocConfigDocument,
  parseVvocConfigText,
  VVOC_CONFIG_SCHEMA_URL,
  type GuardianConfigOverrides,
  type VvocConfig,
} from "../vvoc-config.js";
import {
  DEFAULT_HASHLINE_EDIT_ROUTING,
  DEFAULT_PEAK_HOURS_ENTRY,
} from "../plugin-toggle-config.js";
import { readOptionalText, type WriteResult } from "./shared-utils.js";
import type { ResolvedPaths } from "./paths.js";

type VvocConfigPaths = Pick<ResolvedPaths, "vvocConfigPath">;

export type VvocConfigDocumentUpdate<T> = {
  /** Value returned by the mutation callback. */
  result: T;
  write: WriteResult;
};

/** Reads the runtime-expanded config used by plugins and session policy. */
export async function readVvocConfig(paths: VvocConfigPaths): Promise<VvocConfig | undefined> {
  const currentText = await readOptionalText(paths.vvocConfigPath);
  return currentText === undefined
    ? undefined
    : parseVvocConfigText(currentText, paths.vvocConfigPath);
}

export async function installVvocConfig(paths: VvocConfigPaths): Promise<WriteResult> {
  return syncVvocConfig(paths);
}

/**
 * Sync/install path: refreshes the managed built-in presets and the hosted
 * `$schema` URL. A missing file starts from the fresh-install document, whose
 * editable plugin defaults are materialized once; an existing source document
 * is otherwise left alone.
 */
export async function syncVvocConfig(paths: VvocConfigPaths): Promise<WriteResult> {
  const { write } = await updateVvocConfigDocument(paths, (config) => {
    refreshManagedPresets(config);
    config.$schema = VVOC_CONFIG_SCHEMA_URL;
  });
  return write;
}

export async function writeGuardianConfig(
  paths: VvocConfigPaths,
  overrides: GuardianConfigOverrides,
  options: { merge?: boolean } = {},
): Promise<WriteResult> {
  const { write } = await updateVvocConfigDocument(paths, (config) => {
    config.guardian = options.merge
      ? createGuardianConfig({ ...config.guardian, ...overrides })
      : createGuardianConfig(overrides);
  });
  return write;
}

/**
 * Single validated document boundary for commands. The raw source document is
 * parsed and validated before the mutation runs, the mutated document is
 * validated again before writing, and an unchanged result is not written.
 */
export async function updateVvocConfigDocument<T>(
  paths: VvocConfigPaths,
  mutate: (config: VvocConfig) => T,
): Promise<VvocConfigDocumentUpdate<T>> {
  const path = paths.vvocConfigPath;
  const input = await readConfigInput(path);
  const config = input
    ? parseVvocConfigDocument(input.bytes.toString("utf8"), path)
    : createFreshVvocConfigDocument();
  const before = input && JSON.stringify(config);
  const result = mutate(config);
  if (before === JSON.stringify(config)) return { result, write: { action: "kept", path } };
  // Validate exactly the bytes that runtime readers will receive.
  const text = `${JSON.stringify(config, null, 2)}\n`;
  parseVvocConfigText(text, path);
  await commitConfigFile(
    path,
    text,
    input && { original: input.bytes, dev: input.info.dev, ino: input.info.ino },
  );
  return { result, write: { action: input ? "updated" : "created", path } };
}

/**
 * Fresh-install document: canonical defaults plus the plugin defaults a user is
 * expected to own and edit (the edit-routing table and the peak-hours schedule).
 * Existing documents never get these defaults injected.
 */
function createFreshVvocConfigDocument(): VvocConfig {
  const config = createDefaultVvocConfig();
  config.plugins["edit-routing"] = {
    enabled: true,
    routing: structuredClone(DEFAULT_HASHLINE_EDIT_ROUTING),
  };
  config.plugins["peak-hours"] = structuredClone(DEFAULT_PEAK_HOURS_ENTRY);
  return config;
}

/**
 * Setup/sync refreshes the managed built-in presets from the registry while
 * keeping user-defined and retired saved presets untouched.
 */
function refreshManagedPresets(config: VvocConfig): void {
  config.presets = { ...config.presets, ...createDefaultVvocPresets() };
}
