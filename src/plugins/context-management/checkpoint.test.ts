// FILE: src/plugins/context-management/checkpoint.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify checkpoint guidance is appended to the host text-summary transcript only for an enabled session, never replaces the system prefix or another hook's result, stays idempotent, and fails soft on disabled or broken hosts.
//   SCOPE: Verify the entire transcript stays an unchanged prefix before a separate guidance message, including tool tails, disabled and failed checks, retries and cleanup.
//   DEPENDS: [bun:test, src/plugins/context-management/checkpoint.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   alwaysDisabled - Disabled family policy.
//   alwaysEnabled - Enabled family policy.
//   TextPart - Structural text part used by the transcript fixtures.
//   TestMessage - Structural native request message used by the fixtures.
//   CheckpointRequest - Structural compaction hook event used by the harness.
//   CheckpointHandler - Handler signature recorded from the plugin context.
//   textPart - Builds one transcript text part.
//   message - Builds one transcript message with text parts.
//   manualRequest - Builds a manual-summary transcript ending in a user instruction.
//   automaticRequest - Builds an automatic-summary transcript ending in tool rows.
//   createHarness - Builds a recording native parent context and registers the checkpoint.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-CONTEXT-MANAGEMENT T-003 - Added checkpoint guidance coverage for manual, automatic, repeated, disabled and failed summary paths.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { CHECKPOINT_GUIDANCE, registerCheckpoint } from "./checkpoint.js";

interface TextPart {
  type: "text";
  text: string;
}

interface TestMessage {
  role: string;
  content: unknown[];
}

interface CheckpointRequest {
  sessionID: string;
  system: TextPart[];
  messages: TestMessage[];
  result?: unknown;
}

type CheckpointHandler = (event: CheckpointRequest) => Promise<void> | void;

function textPart(text: string): TextPart {
  return { type: "text", text };
}

function message(role: string, ...texts: string[]): TestMessage {
  return { role, content: texts.map(textPart) };
}

function manualRequest(): CheckpointRequest {
  return {
    sessionID: "s-manual",
    system: [textPart("host summary template")],
    messages: [
      message("user", "keep the public API stable"),
      message("assistant", "noted"),
      message("user", "summarize the session now"),
    ],
  };
}

function automaticRequest(): CheckpointRequest {
  return {
    sessionID: "s-automatic",
    system: [textPart("host summary template")],
    messages: [
      message("user", "investigate the failing test"),
      {
        role: "assistant",
        content: [{ type: "tool-call", id: "call-1", name: "bash", input: {} }],
      },
      {
        role: "tool",
        content: [
          {
            type: "tool-result",
            id: "call-1",
            name: "bash",
            result: { type: "text", value: "done" },
          },
        ],
      },
    ],
  };
}

async function createHarness(enabled: (sessionID: string) => Promise<boolean>) {
  const hooks = new Map<string, CheckpointHandler>();
  const disposedHooks: string[] = [];
  const ctx = {
    session: {
      hook: async (name: string, callback: CheckpointHandler) => {
        hooks.set(name, callback);
        return {
          dispose: async () => {
            disposedHooks.push(name);
            if (hooks.get(name) === callback) hooks.delete(name);
          },
        };
      },
    },
  };

  const dispose = await registerCheckpoint(ctx as never, enabled);
  const run = async (event: CheckpointRequest) => {
    const handler = hooks.get("compaction");
    if (handler === undefined) throw new Error("no compaction hook registered");
    await handler(event);
    return event;
  };
  return { hooks, disposedHooks, run, dispose };
}

const alwaysEnabled = async () => true;
const alwaysDisabled = async () => false;

describe("context-management checkpoint guidance", () => {
  test("registers the native text-summary hook only with bounded guidance", async () => {
    const harness = await createHarness(alwaysEnabled);
    expect([...harness.hooks.keys()]).toEqual(["compaction"]);
    expect(CHECKPOINT_GUIDANCE.length).toBeLessThan(1500);
  });

  test("appends guidance after the transcript without editing the last user request", async () => {
    const harness = await createHarness(alwaysEnabled);
    const event = manualRequest();
    const before = structuredClone(event);

    await harness.run(event);

    expect(event.messages).toHaveLength(before.messages.length + 1);
    expect(event.messages[2]?.content[0]).toEqual(textPart("summarize the session now"));
    expect(event.messages.at(-1)?.content.at(-1)).toMatchObject({
      type: "text",
      text: CHECKPOINT_GUIDANCE,
    });
    expect(event.messages.slice(0, -1)).toEqual(before.messages);
    expect(event.system).toEqual(before.system);
  });

  test("automatic overflow ending outside a user turn keeps tool pairing and still carries guidance", async () => {
    const harness = await createHarness(alwaysEnabled);
    const event = automaticRequest();
    const prefix = structuredClone(event.messages);

    await harness.run(event);

    expect(event.messages.slice(0, -1)).toEqual(prefix);
    expect(event.messages.at(-1)?.content.at(-1)).toMatchObject({
      type: "text",
      text: CHECKPOINT_GUIDANCE,
    });
  });

  test("a disabled family leaves the summary request untouched", async () => {
    const harness = await createHarness(alwaysDisabled);
    const event = manualRequest();
    const before = structuredClone(event);

    await harness.run(event);

    expect(event).toEqual(before);
  });

  test("a failed enablement check never fails the summary request", async () => {
    const harness = await createHarness(async () => {
      throw new Error("settings unavailable");
    });
    const event = manualRequest();
    const before = structuredClone(event);

    await expect(harness.run(event)).resolves.toBe(event);

    expect(event).toEqual(before);
  });

  test("a summary supplied by another hook is never replaced or annotated", async () => {
    const harness = await createHarness(alwaysEnabled);
    const event = manualRequest();
    event.result = { summary: "host-native result" };
    const before = structuredClone(event);

    await harness.run(event);

    expect(event).toEqual(before);
  });

  test("repeated hook runs append the guidance once", async () => {
    const harness = await createHarness(alwaysEnabled);
    const event = manualRequest();

    await harness.run(event);
    await harness.run(event);

    const occurrences = event.messages
      .flatMap((entry) => entry.content)
      .filter((part) => (part as { text?: unknown }).text === CHECKPOINT_GUIDANCE);
    expect(occurrences).toHaveLength(1);
  });

  test("empty or malformed transcripts do not throw or manufacture a user turn", async () => {
    const harness = await createHarness(alwaysEnabled);

    await expect(
      harness.run({ sessionID: "s-empty", system: [], messages: [] }),
    ).resolves.toBeDefined();
    const assistantOnly: CheckpointRequest = {
      sessionID: "s-assistant",
      system: [],
      messages: [message("assistant", "no user turn")],
    };
    await expect(harness.run(assistantOnly)).resolves.toBeDefined();
    expect(assistantOnly.messages).toHaveLength(1);
    expect(assistantOnly.messages[0]?.content).toEqual([textPart("no user turn")]);

    const malformed = {
      sessionID: "s-malformed",
      system: [],
      messages: [{ role: "user", content: "not-an-array" }],
    } as unknown as CheckpointRequest;
    await expect(harness.run(malformed)).resolves.toBeDefined();
  });

  test("disposal removes the hook and is idempotent", async () => {
    const harness = await createHarness(alwaysEnabled);
    expect(harness.hooks.has("compaction")).toBe(true);

    await harness.dispose();
    expect(harness.hooks.has("compaction")).toBe(false);
    await harness.dispose();

    expect(harness.disposedHooks).toEqual(["compaction"]);
  });
});
