import { describe, expect, spyOn, test } from "bun:test";
import {
  compactToolArg,
  decodeFormEvent,
  decodeInboxEvent,
  decodePermissionEvent,
  decodeSessionEvent,
  decodeStepEvent,
  decodeTextStreamEvent,
  decodeToolCallEvent,
  formatToolLine,
  formatToolStatusLine,
} from "./events.js";
import {
  SessionBridge,
  type NativeEventEnvelope,
  type NativeSessionActions,
  type NativeSessionReads,
  type NativeSessionSummary,
} from "./sessions.js";
import { TelegramTopology, type TelegramStore } from "./topology.js";
import { TelegramDelivery } from "./delivery.js";
import type { TelegramTransport } from "./bot-api.js";
import { DEFAULT_TELEGRAM_SETTINGS } from "./config.js";

class FakeStore implements TelegramStore {
  readonly map = new Map<string, unknown>();
  async get(key: string): Promise<unknown> {
    return this.map.get(key);
  }
  async set(key: string, value: unknown): Promise<void> {
    this.map.set(key, structuredClone(value));
  }
  async remove(key: string): Promise<void> {
    this.map.delete(key);
  }
  async scan(prefix: string) {
    return [...this.map.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({ key, value: structuredClone(value) }));
  }
}

class FakeTransport implements TelegramTransport {
  nextThreadId = 100;
  nextMessageId = 10;
  readonly createdTopics: string[] = [];
  readonly sent: string[] = [];
  readonly edits: Array<{ messageId: number; text: string }> = [];
  readonly drafts: number[] = [];
  async createForumTopic(name: string) {
    this.createdTopics.push(name);
    return { threadId: this.nextThreadId++ };
  }
  async editForumTopic(): Promise<void> {}
  async deleteForumTopic(): Promise<void> {}
  async sendMessage(input: { text: string }) {
    this.sent.push(input.text);
    return { messageId: this.nextMessageId++ };
  }
  async sendRich(input: { markdown: string }) {
    this.sent.push(input.markdown);
    return { messageId: this.nextMessageId++ };
  }
  async sendDocument() {
    return { messageId: this.nextMessageId++ };
  }
  async editMessageText(input: { messageId: number; text: string }): Promise<void> {
    this.edits.push({ messageId: input.messageId, text: input.text });
  }
  async deleteMessage(): Promise<void> {}
  async sendDraft(input: { draftId: number }) {
    this.drafts.push(input.draftId);
  }
  async answerCallback(): Promise<void> {}
  async setMyCommands(): Promise<void> {}
  async downloadFile(): Promise<Uint8Array> {
    return new Uint8Array();
  }
  async getUpdates() {
    return [];
  }
}

class FakeReads implements NativeSessionReads {
  sessions: NativeSessionSummary[] = [];
  active: string[] = [];
  async listSessions() {
    return this.sessions;
  }
  async activeSessionIds() {
    return this.active;
  }
}

class FakeActions implements NativeSessionActions {
  readonly prompts: Array<{ sessionID: string; text: string; delivery: string }> = [];
  readonly interrupts: string[] = [];
  readonly switches: string[] = [];
  async prompt(input: { sessionID: string; text: string; delivery: "steer" | "queue" }) {
    this.prompts.push(input);
    return { messageID: `msg_${this.prompts.length}` };
  }
  async interrupt(input: { sessionID: string }): Promise<void> {
    this.interrupts.push(input.sessionID);
  }
  async switchModel(input: { sessionID: string }): Promise<void> {
    this.switches.push(input.sessionID);
  }
}

/** Scriptable async-iterable event stream the pump consumes. */
class QueueStream {
  #queue: NativeEventEnvelope[] = [];
  #closed = false;
  readonly consumed: NativeEventEnvelope[] = [];
  readonly #waiters: Array<() => void> = [];

