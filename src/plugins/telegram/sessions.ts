import { setTimeout as delay } from "node:timers/promises";
import type { TelegramDelivery } from "./delivery.js";
import { formatUserQuote } from "./delivery.js";
import type { SessionActivityView, TelegramTopology, TopicPassReport } from "./topology.js";
import type { SessionStatus } from "./topology.js";
import {
  decodeFormEvent,
  decodeInboxEvent,
  decodePermissionEvent,
  decodeSessionEvent,
  decodeStepEvent,
  decodeTextStreamEvent,
  decodeToolCallEvent,
  formatToolStatusLine,
  type DecodedFormField,
  type ToolStatusPhase,
} from "./events.js";

/** Structural native event envelope the pump consumes. */
export interface NativeEventEnvelope {
  readonly type?: unknown;
  readonly data?: unknown;
}

/** Metadata marker stamped on prompts submitted by the bridge itself. */
export const TELEGRAM_PROMPT_SOURCE = "vvoc-telegram";

/** Unref a timer when the runtime supports it, so a pending wait never blocks process exit. */
function unrefTimer(timer: ReturnType<typeof setInterval>): void {
  (timer as unknown as { unref?: () => void }).unref?.();
}

/** Structural native session facts the bridge reads. */
export interface NativeSessionSummary {
  readonly id: string;
  readonly title: string | undefined;
  readonly timeCreatedMs: number;
  readonly timeUpdatedMs: number;
  readonly parentID: string | undefined;
}

/** Injectable native session read boundary. */
export interface NativeSessionReads {
  listSessions(): Promise<readonly NativeSessionSummary[]>;
  activeSessionIds(): Promise<readonly string[]>;
}

/** File attachment admitted into a native prompt. */
export interface NativePromptFile {
  readonly filename: string;
  readonly mimeType: string;
  readonly base64: string;
}

/** Injectable native prompt, interrupt, and model-switch boundary. */
export interface NativeSessionActions {
  prompt(input: {
    readonly sessionID: string;
    readonly text: string;
    readonly delivery: "steer" | "queue";
    readonly files?: readonly NativePromptFile[];
  }): Promise<{ readonly messageID: string }>;
  interrupt(input: { readonly sessionID: string }): Promise<void>;
  switchModel(input: {
    readonly sessionID: string;
    readonly model: { readonly providerID: string; readonly modelID: string };
  }): Promise<void>;
}

/** Injectable live event subscription boundary. */
export interface NativeEventStream {
  subscribe(signal?: AbortSignal): AsyncIterable<NativeEventEnvelope>;
}

/** Sink the interactions layer registers for permission and question events. */
export interface BridgeInteractions {
  onPermissionEvent(input: {
    readonly sessionID: string;
    readonly requestID: string | undefined;
    readonly phase: "requested" | "resolved";
    readonly summary: string | undefined;
  }): void | Promise<void>;
  onQuestionEvent(input: {
    readonly sessionID: string;
    readonly questionID: string | undefined;
    readonly phase: "requested" | "resolved";
    readonly prompt: string | undefined;
    readonly options: readonly string[];
    readonly fields: readonly DecodedFormField[];
  }): void | Promise<void>;
}

interface TurnState {
  readonly assistantMessageID: string;
  readonly parts: Map<number, { text: string; complete: boolean }>;
}

function turnText(turn: TurnState): string {
  if (turn.parts.size === 1) return turn.parts.values().next().value!.text;
  return [...turn.parts]
    .sort(([a], [b]) => a - b)
    .map(([, part]) => part.text)
    .join("\n");
}

interface ToolCallState {
  readonly name: string | undefined;
  readonly input: unknown;
}

/**
 * Session bridge. The pump consumes the live-only native event stream with
 * per-event containment; a stream end always triggers a resync that rebuilds the
 * active set from native reads, reconciles topics, and drains pending finals,
 * so a missed live event can never leave a permanently stale topic set. Child
 * sessions render as bounded cards in the parent topic and never get topics.
 */
