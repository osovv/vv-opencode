import { Plugin } from "@opencode/plugin/tui";
import { createEffect, createSignal } from "solid-js";
import { contextInspectionRpc } from "./runtime/context-inspection-contract.js";
import { registerAnalyticsIndicator } from "./tui/analytics/indicator.js";
import { registerBrandingFooter } from "./tui/branding/footer.js";
import { collectContextAnalysis, createTuiCollectionDependencies } from "./tui/context/collect.js";
import { activeSessionID, registerContextTuiPlugin } from "./tui/context/plugin.js";
import { openContextDialog } from "./tui/context/view.js";
import { registerPeakHoursBanner } from "./tui/peak-hours/banner.js";
import { registerSettingsTuiCommand } from "./tui/settings/plugin.js";
import {
  createPolicyController,
  createRpcPolicyFetch,
  policyContextSuppressed,
  type ContextPolicySnapshot,
} from "./tui/policy.js";

export const vvocContextTuiPlugin = Plugin.define({
  id: "vvoc-context",
  setup(ctx) {
    const fallbackDirectory = (): string =>
      ctx.location?.directory ?? ctx.data.location.default().directory;
    // The policy must follow the SELECTED session's current native location, not
    // a location captured once at plugin setup.
    const sessionDirectory = (sessionID: string | undefined): string => {
      if (sessionID === undefined) return fallbackDirectory();
      const location = ctx.data.session.get(sessionID)?.location;
      return location?.directory ?? fallbackDirectory();
    };

    const controller = createPolicyController(
      createRpcPolicyFetch((input, options) =>
        ctx.client.rpc(contextInspectionRpc).inspect(input, options),
      ),
    );
    const [policy, setPolicy] = createSignal<ContextPolicySnapshot | undefined>(undefined);
    const cleanups = [() => controller.dispose()];
    const dispose = () => {
      while (cleanups.length) {
        try {
          cleanups.pop()!();
        } catch {
          console.warn("[vvoc tui] cleanup failed");
        }
      }
    };
    try {
      cleanups.push(controller.subscribe(setPolicy));
      const refreshActive = (): void => {
        const sessionID = activeSessionID(ctx);
        void controller.refresh({ sessionID, directory: sessionDirectory(sessionID) });
      };
      createEffect(refreshActive);
      // An initially unborn/empty tab gains its settings without a tab change.
      // The family settings are committed on first resolution, which can lag the
      // TUI's `session.inbox.enqueued`, so refresh again on native step
      // boundaries: pinned `session.step.started` is published when request
      // dispatch begins (after delivery) and `session.step.ended` after the step
      // settles, both strictly later than the enqueue that triggers the birth.
      cleanups.push(
        ctx.data.on("session.inbox.enqueued", (event) => {
          if (activeSessionID(ctx) === event.data.sessionID) refreshActive();
        }),
      );
      cleanups.push(
        ctx.data.on("session.step.started", (event) => {
          if (activeSessionID(ctx) === event.data.sessionID) refreshActive();
        }),
      );
      cleanups.push(
        ctx.data.on("session.step.ended", (event) => {
          if (activeSessionID(ctx) === event.data.sessionID) refreshActive();
        }),
      );
      cleanups.push(
        ctx.data.on("session.model.selected", (event) => {
          if (activeSessionID(ctx) === event.data.sessionID) refreshActive();
        }),
      );

      const collection = createTuiCollectionDependencies(ctx);
      cleanups.push(
        registerContextTuiPlugin(ctx, ctx.options, {
          isEnabled: () => !policyContextSuppressed(policy()),
          revalidate: async (_context, sessionID) => {
            await controller.refresh({ sessionID, directory: sessionDirectory(sessionID) });
            return !policyContextSuppressed(controller.current());
          },
          collect: (_context, sessionID) => collectContextAnalysis(sessionID, collection),
          open: (context, analysis) => openContextDialog(context, analysis),
        }),
      );
      cleanups.push(registerSettingsTuiCommand(ctx));
      cleanups.push(registerAnalyticsIndicator(ctx, policy, ctx.options));
      cleanups.push(registerBrandingFooter(ctx));
      cleanups.push(registerPeakHoursBanner(ctx, policy));

      return dispose;
    } catch (error) {
      dispose();
      throw error;
    }
  },
});

export default vvocContextTuiPlugin;
