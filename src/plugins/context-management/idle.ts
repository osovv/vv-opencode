import type { ModelSelection } from "../../runtime/types.js";
import { DEFAULT_DECISION_MODEL } from "../../lib/plugin-defaults.js";
import {
  type NativeClient,
  acquireClient,
  readUsage,
  readSession,
  readModels,
  findModel,
  readModel,
  sameModel,
  isControlAgent,
  readString,
  isRecord,
  finitePositive,
  finiteNonNegative,
} from "./host-context.js";
import { disposeAll } from "../../runtime/dispose.js";
import type { FamilySettingsView } from "../../runtime/session-settings.js";
import type { Plugin } from "@opencode/plugin";
import { VERIFIED_HOST_VERSION } from "../../lib/host-compat.js";
import { loadEffectiveVvocConfig } from "../../lib/config-layers.js";
import type { VvocConfig } from "../../lib/vvoc-config.js";
import type { NativeSnapshotRuntime } from "../../runtime/context.js";
import { DEFAULT_WARM_PROMPT } from "./warming.js";
import { idleNote } from "./workspace.js";
import {
  allowedWorkspaceTool,
  prepareContext,
  replayWorkspaceNotice,
  workspaceAttempt,
  type WorkspaceAttempt,
} from "./idle-workspace.js";
import { assessDisposition, conversationTail, type Disposition } from "./disposition.js";
import {
  evaluateIdleCompaction,
  idlePolicyKey,
  readIdlePolicy,
  type IdlePolicyRead,
  type IdleReason,
} from "./idle-decision.js";
import {
  checkFinalAdmission,
  checkIdleCacheWindow,
  checkIdleSession,
  checkRecordedFamily,
  documentConfiguresNativeCompaction,
  idleDispatchDelayMs,
  planIdleSchedule,
  readDocumentWarming,
  readIdleCacheLifetime,
  readIdleCompactionEligibility,
  readModelCompactionType,
} from "./idle-eligibility.js";

const IDLE_IDLE_CONFIRM_TOLERANCE_MS = 60_000;

/** Bounded admission, completion, failure or skip observation. */
export interface IdleOutcome {
  readonly stage: "skipped" | "admission" | "completed" | "failed" | "workspace";
  readonly reason: IdleReason;
  /** Host session identifier only; never message text, note text or a path. */
  readonly sessionID: string;
  readonly estimatedSavingsUsd?: number;
  readonly contextTokens?: number;
  readonly cacheTtlMs?: number;
}

/** Injectable clock, timer, config reader and bounded outcome sink. */
export interface IdleOptions {
  readonly managed?: ReadonlySet<string>;
  readonly now?: (() => number) | undefined;
  readonly setTimer?:
    | ((callback: () => void | Promise<void>, delayMs: number) => unknown)
    | undefined;
  readonly clearTimer?: ((handle: unknown) => void) | undefined;
  readonly loadConfig?: ((cwd: string) => Promise<VvocConfig>) | undefined;
  readonly report?: ((outcome: IdleOutcome) => void | Promise<void>) | undefined;
}

interface IdleCandidate {
  readonly controller: AbortController;
  readonly policyKey: string;
  readonly warmInterval: number;
  suppress?: boolean;
  vetoTimer?: unknown;
  readonly decisionModel?: string | false;
  readonly sessionID: string;
  readonly model: ModelSelection;
  scheduledAt: number;
  readonly workSince: number;
  workspace?: WorkspaceAttempt | "done";
  warmingUntil: number;
  readonly horizon: number;
  readonly route: string;
  forecast?: Disposition;
  forecastTimer?: unknown;
  readonly warmPrompt?: string;
  readonly timing: string;
  warmingSent?: { at: number; read: number; write: number };
  lastRequest: number;
  timer: unknown;
}

interface IdleRuntimeState {
  disposed: boolean;
  readonly candidates: Map<string, IdleCandidate>;
  readonly admitted: Set<string>;
  readonly completed: Set<string>;
}

/**
 * Register the optional idle lifecycle. The caller keeps ownership of the
 * shared runtime lease; this registration only observes, schedules and asks the
 * host to compact when every gate passes. An unsupported idle hook degrades to a
 * no-op disposer instead of failing plugin setup.
 */
