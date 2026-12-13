// FILE: src/plugins/context-management/workspace.test.ts
// VERSION: 0.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify vvoc data path validation, including symlinked note rejection, stable instruction ownership and lifecycle.
//   SCOPE: Retire workspace ownership on session deletion and guard late prompt completion after shutdown. Deterministic fake keyed-instruction store and temporary XDG data home. No real host, provider, project file or note read.
//   DEPENDS: [bun:test, node:fs, node:os, node:path, @opencode/plugin, ./workspace.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   dataHome - Isolated XDG root.
//   previousDataHome - Environment restored after each case.
//   InstructionEntry - Fake keyed instruction entry.
//   FakeHostOptions - Failure and capability switches for the fake host.
//   FakeHost - Fake Context plus observable instruction-store calls.
//   createFakeHost - Builds a Context double with a stateful instruction store.
//   promptEvent - Minimal prompt-hook event fixture.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-CONTEXT-MANAGEMENT T-002 - Added workspace lifecycle coverage.]
// END_CHANGE_SUMMARY

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "@opencode/plugin";
import {
  isSafeWorkspaceSessionID,
  registerWorkspace,
  WORKSPACE_INSTRUCTION_KEY,
  workspaceBaseDir,
  workspaceDirForSession,
  workspaceInstructionValue,
} from "./workspace.js";

interface InstructionEntry {
  key: string;
  value: unknown;
}

interface FakeHostOptions {
  readonly putStarted?: () => Promise<void>;
  readonly entries?: Record<string, InstructionEntry[]>;
  readonly instructions?: boolean;
  readonly fail?: Partial<Record<"list" | "put" | "remove", Error>>;
}

interface FakeHost {
  readonly context: Plugin.Context;
  readonly entries: Map<string, InstructionEntry[]>;
  readonly hooks: Map<string, (event: { sessionID: string }) => Promise<void> | void>;
  readonly listCalls: string[];
  readonly putCalls: Array<{ sessionID: string; key: string; value: string }>;
  readonly removeCalls: Array<{ sessionID: string; key: string }>;
}

function createFakeHost(options: FakeHostOptions = {}): FakeHost {
  const entries = new Map<string, InstructionEntry[]>();
  for (const [sessionID, value] of Object.entries(options.entries ?? {})) {
    entries.set(
      sessionID,
      value.map((entry) => ({ ...entry })),
    );
  }
  const hooks = new Map<string, (event: { sessionID: string }) => Promise<void> | void>();
  const listCalls: string[] = [];
  const putCalls: Array<{ sessionID: string; key: string; value: string }> = [];
  const removeCalls: Array<{ sessionID: string; key: string }> = [];

  const fail = (operation: "list" | "put" | "remove"): void => {
    const error = options.fail?.[operation];
    if (error !== undefined) throw error;
  };

  const context = {
    location: {
      directory: "/tmp/project",
      project: { id: "proj", directory: "/tmp/project", canonical: "/tmp/project" },
    },
    session: {
      hook: async (
        name: string,
        callback: (event: { sessionID: string }) => Promise<void> | void,
      ) => {
        hooks.set(name, callback);
        return {
          dispose: async () => {
            hooks.delete(name);
          },
        };
      },
      instructions:
        options.instructions === false
          ? undefined
          : {
              entry: {
                list: async ({ sessionID }: { sessionID: string }) => {
                  listCalls.push(sessionID);
                  fail("list");
                  return (entries.get(sessionID) ?? []).map((entry) => ({ ...entry }));
                },
                put: async ({
                  sessionID,
                  key,
                  value,
                }: {
                  sessionID: string;
                  key: string;
                  value: string;
                }) => {
                  putCalls.push({ sessionID, key, value });
                  await options.putStarted?.();
                  fail("put");
                  const current = entries.get(sessionID) ?? [];
                  const index = current.findIndex((entry) => entry.key === key);
                  if (index === -1) current.push({ key, value });
                  else current[index] = { key, value };
                  entries.set(sessionID, current);
                },
                remove: async ({ sessionID, key }: { sessionID: string; key: string }) => {
                  removeCalls.push({ sessionID, key });
                  fail("remove");
                  const current = entries.get(sessionID) ?? [];
                  const next = current.filter((entry) => entry.key !== key);
                  if (next.length === 0) entries.delete(sessionID);
                  else entries.set(sessionID, next);
                },
              },
            },
    },
  };

  return {
    context: context as unknown as Plugin.Context,
    entries,
    hooks,
    listCalls,
    putCalls,
    removeCalls,
  };
}

function promptEvent(sessionID: string): { sessionID: string } {
  return { sessionID };
}

let dataHome = "";
let previousDataHome: string | undefined;