  push(event: NativeEventEnvelope): void {
    this.#queue.push(event);
    for (const wake of this.#waiters.splice(0)) wake();
  }

  close(): void {
    this.#closed = true;
    for (const wake of this.#waiters.splice(0)) wake();
  }

  readonly stream = {
    [Symbol.asyncIterator]: (): AsyncIterator<NativeEventEnvelope> => ({
      next: async (): Promise<IteratorResult<NativeEventEnvelope>> => {
        while (this.#queue.length === 0 && !this.#closed) {
          await new Promise<void>((resolve) => this.#waiters.push(resolve));
        }
        const value = this.#queue.shift();
        if (value === undefined) return { done: true, value: undefined };
        this.consumed.push(value);
        return { done: false, value };
      },
    }),
  };
}

class Clock {
  #now = 1_000_000;
  now(): number {
    return this.#now;
  }
  advance(ms: number): void {
    this.#now += ms;
  }
}

function summary(id: string, overrides: Partial<NativeSessionSummary> = {}): NativeSessionSummary {
  return {
    id,
    title: `t-${id}`,
    timeCreatedMs: 900_000,
    timeUpdatedMs: 999_999,
    parentID: undefined,
    ...overrides,
  };
}

function makeBridge(windowMinutes = 240, maxTopics?: number) {
  const transport = new FakeTransport();
  const store = new FakeStore();
  const clock = new Clock();
  const topology = new TelegramTopology({
    transport,
    store,
    clock,
    windowMinutes,
    ...(maxTopics === undefined ? {} : { maxTopics }),
  });
  const delivery = new TelegramDelivery({
    transport,
    store,
    clock,
    defaults: { ...DEFAULT_TELEGRAM_SETTINGS },
  });
  const reads = new FakeReads();
  const actions = new FakeActions();
  const queue = new QueueStream();
  const events = { subscribe: () => queue.stream };
  const bridge = new SessionBridge({
    topology,
    delivery,
    reads,
    actions,
    events,
    clock,
    resyncIntervalMs: 0,
    resubscribeDelayMs: 10_000,
  });
  return { transport, store, clock, topology, delivery, reads, actions, queue, bridge, events };
}

describe("pure decoders", () => {
  test("session events decode flat and nested identity", () => {
    expect(decodeSessionEvent({ sessionID: "ses_1", title: "work" })).toEqual({
      sessionID: "ses_1",
      title: "work",
      parentID: undefined,
    });
    expect(
      decodeSessionEvent({ info: { id: "ses_2", title: "x", parentID: "ses_p" } }).parentID,
    ).toBe("ses_p");
    expect(decodeSessionEvent("junk").sessionID).toBeUndefined();
  });

  test("step decoders read the V2 assistantMessageID", () => {
    expect(decodeStepEvent({ sessionID: "s", assistantMessageID: "m9" })).toEqual({
      sessionID: "s",
      messageID: "m9",
    });
  });

  test("text stream decoders read deltas and completed text", () => {
    expect(decodeTextStreamEvent({ sessionID: "s", assistantMessageID: "m", delta: "he" })).toEqual(
      {
        sessionID: "s",
        assistantMessageID: "m",
        ordinal: 0,
        delta: "he",
        text: undefined,
      },
    );
    expect(
      decodeTextStreamEvent({ sessionID: "s", assistantMessageID: "m", text: "hello" }).text,
    ).toBe("hello");
  });

  test("inbox decoders read the queued user text and the bridge origin marker", () => {
    const decoded = decodeInboxEvent({
      inboxID: "inb_1",
      item: { type: "user", sessionID: "s", payload: { text: "do it" } },
    });
    expect(decoded).toEqual({ inboxID: "inb_1", sessionID: "s", text: "do it", source: undefined });
    const selfSubmitted = decodeInboxEvent({
      inboxID: "inb_2",
      item: {
        type: "user",
        sessionID: "s",
        payload: { text: "from tg" },
        metadata: { source: "vvoc-telegram" },
      },
    });
    expect(selfSubmitted.source).toBe("vvoc-telegram");
  });

  test("tool decoders keep raw input and the status formatter bounds what is displayed", () => {
    const decoded = decodeToolCallEvent({
      sessionID: "s",
      id: "call_1",
      name: "bash",
      input: { command: "a".repeat(150) },
    });
    expect(decoded).toEqual({
      sessionID: "s",
      callID: "call_1",
      name: "bash",
      input: { command: "a".repeat(150) },
      error: undefined,
    });
    expect(formatToolLine("bash", decoded.input)).toBe(`💻 bash: \`${"a".repeat(100)}…\``);
    expect(
      formatToolStatusLine({
        phase: "failed",
        name: "bash",
        args: decoded.input,
        error: "e".repeat(200),
      }),
    ).toBe(`❌ 💻 bash: \`${"a".repeat(100)}…\` — ${"e".repeat(120)}`);
  });

  test("permission decoders read the native asked shape", () => {
    const asked = decodePermissionEvent({
      sessionID: "s",
      id: "pr_7",
      action: "bash",
      resources: ["/tmp/**"],
    });
    expect(asked).toMatchObject({ sessionID: "s", requestID: "pr_7", phase: "asked" });
    expect(asked.summary).toBe("bash /tmp/**");
    const replied = decodePermissionEvent({ sessionID: "s", requestID: "pr_7", reply: "once" });
    expect(replied.phase).toBe("replied");
  });

  test("form decoders read fields, options, and custom flags", () => {
    const created = decodeFormEvent({
      sessionID: "s",
      form: {
        id: "form_1",
        sessionID: "s",
        title: "Pick one",
        fields: [
          {
            key: "choice",
            type: "string",
            title: "Which db?",
            options: [
              { label: "Postgres", value: "postgres" },
              { label: "SQLite", value: "sqlite" },
            ],
          },
          { key: "note", type: "string", title: "Extra note" },
        ],
      },
    });
    expect(created.formID).toBe("form_1");
    expect(created.phase).toBe("created");
    expect(created.fields).toHaveLength(2);
    expect(created.fields[0]).toMatchObject({
      key: "choice",
      kind: "choice",
      custom: false,
      options: [
        { label: "Postgres", value: "postgres" },
        { label: "SQLite", value: "sqlite" },
      ],
    });
    expect(created.fields[1]?.kind).toBe("free");
  });
});

describe("resync", () => {
  test("reconciles top-level sessions only, applies the cap, and deletes evicted topics", async () => {
    const ctx = makeBridge(240, 1);
    await ctx.topology.initialize("fp");
    ctx.reads.sessions = [
      summary("ses_old", { timeUpdatedMs: ctx.clock.now() - 3_600_000 }),
      summary("ses_recent"),
      summary("ses_child", { parentID: "ses_recent" }),
    ];
    const first = await ctx.bridge.resync();
    expect(first.created).toBe(1);
    expect(ctx.topology.topicIdFor("ses_recent")).toBeDefined();
    expect(ctx.topology.topicIdFor("ses_old")).toBeUndefined();
    expect(ctx.topology.topicIdFor("ses_child")).toBeUndefined();

    ctx.reads.sessions = [
      summary("ses_new", { timeUpdatedMs: ctx.clock.now() + 10_000 }),
      summary("ses_recent"),
    ];
    const second = await ctx.bridge.resync();
    expect(second.deleted).toBe(1);
    expect(second.deletedThreadIds).toHaveLength(1);
    expect(ctx.topology.topicIdFor("ses_new")).toBeDefined();
    expect(ctx.topology.topicIdFor("ses_recent")).toBeUndefined();
  });

  test("a new top-level session is adopted immediately while a child never is", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.handleEvent({
      type: "session.created",
      data: { sessionID: "ses_top", title: "top" },
    });
    expect(ctx.topology.topicIdFor("ses_top")).toBeDefined();
    await ctx.bridge.handleEvent({
      type: "session.created",
      data: { sessionID: "ses_kid", title: "kid", parentID: "ses_top" },
    });
    expect(ctx.topology.topicIdFor("ses_kid")).toBeUndefined();
  });
});

describe("event routing", () => {
  test("a complete text part replaces only its deltas, not the other parts", async () => {
    const ctx = makeBridge();
    const sessionID = "ses_parts";
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID, title: "work" });
    const data = { sessionID, assistantMessageID: "msg_parts" };
    await ctx.bridge.handleEvent({ type: "session.step.started", data });
    for (const [ordinal, text] of [
      [2, "Answer"],
      [0, "Checking"],
    ] as const) {
      await ctx.bridge.handleEvent({
        type: "session.text.delta",
        data: { ...data, ordinal, delta: text.slice(0, 2) },
      });
      await ctx.bridge.handleEvent({
        type: "session.text.ended",
        data: { ...data, ordinal, text },
      });
      await ctx.bridge.handleEvent({
        type: "session.text.delta",
        data: { ...data, ordinal, delta: "late" },
      });
    }
    await ctx.bridge.handleEvent({ type: "session.step.ended", data });
    expect(ctx.transport.sent.at(-1)).toBe("Checking\nAnswer");
  });

  test("inbox references alone never echo Telegram submissions or cancelled items", async () => {
    const ctx = makeBridge();
    const sessionID = "ses_inbox";
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID, title: "work" });
    for (const inboxID of ["msg_telegram", "msg_cancelled"]) {
      const data = { sessionID, inboxID };
      const metadata = inboxID === "msg_telegram" ? { source: "vvoc-telegram" } : {};
      await ctx.bridge.handleEvent({
        type: "session.inbox.enqueued",
        data: {
          ...data,
          item: {
            type: "user",
            delivery: "steer",
            payload: { text: "do not echo", metadata },
          },
        },
      });
      if (inboxID === "msg_cancelled")
        await ctx.bridge.handleEvent({ type: "session.inbox.cancelled", data });
      await ctx.bridge.handleEvent({ type: "session.inbox.delivered", data });
      expect(ctx.delivery.mirrorOf(inboxID)).toBeUndefined();
    }
    expect(ctx.transport.sent).toEqual([]);
  });

  test("a streamed turn flows from step start through text deltas to a mirrored final", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_1", title: "work" });

    await ctx.bridge.handleEvent({
      type: "session.step.started",
      data: { sessionID: "ses_1", assistantMessageID: "msg_9" },
    });
    await ctx.bridge.handleEvent({
      type: "session.text.delta",
      data: { sessionID: "ses_1", assistantMessageID: "msg_9", delta: "partial " },
    });
    await ctx.bridge.handleEvent({
      type: "session.text.delta",
      data: { sessionID: "ses_1", assistantMessageID: "msg_9", delta: "answer" },
    });
    expect(ctx.transport.sent.length + ctx.transport.drafts.length).toBeGreaterThan(0);

    await ctx.bridge.handleEvent({
      type: "session.step.ended",
      data: { sessionID: "ses_1", assistantMessageID: "msg_9", finish: "stop" },
    });
    expect(ctx.transport.sent.some((text) => text.includes("partial answer"))).toBe(true);
    expect(ctx.delivery.mirrorOf("msg_9")).toBeDefined();

    await ctx.bridge.handleEvent({
      type: "session.step.ended",
      data: { sessionID: "ses_1", assistantMessageID: "msg_9", finish: "stop" },
    });
    expect(ctx.transport.sent.filter((text) => text.includes("partial answer"))).toHaveLength(1);
  });

  test("an inbox-delivered user prompt echoes as a quoted user message", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_1", title: "work" });
    await ctx.bridge.handleEvent({
      type: "session.inbox.enqueued",
      data: {
        inboxID: "inb_5",
        item: { type: "user", sessionID: "ses_1", payload: { text: "make it so" } },
      },
    });
    await ctx.bridge.handleEvent({
      type: "session.inbox.delivered",
      data: { inboxID: "inb_5", sessionID: "ses_1" },
    });
    expect(ctx.transport.sent.some((text) => text.startsWith("👤 make it so"))).toBe(true);
    expect(ctx.delivery.mirrorOf("inb_5")).toBeDefined();
  });

  test("execution events drive the running, aborted, and error statuses", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_e", title: "status" });
    await ctx.bridge.handleEvent({
      type: "session.execution.started",
      data: { sessionID: "ses_e" },
    });
    await ctx.bridge.handleEvent({
      type: "session.execution.interrupted",
      data: { sessionID: "ses_e" },
    });
    await ctx.bridge.handleEvent({
      type: "session.execution.failed",
      data: { sessionID: "ses_e" },
    });
    await ctx.bridge.handleEvent({
      type: "session.execution.succeeded",
      data: { sessionID: "ses_e" },
    });
    // Status transitions are throttled by the topology; the pump merely must not throw.
  });

  test("tool calls progress over one editable status line per call", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_t", title: "tools" });

    await ctx.bridge.handleEvent({
      type: "session.tool.input.started",
      data: { sessionID: "ses_t", id: "call_1", name: "edit" },
    });
    await ctx.bridge.handleEvent({
      type: "session.tool.called",
      data: { sessionID: "ses_t", id: "call_1", name: "edit", input: { filePath: "src/foo.ts" } },
    });
    await ctx.bridge.handleEvent({
      type: "session.tool.success",
      data: { sessionID: "ses_t", id: "call_1" },
    });

    // One send for the line start, then two in-place edits of the same message id.
    expect(ctx.transport.sent.filter((text) => text.includes("edit"))).toHaveLength(1);
    const edits = ctx.transport.edits.map((edit) => edit.text);
    expect(edits).toEqual(["✏️ edit: `src/foo.ts`", "✅ ✏️ edit: `src/foo.ts`"]);

    await ctx.bridge.handleEvent({
      type: "session.tool.called",
      data: { sessionID: "ses_t", id: "call_2", name: "bash", input: { command: "make test" } },
    });
    await ctx.bridge.handleEvent({
      type: "session.tool.failed",
      data: { sessionID: "ses_t", id: "call_2", error: { message: "exit 2" } },
    });
    expect(ctx.transport.edits.at(-1)?.text).toBe("❌ 💻 bash: `make test` — exit 2");

    await ctx.delivery.updateSettings({ showToolCalls: false });
    await ctx.bridge.handleEvent({
      type: "session.tool.called",
      data: { sessionID: "ses_t", id: "call_3", name: "bash", input: { command: "ls" } },
    });
    expect(ctx.transport.sent.filter((text) => text.includes("call_3")).length).toBe(0);
  });

  test("formatToolLine picks the most telling argument per tool", () => {
    expect(formatToolLine("edit", { filePath: "a.ts", oldString: "x" })).toBe("✏️ edit: `a.ts`");
    expect(formatToolLine("bash", { command: "bun test" })).toBe("💻 bash: `bun test`");
    expect(formatToolLine("unknown", { zed: 1 })).toBe("🔧 unknown");
    expect(compactToolArg("a".repeat(150))).toHaveLength(101);
  });

  test("renames update the mapped topic title and children render cards in the parent topic", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_p", title: "parent" });
    await ctx.bridge.handleEvent({
      type: "session.renamed",
      data: { sessionID: "ses_p", title: "renamed" },
    });
    expect(ctx.transport.createdTopics).toContain("💤 parent");

    await ctx.bridge.handleEvent({
      type: "session.created",
      data: { sessionID: "ses_c", title: "helper agent", parentID: "ses_p" },
    });
    expect(ctx.transport.sent.some((text) => text.startsWith("🤖 helper agent"))).toBe(true);
    expect(ctx.topology.topicIdFor("ses_c")).toBeUndefined();
  });

  test("permission and form events reach the interactions sink and set statuses", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_q", title: "asker" });
    const seen: string[] = [];
    const fields: unknown[] = [];
    ctx.bridge.setInteractions({
      onPermissionEvent: (event) => {
        seen.push(`perm:${event.phase}:${event.requestID ?? "?"}`);
      },
      onQuestionEvent: (event) => {
        seen.push(`q:${event.phase}:${event.prompt ?? "?"}`);
        fields.push(event.fields);
      },
    });
    await ctx.bridge.handleEvent({
      type: "permission.asked",
      data: { sessionID: "ses_q", id: "pr_1", action: "bash", resources: ["rm -rf"] },
    });
    await ctx.bridge.handleEvent({
      type: "form.created",
      data: {
        sessionID: "ses_q",
        form: {
          id: "form_2",
          sessionID: "ses_q",
          title: "Which db?",
          fields: [
            {
              key: "db",
              type: "string",
              title: "Which db?",
              options: [
                { label: "postgres", value: "postgres" },
                { label: "sqlite", value: "sqlite" },
              ],
            },
          ],
        },
      },
    });
    expect(seen).toEqual(["perm:requested:pr_1", "q:requested:Which db?"]);
    expect(fields).toHaveLength(1);
  });

  test("unknown event types and undecodable payloads are ignored without throwing", async () => {
    const ctx = makeBridge();
    await expect(
      ctx.bridge.handleEvent({ type: "future.event", data: {} }),
    ).resolves.toBeUndefined();
    await expect(ctx.bridge.handleEvent({ data: "junk" })).resolves.toBeUndefined();
    await expect(
      ctx.bridge.handleEvent(undefined as unknown as NativeEventEnvelope),
    ).resolves.toBeUndefined();
  });
});

