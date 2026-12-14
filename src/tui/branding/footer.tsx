import type { JSX } from "@opentui/solid";
import type { RGBA } from "@opentui/core";
import type { Plugin } from "@opencode/plugin/tui";
import { getPackageVersionSync } from "../../lib/package.js";

export type BrandingVersionInfo = {
  opencodeVersion: string;
  vvocLabel: string;
};

export type BrandingColors = {
  muted: RGBA;
  success: RGBA;
  text: RGBA;
};

export type BrandingDependencies = {
  /** Renders the combined version line; defaults to the native-looking footer line extended with the vvoc label. */
  renderLabel: (info: BrandingVersionInfo, colors: BrandingColors) => JSX.Element;
};

const DEFAULT_DEPENDENCIES: BrandingDependencies = {
  renderLabel: (info, colors) => (
    <text fg={colors.muted}>
      <span style={{ fg: colors.success }}>•</span> <b>Open</b>
      <span style={{ fg: colors.text }}>
        <b>Code</b>
      </span>{" "}
      <span>{info.opencodeVersion}</span>
      <span> · {info.vvocLabel}</span>
    </text>
  ),
};

/** The vvoc label text, e.g. "vvoc v1.7.0". */
export function brandingFooterLabel(): string {
  return `vvoc v${getPackageVersionSync()}`;
}

/**
 * Claim the native `sidebar.footer` slot and render the stock-looking footer
 * line extended with the vvoc version. Always on (independent of analytics
 * config); returns a no-op when the slot API is unavailable or registration
 * fails.
 */
export function registerBrandingFooter(
  ctx: Plugin.Context,
  dependencies: BrandingDependencies = DEFAULT_DEPENDENCIES,
): () => void {
  try {
    return ctx.ui.slot({
      replace: "sidebar.footer",
      render: () => {
        const theme = ctx.theme;
        return dependencies.renderLabel(
          { opencodeVersion: ctx.app.version, vvocLabel: brandingFooterLabel() },
          {
            muted: theme.text.muted,
            success: theme.text.feedback.success.base,
            text: theme.text.base,
          },
        );
      },
    });
  } catch {
    // Fail-soft: no combined footer for this session.
    return () => undefined;
  }
}