beforeEach(() => {
  previousDataHome = process.env.XDG_DATA_HOME;
  dataHome = mkdtempSync(join(tmpdir(), "vvoc-workspace-test-"));
  process.env.XDG_DATA_HOME = dataHome;
});

afterEach(() => {
  if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
  else process.env.XDG_DATA_HOME = previousDataHome;
  rmSync(dataHome, { recursive: true, force: true });
});

describe("session identifiers and private paths", () => {
  test("accepts bounded slash-free identifiers only", () => {
    for (const value of ["ses_alpha", "A1", "session.with-dots", "0"]) {
      expect(isSafeWorkspaceSessionID(value)).toBe(true);
    }
    for (const value of [
      "",
      ".",
      "..",
      "../escape",
      "a/b",
      "a\\b",
      " leading",
      "trailing ",
      "line\nbreak",
      "nul\u0000char",
      "x".repeat(129),
      42,
      undefined,
    ]) {
      expect(isSafeWorkspaceSessionID(value)).toBe(false);
    }
  });

  test("places each session under the private host data root", () => {
    const base = workspaceBaseDir();
    expect(base).toBe(join(dataHome, "vvoc", "workspaces"));
    expect(workspaceDirForSession("ses_alpha")).toBe(join(base, "ses_alpha"));
    expect(workspaceDirForSession("../escape")).toBeUndefined();
    expect(workspaceDirForSession("a/b")).toBeUndefined();
    expect(workspaceDirForSession("ses_alpha", "./local")).toBeUndefined();
  });

  test("keeps the instruction bounded and independent of note existence", () => {
    const directory = join(workspaceBaseDir(), "ses_alpha");
    const first = workspaceInstructionValue(directory);
    const second = workspaceInstructionValue(directory);

    expect(first).toBe(second);
    expect(first).toContain(directory);
    expect(first).toContain("If state.md exists");
    expect(first).not.toContain("state.md exists in that directory:");
  });
});

