// FILE: src/plugins/context-management.integration.test.ts
// VERSION: 0.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify vvoc data-root workspace lifecycle through plugin setup: restart, repeated requests, forks, children, disable and reverse disposal.
//   SCOPE: Stateful fake keyed-instruction store with inherited fork entries, temporary XDG data home and project directory. No real host, provider, project write or note read.
//   DEPENDS: [bun:test, node:fs, node:os, node:path, @opencode/plugin, ./context-management/workspace.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT, M-NATIVE-RUNTIME]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   dataHome - Isolated XDG root.
//   previousDataHome - Previous XDG root.
//   InstructionStore - Keyed session fixture.
//   ownedEntry - Read the plugin-owned entry only.
//   seedEntries - Seed existing and inherited instructions.
//   InstructionEntry - Stored keyed instruction fixture.
//   LifecycleHostOptions - Store, capability and project switches for the fake native host.
//   LifecycleHost - Plugin setup, prompt admission and observable store state.
//   createLifecycleHost - Builds a stateful native Context double with inherited-entry support.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-CONTEXT-MANAGEMENT T-002 - Added restart, fork, child, disable and disposal coverage.]
// END_CHANGE_SUMMARY

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Plugin } from "@opencode/plugin";
import {
  registerWorkspace,
  WORKSPACE_INSTRUCTION_KEY,
  workspaceBaseDir,
  workspaceDirForSession,
  workspaceInstructionValue,
} from "./context-management/workspace.js";

interface InstructionEntry {
  key: string;
  value: unknown;
}
type InstructionStore = Map<string, InstructionEntry[]>;

interface LifecycleHostOptions {
  readonly store?: InstructionStore;
  readonly instructions?: boolean;
  readonly projectDirectory: string;
}

interface LifecycleHost {
  readonly context: Plugin.Context;
  readonly store: InstructionStore;
  readonly hooks: Map<string, (event: { sessionID: string }) => Promise<void> | void>;
  setup(enabled?: (sessionID: string) => Promise<boolean>): Promise<() => Promise<void>>;
  prompt(sessionID: string): Promise<void>;
  entries(sessionID: string): InstructionEntry[];
}

function createLifecycleHost(options: LifecycleHostOptions): LifecycleHost {
  const store = options.store ?? new Map<string, InstructionEntry[]>();
  const hooks = new Map<string, (event: { sessionID: string }) => Promise<void> | void>();

  const context = {
    location: {
      directory: options.projectDirectory,
      project: {
        id: "project",
        directory: options.projectDirectory,
        canonical: options.projectDirectory,
      },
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
                list: async ({ sessionID }: { sessionID: string }) =>
                  (store.get(sessionID) ?? []).map((entry) => ({ ...entry })),
                put: async ({
                  sessionID,
                  key,
                  value,
                }: {
                  sessionID: string;
                  key: string;
                  value: string;
                }) => {
                  const current = store.get(sessionID) ?? [];
                  const index = current.findIndex((entry) => entry.key === key);
                  if (index === -1) current.push({ key, value });
                  else current[index] = { key, value };
                  store.set(sessionID, current);
                },
                remove: async ({ sessionID, key }: { sessionID: string; key: string }) => {
                  store.set(
                    sessionID,
                    (store.get(sessionID) ?? []).filter((entry) => entry.key !== key),
                  );
                },
              },
            },
    },
  };

  const lifecycle: LifecycleHost = {
    context: context as unknown as Plugin.Context,
    store,
    hooks,
    async setup(enabled = async () => true) {
      const plugin = Plugin.define({
        id: "vvoc.test.context-workspace",
        setup: (ctx) => registerWorkspace(ctx, enabled),
      });
      const cleanup = await plugin.setup(lifecycle.context);
      return async () => {
        await cleanup?.();
      };
    },
    async prompt(sessionID) {
      const handler = hooks.get("prompt");
      if (handler === undefined) throw new Error("prompt hook not registered");
      await handler({ sessionID });
    },
    entries(sessionID) {
      return store.get(sessionID) ?? [];
    },
  };
  return lifecycle;
}

