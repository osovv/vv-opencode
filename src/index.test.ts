import { expect, spyOn, test } from "bun:test";
import type { Plugin } from "@opencode/plugin";
import VvocPlugin, { VVOC_SERVER_PLUGINS } from "./index.js";

async function assemble(released: number[], failures: Error[], setupError?: Error) {
  const spies = VVOC_SERVER_PLUGINS.map((plugin, index) =>
    spyOn(plugin, "setup").mockImplementation(() => {
      if (index === 3 && setupError) throw setupError;
      if (index > 2) return;
      return () => {
        released.push(index);
        if (index === 1) return Promise.reject(failures[0]);
        if (index === 0 && failures[1]) throw failures[1];
      };
    }),
  );
  try {
    const cleanup = await VvocPlugin.setup({} as Plugin.Context);
    if (!cleanup) throw new Error("Missing aggregate cleanup");
    return cleanup;
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

test("aggregate drains past a rejection and repeated cleanup does nothing", async () => {
  const released: number[] = [];
  const failure = new Error("release");
  const cleanup = await assemble(released, [failure]);
  const draining = cleanup();
  const repeated = cleanup();
  expect(released).toEqual([2]);
  await expect(draining).rejects.toBe(failure);
  await repeated;
  expect(released).toEqual([2, 1, 0]);
  await cleanup();
  expect(released).toEqual([2, 1, 0]);
});

test("aggregate reports all cleanup failures in release order", async () => {
  const failures = [new Error("async"), new Error("sync")];
  const cleanup = await assemble([], failures);
  await expect(cleanup()).rejects.toMatchObject({ name: "AggregateError", errors: failures });
});

test("partial setup drains acquired plugins without masking the setup failure", async () => {
  const released: number[] = [];
  const failure = new Error("setup");
  await expect(assemble(released, [new Error("release")], failure)).rejects.toBe(failure);
  expect(released).toEqual([2, 1, 0]);
});
