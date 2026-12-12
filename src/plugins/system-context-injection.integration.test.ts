// FILE: src/plugins/system-context-injection.integration.test.ts
// VERSION: 2.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify the controller-only legacy tail adapter leaves native system prompts untouched.
//   SCOPE: Exact agent match, family policy selection, final user turn, idempotence, custom overrides, context-only registration and cleanup.
//   DEPENDS: [bun:test, src/lib/managed-agents.ts, src/lib/orchestration.ts, src/lib/vvoc-config.ts, src/plugins/system-context-injection/index.ts]
//   LINKS: [M-PLUGIN-SYSTEM-CONTEXT-INJECTION, M-ORCHESTRATION-PROFILES, V-M-PLUGIN-SYSTEM-CONTEXT-INJECTION]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   NativeSystemPart - Native system part fixture.
//   NativeMessage - Native request message fixture carrying mutable content parts.
//   NativeContextEvent - Native chat context event fixture.
//   makeHarness - Builds a native plugin harness with an injected capture policy.
//   tailText - Joins the injected transient tail policy text of the last request message.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-CONTROLLER T-002 - Verify native prompt preservation and recorded policy delivery only.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { loadManagedAgentPromptTemplate } from "../lib/managed-agents.js";
import type { OrchestrationProfile } from "../lib/orchestration.js";
import { createDefaultVvocConfig, type VvocConfig } from "../lib/vvoc-config.js";
import { createSystemContextInjectionPlugin } from "./system-context-injection/index.js";

interface NativeSystemPart {
  type: "text";
  text: string;
}
interface NativeMessage {
  role?: string;
  content: Array<{ type: "text"; text: string }>;
}
interface NativeContextEvent {
  sessionID: string;
  agent?: string;
  system: NativeSystemPart[];
  messages: NativeMessage[];
}

function tailText(event: NativeContextEvent): string {
  const last = event.messages[event.messages.length - 1];
  return last === undefined ? "" : last.content.map((part) => part.text).join("\n\n");
}

async function makeHarness(
  options: {
    profile?: OrchestrationProfile;
    enabled?: boolean;
    policy?: "enabled" | "unknown" | "unavailable";
  } = {},
) {
  const config: VvocConfig = createDefaultVvocConfig();
  if (options.enabled === false) {
    config.plugins = { ...config.plugins, "system-context-injection": false };
  }
  const hooks = new Map<string, (event: NativeContextEvent) => Promise<void> | void>();
  let released = false;
  const settings = {
    version: 1,
    roles: {},
    plugins: {},
    ...(options.profile === undefined ? {} : { profile: options.profile }),
  };
  const fakeRuntime = {
    settings: {
      configFor: async (sessionID: string) => {
        if (options.policy === "unavailable") throw new Error("settings unavailable");
        if (options.policy === "unknown") return undefined;
        if (sessionID === "new") return { familyId: "new", settings: {}, vvoc: config };
        return { familyId: "fam-1", settings, vvoc: config };
      },
    },
    release: async () => {
      released = true;
    },
  };
  const fakeContext = {
    location: {
      directory: "/tmp/project",
      project: { id: "proj", directory: "/tmp/project", canonical: "/tmp/project" },
    },
    session: {
      hook: async (name: string, callback: (event: NativeContextEvent) => Promise<void> | void) => {
        hooks.set(name, callback);
        return {
          dispose: async () => {
            hooks.delete(name);
          },
        };
      },
    },
  };
  const plugin = createSystemContextInjectionPlugin({
    acquireRuntime: async () => fakeRuntime as never,
  });
  const cleanup = (await plugin.setup(fakeContext as never)) as () => Promise<void>;
  const inject = async (agent: string, existing?: string): Promise<NativeContextEvent> => {
    const handler = hooks.get("context");
    if (handler === undefined) throw new Error("no context hook registered");
    const event: NativeContextEvent = {
      sessionID: `session-${agent}`,
      agent,
      system: existing === undefined ? [] : [{ type: "text", text: existing }],
      messages: [{ role: "user", content: [] }],
    };
    await handler(event);
    return event;
  };
  return { hooks, inject, cleanup, isReleased: () => released };
}

