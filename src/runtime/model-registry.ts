import { Model } from "@opencode/schema/model";
import { Provider } from "@opencode/schema/provider";
import type { AgentEditorLike, AgentPolicyBinding, ModelSelection } from "./types.js";

/** Apply role-policy agent selections without overwriting explicit literal models. */
export function applyAgentPolicies(
  editor: AgentEditorLike,
  bindings: readonly AgentPolicyBinding[],
): number {
  let applied = 0;
  for (const binding of bindings) {
    const selection: ModelSelection | undefined = binding.selection;
    if (selection === undefined) continue;
    const target = editor.get(binding.agentID);
    // A user-supplied literal model wins; only unset agents adopt the policy.
    if (target === undefined || target.model !== undefined) continue;
    editor.update(binding.agentID, (agent) => {
      if (agent.model !== undefined) return;
      agent.model = {
        id: Model.ID.make(selection.modelID),
        providerID: Provider.ID.make(selection.providerID),
        ...(selection.variant === undefined
          ? {}
          : { variant: Model.VariantID.make(selection.variant) }),
      };
      applied += 1;
    });
  }
  return applied;
}