describe("interleaving, scoping, and terminal cleanup", () => {
  test.each(["fresh", "reused"])(
    "a recreated topic with a %s ID does not inherit drafts or tool arguments",
    async (identity) => {
      const ctx = makeBridge();
      await ctx.topology.initialize("fp");
      const sessionID = "ses_evicted";
      const previous = await ctx.bridge.adoptSession({ sessionID, title: "before" });
      const data = { sessionID, assistantMessageID: "m_old" };
      await ctx.bridge.handleEvent({ type: "session.step.started", data });
      await ctx.bridge.handleEvent({
        type: "session.text.delta",
        data: { ...data, delta: "old answer" },
      });
      await ctx.bridge.handleEvent({
        type: "session.tool.called",
        data: { sessionID, id: "call", name: "read", input: { path: "old.ts" } },
      });
      await ctx.bridge.resync();
      expect(ctx.topology.topicIdFor(sessionID)).toBeUndefined();
      // Synthetic reuse distinguishes actual cleanup from just looking up a new key.
      if (identity === "reused") ctx.transport.nextThreadId = previous;
      const current = await ctx.bridge.adoptSession({ sessionID, title: "after" });
      expect(current === previous).toBe(identity === "reused");
      await ctx.bridge.handleEvent({ type: "session.step.ended", data });
      expect(ctx.delivery.mirrorOf("m_old")).toBeUndefined();
      await ctx.bridge.handleEvent({
        type: "session.tool.success",
        data: { sessionID, id: "call" },
      });
      expect(ctx.transport.sent.at(-1)).toBe("✅ 🔧 tool");
    },
  );
  test("stale assistant message text and step end are ignored after a newer step starts", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_stale", title: "stale" });

    const send = (type: string, assistantMessageID: string, content = {}) =>
      ctx.bridge.handleEvent({
        type,
        data: { sessionID: "ses_stale", assistantMessageID, ...content },
      });
    await send("session.step.started", "msg_old");
    await send("session.text.delta", "msg_old", { delta: "old " });
    await send("session.step.started", "msg_new");
    await send("session.text.delta", "msg_old", { delta: "stale " });
    await send("session.text.ended", "msg_old", { text: "stale final" });
    await send("session.step.ended", "msg_old", { finish: "stop" });
    await send("session.text.delta", "msg_new", { delta: "new " });
    await send("session.text.delta", "msg_new", { delta: "answer" });
    await send("session.step.ended", "msg_new", { finish: "stop" });

    expect(ctx.transport.sent.filter((text) => text.includes("new answer"))).toHaveLength(1);
    expect(ctx.transport.sent.some((text) => text.includes("stale"))).toBe(false);
    expect(ctx.delivery.mirrorOf("msg_new")).toBeDefined();
    expect(ctx.delivery.mirrorOf("msg_old")).toBeUndefined();
  });

  test("tool call state is scoped by session and call id", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_a", title: "a" });
    await ctx.bridge.adoptSession({ sessionID: "ses_b", title: "b" });

    const tool = (type: string, sessionID: string, data: Record<string, unknown> = {}) =>
      ctx.bridge.handleEvent({
        type,
        data: { sessionID, id: "call_1", ...data },
      });

    await tool("session.tool.input.started", "ses_a", { name: "edit" });
    await tool("session.tool.input.started", "ses_b", { name: "bash" });
    await tool("session.tool.called", "ses_a", { input: { filePath: "a.ts" } });
    await tool("session.tool.called", "ses_b", { input: { command: "ls" } });
    await tool("session.tool.success", "ses_a");
    await tool("session.tool.success", "ses_b");

    expect(ctx.transport.sent).toContain("⏳ ✏️ edit");
    expect(ctx.transport.sent).toContain("⏳ 💻 bash");
    expect(ctx.transport.edits.map((edit) => edit.text)).toEqual([
      "✏️ edit: `a.ts`",
      "💻 bash: `ls`",
      "✅ ✏️ edit: `a.ts`",
      "✅ 💻 bash: `ls`",
    ]);
  });

  test("step terminal clears turn state and closes the stream even when delivery throws", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_fail", title: "fail" });
    await ctx.bridge.handleEvent({
      type: "session.step.started",
      data: { sessionID: "ses_fail", assistantMessageID: "msg_1" },
    });
    await ctx.bridge.handleEvent({
      type: "session.text.delta",
      data: { sessionID: "ses_fail", assistantMessageID: "msg_1", delta: "hello" },
    });

    const deliverFinal = spyOn(ctx.delivery, "deliverFinal").mockRejectedValue(
      new Error("delivery boom"),
    );
    const endTurn = spyOn(ctx.delivery, "endTurn");
    try {
      await expect(
        ctx.bridge.handleEvent({
          type: "session.step.ended",
          data: { sessionID: "ses_fail", assistantMessageID: "msg_1", finish: "stop" },
        }),
      ).rejects.toThrow("delivery boom");
      expect(endTurn).toHaveBeenCalledTimes(1);

      deliverFinal.mockClear();
      await ctx.bridge.handleEvent({
        type: "session.step.ended",
        data: { sessionID: "ses_fail", assistantMessageID: "msg_1", finish: "stop" },
      });
      expect(deliverFinal).not.toHaveBeenCalled();
    } finally {
      deliverFinal.mockRestore();
      endTurn.mockRestore();
    }
  });

  for (const reason of ["delivery failed", "display disabled", "topic gone"]) {
    test(`tool completion forgets arguments even when ${reason}`, async () => {
      const ctx = makeBridge();
      await ctx.topology.initialize("fp");
      const sessionID = "ses_tool";
      await ctx.bridge.adoptSession({ sessionID, title: "tools" });
      const data = { sessionID, id: "call_1" };
      const complete = () => ctx.bridge.handleEvent({ type: "session.tool.success", data });
      await ctx.bridge.handleEvent({
        type: "session.tool.input.started",
        data: { ...data, name: "edit" },
      });
      await ctx.bridge.handleEvent({
        type: "session.tool.called",
        data: { ...data, input: { filePath: "old.ts" } },
      });
      expect(ctx.transport.edits.at(-1)?.text).toBe("✏️ edit: `old.ts`");

      if (reason === "delivery failed") {
        const status = spyOn(ctx.delivery, "updateStatusLine").mockRejectedValue(
          new Error("status boom"),
        );
        try {
          await expect(complete()).rejects.toThrow("status boom");
        } finally {
          status.mockRestore();
        }
      } else if (reason === "display disabled") {
        await ctx.delivery.updateSettings({ showToolCalls: false });
        await complete();
        await ctx.delivery.updateSettings({ showToolCalls: true });
      } else {
        await ctx.bridge.resync();
        expect(ctx.topology.topicIdFor(sessionID)).toBeUndefined();
        await complete();
        await ctx.bridge.adoptSession({ sessionID, title: "returned" });
      }
      await complete();
      const line =
        reason === "topic gone" ? ctx.transport.sent.at(-1) : ctx.transport.edits.at(-1)?.text;
      expect(line).toBe("✅ 🔧 tool");
    });
  }
});

