export function estimateTextTokens(value: string | undefined): number {
  if (!value?.trim()) return 0;

  let ascii = 0;
  let nonAscii = 0;
  for (const character of value) {
    if (character.codePointAt(0)! <= 0x7f) {
      ascii += 1;
    } else {
      nonAscii += 1;
    }
  }

  return Math.max(1, Math.ceil(ascii / 4 + nonAscii));
}

export function estimateValueTokens(value: unknown): number {
  if (value === undefined || value === null) return 0;
  if (typeof value === "string") return estimateTextTokens(value);

  try {
    return estimateTextTokens(JSON.stringify(value));
  } catch {
    return estimateTextTokens(String(value));
  }
}