describe("workspace lifecycle", () => {
  test("shutdown drains an issued put before a replacement can own the same key", async () => {
    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const host = createFakeHost({
      putStarted: () => {
        entered.resolve();
        return gate.promise;
      },
    });
    const cleanup = await registerWorkspace(host.context, async () => true);
    const pending = host.hooks.get("prompt")!(promptEvent("root"));
    await entered.promise;
    let closed = false;
    const closing = cleanup().then(() => {
      closed = true;
    });
    await Bun.sleep(0);
    expect(closed).toBe(false);
    gate.resolve();
    await closing;
    expect(host.entries.has("root")).toBe(false);
    const next = await registerWorkspace(host.context, async () => true);
    await host.hooks.get("prompt")!(promptEvent("root"));
    await pending;
    expect(host.entries.has("root")).toBe(true);
    await next();
  });

  test("deletion forgets child ownership and cancels pending admission without removing notes", async () => {
    const host = createFakeHost();
    const gate = Promise.withResolvers<boolean>();
    let deleted: ((id: string) => void) | undefined;
    const cleanup = await registerWorkspace(
      host.context,
      async (id) => (id === "pending" ? gate.promise : true),
      (forget) => {
        deleted = forget;
        return {
          dispose() {
            deleted = undefined;
          },
        };
      },
    );
    const prompt = host.hooks.get("prompt")!;
    await prompt(promptEvent("root"));
    await prompt(promptEvent("child"));
    const note = join(workspaceDirForSession("child")!, "state.md");
    writeFileSync(note, "keep");
    const pending = prompt(promptEvent("pending"));
    host.entries.delete("child");
    deleted!("child");
    deleted!("pending");
    gate.resolve(true);
    await pending;
    await cleanup();
    expect(deleted).toBeUndefined();
    expect(host.listCalls).toEqual(["root", "child"]);
    expect(host.removeCalls.map(({ sessionID }) => sessionID)).toEqual(["root"]);
    expect(readFileSync(note, "utf8")).toBe("keep");
  });

  test("a prompt waiting for policy cannot install instructions after cleanup", async () => {
    const host = createFakeHost();
    const gate = Promise.withResolvers<boolean>();
    const cleanup = await registerWorkspace(host.context, () => gate.promise);
    const pending = host.hooks.get("prompt")!(promptEvent("pending"));
    await cleanup();
    gate.resolve(true);
    await pending;
    expect(host.putCalls).toEqual([]);
  });

  test("creates a private directory and establishes one owned keyed instruction", async () => {
    const host = createFakeHost({
      entries: { ses_alpha: [{ key: "foreign", value: "keep-me" }] },
    });
    const cleanup = await registerWorkspace(host.context, async () => true);
    const handler = host.hooks.get("prompt");
    if (handler === undefined) throw new Error("prompt hook not registered");

    await handler(promptEvent("ses_alpha"));

    const directory = workspaceDirForSession("ses_alpha");
    if (directory === undefined) throw new Error("workspace path unavailable");
    expect(existsSync(directory)).toBe(true);
    expect(statSync(directory).mode & 0o777).toBe(0o700);
    expect(host.putCalls).toEqual([
      {
        sessionID: "ses_alpha",
        key: WORKSPACE_INSTRUCTION_KEY,
        value: workspaceInstructionValue(directory),
      },
    ]);
    expect(host.entries.get("ses_alpha")).toEqual([
      { key: "foreign", value: "keep-me" },
      { key: WORKSPACE_INSTRUCTION_KEY, value: workspaceInstructionValue(directory) },
    ]);
    await cleanup();
  });

  test("repeated prompts keep the same instruction without rewriting it", async () => {
    const host = createFakeHost();
    const cleanup = await registerWorkspace(host.context, async () => true);
    const handler = host.hooks.get("prompt");
    if (handler === undefined) throw new Error("prompt hook not registered");

    await handler(promptEvent("ses_alpha"));
    const firstValue = host.entries.get("ses_alpha")?.[0]?.value;
    await handler(promptEvent("ses_alpha"));
    await handler(promptEvent("ses_alpha"));

    expect(host.putCalls).toHaveLength(1);
    expect(host.entries.get("ses_alpha")).toHaveLength(1);
    expect(host.entries.get("ses_alpha")?.[0]?.value).toBe(firstValue);
    await cleanup();
  });

  test("replaces an inherited workspace path instead of reusing it", async () => {
    const host = createFakeHost({
      entries: {
        ses_child: [{ key: WORKSPACE_INSTRUCTION_KEY, value: "parent-private-workspace" }],
      },
    });
    const cleanup = await registerWorkspace(host.context, async () => true);
    const handler = host.hooks.get("prompt");
    if (handler === undefined) throw new Error("prompt hook not registered");

    await handler(promptEvent("ses_child"));

    const directory = workspaceDirForSession("ses_child");
    if (directory === undefined) throw new Error("workspace path unavailable");
    expect(host.entries.get("ses_child")).toEqual([
      { key: WORKSPACE_INSTRUCTION_KEY, value: workspaceInstructionValue(directory) },
    ]);
    expect(host.entries.get("ses_child")?.[0]?.value).not.toContain("parent-private-workspace");
    await cleanup();
  });

  test("disabled sessions lose owned guidance and never create a workspace", async () => {
    const host = createFakeHost({
      entries: {
        ses_disabled: [
          { key: WORKSPACE_INSTRUCTION_KEY, value: "stale-workspace" },
          { key: "foreign", value: "keep-me" },
        ],
      },
    });
    const cleanup = await registerWorkspace(host.context, async () => false);
    const handler = host.hooks.get("prompt");
    if (handler === undefined) throw new Error("prompt hook not registered");

    await handler(promptEvent("ses_disabled"));

    const directory = workspaceDirForSession("ses_disabled");
    if (directory === undefined) throw new Error("workspace path unavailable");
    expect(existsSync(directory)).toBe(false);
    expect(host.putCalls).toHaveLength(0);
    expect(host.removeCalls).toEqual([
      { sessionID: "ses_disabled", key: WORKSPACE_INSTRUCTION_KEY },
    ]);
    expect(host.entries.get("ses_disabled")).toEqual([{ key: "foreign", value: "keep-me" }]);
    await cleanup();
  });

  test("cleanup removes only owned guidance and disposes the hook", async () => {
    const host = createFakeHost({
      entries: { ses_alpha: [{ key: "foreign", value: "keep-me" }] },
    });
    const cleanup = await registerWorkspace(host.context, async () => true);
    const handler = host.hooks.get("prompt");
    if (handler === undefined) throw new Error("prompt hook not registered");

    await handler(promptEvent("ses_alpha"));
    await cleanup();
    await cleanup();

    expect(host.hooks.has("prompt")).toBe(false);
    expect(host.entries.get("ses_alpha")).toEqual([{ key: "foreign", value: "keep-me" }]);
  });

  test("disable and reverse disposal never delete workspace notes", async () => {
    let enabled = true;
    const host = createFakeHost();
    const cleanup = await registerWorkspace(host.context, async () => enabled);
    const handler = host.hooks.get("prompt");
    if (handler === undefined) throw new Error("prompt hook not registered");

    await handler(promptEvent("ses_notes"));
    const directory = workspaceDirForSession("ses_notes");
    if (directory === undefined) throw new Error("workspace path unavailable");
    writeFileSync(join(directory, "state.md"), "KEEP_ME", "utf8");

    enabled = false;
    await handler(promptEvent("ses_notes"));
    expect(host.entries.has("ses_notes")).toBe(false);
    expect(readFileSync(join(directory, "state.md"), "utf8")).toBe("KEEP_ME");

    await cleanup();
    expect(readFileSync(join(directory, "state.md"), "utf8")).toBe("KEEP_ME");
  });
});

