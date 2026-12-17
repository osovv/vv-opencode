import { z, type ZodRawShape } from "zod";
import {
  defineOwnedToolContract,
  strictObject,
  type ContractIssue,
  type OperationExample,
  type OwnedToolContract,
} from "../../lib/agent-tool-contract.js";

/** Stable registered tool id for pressure inspection and checkpoint admission. */
export const CONTEXT_MANAGEMENT_TOOL_ID = "context_management";
/** Canonical action vocabulary: read reported pressure or request host admission. */
export const CONTEXT_MANAGEMENT_ACTIONS = ["inspect", "checkpoint"] as const;
/** Union of supported action identifiers. */
export type ContextManagementAction = (typeof CONTEXT_MANAGEMENT_ACTIONS)[number];

/**
 * Registered raw argument map (single source of the tool surface). The tool is
 * control-only: it accepts no note text, path, memory payload, model, or limit.
 */
export const contextManagementArgs = {
  action: z
    .enum(CONTEXT_MANAGEMENT_ACTIONS)
    .describe(
      "inspect: read this session's host-reported context pressure and model window without calling a model. checkpoint: ask the host to compact at the current safe boundary; admission is not completion.",
    ),
};

const contextManagementArgsObject = strictObject(contextManagementArgs);

/** Schema-derived argument shape. */
export type ContextManagementToolArgs = z.infer<typeof contextManagementArgsObject>;

const examples: readonly OperationExample[] = [
  {
    operation: "inspect",
    label: "read measured pressure",
    expect: "accept",
    input: { action: "inspect" },
  },
  {
    operation: "checkpoint",
    label: "request one host-admitted checkpoint",
    expect: "accept",
    input: { action: "checkpoint" },
  },
  {
    operation: "inspect",
    label: "an unknown action is rejected",
    expect: "reject",
    input: { action: "verify" },
  },
  {
    operation: "inspect",
    label: "unknown keys are rejected",
    expect: "reject",
    input: { action: "inspect", note: "private text" },
  },
  {
    operation: "checkpoint",
    label: "unknown checkpoint keys are rejected",
    expect: "reject",
    input: { action: "checkpoint", path: "/tmp/state.md" },
  },
  {
    operation: "inspect",
    label: "the action is required",
    expect: "reject",
    input: {},
  },
];

/** Owned contract for `context_management`. */
export const contextManagementContract: OwnedToolContract<ZodRawShape> = defineOwnedToolContract({
  toolId: CONTEXT_MANAGEMENT_TOOL_ID,
  description:
    'Use "inspect" when unsure of context headroom (read-only, no model call). "checkpoint" asks the host to compact; admission is not completion. Prefer a checkpoint at a natural boundary when substantial work remains and much of the context is no longer useful. If nearly done or you would immediately need to reconstruct evidence, continue while there is room. Judge the work ahead, not the number of checklist items. This tool cannot manage files, memory, models or limits; use ordinary file tools for state.md.',
  registeredArgs: contextManagementArgs,
  examples,
});

/** Bounded result-text producer schema; execute returns a compact JSON document. */
export const contextManagementResultSchema = z
  .string()
  .max(4096)
  .refine((text) => {
    try {
      const result = JSON.parse(text);
      if (result?.tool !== CONTEXT_MANAGEMENT_TOOL_ID) return false;
      if (result.action === "inspect") {
        return (
          result.status === "ok" &&
          ["measured", "estimated", "unknown"].includes(result.pressure?.source) &&
          ["normal", "elevated", "critical", "unknown"].includes(result.pressure?.band) &&
          ["idle", "requesting", "admitted", "compacting"].includes(result.checkpoint?.state)
        );
      }
      if (result.action !== "checkpoint") return false;
      return result.status === "admitted"
        ? result.completion === "pending"
        : ["busy", "duplicate", "denied", "failed"].includes(result.status) &&
            typeof result.reason === "string";
    } catch {
      return false;
    }
  });

/** Successful parsed args or bounded structural issues. */
export interface ContextManagementValidation {
  readonly ok: boolean;
  readonly data?: ContextManagementToolArgs;
  readonly issues?: readonly ContractIssue[];
}

/** Structural validation for the context_management tool. */
export function validateContextManagementToolInput(raw: unknown): ContextManagementValidation {
  const result = contextManagementContract.safeParse(raw);
  return result.success
    ? { ok: true, data: result.data as ContextManagementToolArgs }
    : { ok: false, issues: result.issues };
}
