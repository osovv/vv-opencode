import { expect, test } from "bun:test";
import { formatHashAnchoredLine } from "./hash-computation.js";
import { anchorReadContent } from "./read-anchors.js";

test("native media, errors and unnumbered text do not load a source snapshot", async () => {
  const media = [
    { type: "text", text: "PDF read successfully" },
    { type: "file", mime: "application/pdf", uri: "data:application/pdf;base64,JVBERg==" },
  ];
  let loads = 0;
  for (const content of [media, "Read directory /tmp", "", undefined, { error: "read failed" }]) {
    expect(
      await anchorReadContent(content, async () => {
        loads++;
        return [];
      }),
    ).toBe(content);
  }
  expect(loads).toBe(0);
});

test("one snapshot covers multiple text parts without changing payload structure", async () => {
  const file = { type: "file", mime: "image/png", uri: "data:image/png;base64,AA==" };
  const header = "Read file example, lines 2-2";
  const footer = "[Output truncated. Continue reading with offset: 3]";
  const original = [
    { type: "text", text: `${header}\n2| two\n${footer}`, extra: true },
    file,
    { type: "text", text: "<file>3: three\n</file>" },
  ];
  const loads: string[] = [];
  const result = await anchorReadContent(original, async () => {
    loads.push("read");
    return ["one", "two", "three"];
  });
  expect(loads).toEqual(["read"]);
  expect(result).toEqual([
    {
      type: "text",
      text: `${header}\n${formatHashAnchoredLine(2, "two", "one", "three")}\n${footer}`,
      extra: true,
    },
    file,
    {
      type: "text",
      text: `<file>\n${formatHashAnchoredLine(3, "three", "two", undefined)}\n</file>`,
    },
  ]);
  expect(original[0]).toMatchObject({ text: `${header}\n2| two\n${footer}` });
});

test("a truncated line is never presented as an editable anchor", async () => {
  const input = "4: abc... (line truncated to 2000 chars)";
  expect(await anchorReadContent(input, async () => undefined)).toBe(input);
});
