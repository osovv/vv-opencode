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