export async function registerIdle(
  ctx: Plugin.Context,
  runtime: NativeSnapshotRuntime,
  options: IdleOptions = {},
): Promise<() => Promise<void>> {
  if (ctx.app?.version !== VERIFIED_HOST_VERSION) return async () => {};
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? defaultSetTimer;
  const clearTimer = options.clearTimer ?? defaultClearTimer;
  const loadConfig = options.loadConfig ?? defaultLoadConfig;
  const report = options.report ?? (() => undefined);

  const state: IdleRuntimeState = {
    disposed: false,
    candidates: new Map(),
    admitted: new Set(),
    completed: new Set(),
  };
  const controller = new AbortController();
  const sent = new Map<string, { at: number; since: number }>();
  // Keep the tool fence through a concurrent cancellation until the next context or idle.
  const guarded = new Map<string, WorkspaceAttempt>();
  let canPrepare = true;
  const suppressed = new Map<string, IdleCandidate>();
  const registrations: Array<{ dispose: () => Promise<void> | void }> = [];

  const emit = (outcome: IdleOutcome): void => {
    try {
      const result = report(outcome);
      if (typeof (result as { then?: unknown } | undefined)?.then === "function") {
        void (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      // A diagnostic sink must never fail host work.
    }
  };

  const cancelCandidate = (sessionID: string): void => {
    const candidate = state.candidates.get(sessionID);
    if (candidate === undefined) return;
    if (typeof candidate.workspace === "object")
      emit({ stage: "workspace", reason: "workspace_cancelled", sessionID });
    candidate.controller.abort();
    if (candidate.forecastTimer !== undefined) clearTimer(candidate.forecastTimer);
    if (candidate.timer !== undefined) clearTimer(candidate.timer);
    state.candidates.delete(sessionID);
  };

  const clearSuppression = (id: string) => {
    const veto = suppressed.get(id);
    if (veto?.vetoTimer !== undefined) clearTimer(veto.vetoTimer);
    suppressed.delete(id);
  };

  const clearPeriod = (sessionID: string): void => {
    clearSuppression(sessionID);
    sent.delete(sessionID);
    cancelCandidate(sessionID);
    state.admitted.delete(sessionID);
    state.completed.delete(sessionID);
  };

  const handleActivity = (sessionID: string, agent?: string): void => {
    if (state.disposed) return;
    if (isControlAgent(agent)) return;
    clearPeriod(sessionID);
  };

  const finishCandidate = (candidate: IdleCandidate): void => {
    if (state.candidates.get(candidate.sessionID) !== candidate) return;
    cancelCandidate(candidate.sessionID);
  };

  const skip = (
    candidate: IdleCandidate,
    reason: IdleReason,
    extra: { readonly estimatedSavingsUsd?: number | undefined } = {},
  ): void => {
    finishCandidate(candidate);
    emit({
      stage: "skipped",
      reason,
      sessionID: candidate.sessionID,
      ...extra,
    });
  };

  const eventLoop = consumeEvents(ctx, state, controller.signal, {
    onPeriodEnded: (sessionID, reason) => {
      const veto = suppressed.get(sessionID);
      if (veto && reason === "compaction_completed") holdVeto(veto, now() + veto.horizon);
      state.admitted.delete(sessionID);
      state.completed.add(sessionID);
      emit({
        stage: reason === "compaction_completed" ? "completed" : "failed",
        reason,
        sessionID,
      });
    },
    onCompactionStarted: cancelCandidate,
    onDeleted: (id) => {
      guarded.delete(id);
      clearPeriod(id);
    },
    onActivity: clearPeriod,
    onExecutionStarted: (sessionID) => {
      if (typeof state.candidates.get(sessionID)?.workspace === "object") return;
      if (!state.admitted.has(sessionID)) clearSuppression(sessionID);
      cancelCandidate(sessionID);
      state.completed.delete(sessionID);
    },
  });

  let idleRegistration: { dispose: () => Promise<void> | void };
  try {
    idleRegistration = await ctx.session.hook("experimental.idle", async (event) => {
      try {
        await handleIdleEvent(event);
      } catch {
        // The idle hook must never fail the host's transition to idle.
      }
    });
  } catch {
    controller.abort();
    await eventLoop.catch(() => undefined);
    return async () => undefined;
  }
  registrations.push(idleRegistration);

  try {
    registrations.push(
      await ctx.permission.hook("evaluate", (event) => {
        if (guarded.has(event.sessionID) && event.effect === "ask") event.effect = "deny";
      }),
    );
    registrations.push(
      await ctx.tool.hook("execute.before", (event) => {
        const attempt = guarded.get(event.sessionID);
        if (!attempt) return;
        if (
          state.candidates.get(event.sessionID)?.workspace !== attempt ||
          event.codemode ||
          event.info?.name !== event.tool ||
          !allowedWorkspaceTool(attempt, event.sessionID, event.tool, event.input, now())
        ) {
          throw new Error(
            "Idle preparation only permits the refresh skill and private Markdown notes.",
          );
        }
      }),
    );
    registrations.push(
      await ctx.tool.hook("execute.after", (event) => {
        const attempt = guarded.get(event.sessionID);
        if (
          attempt &&
          event.tool === "read" &&
          event.status === "completed" &&
          isRecord(event.input) &&
          typeof event.input.path === "string"
        ) {
          const note = idleNote(event.sessionID, event.input.path);
          if (note?.modified !== undefined) attempt.reads.set(event.input.path, note.modified);
        }
      }),
    );
  } catch {
    canPrepare = false;
  }

  for (const hookName of ["prompt", "context", "generate"] as const) {
    try {
      const registration = await ctx.session.hook(hookName, async (event) => {
        if (state.disposed) return;
        const sessionID = isRecord(event) ? readString(event.sessionID) : undefined;
        if (sessionID === undefined) return;
        const agent =
          hookName === "context" && isRecord(event) ? readString(event.agent) : undefined;
        if (hookName === "context" && "messages" in event) {
          const current = state.candidates.get(sessionID);
          const workspace = current?.workspace;
          const attempt = typeof workspace === "object" ? workspace : undefined;
          if (prepareContext(event, attempt, now()) && attempt && current) {
            const policy = await readLivePolicy();
            if (
              !isCurrent(current) ||
              !policy.ok ||
              idlePolicyKey(policy.policy) !== current.policyKey
            ) {
              finishCandidate(current);
              throw new Error("VVOC idle workspace preparation cancelled");
            }
            guarded.set(sessionID, attempt);
            return;
          }
          guarded.delete(sessionID);
        }
        if (hookName === "generate" && "messages" in event) {
          replayWorkspaceNotice(event.messages);
          const current = state.candidates.get(sessionID);
          const ping = suppressed.get(sessionID) ?? current;
          const tail = event.messages.at(-1);
          const last = tail?.content.at(-1);
          const model = readModel(event.model);
          const matches = (target: IdleCandidate) =>
            model &&
            (sameModel(model, target.model) ||
              (model.variant === "default" &&
                sameModel({ ...model, variant: undefined }, target.model)));
          if (
            ping?.decisionModel &&
            ping.warmPrompt === DEFAULT_WARM_PROMPT &&
            tail?.role === "user" &&
            tail.content.length === 1 &&
            last?.type === "text" &&
            last.text === DEFAULT_WARM_PROMPT &&
            matches(ping) &&
            now() >= ping.lastRequest + ping.warmInterval - 100 &&
            now() < ping.warmingUntil &&
            (await suppressPing(ping))
          ) {
            throw new Error("VVOC idle policy declined automatic warming");
          }
          if (
            current?.warmPrompt &&
            now() <= current.warmingUntil &&
            last?.type === "text" &&
            last.text === current.warmPrompt
          ) {
            if (!matches(current) || current.warmingSent !== undefined) {
              cancelCandidate(sessionID);
              return;
            }
            // 2.5.1 exposes cumulative usage.updated, not a ping receipt.
            // Snapshot counters before dispatch and only count a new cache
            // read while exactly this matching generation is outstanding.
            try {
              const { read, write } = (await ctx.session.get({ sessionID })).tokens.cache;
              if (
                !isFiniteNonNegative(read) ||
                !isFiniteNonNegative(write) ||
                !isCurrent(current) ||
                current.warmingSent !== undefined
              ) {
                cancelCandidate(sessionID);
                return;
              }
              current.warmingSent = { at: now(), read, write };
            } catch {
              cancelCandidate(sessionID);
            }
            return;
          }
        }
        const previous = sent.get(sessionID);
        handleActivity(sessionID, agent);
        if (hookName === "context" && agent && !isControlAgent(agent)) {
          const at = now();
          sent.set(sessionID, { at, since: previous?.at ?? at });
        }
      });
      registrations.push(registration);
    } catch {
      canPrepare = false;
      // Cancellation hooks are best-effort; dispatch rechecks current state.
    }
  }

  async function handleIdleEvent(event: unknown): Promise<void> {
    if (state.disposed) return;
    const sessionID = isRecord(event) ? readString(event.sessionID) : undefined;
    if (sessionID === undefined) return;
    guarded.delete(sessionID);
    const background = isRecord(event) && Array.isArray(event.background) ? event.background : [];
    if (background.length > 0) {
      cancelCandidate(sessionID);
      emit({ stage: "skipped", reason: "background_work", sessionID });
      return;
    }
    const preparing = state.candidates.get(sessionID);
    if (preparing && typeof preparing.workspace === "object") {
      if (!preparing.workspace.steps) return;
      // The service turn itself sent a new prefix. Bound its age by the start
      // of preparation; dispatch still requires cache reads on the latest step.
      preparing.lastRequest = preparing.workspace.startedAt;
      preparing.workspace = "done";
      clearTimer(preparing.timer);
      preparing.scheduledAt = now();
      emit({ stage: "workspace", reason: "workspace_finished", sessionID });
      // The hook runs just before the host records idle and releases execution.
      schedule(preparing, 200);
      return;
    }
    if (
      state.candidates.has(sessionID) ||
      state.admitted.has(sessionID) ||
      state.completed.has(sessionID)
    ) {
      emit({ stage: "skipped", reason: "duplicate_candidate", sessionID });
      return;
    }

    const activity = sent.get(sessionID);
    if (!activity) return;
    const start = activity.at;
    const policy = await readLivePolicy();
    if (!policy.ok) return;

    const session = await readSession(ctx, sessionID, "location");
    if (!session?.root) return;
    if (session.model === undefined) {
      emit({ stage: "skipped", reason: "model_missing", sessionID });
      return;
    }

    const client = await acquireClient(runtime);
    if (client === undefined) {
      emit({ stage: "skipped", reason: "activity_unknown", sessionID });
      return;
    }
    const modelInfo = findModel(await readModels(client, ctx), session.model);
    if (modelInfo?.enabled !== true) {
      emit({ stage: "skipped", reason: "model_unknown", sessionID });
      return;
    }
    const lifetime = readIdleCacheLifetime(modelInfo, session.model, policy.policy.overrides);
    if (!lifetime.ok) {
      emit({ stage: "skipped", reason: lifetime.reason, sessionID });
      return;
    }
    const ttlMs = lifetime.ttlMs;

    const config = await readHostConfig(client, ctx);
    if (!config.readable) {
      emit({ stage: "skipped", reason: "host_config_unavailable", sessionID });
      return;
    }
    if (state.disposed || state.candidates.has(sessionID) || sent.get(sessionID) !== activity)
      return;
    const timing = planIdleSchedule({
      modelInfo,
      documentWarming: config.warming,
      ttlMs,
      start,
      now: now(),
      defaultWarmPrompt: DEFAULT_WARM_PROMPT,
    });
    if (!timing.ok) {
      if (timing.reason !== undefined) {
        emit({ stage: "skipped", reason: timing.reason, sessionID });
      }
      return;
    }
    const candidate: IdleCandidate = {
      controller: new AbortController(),
      decisionModel: policy.policy.decisionModel ?? DEFAULT_DECISION_MODEL,
      policyKey: idlePolicyKey(policy.policy),
      warmInterval: timing.intervalMs,
      horizon: timing.horizonMs,
      route: `${session.model.providerID}/${session.model.modelID}`,
      sessionID,
      timing: timing.timingKey,
      model: session.model,
      scheduledAt: now(),
      workSince: activity.since,
      lastRequest: start,
      warmingUntil: timing.warmingUntil,
      warmPrompt: timing.warmPrompt,
      timer: undefined,
    };
    state.candidates.set(sessionID, candidate);
    sent.delete(sessionID);
    schedule(candidate, timing.delayMs);
    if (!timing.expectWarm) scheduleForecast(candidate, start + idleDispatchDelayMs(ttlMs));
    else if (
      candidate.warmPrompt === DEFAULT_WARM_PROMPT &&
      options.managed?.has(candidate.route)
    ) {
      scheduleForecast(
        candidate,
        start + timing.intervalMs,
        client,
        start + idleDispatchDelayMs(ttlMs),
      );
    }
  }

  // The action timer is independent. A stalled forecast cannot postpone it.
  function scheduleForecast(
    candidate: IdleCandidate,
    due: number,
    warmingClient?: NativeClient,
    checkpointDue?: number,
  ) {
    const remaining = due - now();
    if (
      !candidate.decisionModel ||
      !ctx.model?.list ||
      !ctx.experimental?.generate?.decisions ||
      candidate.forecastTimer !== undefined ||
      remaining < 1000
    )
      return;
    const lead = Math.min(60_000, Math.floor(remaining / 2));
    candidate.forecastTimer = setTimer(async () => {
      if (!isCurrent(candidate) || now() >= due) return;
      try {
        let client = warmingClient;
        if (client) {
          if (!options.managed?.has(candidate.route)) return;
        } else {
          const preview = await inspectCompaction(candidate);
          if (
            !preview ||
            typeof preview === "string" ||
            !preview.inputs.resumeProbability ||
            !evaluateIdleCompaction({ ...preview.inputs, resumeProbability: 1 }).admitted
          )
            return;
          client = preview.client;
        }
        const model = await confirmDecision(candidate, client);
        const budget = Math.min(15_000, due - now() - 100);
        if (!model || budget <= 0 || !isCurrent(candidate)) return;
        const result = await assessDisposition(
          ctx,
          candidate.sessionID,
          model,
          async () => {
            if (!isCurrent(candidate) || now() >= due) return;
            const messages = await client.session.context({ sessionID: candidate.sessionID });
            const text = conversationTail(messages);
            if (text && (await confirmDecision(candidate, client)) === model && now() < due)
              return text;
          },
          candidate.controller.signal,
          budget,
        );
        if (!isCurrent(candidate) || now() >= due) return;
        if (result === "later" && checkpointDue !== undefined) {
          // A 5s cache needs its check at 4s, before the first ping at 4.5s.
          // Neither ping delivery nor its asynchronous veto owns this deadline.
          if (
            (await confirmDecision(candidate, client)) !== model ||
            !isCurrent(candidate) ||
            !options.managed?.has(candidate.route) ||
            now() >= due ||
            candidate.warmingSent
          )
            return;
          holdVeto(candidate, candidate.warmingUntil);
          clearTimer(candidate.timer);
          schedule(candidate, Math.max(1, checkpointDue - now()));
        }
        candidate.forecast = result;
      } catch {
        // Missing history or an unavailable host leaves the original policy intact.
      }
    }, remaining - lead);
  }

  function schedule(candidate: IdleCandidate, delay: number) {
    try {
      candidate.timer = setTimer(async () => {
        try {
          await dispatch(candidate);
        } catch {
          state.admitted.delete(candidate.sessionID);
          finishCandidate(candidate);
        }
      }, delay);
    } catch {
      finishCandidate(candidate);
    }
  }

  async function readLivePolicy(): Promise<IdlePolicyRead> {
    try {
      return readIdlePolicy(await loadConfig(ctx.location.directory));
    } catch {
      return { ok: false, reason: "config_unavailable" };
    }
  }

  async function confirmDecision(candidate: IdleCandidate, client: NativeClient) {
    const id = candidate.sessionID;
    const policy = await readLivePolicy();
    if (
      !policy.ok ||
      !candidate.decisionModel ||
      idlePolicyKey(policy.policy) !== candidate.policyKey
    )
      return;
    const session = await readSession(ctx, id, "location");
    if (
      !checkIdleSession(session, candidate, {
        toleranceMs: IDLE_IDLE_CONFIRM_TOLERANCE_MS,
        allowLateWhenSuppressed: true,
      }).ok
    )
      return;
    const family = await runtime.settings.configFor(id);
    if (
      !checkRecordedFamily(family, id).ok ||
      !(await readActivity(client, id)).ok ||
      state.disposed ||
      (!isCurrent(candidate) && suppressed.get(id) !== candidate)
    )
      return;
    return candidate.decisionModel;
  }

  function holdVeto(candidate: IdleCandidate, until: number) {
    clearSuppression(candidate.sessionID);
    candidate.suppress = true;
    candidate.warmingUntil = until;
    suppressed.set(candidate.sessionID, candidate);
    candidate.vetoTimer = setTimer(() => {
      if (suppressed.get(candidate.sessionID) === candidate) suppressed.delete(candidate.sessionID);
    }, until - now());
  }

  async function suppressPing(candidate: IdleCandidate): Promise<boolean> {
    if (candidate.forecast !== "closed" && candidate.forecast !== "later") return false;
    try {
      const client = await acquireClient(runtime);
      if (!client) return false;

      if (
        !(await confirmDecision(candidate, client)) ||
        now() >= candidate.warmingUntil ||
        !options.managed?.has(candidate.route)
      )
        return false;
      if (candidate.forecast === "closed" && !candidate.suppress) {
        holdVeto(candidate, candidate.warmingUntil);
        skip(candidate, "thread_closed");
      }
      return true;
    } catch {
      return false;
    }
  }

  async function inspectCompaction(candidate: IdleCandidate) {
    if (!isCurrent(candidate)) return;

    const policy = await readLivePolicy();
    if (!policy.ok) {
      return policy.reason;
    }
    if (!isCurrent(candidate)) return;

    const session = await readSession(ctx, candidate.sessionID, "location");
    const sessionGate = checkIdleSession(session, candidate, {
      toleranceMs: IDLE_IDLE_CONFIRM_TOLERANCE_MS,
      allowLateWhenSuppressed: false,
    });
    if (!sessionGate.ok) {
      return sessionGate.reason;
    }
    if (!isCurrent(candidate)) return;

    let view: FamilySettingsView | undefined;
    try {
      view = await runtime.settings.configFor(candidate.sessionID);
    } catch {
      return "family_unavailable";
    }
    const familyGate = checkRecordedFamily(view, candidate.sessionID);
    if (!familyGate.ok) {
      return familyGate.reason;
    }
    if (!isCurrent(candidate)) return;

    const client = await acquireClient(runtime);
    if (client === undefined) {
      return "activity_unknown";
    }

    const activity = await readActivity(client, candidate.sessionID);
    if (!activity.ok) {
      return activity.reason ?? "activity_unknown";
    }
    if (!isCurrent(candidate)) return;

    const modelInfo = findModel(await readModels(client, ctx), sessionGate.model);
    if (modelInfo?.enabled !== true) {
      return "model_unknown";
    }
    const compactionType = readModelCompactionType(modelInfo);
    const hostConfig = await readHostConfig(client, ctx);
    if (!hostConfig.readable) {
      return "host_config_unavailable";
    }
    if (
      compactionType === "native" ||
      documentConfiguresNativeCompaction(hostConfig.entries, sessionGate.model)
    ) {
      return "native_compaction_mode";
    }

    const lifetime = readIdleCacheLifetime(modelInfo, sessionGate.model, policy.policy.overrides);
    if (!lifetime.ok) {
      return lifetime.reason;
    }
    const ttlMs = lifetime.ttlMs;
    const cacheWindow = checkIdleCacheWindow(candidate, ttlMs, now());
    if (!cacheWindow.ok) {
      return cacheWindow.reason;
    }
    if (!isCurrent(candidate)) return;

    const usage = await readUsage(client, candidate.sessionID);
    const eligibility = readIdleCompactionEligibility({
      candidateTiming: candidate.timing,
      modelInfo,
      entries: hostConfig.entries,
      documentWarming: hostConfig.warming,
      sessionModel: sessionGate.model,
      policy: policy.policy,
      ttlMs,
      usage,
    });
    if (!eligibility.ok) {
      return eligibility.reason;
    }
    return {
      inputs: eligibility.inputs,
      sessionID: candidate.sessionID,
      policyKey: idlePolicyKey(policy.policy),
      session: { model: sessionGate.model, idleAt: sessionGate.idleAt },
      client,
      ttlMs,
      expires: cacheWindow.expires,
    };
  }

  async function dispatch(candidate: IdleCandidate): Promise<void> {
    const result = await inspectCompaction(candidate);
    if (!result || !isCurrent(candidate)) return;
    if (typeof result === "string") return skip(candidate, result);
    const { inputs, policyKey, client, ttlMs, expires } = result;
    if (
      candidate.suppress &&
      now() < candidate.warmingUntil &&
      (candidate.policyKey !== policyKey || !options.managed?.has(candidate.route))
    ) {
      clearSuppression(candidate.sessionID);
      candidate.suppress = false;
      candidate.forecast = undefined;
      schedule(candidate, candidate.warmingUntil - now());
      return;
    }
    // A confirmed ping can leave most of another lifetime after warming ends.
    const due = candidate.lastRequest + idleDispatchDelayMs(ttlMs);
    if (candidate.workspace !== "done" && due > now()) {
      schedule(candidate, due - now());
      scheduleForecast(candidate, due);
      return;
    }
    const disposition = candidate.policyKey === policyKey ? candidate.forecast : undefined;
    if (disposition === "closed") return skip(candidate, "thread_closed");
    const probability =
      disposition === "pending" && inputs.resumeProbability > 0
        ? Math.max(inputs.resumeProbability, 0.8)
        : inputs.resumeProbability;
    const economics = evaluateIdleCompaction({ ...inputs, resumeProbability: probability });
    if (!economics.admitted) {
      skip(candidate, economics.reason, {
        estimatedSavingsUsd: economics.estimatedSavingsUsd,
      });
      return;
    }

    // The paid admission is the last irreversible step. Activity can wait, so
    // re-read the base session and family after it, and the live policy last.
    const finalActivity = await readActivity(client, candidate.sessionID);
    if (!isCurrent(candidate)) return;
    if (!finalActivity.ok) return skip(candidate, "activity_detected");
    const finalModel = findModel(await readModels(client, ctx), result.session.model);
    if (!isCurrent(candidate)) return;
    const finalSession = await readSession(ctx, candidate.sessionID, "location");
    if (!isCurrent(candidate)) return;
    // A vanished family record is a veto, not permission to create a replacement.
    const finalFamily = await runtime.settings.readOnly(candidate.sessionID).catch(() => undefined);
    if (!isCurrent(candidate)) return;
    const finalPolicy = await readLivePolicy();
    if (!isCurrent(candidate)) return;

    const finalGate = checkFinalAdmission(result, {
      modelInfo: finalModel,
      policy: finalPolicy,
      session: finalSession,
      family: finalFamily,
    });
    if (!finalGate.ok) {
      skip(candidate, finalGate.reason);
      return;
    }
    if (candidate.warmingSent !== undefined || now() >= expires) {
      finishCandidate(candidate);
      return;
    }

    if (
      candidate.workspace === undefined &&
      finalPolicy.ok &&
      finalPolicy.policy.prepareWorkspace &&
      policyKey === candidate.policyKey
    ) {
      const sessionID = candidate.sessionID;
      const note = idleNote(sessionID);
      if (!canPrepare || !note || !ctx.session.synthetic) {
        emit({ stage: "workspace", reason: "workspace_unavailable", sessionID });
      } else if (note.modified !== undefined && note.modified >= candidate.workSince) {
        emit({ stage: "workspace", reason: "workspace_recent", sessionID });
      } else if (expires - now() < 3000) {
        emit({ stage: "workspace", reason: "workspace_short_window", sessionID });
      } else {
        const attempt = workspaceAttempt(now(), ttlMs);
        candidate.workspace = attempt;
        candidate.timer = setTimer(() => finishCandidate(candidate), attempt.deadline - now());
        emit({ stage: "workspace", reason: "workspace_started", sessionID });
        try {
          await ctx.session.synthetic({ sessionID, ...attempt.input });
        } catch {
          if (!isCurrent(candidate) || candidate.workspace !== attempt || attempt.steps) return;
          clearTimer(candidate.timer);
          candidate.workspace = "done";
          emit({ stage: "workspace", reason: "workspace_failed", sessionID });
          schedule(candidate, 0);
        }
        return;
      }
    }

    state.admitted.add(candidate.sessionID);
    try {
      await ctx.session.compact({ sessionID: candidate.sessionID, delivery: "queue" });
    } catch {
      state.admitted.delete(candidate.sessionID);
      finishCandidate(candidate);
      emit({ stage: "failed", reason: "admission_failed", sessionID: candidate.sessionID });
      return;
    }
    finishCandidate(candidate);
    emit({
      stage: "admission",
      reason: "admitted",
      sessionID: candidate.sessionID,
      estimatedSavingsUsd: economics.estimatedSavingsUsd,
      contextTokens: inputs.contextTokens,
      cacheTtlMs: ttlMs,
    });
  }

  function isCurrent(candidate: IdleCandidate): boolean {
    return !state.disposed && state.candidates.get(candidate.sessionID) === candidate;
  }

  return async () => {
    if (state.disposed) return;
    state.disposed = true;
    controller.abort();
    await eventLoop.catch(() => undefined);
    for (const id of state.candidates.keys()) cancelCandidate(id);
    for (const id of suppressed.keys()) clearSuppression(id);
    sent.clear();
    guarded.clear();
    state.admitted.clear();
    state.completed.clear();
    await disposeAll(registrations.map((r) => () => r.dispose())).catch(() => undefined);
  };
}

interface HostConfigRead {
  readonly readable: boolean;
  readonly entries: readonly unknown[];
  readonly warming: unknown;
}

const EMPTY_HOST_CONFIG: HostConfigRead = {
  readable: false,
  entries: [],
  warming: undefined,
};

async function readHostConfig(client: NativeClient, ctx: Plugin.Context): Promise<HostConfigRead> {
  const directory = ctx.location.directory;
  try {
    const entries = await client.config.get(
      typeof directory === "string" ? { location: { directory } } : undefined,
    );
    if (!Array.isArray(entries)) return EMPTY_HOST_CONFIG;
    return { readable: true, entries, warming: readDocumentWarming(entries) };
  } catch {
    return EMPTY_HOST_CONFIG;
  }
}

interface ActivityRead {
  readonly ok: boolean;
  readonly reason?: IdleReason | undefined;
}

async function readActivity(client: NativeClient, sessionID: string): Promise<ActivityRead> {
  try {
    const active = await client.session.active();
    if (!isRecord(active)) return { ok: false, reason: "activity_unknown" };
    if (Object.hasOwn(active, sessionID)) {
      return { ok: false, reason: "session_active" };
    }
    // Not all children are jobs: a caller may use session.create({parentID}).
    // Resolve only active lineages, rejecting unknown or cyclic ancestry.
    const unrelated = new Set<string>();
    for (const id of Object.keys(active)) {
      let cursor: string | undefined = id;
      const lineage = new Set<string>();
      while (cursor && !unrelated.has(cursor)) {
        if (cursor === sessionID) return { ok: false, reason: "descendant_work" };
        if (lineage.has(cursor) || lineage.size >= 64)
          return { ok: false, reason: "activity_unknown" };
        lineage.add(cursor);
        const info = await client.session.get({ sessionID: cursor });
        if (info.id !== cursor) return { ok: false, reason: "activity_unknown" };
        cursor = info.parentID;
      }
      for (const seen of lineage) unrelated.add(seen);
    }
    const inbox = await client.session.inbox.list({ sessionID });
    if (!Array.isArray(inbox)) return { ok: false, reason: "activity_unknown" };
    if (inbox.length > 0) return { ok: false, reason: "pending_inbox" };
    const jobs = await client.experimental.job.list({
      sessionID,
      descendants: true,
      status: "running",
    });
    if (!Array.isArray(jobs)) return { ok: false, reason: "activity_unknown" };
    if (jobs.length > 0) return { ok: false, reason: "descendant_work" };
  } catch {
    return { ok: false, reason: "activity_unknown" };
  }
  return { ok: true };
}

interface EventDependencies {
  onDeleted(sessionID: string): void;
  onPeriodEnded(sessionID: string, reason: "compaction_completed" | "compaction_failed"): void;
  onCompactionStarted(sessionID: string): void;
  onActivity(sessionID: string): void;
  onExecutionStarted(sessionID: string): void;
}

function consumeEvents(
  ctx: Plugin.Context,
  state: IdleRuntimeState,
  signal: AbortSignal,
  dependencies: EventDependencies,
): Promise<void> {
  return (async () => {
    try {
      for await (const rawEvent of ctx.event.subscribe({ signal })) {
        if (signal.aborted || state.disposed) return;
        observeEvent(rawEvent, state, dependencies);
      }
    } catch {
      // An unsupported or closed event stream degrades cancellation only.
    }
  })();
}

function observeEvent(
  event: unknown,
  state: IdleRuntimeState,
  dependencies: EventDependencies,
): void {
  if (!isRecord(event)) return;
  const type = readString(event.type);
  const data = isRecord(event.data) ? event.data : undefined;
  const sessionID = data === undefined ? undefined : readString(data.sessionID);
  if (type === undefined || sessionID === undefined) return;
  switch (type) {
    case "session.deleted":
      dependencies.onDeleted(sessionID);
      return;
    case "session.model.selected":
    case "session.metadata.updated":
      dependencies.onActivity(sessionID);
      return;
    case "session.usage.updated": {
      const candidate = state.candidates.get(sessionID);
      if (!data || !candidate?.warmingSent) return;
      const before = candidate.warmingSent;
      if (typeof event.created !== "number" || event.created < before.at) return;
      const cache =
        isRecord(data.tokens) && isRecord(data.tokens.cache) ? data.tokens.cache : undefined;
      const read = finitePositive(cache?.read);
      const write = finiteNonNegative(cache?.write);
      if (
        read === undefined ||
        write === undefined ||
        read <= before.read ||
        write < before.write ||
        read - before.read < write - before.write
      ) {
        dependencies.onActivity(sessionID);
        return;
      }
      candidate.lastRequest = before.at;
      candidate.warmingSent = undefined;
      return;
    }
    case "session.compaction.started":
      dependencies.onCompactionStarted(sessionID);
      return;
    case "session.compaction.ended":
      if (state.admitted.has(sessionID)) {
        dependencies.onPeriodEnded(sessionID, "compaction_completed");
      }
      return;
    case "session.compaction.failed":
      if (state.admitted.has(sessionID)) {
        dependencies.onPeriodEnded(sessionID, "compaction_failed");
      }
      return;
    case "session.execution.started":
      dependencies.onExecutionStarted(sessionID);
      return;
    case "session.inbox.enqueued": {
      const item = isRecord(data?.item) ? data.item : undefined;
      const itemType = readString(item?.type);
      if (itemType === "move") {
        dependencies.onActivity(sessionID);
        return;
      }
      const payload = isRecord(item?.payload) ? item.payload : undefined;
      const metadata = isRecord(payload?.metadata) ? payload.metadata : undefined;
      const attempt = state.candidates.get(sessionID)?.workspace;
      if (
        itemType === "synthetic" &&
        typeof attempt === "object" &&
        metadata?.vvocIdleWorkspace === attempt.token
      )
        return;
      if (itemType === "compaction") return;
      dependencies.onActivity(sessionID);
      return;
    }
    case "session.status": {
      const status = isRecord(data?.status) ? data.status : undefined;
      const statusType = readString(status?.type);
      if (statusType === "busy" || statusType === "retry") {
        dependencies.onExecutionStarted(sessionID);
      }
      return;
    }
    default:
      return;
  }
}

function defaultSetTimer(callback: () => void | Promise<void>, delayMs: number): unknown {
  const handle = setTimeout(() => {
    void (async () => {
      try {
        await callback();
      } catch {
        // A scheduled candidate must never surface an unhandled rejection.
      }
    })();
  }, delayMs);
  if (typeof (handle as { unref?: unknown }).unref === "function") {
    (handle as { unref: () => void }).unref();
  }
  return handle;
}

function defaultClearTimer(handle: unknown): void {
  clearTimeout(handle as ReturnType<typeof setTimeout>);
}

function defaultLoadConfig(cwd: string): Promise<VvocConfig> {
  return loadEffectiveVvocConfig({ cwd }).then((snapshot) => snapshot.config);
}

function isFiniteNonNegative(value: unknown): value is number {
  return finiteNonNegative(value) !== undefined;
}
