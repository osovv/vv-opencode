// FILE: src/runtime/coordination.test.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify cross-process exclusion and cleanup, including failed writes and process termination.
//   SCOPE: Isolated local child process and synthetic family IDs, no live host.
//   DEPENDS: [bun:test, node:fs/promises, node:path, node:os, src/runtime/coordination.ts]
//   LINKS: [M-NATIVE-RUNTIME, V-M-NATIVE-RUNTIME]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   isolate - Run writer tests under a private data home.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-003 - Assert behavior instead of bookkeeping objects.]
// END_CHANGE_SUMMARY

import { test, expect } from "bun:test";
import { mkdtemp, rm, readdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { withFamilyLock } from "./coordination.js";

async function isolate(run: (home: string) => Promise<void>) {
  const previous = process.env.XDG_DATA_HOME;
  const home = await mkdtemp(join(tmpdir(), "vvoc-writer-"));
  process.env.XDG_DATA_HOME = home;
  try {
    await run(home);
    expect(await readdir(join(home, "vvoc"))).toEqual([]);
  } finally {
    if (previous === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = previous;
    await rm(home, { recursive: true, force: true });
  }
}

test("another process can write another family but must wait for the same root", () =>
  isolate(async (home) => {
    const ready = join(home, "ready");
    const entered = join(home, "entered");
    const child = await withFamilyLock("a", async () => {
      const proc = Bun.spawn(
        [
          process.execPath,
          "-e",
          `import {withFamilyLock} from './coordination.ts';
   await withFamilyLock('b',()=>Bun.write(${JSON.stringify(ready)},'ok'));
   await withFamilyLock('a',()=>Bun.write(${JSON.stringify(entered)},'ok'));`,
        ],
        { cwd: import.meta.dir, env: { XDG_DATA_HOME: home, HOME: home }, stderr: "inherit" },
      );
      try {
        for (let i = 0; i < 200 && !(await Bun.file(ready).exists()); i++) await Bun.sleep(10);
        expect(await Bun.file(ready).exists()).toBe(true);
        await Bun.sleep(80);
        expect(await Bun.file(entered).exists()).toBe(false);
        return proc;
      } catch (error) {
        proc.kill();
        await proc.exited;
        throw error;
      }
    });
    expect(await child.exited).toBe(0);
    expect(await Bun.file(entered).exists()).toBe(true);
  }));

test("a rejected write leaves no lock or retained failure", () =>
  isolate(async () => {
    await expect(
      withFamilyLock("a", async () => {
        throw Error("failure");
      }),
    ).rejects.toThrow("failure");
    expect(await withFamilyLock("a", async () => 42)).toBe(42);
  }));

test("an abruptly terminated writer does not strand a family", () =>
  isolate(async (home) => {
    const proc = Bun.spawn(
      [
        process.execPath,
        "-e",
        `import {withFamilyLock} from './coordination.ts';
    await withFamilyLock('abandoned',async()=>process.exit(17));`,
      ],
      { cwd: import.meta.dir, env: { XDG_DATA_HOME: home, HOME: home }, stderr: "inherit" },
    );
    expect(await proc.exited).toBe(17);
    expect(await withFamilyLock("abandoned", async () => 42)).toBe(42);
  }));