describe("failure and safety handling", () => {
  test("unsafe symlinked workspace components are rejected without a store write", async () => {
    const outside = join(dataHome, "outside");
    mkdirSync(outside, { recursive: true });
    mkdirSync(join(dataHome, "vvoc"), { recursive: true });
    symlinkSync(outside, workspaceBaseDir());

    const host = createFakeHost();
    const cleanup = await registerWorkspace(host.context, async () => true);
    await host.hooks.get("prompt")?.(promptEvent("ses_alpha"));

    expect(host.putCalls).toHaveLength(0);
    expect(existsSync(join(outside, "ses_alpha"))).toBe(false);
    await cleanup();
  });

  test("an existing symlinked session directory is rejected", async () => {
    const base = workspaceBaseDir();
    const outside = join(dataHome, "outside");
    mkdirSync(base, { recursive: true });
    mkdirSync(outside, { recursive: true });
    symlinkSync(outside, join(base, "ses_symlink"));

    const host = createFakeHost();
    const cleanup = await registerWorkspace(host.context, async () => true);
    await host.hooks.get("prompt")?.(promptEvent("ses_symlink"));

    expect(host.putCalls).toHaveLength(0);
    expect(host.entries.get("ses_symlink")).toBeUndefined();
    expect(existsSync(join(outside, "state.md"))).toBe(false);
    await cleanup();
  });

  test("a symlinked state.md is never read or promoted", async () => {
    const host = createFakeHost();
    const cleanup = await registerWorkspace(host.context, async () => true);
    await host.hooks.get("prompt")?.(promptEvent("ses_notes"));

    const directory = workspaceDirForSession("ses_notes");
    if (directory === undefined) throw new Error("workspace path unavailable");
    const secret = join(dataHome, "secret.md");
    writeFileSync(secret, "NOTE_SENTINEL_DO_NOT_PROMOTE", "utf8");
    rmSync(join(directory, "state.md"), { force: true });
    symlinkSync(secret, join(directory, "state.md"));

    await host.hooks.get("prompt")?.(promptEvent("ses_notes"));
    const value = host.entries.get("ses_notes")?.[0]?.value;
    expect(value).toBeUndefined();
    expect(JSON.stringify(host.putCalls)).not.toContain("NOTE_SENTINEL_DO_NOT_PROMOTE");
    await cleanup();
  });

  test("invalid identifiers do not touch the instruction store or filesystem", async () => {
    const host = createFakeHost();
    const cleanup = await registerWorkspace(host.context, async () => true);
    await host.hooks.get("prompt")?.(promptEvent("../escape"));

    expect(host.listCalls).toHaveLength(0);
    expect(host.putCalls).toHaveLength(0);
    expect(host.removeCalls).toHaveLength(0);
    expect(existsSync(join(dataHome, "escape"))).toBe(false);
    await cleanup();
  });

  test("a missing instruction capability leaves setup and cleanup usable", async () => {
    const host = createFakeHost({ instructions: false });
    const cleanup = await registerWorkspace(host.context, async () => true);

    expect(host.hooks.has("prompt")).toBe(false);
    expect(existsSync(workspaceBaseDir())).toBe(false);
    await cleanup();
  });

  test("store failures never block the prompt and remove inherited guidance", async () => {
    for (const operation of ["list", "put"] as const) {
      const host = createFakeHost({
        entries: {
          ses_child: [{ key: WORKSPACE_INSTRUCTION_KEY, value: "inherited-workspace" }],
        },
        fail: { [operation]: new Error("store unavailable") },
      });
      const cleanup = await registerWorkspace(host.context, async () => true);

      await expect(
        Promise.resolve(host.hooks.get("prompt")?.(promptEvent("ses_child"))),
      ).resolves.toBeUndefined();
      expect(host.entries.has("ses_child")).toBe(false);
      await cleanup();
    }
  });

  test("an enabled-predicate failure leaves the ordinary prompt path usable", async () => {
    const host = createFakeHost();
    const cleanup = await registerWorkspace(host.context, async () => {
      throw new Error("config unavailable");
    });

    await expect(
      Promise.resolve(host.hooks.get("prompt")?.(promptEvent("ses_alpha"))),
    ).resolves.toBeUndefined();
    expect(host.listCalls).toHaveLength(0);
    expect(host.putCalls).toHaveLength(0);
    await cleanup();
  });
});
