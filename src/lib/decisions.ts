// FILE: src/lib/decisions.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   INVARIANT: Resolve the global automatic, disabled or pinned decision route.
//   PURPOSE: Request typed decisions from one enabled native route, preferring the current provider in auto mode.
//   SCOPE: Abortable catalog and inference deadline, exact routing and all-or-nothing numeric validation. No fallback provider or payload logging.
//   DEPENDS: [@opencode/plugin]
//   LINKS: [M-NATIVE-DECISIONS, V-M-NATIVE-DECISIONS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   DecisionRequest - Global selector and provider preference, bounded input and typed questions.
//   decide - Return only validated numeric answers, or no assessment.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-AUTO-DECISIONS T-001 - Resolve the global automatic, disabled or pinned decision route.]
//   PREVIOUS: [C-IDLE-DECISIONS T-001 - Delegate provider selection and transport to OpenCode.]
// END_CHANGE_SUMMARY

import type { Plugin } from "@opencode/plugin";

export interface DecisionRequest {
  model: string;
  sessionID: string;
  text: string | (() => Promise<string | undefined>);
  timeoutMs: number;
  signal?: AbortSignal;
  questions: Array<
    { name: string; instructions: string } & (
      | { type: "predicate" }
      | { type: "score"; levels: { label: string }[] }
    )
  >;
}

export async function decide(
  ctx: Plugin.Context,
  request: DecisionRequest,
): Promise<Record<string, number> | undefined> {
  const controller = new AbortController();
  const signal = request.signal
    ? AbortSignal.any([controller.signal, request.signal])
    : controller.signal;
  if (signal.aborted) return;
  const timer = setTimeout(() => controller.abort(), request.timeoutMs);
  try {
    const run = async () => {
      const { data } = await ctx.model.list(
        { types: ["decision"], location: { directory: ctx.location.directory } },
        { signal },
      );
      const available = data.filter((m) => m.enabled);
      if (!available.length || signal.aborted) return;
      const preferred =
        request.model === "auto"
          ? (await ctx.session.get({ sessionID: request.sessionID }, { signal })).model?.providerID
          : undefined;
      const model =
        request.model === "auto"
          ? (available.find((m) => m.providerID === preferred) ?? available[0])
          : available.find((m) => `${m.providerID}/${m.id}` === request.model);
      if (!model || signal.aborted) return;
      const text = typeof request.text === "string" ? request.text : await request.text();
      if (!text || signal.aborted) return;
      const result = await ctx.experimental.generate.decisions(
        {
          model: { providerID: model.providerID, id: model.id },
          input: [{ type: "text", text }],
          questions: request.questions,
        },
        { signal },
      );
      if (signal.aborted || result.answers.length !== request.questions.length) return;
      const values: Record<string, number> = {};
      for (const q of request.questions) {
        const answer = result.answers.find((a) => a.name === q.name);
        if (answer?.type !== q.type) return;
        const value = answer.type === "predicate" ? answer.probability : answer.score;
        const max = q.type === "predicate" ? 1 : q.levels.length - 1;
        if (!Number.isFinite(value) || value < 0 || value > max) return;
        values[q.name] = value;
      }
      return values;
    };
    return await Promise.race([
      run(),
      new Promise<undefined>((resolve) =>
        signal.addEventListener("abort", () => resolve(undefined), { once: true }),
      ),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}
