// FILE: src/index.ts
// VERSION: 1.1.1
// START_MODULE_CONTRACT
//   PURPOSE: Re-export the public vv-opencode plugin entrypoints from the package root and assemble them into one native aggregate server plugin.
//   SCOPE: Eleven native server plugins on one shared Context. Drain every cleanup once in reverse order, surfacing teardown failures unless rolling back a setup error. Only the aggregate coordinates legacy replay with context management.
//   DEPENDS: [@opencode/plugin, src/runtime/dispose.ts, src/plugins/guardian/index.ts, src/plugins/hashline-edit/index.ts, src/plugins/model-roles/index.ts, src/plugins/system-context-injection/index.ts, src/plugins/secrets-redaction.ts, src/plugins/web-tools/index.ts, src/plugins/tool-history-compaction/index.ts, src/plugins/context-management/index.ts, src/plugins/analytics/index.ts, src/plugins/peak-hours/index.ts, src/plugins/telegram/index.ts]
//   LINKS: [M-PLUGIN-GUARDIAN, M-PLUGIN-HASHLINE-EDIT, M-PLUGIN-MODEL-ROLES, M-PLUGIN-SYSTEM-CONTEXT-INJECTION, M-PLUGIN-SECRETS-REDACTION, M-PLUGIN-WEB-TOOLS, M-PLUGIN-TOOL-HISTORY-COMPACTION, M-PLUGIN-CONTEXT-MANAGEMENT, M-PLUGIN-ANALYTICS, M-PLUGIN-PEAK-HOURS, M-PLUGIN-TELEGRAM-BRIDGE]
//   ROLE: BARREL
//   INVARIANT: Both editor names export one object; only EditRoutingPlugin enters the aggregate.
//   MAP_MODE: SUMMARY
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   GuardianPlugin, EditRoutingPlugin, HashlineEditPlugin, ModelRolesPlugin, SystemContextInjectionPlugin, SecretsRedactionPlugin, WebToolsPlugin, ToolHistoryCompactionPlugin, AnalyticsPlugin, PeakHoursPlugin, TelegramBridgePlugin - Public plugin exports available from @osovv/vv-opencode.
//   VVOC_SERVER_PLUGINS - The native server plugins in deterministic setup order (model roles first so the shared snapshot runtime exists before consumers; the telegram bridge last as a standalone gateway).
//   ContextManagementPlugin - Workspace, inspection, checkpoint guidance and idle policy.
//   VvocPlugin - Native aggregate server plugin that sets up all plugins on one Context and tears them down in reverse order.
//   default - Native default server plugin definition loaded by OpenCode from the package or a local directory.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-001 - Drain cleanup after failures without repeating releases.]
//   PREVIOUS: [C-EDIT-ROUTING T-003 - Register the canonical editor and retain the old export.]
// END_CHANGE_SUMMARY

import { Plugin } from "@opencode/plugin";
import { AnalyticsPlugin } from "./plugins/analytics/index.js";
import { GuardianPlugin } from "./plugins/guardian/index.js";
import { EditRoutingPlugin } from "./plugins/hashline-edit/index.js";
import { ModelRolesPlugin } from "./plugins/model-roles/index.js";
import { PeakHoursPlugin } from "./plugins/peak-hours/index.js";
import { SecretsRedactionPlugin } from "./plugins/secrets-redaction.js";
import { TelegramBridgePlugin } from "./plugins/telegram/index.js";
import { SystemContextInjectionPlugin } from "./plugins/system-context-injection/index.js";
import { createToolHistoryCompactionPlugin } from "./plugins/tool-history-compaction/index.js";
import { ContextManagementPlugin } from "./plugins/context-management/index.js";
import { WebToolsPlugin } from "./plugins/web-tools/index.js";
import { disposeAll } from "./runtime/dispose.js";

export { GuardianPlugin } from "./plugins/guardian/index.js";
export { EditRoutingPlugin, HashlineEditPlugin } from "./plugins/hashline-edit/index.js";
export { ModelRolesPlugin } from "./plugins/model-roles/index.js";
export { SystemContextInjectionPlugin } from "./plugins/system-context-injection/index.js";
export { SecretsRedactionPlugin } from "./plugins/secrets-redaction.js";
export { WebToolsPlugin } from "./plugins/web-tools/index.js";
export { ToolHistoryCompactionPlugin } from "./plugins/tool-history-compaction/index.js";
export { ContextManagementPlugin };
export { AnalyticsPlugin } from "./plugins/analytics/index.js";
export { PeakHoursPlugin } from "./plugins/peak-hours/index.js";
export { TelegramBridgePlugin } from "./plugins/telegram/index.js";

// START_BLOCK_AGGREGATE
const ToolHistoryCompactionPlugin = createToolHistoryCompactionPlugin({ aggregate: true });
/**
 * The eleven native server plugins in deterministic setup order. Model roles is
 * first so the shared snapshot runtime exists before every consumer acquires it;
 * every plugin still tolerates being set up standalone.
 */
export const VVOC_SERVER_PLUGINS: readonly Plugin.Plugin[] = [
  ModelRolesPlugin,
  SecretsRedactionPlugin,
  GuardianPlugin,
  EditRoutingPlugin,
  WebToolsPlugin,
  SystemContextInjectionPlugin,
  ToolHistoryCompactionPlugin,
  ContextManagementPlugin,
  AnalyticsPlugin,
  PeakHoursPlugin,
  TelegramBridgePlugin,
];

const VvocPlugin = Plugin.define({
  id: "vvoc",
  async setup(ctx) {
    const cleanups: Array<() => Promise<void> | void> = [];
    try {
      for (const plugin of VVOC_SERVER_PLUGINS) {
        const cleanup = await plugin.setup(ctx);
        if (typeof cleanup === "function") cleanups.push(cleanup);
      }
    } catch (error) {
      await disposeAll(cleanups).catch(() => {}); // Preserve the setup failure.
      throw error;
    }
    return () => disposeAll(cleanups);
  },
});

export { VvocPlugin };
export default VvocPlugin;
// END_BLOCK_AGGREGATE
