import { DEFAULT_TOOL_HISTORY_COMPACTION_RETAIN_TOOLS } from "../../lib/plugin-toggle-config.js";

/** Knowledge-tool substrings: results that stay relevant for the whole session. */
export const DEFAULT_RETAIN_TOOLS: readonly string[] = DEFAULT_TOOL_HISTORY_COMPACTION_RETAIN_TOOLS;

export type RetainTools = readonly string[];

/**
 * Whether a tool name matches any retain substring, case-insensitively.
 * @param tool - tool name from a message part.
 * @param retainTools - configured retain substrings.
 * @returns true when the tool output must never be compacted.
 */
export function isRetainedTool(tool: string | undefined, retainTools: RetainTools): boolean {
  if (typeof tool !== "string" || tool.length === 0) return false;
  const lower = tool.toLowerCase();
  for (const pattern of retainTools) {
    if (pattern.length > 0 && lower.includes(pattern.toLowerCase())) {
      return true;
    }
  }
  return false;
}
