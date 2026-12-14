export { PACKAGE_NAME } from "./package.js";
export {
  parseGuardianConfigText,
  renderGuardianConfig,
  type GuardianConfigOverrides,
} from "./vvoc-config.js";

export { OPENCODE_SCHEMA_URL } from "./opencode/shared-utils.js";
export type { WriteResult } from "./opencode/shared-utils.js";

export { resolvePaths } from "./opencode/paths.js";
export type { Scope, ResolvedPaths } from "./opencode/paths.js";

export { ensurePackageConfigText, ensurePackageInstalled } from "./opencode/plugin-registration.js";
export { ensureCliPackageInstalled } from "./opencode/cli-plugin-registration.js";

export {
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
} from "./opencode/agent-registrations.js";
export { writeOpenCodeProviderObject } from "./opencode/provider-patch.js";

export { readVvocConfig, syncVvocConfig, writeGuardianConfig } from "./opencode/vvoc-config-io.js";

export {
  inspectOpenCodeRuntime,
  assertSupportedOpenCodeRuntime,
  inspectInstallation,
  inspectInstallationForScope,
  describeWriteResult,
} from "./opencode/inspection.js";
export type { OpenCodeRuntimeInspection } from "./opencode/inspection.js";
