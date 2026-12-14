import { formatHashAnchoredLine } from "./hash-computation.js";

const NUMBERED = /^\s*(\d+)[:|] ?(.*)$/;
const TRUNCATED = "... (line truncated to 2000 chars)";

type Render = (source?: readonly string[]) => string;

/** Locate a single numbered block without interpreting the header or footer as source. */
function prepare(text: string): Render | undefined {
  const lines = text.split("\n");
  const content = lines.findIndex((line) => line.startsWith("<content>"));
  const open = content >= 0 ? content : lines.findIndex((line) => line.startsWith("<file>"));
  const close = open < 0 ? -1 : lines.indexOf(content >= 0 ? "</content>" : "</file>");
  const wrapped = open >= 0 && close > open;
  if (wrapped) {
    const tag = content >= 0 ? "<content>" : "<file>";
    const inline = lines[open]!.slice(tag.length);
    if (inline) lines.splice(open, 1, tag, inline);
  }
  const start = wrapped ? open + 1 : lines.findIndex((line) => NUMBERED.test(line));
  if (start < 0) return;

  const rows: Array<{ number: number; value: string; truncated: boolean }> = [];
  for (let i = start; i < lines.length; i++) {
    const match = NUMBERED.exec(lines[i]!);
    if (!match) break;
    const value = match[2]!;
    rows.push({ number: Number(match[1]), value, truncated: value.endsWith(TRUNCATED) });
  }
  if (!rows.length) return;

  return (source) => {
    // A later disk snapshot may describe a different edit. In that case hash
    // only what the agent actually saw, so an outdated anchor fails on edit.
    const useSource =
      source && rows.every((row) => row.truncated || source[row.number - 1] === row.value);
    for (const [index, row] of rows.entries()) {
      if (row.truncated) continue;
      lines[start + index] = formatHashAnchoredLine(
        row.number,
        row.value,
        useSource ? source[row.number - 2] : rows[index - 1]?.value,
        useSource ? source[row.number] : rows[index + 1]?.value,
      );
    }
    return lines.join("\n");
  };
}

/** Only text with numbered rows needs a second look at the file for neighboring lines. */
export async function anchorReadContent(
  content: unknown,
  loadSource: () => Promise<readonly string[] | undefined>,
): Promise<unknown> {
  if (typeof content === "string") {
    const render = prepare(content);
    return render ? render(await loadSource()) : content;
  }
  if (!Array.isArray(content)) return content;

  let source: readonly string[] | undefined;
  let next: unknown[] | undefined;
  for (const [index, part] of content.entries()) {
    if (part?.type !== "text" || typeof part.text !== "string") continue;
    const render = prepare(part.text);
    if (!render) continue;
    if (!next) {
      source = await loadSource();
      next = content.slice();
    }
    next[index] = { ...part, text: render(source) };
  }
  return next ?? content;
}