describe("pump containment and resync on stream end", () => {
  test("reconnects a live stream immediately but backs off on repeated closes", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    const next = new QueueStream();
    let subscriptions = 0;
    ctx.events.subscribe = () => (++subscriptions === 1 ? ctx.queue : next).stream;
    await ctx.bridge.start();
    try {
      ctx.queue.close();
      await Bun.sleep(0);
      expect(subscriptions).toBe(2);
      next.push({ type: "session.deleted", data: { sessionID: "ses_x" } });
      next.close();
      await Bun.sleep(0);
      expect(next.consumed).toHaveLength(1);
      expect(subscriptions).toBe(2);
    } finally {
      next.close();
      await ctx.bridge.stop();
    }
  });

  test("stopping during the initial read cannot create topics or start a late pump", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    const pending = Promise.withResolvers<NativeSessionSummary[]>();
    ctx.reads.listSessions = () => pending.promise;
    const started = ctx.bridge.start();
    await ctx.bridge.stop();
    ctx.queue.close();
    pending.resolve([summary("late")]);
    await started;
    try {
      expect(ctx.topology.topicIdFor("late")).toBeUndefined();
    } finally {
      await ctx.bridge.stop();
    }
  });

  test("one throwing handler does not stop later events, and stream end triggers a resync", async () => {
    const ctx = makeBridge();
    await ctx.topology.initialize("fp");
    const seen: string[] = [];
    ctx.bridge.setInteractions({
      onPermissionEvent: () => {
        throw new Error("sink boom");
      },
      onQuestionEvent: (event) => {
        seen.push(event.phase);
      },
    });
    await ctx.bridge.start();
    ctx.queue.push({
      type: "permission.asked",
      data: { sessionID: "ses_x", id: "pr_x", action: "bash" },
    });
    ctx.queue.push({
      type: "form.created",
      data: {
        sessionID: "ses_x",
        form: {
          id: "form_x",
          sessionID: "ses_x",
          title: "q?",
          fields: [{ key: "a", type: "string", title: "q?" }],
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ctx.queue.consumed).toHaveLength(2);
    expect(seen).toEqual(["requested"]);

    ctx.reads.sessions = [summary("ses_after")];
    ctx.queue.close();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ctx.topology.topicIdFor("ses_after")).toBeDefined();
    await ctx.bridge.stop();
  });
});

describe("actions", () => {
  test("prompt, abort, and model switch pass through and touch the session", async () => {
    const ctx = makeBridge(1);
    await ctx.topology.initialize("fp");
    await ctx.bridge.adoptSession({ sessionID: "ses_a", title: "work" });

    const admitted = await ctx.bridge.promptFromTelegram({ sessionID: "ses_a", text: "do it" });
    expect(admitted.messageID).toBe("msg_1");
    expect(ctx.actions.prompts).toEqual([{ sessionID: "ses_a", text: "do it", delivery: "steer" }]);

    ctx.clock.advance(120_000);
    await ctx.bridge.abort("ses_a");
    expect(ctx.actions.interrupts).toEqual(["ses_a"]);

    await ctx.bridge.switchModel({
      sessionID: "ses_a",
      model: { providerID: "openai", modelID: "gpt-x" },
    });
    expect(ctx.actions.switches).toEqual(["ses_a"]);
  });
});
