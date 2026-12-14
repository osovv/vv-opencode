export { PACKAGE_NAME } from "./package.js";
export {
  parseGuardianConfigText,
  renderGuardianConfig,
  type GuardianConfigOverrides,
} from "./vvoc-config.js";

export { CLI_NAME, OPENCODE_SCHEMA_URL } from "./opencode/shared-utils.js";
export type {
  WriteResult,
  OpenCodeAgentOverride,
  OpenCodePluginEntry,
  JsonObject,
} from "./opencode/shared-utils.js";

export { resolvePaths } from "./opencode/paths.js";
export type { Scope, ResolvedPaths } from "./opencode/paths.js";

export {
  ensurePackageConfigText,
  ensurePackageInstalled,
  isManagedPackageTarget,
  normalizePluginEntries,
} from "./opencode/plugin-registration.js";
export {
  CLI_CONFIG_FILE_NAME,
  CLI_CONFIG_SCHEMA_URL,
  comparePluginPins,
  ensureCliPackageConfigText,
  ensureCliPackageInstalled,
  managedPinOf,
  readCliPluginPin,
} from "./opencode/cli-plugin-registration.js";

export {
  TUI_PACKAGE_SPECIFIER,
  MIN_SUPPORTED_OPENCODE_VERSION,
  MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE,
  SUPPORTED_OPENCODE_VERSION_RANGE,
  isSupportedOpenCodeVersion,
} from "./opencode/plugin-registration.js";

export {
  ensureManagedAgentRegistrationsConfigText,
  syncManagedAgentRegistrations,
  installManagedAgentPrompts,
  syncManagedAgentPrompts,
  installManagedSkillFiles,
  syncManagedSkillFiles,
  ensureManagedSkillSymlink,
  readManagedAgentModels,
  readManagedAgentOverrides,
  writeManagedAgentModel,
} from "./opencode/agent-registrations.js";
export type {
  ManagedAgentModelMap,
  ManagedAgentOverrideMap,
} from "./opencode/agent-registrations.js";

export {
  readOpenCodeAgentModel,
  readOpenCodeAgentOverride,
  readOpenCodeDefaultModel,
  writeOpenCodeAgentModel,
  writeOpenCodeDefaultModel,
  writeOpenCodeProviderObject,
  ensureProviderBaseUrlConfigText,
  writeProviderBaseUrl,
} from "./opencode/model-overrides.js";
export type { OpenCodeDefaultModelKey } from "./opencode/model-overrides.js";

export {
  readVvocConfig,
  installVvocConfig,
  syncVvocConfig,
  writeGuardianConfig,
} from "./opencode/vvoc-config-io.js";

export {
  inspectOpenCodeRuntime,
  assertSupportedOpenCodeRuntime,
  extractOpenCodeVersion,
  inspectInstallation,
  inspectInstallationForScope,
  describeWriteResult,
} from "./opencode/inspection.js";
export type { OpenCodeRuntimeInspection, InstallationInspection } from "./opencode/inspection.js";

export {
  classifyOpenCodeConfig,
  planOpenCodeConfigMigration,
  migrateOpenCodeConfig,
} from "./opencode/config-migration.js";
export type {
  MigrationShape,
  MigrationClassification,
  OpenCodeConfigMigrationPlan,
  OpenCodeConfigMigrationResult,
} from "./opencode/config-migration.js";