function seedEntries(
  store: InstructionStore,
  sessionID: string,
  entries: InstructionEntry[],
): void {
  store.set(
    sessionID,
    entries.map((entry) => ({ ...entry })),
  );
}

function ownedEntry(host: LifecycleHost, sessionID: string): InstructionEntry | undefined {
  return host.entries(sessionID).find((entry) => entry.key === WORKSPACE_INSTRUCTION_KEY);
}

let dataHome = "";
let previousDataHome: string | undefined;

beforeEach(() => {
  previousDataHome = process.env.XDG_DATA_HOME;
  dataHome = mkdtempSync(join(tmpdir(), "vvoc-workspace-lifecycle-"));
  process.env.XDG_DATA_HOME = dataHome;
});

afterEach(() => {
  if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
  else process.env.XDG_DATA_HOME = previousDataHome;
  rmSync(dataHome, { recursive: true, force: true });
});

describe("workspace lifecycle", () => {
  test("restart, repeated compaction and model switches keep the same session path", async () => {
    const project = join(dataHome, "project");
    const store: InstructionStore = new Map();
    seedEntries(store, "ses_restart", [{ key: "foreign", value: "keep-me" }]);
    const directory = workspaceDirForSession("ses_restart");
    if (directory === undefined) throw new Error("workspace path unavailable");

    const first = createLifecycleHost({ store, projectDirectory: project });
    const firstCleanup = await first.setup();
    await first.prompt("ses_restart");
    expect(ownedEntry(first, "ses_restart")?.value).toBe(workspaceInstructionValue(directory));
    await first.prompt("ses_restart");
    expect(first.entries("ses_restart")).toHaveLength(2);
    expect(first.entries("ses_restart")[0]).toEqual({ key: "foreign", value: "keep-me" });
    await firstCleanup();

    const restarted = createLifecycleHost({ store, projectDirectory: project });
    const restartedCleanup = await restarted.setup();
    await restarted.prompt("ses_restart");
    expect(ownedEntry(restarted, "ses_restart")?.value).toBe(workspaceInstructionValue(directory));
    expect(restarted.entries("ses_restart")[0]).toEqual({ key: "foreign", value: "keep-me" });

    await restartedCleanup();
    expect(existsSync(project)).toBe(false);
  });

  test("a fork and a child receive their own workspace instead of the parent entry", async () => {
    const project = join(dataHome, "project");
    const host = createLifecycleHost({ projectDirectory: project });
    const cleanup = await host.setup();
    await host.prompt("ses_parent");

    const parentDirectory = workspaceDirForSession("ses_parent");
    if (parentDirectory === undefined) throw new Error("workspace path unavailable");
    const parentEntry = ownedEntry(host, "ses_parent");
    if (parentEntry === undefined) throw new Error("parent instruction missing");
    writeFileSync(join(parentDirectory, "state.md"), "PARENT_STATE_SENTINEL", "utf8");

    seedEntries(host.store, "ses_fork", [{ ...parentEntry }]);
    seedEntries(host.store, "ses_child", [{ ...parentEntry }]);
    await host.prompt("ses_fork");
    await host.prompt("ses_child");

    const forkDirectory = workspaceDirForSession("ses_fork");
    const childDirectory = workspaceDirForSession("ses_child");
    if (forkDirectory === undefined || childDirectory === undefined) {
      throw new Error("child workspace path unavailable");
    }
    expect(ownedEntry(host, "ses_fork")?.value).toBe(workspaceInstructionValue(forkDirectory));
    expect(ownedEntry(host, "ses_child")?.value).toBe(workspaceInstructionValue(childDirectory));
    expect(ownedEntry(host, "ses_fork")?.value).not.toContain(parentDirectory);
    expect(ownedEntry(host, "ses_child")?.value).not.toContain(parentDirectory);
    expect(readFileSync(join(parentDirectory, "state.md"), "utf8")).toBe("PARENT_STATE_SENTINEL");
    await cleanup();
  });

  test("disabling one session removes only its owned guidance", async () => {
    const project = join(dataHome, "project");
    const host = createLifecycleHost({ projectDirectory: project });
    const enabled = new Map<string, boolean>([
      ["ses_first", true],
      ["ses_second", true],
    ]);
    const cleanup = await host.setup(async (sessionID) => enabled.get(sessionID) ?? false);
    await host.prompt("ses_first");
    await host.prompt("ses_second");
    seedEntries(host.store, "ses_first", [
      ...host.entries("ses_first"),
      { key: "foreign", value: "keep-me" },
    ]);

    enabled.set("ses_first", false);
    await host.prompt("ses_first");

    expect(ownedEntry(host, "ses_first")).toBeUndefined();
    expect(host.entries("ses_first")).toContainEqual({ key: "foreign", value: "keep-me" });
    expect(ownedEntry(host, "ses_second")).toBeDefined();
    await cleanup();
  });

  test("reverse disposal removes owned guidance for every touched session", async () => {
    const project = join(dataHome, "project");
    const host = createLifecycleHost({ projectDirectory: project });
    const cleanup = await host.setup();
    seedEntries(host.store, "ses_first", [{ key: "foreign", value: "keep-me" }]);
    await host.prompt("ses_first");
    await host.prompt("ses_second");

    await cleanup();
    await cleanup();

    expect(host.hooks.has("prompt")).toBe(false);
    expect(ownedEntry(host, "ses_first")).toBeUndefined();
    expect(ownedEntry(host, "ses_second")).toBeUndefined();
    expect(host.entries("ses_first")).toEqual([{ key: "foreign", value: "keep-me" }]);
  });

  test("note contents and project files never become workspace instructions", async () => {
    const project = join(dataHome, "project");
    mkdirSync(project, { recursive: true });
    writeFileSync(join(project, "README.md"), "PROJECT_SENTINEL", "utf8");

    const store: InstructionStore = new Map();
    const first = createLifecycleHost({ store, projectDirectory: project });
    const firstCleanup = await first.setup();
    await first.prompt("ses_notes");

    const directory = workspaceDirForSession("ses_notes");
    if (directory === undefined) throw new Error("workspace path unavailable");
    writeFileSync(join(directory, "state.md"), "NOTE_STATE_SENTINEL", "utf8");
    await firstCleanup();

    const restarted = createLifecycleHost({ store, projectDirectory: project });
    const restartedCleanup = await restarted.setup();
    await restarted.prompt("ses_notes");
    const value = JSON.stringify(ownedEntry(restarted, "ses_notes")?.value);

    expect(value).toContain(directory);
    expect(value).not.toContain("NOTE_STATE_SENTINEL");
    expect(value).not.toContain("PROJECT_SENTINEL");
    expect(readdirSync(project)).toEqual(["README.md"]);
    await restartedCleanup();
  });

  test("an inherited entry under an unsafe symlinked root is removed, not exposed", async () => {
    const project = join(dataHome, "project");
    const outside = join(dataHome, "outside");
    mkdirSync(outside, { recursive: true });
    mkdirSync(join(dataHome, "vvoc"), { recursive: true });
    symlinkSync(outside, workspaceBaseDir());

    const store: InstructionStore = new Map();
    seedEntries(store, "ses_fork", [{ key: WORKSPACE_INSTRUCTION_KEY, value: "parent-workspace" }]);
    const host = createLifecycleHost({ store, projectDirectory: project });
    const cleanup = await host.setup();
    await host.prompt("ses_fork");

    expect(ownedEntry(host, "ses_fork")).toBeUndefined();
    expect(host.entries("ses_fork")).toEqual([]);
    expect(existsSync(join(outside, "ses_fork"))).toBe(false);
    await cleanup();
  });

  test("a missing keyed-instruction capability leaves setup and cleanup usable", async () => {
    const host = createLifecycleHost({
      projectDirectory: join(dataHome, "project"),
      instructions: false,
    });
    const cleanup = await host.setup();

    expect(host.hooks.has("prompt")).toBe(false);
    await cleanup();
    expect(existsSync(workspaceBaseDir())).toBe(false);
  });
});
