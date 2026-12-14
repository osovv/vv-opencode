import {
  createDefaultVvocConfig,
  createGuardianConfig,
  parseVvocConfigText,
  type GuardianConfigOverrides,
  type VvocConfig,
} from "../vvoc-config.js";
import {
  materializeHashlineEditEntry,
  storedPluginName,
  materializeToolHistoryCompactionEntry,
  materializePeakHoursEntry,
} from "../plugin-toggle-config.js";
import { readOptionalText, writeResolvedVvocConfig, type WriteResult } from "./shared-utils.js";
import type { ResolvedPaths } from "./paths.js";

export async function readVvocConfig(
  paths: Pick<ResolvedPaths, "vvocConfigPath">,
): Promise<VvocConfig | undefined> {
  const currentText = await readOptionalText(paths.vvocConfigPath);
  return currentText ? parseVvocConfigText(currentText, paths.vvocConfigPath) : undefined;
}

export async function installVvocConfig(
  paths: Pick<ResolvedPaths, "vvocConfigPath">,
): Promise<WriteResult> {
  return syncVvocConfig(paths);
}

export async function syncVvocConfig(
  paths: Pick<ResolvedPaths, "vvocConfigPath">,
): Promise<WriteResult> {
  const currentText = await readOptionalText(paths.vvocConfigPath);
  const nextConfig = currentText
    ? parseVvocConfigText(currentText, paths.vvocConfigPath)
    : createDefaultVvocConfig();
  const editor = storedPluginName(nextConfig.plugins, "edit-routing");
  nextConfig.plugins[editor] = materializeHashlineEditEntry(nextConfig.plugins[editor]);
  nextConfig.plugins["tool-history-compaction"] = materializeToolHistoryCompactionEntry(
    nextConfig.plugins["tool-history-compaction"],
  );
  nextConfig.plugins["peak-hours"] = materializePeakHoursEntry(nextConfig.plugins["peak-hours"]);
  return writeResolvedVvocConfig(paths.vvocConfigPath, currentText, nextConfig);
}

export async function writeGuardianConfig(
  paths: Pick<ResolvedPaths, "vvocConfigPath">,
  overrides: GuardianConfigOverrides,
  options: { merge?: boolean } = {},
): Promise<WriteResult> {
  const currentText = await readOptionalText(paths.vvocConfigPath);
  const currentConfig = currentText
    ? parseVvocConfigText(currentText, paths.vvocConfigPath)
    : createDefaultVvocConfig();
  const nextConfig: VvocConfig = {
    ...currentConfig,
    guardian: options.merge
      ? createGuardianConfig({ ...currentConfig.guardian, ...overrides })
      : createGuardianConfig(overrides),
  };

  return writeResolvedVvocConfig(paths.vvocConfigPath, currentText, nextConfig);
}