export class SessionBridge {
  readonly #topology: TelegramTopology;
  readonly #delivery: TelegramDelivery;
  readonly #reads: NativeSessionReads;
  readonly #actions: NativeSessionActions;
  readonly #events: NativeEventStream;
  readonly #log: (level: "warn", message: string) => void;
  #interactions: BridgeInteractions | undefined;
  #abort: AbortController | undefined;
  #pump: Promise<void> | undefined;
  #timer: ReturnType<typeof setInterval> | undefined;
  readonly #resyncIntervalMs: number;
  readonly #resubscribeDelayMs: number;
  #statuses = new Map<string, SessionStatus>();
  // Drafts and editable tool lines belong to a topic, not to the session
  // forever. A later adoption of the same session starts with a clean topic.
  readonly #turns = new Map<number, TurnState>();
  readonly #inboxTexts = new Map<string, { sessionID: string | undefined; text: string }>();
  readonly #toolCalls = new Map<number, Map<string, ToolCallState>>();
  #draftSeq = 0;

  constructor(deps: {
    topology: TelegramTopology;
    delivery: TelegramDelivery;
    reads: NativeSessionReads;
    actions: NativeSessionActions;
    events: NativeEventStream;
    clock: { now(): number };
    log?: (level: "warn", message: string) => void;
    /** Periodic reconcile interval; 0 disables the safety-net timer. Default 60000. */
    resyncIntervalMs?: number;
    /** Delay before resubscribing after a stream end. Default 5000. */
    resubscribeDelayMs?: number;
  }) {
    this.#topology = deps.topology;
    this.#delivery = deps.delivery;
    this.#reads = deps.reads;
    this.#actions = deps.actions;
    this.#events = deps.events;
    this.#log = deps.log ?? (() => undefined);
    this.#resyncIntervalMs = deps.resyncIntervalMs ?? 60_000;
    this.#resubscribeDelayMs = deps.resubscribeDelayMs ?? 5_000;
  }

  /** Register the permission and question sink; optional because the interactions layer is wired later. */
  setInteractions(interactions: BridgeInteractions | undefined): void {
    this.#interactions = interactions;
  }

  /** Start the event pump after an initial resync. */
  async start(): Promise<void> {
    this.#abort = new AbortController();
    const signal = this.#abort.signal;
    await this.resync().catch((error) => {
      if (!signal.aborted) throw error;
    });
    if (signal.aborted) return;
    this.#pump = this.#runPump(signal);
    if (this.#resyncIntervalMs > 0) {
      this.#timer = setInterval(() => {
        void this.resync().catch(() => undefined);
      }, this.#resyncIntervalMs);
      unrefTimer(this.#timer);
    }
  }

  /** Stop the pump and the periodic resync timer; resolves when the loop exits. */
  async stop(): Promise<void> {
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
    this.#abort?.abort();
    await this.#pump?.catch(() => undefined);
    this.#pump = undefined;
    this.#abort = undefined;
  }

