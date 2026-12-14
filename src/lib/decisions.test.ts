import { expect, test } from "bun:test";
import { decide, type DecisionRequest } from "./decisions.js";

function fixture() {
  const request: DecisionRequest = {
    sessionID: "idle",
    model: "p/m",
    text: "synthetic",
    timeoutMs: 100,
    questions: [
      { name: "a", type: "predicate", instructions: "a" },
      {
        name: "b",
        type: "score",
        instructions: "b",
        levels: [{ label: "low" }, { label: "high" }],
      },
    ],
  };
  const state = {
    calls: 0,
    enabled: true,
    answers: [
      { name: "b", type: "score", score: 0.3 },
      { name: "a", type: "predicate", probability: 1 },
    ],
  };
  const ctx = {
    location: { directory: "." },
    model: {
      list: async ({ types }: { types: string[] }) => ({
        data: types[0] === "decision" ? [{ providerID: "p", id: "m", enabled: state.enabled }] : [],
      }),
    },
    experimental: {
      generate: {
        decisions: async () => {
          state.calls++;
          return state;
        },
      },
    },
  };
  return { state, request, ctx };
}
test("exact enabled route, named answers, malformed results fail closed", async () => {
  const { state, request, ctx } = fixture();
  expect(await decide(ctx as never, request)).toEqual({ a: 1, b: 0.3 });
  state.enabled = false;
  expect(await decide(ctx as never, request)).toBeUndefined();
  state.enabled = true;
  expect(await decide(ctx as never, { ...request, model: "other/m" })).toBeUndefined();
  expect(state.calls).toBe(1);
  for (const score of [NaN, -1, 2]) {
    state.answers[0]!.score = score;
    expect(await decide(ctx as never, request)).toBeUndefined();
  }
  state.answers.pop();
  expect(await decide(ctx as never, request)).toBeUndefined();
});
test("deadline bounds a stalled catalog; late completion cannot dispatch", async () => {
  const { state, request, ctx } = fixture();
  const list = ctx.model.list;
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof list>>>();
  ctx.model.list = () => pending.promise;
  expect(await decide(ctx as never, { ...request, timeoutMs: 5 })).toBeUndefined();
  pending.resolve(await list({ types: ["decision"] }));
  await Promise.resolve();
  expect(state.calls).toBe(0);
});

test("auto prefers the session provider, skips disabled rows and never tries another route on billing failure", async () => {
  const { request, ctx } = fixture();
  const calls: string[] = [];
  const host = {
    ...ctx,
    session: { get: async () => ({ model: { providerID: "current" } }) },
    model: {
      list: async () => ({
        data: [
          { providerID: "ignored", id: "a", enabled: false },
          { providerID: "other", id: "b", enabled: true },
          { providerID: "current", id: "c", enabled: true },
        ],
      }),
    },
    experimental: {
      generate: {
        decisions: async ({ model }: { model: { id: string } }) => {
          calls.push(model.id);
          throw Error("402");
        },
      },
    },
  };
  request.model = "auto";
  expect(await decide(host as never, request)).toBeUndefined();
  expect(calls).toEqual(["c"]);
  host.session.get = async () => ({ model: { providerID: "missing" } });
  await decide(host as never, request);
  expect(calls).toEqual(["c", "b"]);
  await decide(host as never, { ...request, model: "current/c" });
  expect(calls).toEqual(["c", "b", "c"]);
});
