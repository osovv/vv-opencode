// FILE: src/plugins/context-management/pressure-contract.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Own the pure model-facing contract for the single `context_management` control tool: strict inspect/checkpoint arguments, the owned tool descriptor, bounded result text schema, and args-only validation.
//   SCOPE: Validate inspect/checkpoint inputs and bounded JSON results including the distinction between admission and completion. No host calls or side effects.
//   DEPENDS: [zod (types), src/lib/agent-tool-contract.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, M-AGENT-TOOL-CONTRACT, DF-CONTEXT-INSPECTION, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   CONTEXT_MANAGEMENT_TOOL_ID - Stable registered tool id.
//   CONTEXT_MANAGEMENT_ACTIONS - Canonical inspect/checkpoint action vocabulary.
//   ContextManagementAction - Union of supported action identifiers.
//   contextManagementArgs - Registered raw argument map (single source of the tool surface).
//   ContextManagementToolArgs - Schema-derived argument shape.
//   contextManagementContract - Owned contract for the definition adapter and catalog.
//   contextManagementResultSchema - Bounded result-text producer schema.
//   ContextManagementValidation - Successful parsed args or bounded issues.
//   validateContextManagementToolInput - Structural validation for the tool.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-CONTEXT-MANAGEMENT T-004 - Added the inspect/checkpoint control-tool contract.]
// END_CHANGE_SUMMARY

import { z, type ZodRawShape } from "zod";
import {
  defineOwnedToolContract,
  strictObject,
  type ContractIssue,
  type OperationExample,
  type OwnedToolContract,
} from "../../lib/agent-tool-contract.js";

// START_BLOCK_TOOL_CONTRACT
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
    'Inspect the current session context pressure from host-reported measured usage and the active model window, or request one host-admitted checkpoint at a safe boundary. "inspect" is read-only and never calls a model. "checkpoint" only asks the host to compact; an admitted request is not a completed compaction. This tool cannot read, write, or manage notes, memory, files, models, or limits; use ordinary file tools for state.md.',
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
// END_BLOCK_TOOL_CONTRACT

// START_BLOCK_TOOL_VALIDATION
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
// END_BLOCK_TOOL_VALIDATION
