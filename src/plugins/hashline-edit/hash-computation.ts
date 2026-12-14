import { HASHLINE_DICT } from "./constants.js";

const RE_SIGNIFICANT = /[\p{L}\p{N}]/u;
const RS = "\u241E";

function computeNormalizedLineHash(lineNumber: number, normalizedContent: string): string {
  const seed = RE_SIGNIFICANT.test(normalizedContent) ? 0 : lineNumber;
  const hash = Bun.hash.xxHash32(normalizedContent, seed);
  const index = hash % 256;
  return HASHLINE_DICT[index] ?? HASHLINE_DICT[0]!;
}

export function computeLineHash(lineNumber: number, content: string): string {
  return computeNormalizedLineHash(lineNumber, content.replace(/\r/g, "").trimEnd());
}

export function computeAnchorHash(
  lineNumber: number,
  prevContent: string | undefined,
  content: string,
  nextContent: string | undefined,
): string {
  const clean = (s: string | undefined): string => (s ?? "").replace(/\r/g, "").trimEnd();
  const context = `${clean(prevContent)}${RS}${clean(content)}${RS}${clean(nextContent)}`;
  const hash = Bun.hash.xxHash32(context, lineNumber);
  const index = hash % 256;
  return HASHLINE_DICT[index] ?? HASHLINE_DICT[0]!;
}

export function formatHashLine(lineNumber: number, content: string): string {
  return `${lineNumber}#${computeLineHash(lineNumber, content)}|${content}`;
}

export function formatHashAnchoredLine(
  lineNumber: number,
  content: string,
  prevContent: string | undefined,
  nextContent: string | undefined,
): string {
  return `${lineNumber}#${computeLineHash(lineNumber, content)}#${computeAnchorHash(lineNumber, prevContent, content, nextContent)}|${content}`;
}
