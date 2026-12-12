// FILE: src/plugins/context-management/skill-discovery.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Exercise exact native skill listing conversion and conservative fallback.
//   SCOPE: Request-local text, malformed and ambiguous inputs, redaction and replay.
//   DEPENDS: [bun:test, ./skill-discovery.ts]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   entry - Render the host record layout.
//   catalog - Wrap a list as initial skill guidance.
//   part - Construct a joined system part with keyed metadata.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-COMPACT-SKILLS T-002 - Verify complete conversion or no change.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import { compactSkillDiscovery } from "./skill-discovery.js";

function entry(id: string, name = id, description = "Read $& and $1.") {
  return `  <skill>
    <id>${id}</id>
    <name>${name}</name>
    <description>${description}</description>
  </skill>`;
}
function catalog(...entries: string[]) {
  return `Load via <skill_content>.\n<available_skills>\n${entries.join("\n")}\n</available_skills>`;
}
function part(source: string) {
  const instructions = [
    { key: "core/other", text: "prefix" },
    { key: "core/skill-guidance", text: source },
    { key: "core/environment", text: "suffix" },
  ];
  return { text: `prefix\n\n${source}\n\nsuffix`, metadata: { experimental: { instructions } } };
}

test("keeps the wrapper, order, names, exact descriptions and metadata on repeated passes", () => {
  const item = part(catalog(entry("one"), entry("two", "Поиск", "Найти: café.")));
  const metadata = structuredClone(item.metadata);
  const before = item.text.length;
  const agent = { text: "custom instructions" };
  for (let i = 0; i < 2; i++) {
    compactSkillDiscovery([agent, item]);
    expect(item.text).toBe(
      `prefix\n\n${catalog("- one: Read $& and $1.", "- two (Поиск): Найти: café.")}\n\nsuffix`,
    );
    expect(item.text.length).toBeLessThan(before);
    expect(item.metadata).toEqual(metadata);
    expect(agent.text).toBe("custom instructions");
  }
});

test("an unsupported entry or wrapper preserves the entire catalog", () => {
  const valid = entry("first");
  for (const source of [
    catalog(),
    catalog(valid, valid),
    catalog(valid, entry("next", "Next", "A < B")),
    catalog(valid, entry("next", "Next", "a\nb")),
    catalog(valid, entry("next", "a (b)")),
    catalog(valid, entry("next", "a", "a\u2028b")),
    catalog(valid, entry("a: b")),
    catalog(valid, "unexpected"),
    catalog(valid).replace("<id>", "<identifier>"),
    catalog(valid).replace("  </skill>", ""),
    catalog(valid) + "\nmore",
    catalog(valid) + "\n" + catalog(entry("second")),
  ]) {
    const item = part(source);
    const before = structuredClone(item);
    compactSkillDiscovery([item]);
    expect(item).toEqual(before);
  }
});

test("never restores redacted text or guesses at ambiguous or missing instruction metadata", () => {
  const source = catalog(entry("one"));
  const item = part(source);
  const sources = item.metadata.experimental.instructions;
  for (const system of [
    null,
    [item, null],
    [item, structuredClone(item)],
    [item, { text: "", metadata: { experimental: { instructions: [null] } } }],
    [{ text: source }],
    [{ ...item, text: item.text.replace("Read", "[redacted]") }],
    [{ ...item, text: `${item.text.replace("Read", "[redacted]")}\n\n${source}` }],
    [{ ...item, text: item.text + source }],
    ...[
      null,
      {},
      [],
      [...sources, ...sources],
      [null],
      [{ key: "core/skill-guidance", text: 1 }],
    ].map((instructions) => [{ text: item.text, metadata: { experimental: { instructions } } }]),
  ]) {
    const before = structuredClone(system);
    compactSkillDiscovery(system);
    expect(system).toEqual(before);
  }
});
