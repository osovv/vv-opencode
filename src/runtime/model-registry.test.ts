import { describe, expect, test } from "bun:test";
import { Agent } from "@opencode/schema/agent";
import { Model } from "@opencode/schema/model";
import { Provider } from "@opencode/schema/provider";
import { applyAgentPolicies } from "./model-registry.js";
import type { AgentEditorLike, ModelSelection } from "./types.js";

type AgentInfo = NonNullable<ReturnType<AgentEditorLike["get"]>>;

interface AgentEditorFixture {
  readonly editor: AgentEditorLike;
  add(id: string, model?: ModelSelection): AgentInfo;
}

function createAgentEditor(): AgentEditorFixture {
  const agents = new Map<string, AgentInfo>();
  const editor: AgentEditorLike = {
    list: () => [...agents.values()],
    get: (id) => agents.get(id),
    update: (id, update) => {
      const agent = agents.get(id);
      if (agent !== undefined) update(agent);
    },
  };
  return {
    editor,
    add(id, model) {
      const agent: AgentInfo = Agent.Info.default(Agent.ID.make(id));
      if (model !== undefined) {
        agent.model = {
          id: Model.ID.make(model.modelID),
          providerID: Provider.ID.make(model.providerID),
          ...(model.variant === undefined ? {} : { variant: Model.VariantID.make(model.variant) }),
        };
      }
      agents.set(id, agent);
      return agent;
    },
  };
}

describe("applyAgentPolicies", () => {
  test("sets role models only for unset agents and preserves literal models", () => {
    const agents = createAgentEditor();
    const unset = agents.add("build");
    const literal = agents.add("plan", { providerID: "user", modelID: "chosen" });

    const applied = applyAgentPolicies(agents.editor, [
      { agentID: "build", role: "default", selection: { providerID: "prov", modelID: "m1" } },
      { agentID: "plan", role: "smart", selection: { providerID: "prov", modelID: "m2" } },
      { agentID: "missing", role: "fast", selection: { providerID: "prov", modelID: "m3" } },
    ]);

    expect(applied).toBe(1);
    expect(unset.model).toEqual({
      id: Model.ID.make("m1"),
      providerID: Provider.ID.make("prov"),
    });
    expect(literal.model).toEqual({
      id: Model.ID.make("chosen"),
      providerID: Provider.ID.make("user"),
    });
  });

  test("applies the selection variant verbatim and counts each application", () => {
    const agents = createAgentEditor();
    const unset = agents.add("build");
    const applied = applyAgentPolicies(agents.editor, [
      {
        agentID: "build",
        role: "smart",
        selection: { providerID: "prov", modelID: "m2", variant: "thinking" },
      },
      { agentID: "empty", selection: undefined },
    ]);
    expect(applied).toBe(1);
    expect(unset.model).toEqual({
      id: Model.ID.make("m2"),
      providerID: Provider.ID.make("prov"),
      variant: Model.VariantID.make("thinking"),
    });
  });
});