  /**
   * Resync-then-subscribe loop. The native stream is live-only and never
   * replays, so every stream end reconciles the active set and resubscribes
   * after a bounded delay instead of leaving the bridge permanently deaf.
   */
  async #runPump(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      try {
        for await (const event of this.#events.subscribe(signal)) {
          if (signal.aborted) break;
          try {
            await this.handleEvent(event);
          } catch (error) {
            this.#log(
              "warn",
              `event handling contained: ${error instanceof Error ? error.name : typeof error}`,
            );
          }
        }
      } catch {
        // Fall through to reconcile and resubscribe below.
      }
      if (signal.aborted) return;
      // The stream is live-only and never replays: reconcile immediately on
      // every break, then resubscribe after a bounded delay.
      await this.resync().catch(() => undefined);
      if (signal.aborted) return;
      try {
        await delay(this.#resubscribeDelayMs, undefined, { signal, ref: false });
      } catch {
        return;
      }
    }
  }

  /**
   * Rebuild the candidate set from native reads as top-level sessions only (a
   * child session never gets a topic), reconcile the capped topic surface, purge
   * delivery state for every evicted thread, and drain pending finals.
   */
  async resync(): Promise<TopicPassReport> {
    const signal = this.#abort?.signal;
    const [sessions, activeIds] = await Promise.all([
      this.#reads.listSessions(),
      this.#reads.activeSessionIds(),
    ]);
    signal?.throwIfAborted();
    const running = new Set(activeIds);
    const views: SessionActivityView[] = sessions
      .filter((session) => session.parentID === undefined)
      .map((session) => ({
        sessionID: session.id,
        title: session.title ?? session.id,
        timeUpdatedMs: session.timeUpdatedMs,
        running: running.has(session.id),
      }));
    const report = await this.#topology.reconcile(views);
    for (const id of this.#statuses.keys()) {
      if (this.#topology.topicIdFor(id) === undefined) this.#statuses.delete(id);
    }
    for (const threadId of report.deletedThreadIds) {
      this.#turns.delete(threadId);
      this.#toolCalls.delete(threadId);
      await this.#delivery.forgetThread(threadId).catch(() => undefined);
    }
    signal?.throwIfAborted();
    await this.#delivery.drainPendingFinals();
    return report;
  }

  /** Admit an owner prompt; bot usage advances the activity timestamp. */
  async promptFromTelegram(input: {
    readonly sessionID: string;
    readonly text: string;
    readonly delivery?: "steer" | "queue";
    readonly files?: readonly NativePromptFile[];
  }): Promise<{ readonly messageID: string }> {
    const admitted = await this.#actions.prompt({
      sessionID: input.sessionID,
      text: input.text,
      delivery: input.delivery ?? "steer",
      ...(input.files === undefined || input.files.length === 0 ? {} : { files: input.files }),
    });
    await this.#topology.touchSession(input.sessionID);
    await this.#applyStatus(input.sessionID, "running");
    return admitted;
  }

  /** Interrupt a session and mark it aborted. */
  async abort(sessionID: string): Promise<void> {
    await this.#actions.interrupt({ sessionID });
    await this.#applyStatus(sessionID, "aborted");
  }

  /** Switch the session model and reflect it in the topic lane. */
  async switchModel(input: {
    readonly sessionID: string;
    readonly model: { readonly providerID: string; readonly modelID: string };
  }): Promise<void> {
    await this.#actions.switchModel(input);
    await this.#topology.touchSession(input.sessionID);
  }

  /** Create a session topic explicitly for a session adopted through the bot. */
  async adoptSession(input: {
    readonly sessionID: string;
    readonly title: string;
  }): Promise<number> {
    const threadId = await this.#topology.openTopicForSession(input.sessionID, input.title);
    await this.#topology.touchSession(input.sessionID);
    return threadId;
  }

  async #applyStatus(sessionID: string, status: SessionStatus, title?: string): Promise<void> {
    if (this.#statuses.get(sessionID) === status && title === undefined) return;
    this.#statuses.set(sessionID, status);
    await this.#topology.setStatus(sessionID, status, title);
  }

  /** Route one native event by type; unknown types and undecodable payloads are ignored. */
  async handleEvent(event: NativeEventEnvelope): Promise<void> {
    if (!event) return;
    const { type, data } = event;

    switch (type) {
      case "session.created":
      case "session.updated":
      case "session.renamed":
        return this.#onSessionEvent(type === "session.created", data);
      case "session.execution.started":
        return this.#executionStatus(data, "running");
      case "session.execution.succeeded":
        return this.#executionStatus(data, "idle");
      case "session.execution.interrupted":
        return this.#executionStatus(data, "aborted");
      case "session.execution.failed":
        return this.#executionStatus(data, "error");
      case "session.step.started": {
        const decoded = decodeStepEvent(data);
        if (decoded.sessionID === undefined || decoded.messageID === undefined) return;
        this.#startStep(decoded.sessionID, decoded.messageID);
        return;
      }
      case "session.step.ended":
      case "session.step.failed": {
        const decoded = decodeStepEvent(data);
        if (decoded.sessionID === undefined) return;
        await this.#finishStep(decoded.sessionID, decoded.messageID);
        return;
      }
      case "session.text.delta":
      case "session.text.ended":
        return this.#streamText(data);
      case "session.reasoning.ended": {
        if (!this.#delivery.settings.showReasoning) return;
        const decoded = decodeTextStreamEvent(data);
        if (decoded.sessionID === undefined || decoded.text === undefined) return;
        await this.#showReasoning(decoded.sessionID, decoded.text);
        return;
      }
      case "session.inbox.enqueued": {
        // Only enqueue carries the payload. Delivery is a reference, with no origin.
        const { inboxID, sessionID, text, source } = decodeInboxEvent(data);
        if (inboxID === undefined || text === undefined || source === TELEGRAM_PROMPT_SOURCE)
          return;
        this.#inboxTexts.set(inboxID, { sessionID, text });
        return;
      }
      case "session.inbox.cancelled": {
        const { inboxID } = decodeInboxEvent(data);
        if (inboxID !== undefined) this.#inboxTexts.delete(inboxID);
        return;
      }
      case "session.inbox.delivered":
        return this.#deliverInbox(data);
      case "session.tool.input.started":
        return this.#onToolEvent("input-started", data);
      case "session.tool.called":
        return this.#onToolEvent("called", data);
      case "session.tool.success":
        return this.#onToolEvent("success", data);
      case "session.tool.failed":
        return this.#onToolEvent("failed", data);
      case "permission.asked":
      case "permission.replied":
        return this.#onPermissionEvent(data);
      case "form.created":
      case "form.replied":
      case "form.cancelled":
        return this.#onFormEvent(type === "form.created", data);
    }
  }

  async #executionStatus(data: unknown, status: SessionStatus) {
    const { sessionID } = decodeStepEvent(data);
    if (sessionID !== undefined) await this.#applyStatus(sessionID, status);
  }

  async #onSessionEvent(created: boolean, data: unknown): Promise<void> {
    const { sessionID, title, parentID } = decodeSessionEvent(data);
    if (sessionID === undefined) return;
    if (parentID !== undefined) {
      await this.#renderChildCard(parentID, sessionID, title ?? "subagent");
      return;
    }
    if (this.#topology.topicIdFor(sessionID) !== undefined) {
      const status = this.#statuses.get(sessionID) ?? "idle";
      await this.#applyStatus(sessionID, status, title);
      return;
    }
    if (created) {
      // Adopt a brand-new top-level session immediately; the periodic resync
      // still reconciles the cap and any missed events.
      try {
        await this.#topology.openTopicForSession(
          sessionID,
          title ?? sessionID,
          this.#statuses.get(sessionID) ?? "running",
        );
      } catch {
        // Adoption is best-effort; the next resync retries.
      }
    }
  }

  #startStep(sessionID: string, assistantMessageID: string): void {
    const threadId = this.#topology.topicIdFor(sessionID);
    if (threadId === undefined) return;
    this.#draftSeq += 1;
    const draftId = 500_000 + this.#draftSeq;
    this.#turns.set(threadId, { assistantMessageID, parts: new Map() });
    this.#delivery.beginTurn({ threadId, draftId });
  }

  async #finishStep(sessionID: string, assistantMessageID: string | undefined): Promise<void> {
    const threadId = this.#topology.topicIdFor(sessionID);
    if (threadId === undefined) return;
    const turn = this.#turns.get(threadId);
    if (
      turn !== undefined &&
      assistantMessageID !== undefined &&
      turn.assistantMessageID !== assistantMessageID
    ) {
      return;
    }
    this.#turns.delete(threadId);
    try {
      const text = turn && turnText(turn);
      if (turn && text?.trim()) {
        await this.#delivery.deliverFinal({
          threadId,
          nativeMessageId: turn.assistantMessageID,
          text,
        });
      }
    } finally {
      await this.#delivery.endTurn(threadId);
    }
  }

  async #streamText(data: unknown): Promise<void> {
    const { sessionID, assistantMessageID, ordinal, text, delta } = decodeTextStreamEvent(data);
    if (sessionID === undefined) return;
    const threadId = this.#topology.topicIdFor(sessionID);
    if (threadId === undefined) return;
    const turn = this.#turns.get(threadId);
    if (turn === undefined || turn.assistantMessageID !== assistantMessageID) return;
    const part = turn.parts.get(ordinal);
    if (text === undefined && (delta === undefined || part?.complete)) return;
    turn.parts.set(ordinal, {
      text: text ?? (part?.text ?? "") + delta,
      complete: text !== undefined,
    });
    await this.#delivery.streamText(threadId, turnText(turn));
  }

  async #showReasoning(sessionID: string, text: string): Promise<void> {
    // Reasoning stays hidden unless the owner turned it on; when shown it lands as one line.
    const threadId = this.#topology.topicIdFor(sessionID);
    if (threadId === undefined) return;
    const bounded = text.length > 400 ? `${text.slice(0, 400)}…` : text;
    await this.#delivery.sendTransient({ threadId, text: `💭 ${bounded}` });
  }

  async #deliverInbox(data: unknown): Promise<void> {
    const { inboxID, sessionID, text, source } = decodeInboxEvent(data);
    if (inboxID === undefined) return;
    const pending = this.#inboxTexts.get(inboxID);
    this.#inboxTexts.delete(inboxID);
    if (
      source === TELEGRAM_PROMPT_SOURCE ||
      (pending?.sessionID && pending.sessionID !== sessionID)
    )
      return;
    const body = pending?.text ?? text;
    if (sessionID === undefined || body === undefined) return;
    const threadId = this.#topology.topicIdFor(sessionID);
    if (threadId === undefined) return;
    await this.#delivery.deliverFinal({
      threadId,
      nativeMessageId: inboxID,
      text: formatUserQuote(body, false),
      role: "user",
    });
    await this.#topology.touchSession(sessionID);
  }

  async #onToolEvent(phase: ToolStatusPhase, data: unknown): Promise<void> {
    const { sessionID, callID, name, input, error } = decodeToolCallEvent(data);
    if (sessionID === undefined || callID === undefined) return;
    const threadId = this.#topology.topicIdFor(sessionID);
    if (threadId === undefined) return;
    const calls = this.#toolCalls.get(threadId);
    const previous = calls?.get(callID);
    const terminal = phase === "success" || phase === "failed";
    // Retire state before any delivery attempt, even if display was switched off.
    if (terminal && calls) {
      calls.delete(callID);
      if (!calls.size) this.#toolCalls.delete(threadId);
    }
    if (!this.#delivery.settings.showToolCalls) return;
    const args = input !== undefined ? input : previous?.input;
    if (!terminal) {
      const active = calls ?? new Map<string, ToolCallState>();
      active.set(callID, {
        name: name ?? previous?.name,
        input: phase === "called" ? args : previous?.input,
      });
      if (!calls) this.#toolCalls.set(threadId, active);
    }
    const text = formatToolStatusLine({ phase, name: previous?.name ?? name, args, error });
    await this.#delivery.updateStatusLine({ threadId, key: callID, text });
  }

  async #onPermissionEvent(data: unknown): Promise<void> {
    const { sessionID, requestID, phase, summary } = decodePermissionEvent(data);
    if (sessionID === undefined) return;
    const requested = phase === "asked";
    await this.#interactions?.onPermissionEvent({
      sessionID,
      requestID,
      phase: requested ? "requested" : "resolved",
      summary,
    });
    await this.#applyStatus(sessionID, requested ? "permission" : "running");
  }

  async #onFormEvent(created: boolean, data: unknown): Promise<void> {
    const { sessionID, formID, title, fields } = decodeFormEvent(data);
    if (sessionID === undefined || formID === undefined) return;
    const first = created ? fields[0] : undefined;
    await this.#interactions?.onQuestionEvent({
      sessionID,
      questionID: formID,
      phase: created ? "requested" : "resolved",
      prompt: created ? (first?.question ?? title ?? "question") : undefined,
      options: first?.kind === "choice" ? first.options.map((option) => option.label) : [],
      fields: created ? fields : [],
    });
    await this.#applyStatus(sessionID, created ? "question" : "running");
  }

  async #renderChildCard(parentID: string, childID: string, title: string): Promise<void> {
    const threadId = this.#topology.topicIdFor(parentID);
    if (threadId === undefined) return;
    const bounded = title.length > 80 ? `${title.slice(0, 80)}…` : title;
    await this.#delivery.sendTransient({ threadId, text: `🤖 ${bounded} (${childID.slice(-6)})` });
  }
}