describe("SystemContextInjectionPlugin", () => {
  test("registers only context, disposes it and releases the shared runtime", async () => {
    for (const enabled of [true, false]) {
      const harness = await makeHarness({ enabled });
      expect([...harness.hooks.keys()]).toEqual(["context"]);
      expect(harness.isReleased()).toBe(false);
      await harness.cleanup();
      expect(harness.hooks.size).toBe(0);
      expect(harness.isReleased()).toBe(true);
    }
  });

  test("only vv-controller receives injected context", async () => {
    const harness = await makeHarness({ profile: "orchestrated" });
    const hook = harness.hooks.get("context")!;
    for (const agent of [
      "build",
      "plan",
      "explore",
      "custom-primary",
      "vv-controller-copy",
      "VV-Controller",
      "general",
      "guardian",
      "vv-implementer",
      "vv-reviewer",
      "vv-reflector",
      "title",
      "summary",
      "compaction",
      undefined,
    ]) {
      const event: NativeContextEvent = {
        sessionID: "test-session",
        ...(agent === undefined ? {} : { agent }),
        system: [{ type: "text", text: "Existing agent instructions" }],
        messages: [{ role: "user", content: [{ type: "text", text: "Existing user message" }] }],
      };
      const before = structuredClone(event);
      await hook(event);
      expect(event).toEqual(before);
    }
    await harness.cleanup();
  });

  test("injects only the concrete controller policy selected by each captured profile", async () => {
    const cases: Record<OrchestrationProfile, string> = {
      "single-session": "Work directly in the current session",
      balanced: "selectively delegate bounded repository search",
      orchestrated: "Use the full implementation and review workflow",
      delegated: "Keep architecture, important code reading, task contracts",
    };
    for (const profile of Object.keys(cases) as OrchestrationProfile[]) {
      const harness = await makeHarness({ profile });
      const event = await harness.inject("vv-controller");
      const once = structuredClone(event);
      await harness.hooks.get("context")!(event);
      expect(event).toEqual(once);
      expect(event.system).toEqual([]);
      expect(event.messages[0]!.content).toHaveLength(1);
      const tail = tailText(event);
      expect(tail).toContain("recorded work policy supersedes the normal defaults");
      expect(tail).toContain(cases[profile]);
      for (const [name, text] of Object.entries(cases)) {
        if (name !== profile) expect(tail).not.toContain(text);
        expect(tail).not.toContain(name);
      }
      await harness.cleanup();
    }
  });

  test("single-session excludes working-subagent routes and retains the reviewer exception", async () => {
    const harness = await makeHarness({ profile: "single-session" });
    const tail = tailText(await harness.inject("vv-controller"));

    for (const activity of [
      "exploration",
      "investigation",
      "planning",
      "implementation",
      "verification",
    ]) {
      expect(tail).toContain(activity);
    }
    for (const inactive of [
      "proactively use the explore subagent",
      "investigator",
      "vv-implementer",
      "change_with_review",
      "tracked implementation-loop",
    ]) {
      expect(tail).not.toContain(inactive);
    }
    expect(tail).toContain("Do not delegate working context to subagents");
    expect(tail).toContain("Independent reviewer subagents remain permitted");
    await harness.cleanup();
  });

  test("preserves native, partial and custom prompts across old and new families", async () => {
    const harness = await makeHarness({ profile: "balanced" });
    const hook = harness.hooks.get("context")!;
    const template = await loadManagedAgentPromptTemplate("vv-controller");
    for (const prompt of [template, "<ownership>Partial</ownership>", "Custom\r\noverride"]) {
      const old = await harness.inject("vv-controller", prompt);
      expect(old.system).toEqual([{ type: "text", text: prompt }]);
      expect(tailText(old)).toContain("selectively delegate bounded repository search");
      const fresh: NativeContextEvent = {
        ...old,
        sessionID: "new",
        messages: [{ role: "user", content: [{ type: "text", text: "Original request" }] }],
      };
      const before = structuredClone(fresh);
      await hook(fresh);
      expect(fresh).toEqual(before);
    }
    await harness.cleanup();
  });

  test("appends only after existing content on a final user message", async () => {
    const harness = await makeHarness({ profile: "delegated" });
    const hook = harness.hooks.get("context")!;
    const first: NativeMessage = { role: "user", content: [{ type: "text", text: "Earlier" }] };
    for (const role of ["assistant", "tool", "user", undefined]) {
      const event: NativeContextEvent = {
        sessionID: "old",
        agent: "vv-controller",
        system: [],
        messages: role ? [first, { role, content: [{ type: "text", text: "Last" }] }] : [],
      };
      const before = structuredClone(event);
      await hook(event);
      if (role === "user") {
        expect(event.messages[0]).toEqual(before.messages[0]);
        expect(event.messages[1]!.content).toHaveLength(2);
        expect(event.messages[1]!.content[0]).toEqual(before.messages[1]!.content[0]);
        expect(tailText(event)).toContain("Keep architecture, important code reading");
      } else {
        expect(event).toEqual(before);
      }
    }
    await harness.cleanup();
  });

  test("a disabled or unknown captured policy injects nothing", async () => {
    for (const options of [
      { enabled: false },
      { policy: "unknown" },
      { policy: "unavailable" },
    ] as const) {
      const harness = await makeHarness({ profile: "delegated", ...options });
      const event = await harness.inject("vv-controller");
      expect(event.system).toEqual([]);
      expect(event.messages).toEqual([{ role: "user", content: [] }]);
      await harness.cleanup();
    }
  });
});
