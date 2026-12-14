import type { JSX } from "@opentui/solid";
import type { RGBA } from "@opentui/core";
import type { Plugin } from "@opencode/plugin/tui";
import { createSignal } from "solid-js";
import type { ContextPolicySnapshot } from "../policy.js";
import { policyAnalyticsEnabled } from "../policy.js";

import type { IndicatorTokens } from "../../lib/analytics/types.js";
export type { IndicatorTokens };

const MAX_SESSIONS = 256;

export type IndicatorLabel = {
  text: string;
  tone: "muted" | "red" | "yellow" | "green";
};

export type AnalyticsIndicatorDependencies = {
  isEnabled: () => boolean;
  renderLabel: (label: IndicatorLabel, color: RGBA) => JSX.Element;
};

/** Muted when the latest snapshot contains no evidence of cache activity. */
export function indicatorLabel(state: IndicatorTokens): IndicatorLabel {
  if (state.cacheRead + state.cacheWrite === 0) return { text: "cache n/a", tone: "muted" };
  const rate = state.cacheRead / (state.cacheRead + state.cacheWrite + state.input);
  const tone = rate >= 0.8 ? "green" : rate >= 0.5 ? "yellow" : "red";
  return { text: `cache ${(rate * 100).toFixed(0)}%`, tone };
}

/** Normalizes an untrusted token counter to a finite non-negative number. */
function toCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Register the live indicator for the active session in the native
 * `prompt.footer.status` slot (the native placement for the old
 * `session_prompt_right` slot). Disabled registration skips subscriptions;
 * disabled policy suppresses display.
 * Returns a disposer that unsubscribes and removes the claim.
 */
export function registerAnalyticsIndicator(
  ctx: Plugin.Context,
  policy: () => ContextPolicySnapshot | undefined,
  options: Readonly<Record<string, unknown>> | undefined,
  dependencies?: Partial<AnalyticsIndicatorDependencies>,
): () => void {
  if (options?.enabled === false) return () => undefined;
  const deps: AnalyticsIndicatorDependencies = {
    isEnabled: () => policyAnalyticsEnabled(policy()),
    renderLabel: (label, color) => (
      <text>
        <span style={{ fg: color }}>{label.text}</span>
      </text>
    ),
    ...dependencies,
  };
  // The slot is claimed even while the policy is still loading, so the
  // indicator appears as soon as an allowlisted policy enables analytics
  // without needing a plugin reload. Rendering stays policy-gated below.

  const [tokensBySession, setTokensBySession] = createSignal(new Map<string, IndicatorTokens>(), {
    equals: false,
  });
  const forget = (sessionID: string) => {
    setTokensBySession((sessions) => {
      sessions.delete(sessionID);
      return sessions;
    });
  };
  const unsubscribe = ctx.data.on("session.usage.updated", (event) => {
    const { sessionID, tokens } = event.data;
    // The host publishes the entire session row, including after a replay.
    setTokensBySession((sessions) => {
      sessions.delete(sessionID);
      sessions.set(sessionID, {
        input: toCount(tokens.input),
        cacheRead: toCount(tokens.cache?.read),
        cacheWrite: toCount(tokens.cache?.write),
      });
      if (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
      return sessions;
    });
  });
  const offDeleted = ctx.data.on("session.deleted", (event) => forget(event.data.sessionID));
  const offMoved = ctx.data.on("session.moved", (event) => forget(event.data.sessionID));

  let unregister: (() => void) | undefined;
  try {
    unregister = ctx.ui.slot({
      append: "prompt.footer.status",
      render: (input) => {
        if (!deps.isEnabled()) return <></>;
        const sessionID = input.sessionID;
        if (sessionID === undefined) return <></>;
        const tokens = tokensBySession().get(sessionID);
        if (tokens === undefined) return <></>;
        const label = indicatorLabel(tokens);
        if (label.tone === "muted") return <></>;
        return deps.renderLabel(label, toneColor(ctx, label.tone));
      },
    });
  } catch {
    // Fail-soft: no indicator for this session.
  }

  return () => {
    unsubscribe();
    offDeleted();
    offMoved();
    setTokensBySession(new Map());
    unregister?.();
  };
}

/** Maps an indicator tone to a native theme feedback color. */
function toneColor(ctx: Plugin.Context, tone: IndicatorLabel["tone"]): RGBA {
  const feedback = ctx.theme.text.feedback;
  if (tone === "green") return feedback.success.base;
  if (tone === "yellow") return feedback.warning.base;
  if (tone === "red") return feedback.error.base;
  return ctx.theme.text.muted;
}
