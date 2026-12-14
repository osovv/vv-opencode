import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getGlobalVvocDataDir } from "../../lib/vvoc-paths.js";

/** Directory name under the vvoc data root holding persisted pruned outputs. */
export const TOOL_OUTPUT_DIR_NAME = "tool-output";

/** Resolve the vvoc tool-output directory under the global vvoc data root. */
export function savedOutputDir(dataHomeOverride?: string): string {
  return join(getGlobalVvocDataDir(dataHomeOverride), TOOL_OUTPUT_DIR_NAME);
}

/** Sanitize a callID into a deterministic safe filename segment. */
function sanitizeCallId(callId: string): string {
  const sanitized = callId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return /[a-zA-Z0-9]/.test(sanitized) ? sanitized : "unknown";
}

/** Deterministic absolute file path for a tool call's pruned output. */
export function savedOutputPath(callId: string, dataHomeOverride?: string): string {
  return join(savedOutputDir(dataHomeOverride), `tool-${sanitizeCallId(callId)}.txt`);
}

/**
 * Write the full output to disk once per callID and return its path.
 * Returns undefined when the write cannot be performed so callers can fall back
 * to a non-recoverable prune marker.
 * @param output - the full original tool output to persist.
 * @param callId - the tool part callID used for a deterministic filename.
 * @param dataHomeOverride - optional XDG data home override (tests).
 * @returns the persisted absolute path, or undefined when the file already exists as this call's file or the write fails.
 */
export function savePrunedOutputOnce(
  output: string,
  callId: string,
  dataHomeOverride?: string,
): string | undefined {
  if (typeof output !== "string" || output.length === 0) return undefined;
  if (typeof callId !== "string" || callId.length === 0) return undefined;

  const path = savedOutputPath(callId, dataHomeOverride);
  try {
    if (!existsSync(path)) {
      mkdirSync(savedOutputDir(dataHomeOverride), { recursive: true });
      writeFileSync(path, output, { encoding: "utf8", flag: "wx" });
    }
    return path;
  } catch {
    return undefined;
  }
}
