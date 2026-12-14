import {
  stripExactBoundaryEchoes,
  stripExactInsertBeforeEcho,
  stripExactInsertEcho,
  toNewLines,
} from "./edit-text-normalization.js";
import { parseLineRef, validateLineRef } from "./validation.js";

export interface EditApplyOptions {
  skipValidation?: boolean;
  onWarning?: (message: string) => void;
}

function shouldValidate(options?: EditApplyOptions): boolean {
  return options?.skipValidation !== true;
}

function linesEqual(left: string[], right: string[]): boolean {
  if (left.length !== right.length || left.length === 0) {
    return false;
  }
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) {
      return false;
    }
  }
  return true;
}

export function applySetLine(
  lines: string[],
  anchor: string,
  newText: string | string[] | null,
  options?: EditApplyOptions,
): string[] {
  if (shouldValidate(options)) {
    validateLineRef(lines, anchor);
  }

  const { line } = parseLineRef(anchor);
  const result = [...lines];
  const replacement = newText === null ? [] : toNewLines(newText);

  if (replacement.length > 1) {
    throw new Error(
      "applySetLine: replace is for single-line replacement only. " +
        `Removing 1 line but inserting ${replacement.length} lines. Use applyReplaceLines (replace_range) for multi-line replacement.`,
    );
  }

  result.splice(line - 1, 1, ...replacement);
  return result;
}

export function applyReplaceLines(
  lines: string[],
  startAnchor: string,
  endAnchor: string,
  newText: string | string[] | null,
  options?: EditApplyOptions,
): string[] {
  if (shouldValidate(options)) {
    validateLineRef(lines, startAnchor);
    validateLineRef(lines, endAnchor);
  }

  const { line: startLine } = parseLineRef(startAnchor);
  const { line: endLine } = parseLineRef(endAnchor);
  if (startLine > endLine) {
    throw new Error(
      `Invalid range: start line ${startLine} cannot be greater than end line ${endLine}`,
    );
  }

  const result = [...lines];
  const normalized = newText === null ? [] : toNewLines(newText);
  const trimmed = stripExactBoundaryEchoes(lines, startLine, endLine, normalized);
  const dropped = trimmed.droppedLeading + trimmed.droppedTrailing;
  if (dropped > 0) {
    options?.onWarning?.(
      `replace_range lines ${startLine}-${endLine}: dropped ${dropped} exact boundary echo line(s) duplicating surviving neighbors; the rest of the payload was applied literally`,
    );
  }

  result.splice(startLine - 1, endLine - startLine + 1, ...trimmed.lines);
  return result;
}

export function applyInsertAfter(
  lines: string[],
  anchor: string,
  text: string | string[],
  options?: EditApplyOptions,
): string[] {
  if (shouldValidate(options)) {
    validateLineRef(lines, anchor);
  }

  const { line } = parseLineRef(anchor);
  const result = [...lines];
  const trimmed = stripExactInsertEcho(lines[line - 1] ?? "", toNewLines(text));
  if (trimmed.stripped > 0) {
    options?.onWarning?.(
      `append at line ${line}: dropped payload line identical to the anchor line`,
    );
  }
  if (trimmed.lines.length === 0) {
    throw new Error(`append (anchored) requires non-empty text for ${anchor}`);
  }

  const following = lines.slice(line, line + trimmed.lines.length);
  if (linesEqual(trimmed.lines, following)) {
    options?.onWarning?.(
      `append at line ${line}: payload duplicates the ${trimmed.lines.length} line(s) already following the anchor; applying literally creates a duplicate block`,
    );
  }

  result.splice(line, 0, ...trimmed.lines);
  return result;
}

export function applyInsertBefore(
  lines: string[],
  anchor: string,
  text: string | string[],
  options?: EditApplyOptions,
): string[] {
  if (shouldValidate(options)) {
    validateLineRef(lines, anchor);
  }

  const { line } = parseLineRef(anchor);
  const result = [...lines];
  const trimmed = stripExactInsertBeforeEcho(lines[line - 1] ?? "", toNewLines(text));
  if (trimmed.stripped > 0) {
    options?.onWarning?.(
      `prepend at line ${line}: dropped payload line identical to the anchor line`,
    );
  }
  if (trimmed.lines.length === 0) {
    throw new Error(`prepend (anchored) requires non-empty text for ${anchor}`);
  }

  const preceding = lines.slice(line - 1 - trimmed.lines.length, line - 1);
  if (linesEqual(trimmed.lines, preceding)) {
    options?.onWarning?.(
      `prepend at line ${line}: payload duplicates the ${trimmed.lines.length} line(s) already preceding the anchor; applying literally creates a duplicate block`,
    );
  }

  result.splice(line - 1, 0, ...trimmed.lines);
  return result;
}

export function applyAppend(lines: string[], text: string | string[]): string[] {
  const normalized = toNewLines(text);
  if (normalized.length === 0) {
    throw new Error("append requires non-empty text");
  }
  if (lines.length === 1 && lines[0] === "") {
    return [...normalized];
  }
  // A newline-terminated file splits into a trailing "" sentinel. Append
  // before it so no phantom blank line is created and the final newline is
  // preserved.
  if (lines.length > 1 && lines[lines.length - 1] === "") {
    return [...lines.slice(0, -1), ...normalized, ""];
  }
  return [...lines, ...normalized];
}

export function applyPrepend(lines: string[], text: string | string[]): string[] {
  const normalized = toNewLines(text);
  if (normalized.length === 0) {
    throw new Error("prepend requires non-empty text");
  }
  if (lines.length === 1 && lines[0] === "") {
    return [...normalized];
  }
  return [...normalized, ...lines];
}
