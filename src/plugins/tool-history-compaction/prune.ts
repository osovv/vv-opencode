import type { ToolHistoryCompactionConfig } from "./config.js";

/** Fixed marker substituted for every pruned output middle. */
export const PRUNE_MARKER = "[... tool output pruned ...]";
/** Prefix introducing the persisted full-output path in a recoverable prune marker. */
export const SAVED_OUTPUT_NOTE_PREFIX = " Full output saved to: ";

/** Count Unicode code points without splitting surrogate pairs. */
export function countCodePoints(text: string): number {
  return Array.from(text).length;
}

/** Slice text by code points, never splitting a surrogate pair. */
export function codePointSlice(text: string, start: number, end: number): string {
  return Array.from(text).slice(start, end).join("");
}

/** Whether text already carries the prune marker (previous compaction pass). */
export function alreadyCompacted(text: string): boolean {
  return typeof text === "string" && text.includes(PRUNE_MARKER);
}

export interface PruneResult {
  output: string;
  savings: number;
}

/**
 * Prune an over-budget output to head + marker + tail.
 * When savedPath is provided, the marker is extended with a recoverable
 * " Full output saved to: <path>" note so the model can re-read the full output.
 * Returns null when the output is ineligible: non-string, pruning disabled,
 * under threshold, already compacted, or savings below minSavingsChars.
 * @param text - tool output text.
 * @param config - resolved compaction config.
 * @param savedPath - optional persisted path of the full output (recoverable pruning).
 * @returns pruned form or null.
 */
export function pruneOutput(
  text: string,
  config: ToolHistoryCompactionConfig,
  savedPath?: string,
): PruneResult | null {
  if (typeof text !== "string" || text.length === 0) return null;
  if (config.outputMaxChars <= 0) return null;
  if (alreadyCompacted(text)) return null;

  const length = countCodePoints(text);
  if (length <= config.outputMaxChars) return null;

  const savedNote =
    typeof savedPath === "string" && savedPath.length > 0
      ? `${SAVED_OUTPUT_NOTE_PREFIX}${savedPath}`
      : "";
  const head = codePointSlice(text, 0, config.headChars);
  const tailChars = Math.max(0, config.tailChars - countCodePoints(savedNote));
  const tail = codePointSlice(text, length - tailChars, length);
  const output = head + PRUNE_MARKER + savedNote + tail;
  const savings = length - countCodePoints(output);
  if (savings < config.minSavingsChars) return null;

  return { output, savings };
}
