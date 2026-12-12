// FILE: src/plugins/context-management/skill-discovery.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Shorten only the recognized initial native skill listing on a request copy.
//   SCOPE: Exact keyed source match, complete single-line records, no metadata writes, registry access or update handling. Ambiguity keeps the native text.
//   DEPENDS: [none]
//   LINKS: [M-PLUGIN-CONTEXT-MANAGEMENT, V-M-PLUGIN-CONTEXT-MANAGEMENT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   compactSkillDiscovery - Replace a unique, intact native skill source in system text only.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-COMPACT-SKILLS T-002 - Retain the native wrapper and every visible skill.]
// END_CHANGE_SUMMARY

// START_BLOCK_FORMAT
const opening = "<available_skills>";
const closing = "</available_skills>";

// Host fields are interpolated without escaping. Only accept the exact five-line
// layout; never skip a record that cannot be represented unambiguously.
function compactSource(source: string): string | undefined {
  const rows = source.split("\n");
  const start = rows.indexOf(opening);
  if (start < 1 || rows.at(-1) !== closing || rows.lastIndexOf(opening) !== start) return;
  if (rows.indexOf(closing) !== rows.length - 1) return;
  const lines = rows.slice(0, start + 1);
  const ids = new Set<string>();
  for (let i = start + 1; i < rows.length - 1; i += 5) {
    if (rows[i] !== "  <skill>" || rows[i + 4] !== "  </skill>") return;
    const id = /^    <id>([\p{L}\p{N}._/-]+)<\/id>$/u.exec(rows[i + 1]!)?.[1];
    const name = /^    <name>([^<>()\p{C}\p{Zl}\p{Zp}]+)<\/name>$/u.exec(rows[i + 2]!)?.[1];
    const description = /^    <description>([^<>\p{C}\p{Zl}\p{Zp}]+)<\/description>$/u.exec(
      rows[i + 3]!,
    )?.[1];
    if (!id || ids.has(id) || !name?.trim() || !description?.trim()) return;
    ids.add(id);
    lines.push(`- ${id}${name === id ? "" : ` (${name})`}: ${description}`);
  }
  if (!ids.size) return;
  return [...lines, closing].join("\n");
}
// END_BLOCK_FORMAT

// START_BLOCK_SOURCE
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function compactSkillDiscovery(system: unknown): void {
  if (!Array.isArray(system)) return;
  let target: { part: Record<string, unknown>; text: string; source: string } | undefined;
  for (const part of system) {
    if (!record(part) || typeof part.text !== "string") return;
    const metadata = part.metadata;
    if (metadata === undefined) continue;
    if (!record(metadata)) return;
    const experimental = metadata.experimental;
    if (experimental === undefined) continue;
    if (!record(experimental)) return;
    const sources = experimental.instructions;
    if (sources === undefined) continue;
    if (!Array.isArray(sources)) return;
    // Validate the host join in place. A redacted source must not accidentally
    // match a copy quoted elsewhere in the same part.
    let offset = 0;
    for (const [index, item] of sources.entries()) {
      if (
        !record(item) ||
        typeof item.key !== "string" ||
        !item.key ||
        typeof item.text !== "string"
      )
        return;
      if (index > 0) {
        if (!part.text.startsWith("\n\n", offset)) return;
        offset += 2;
      }
      if (!part.text.startsWith(item.text, offset)) return;
      offset += item.text.length;
      if (item.key !== "core/skill-guidance") continue;
      if (target || !item.text) return;
      target = { part, text: part.text, source: item.text };
    }
    if (offset !== part.text.length) return;
  }
  if (!target) return;
  const { part, text, source } = target;
  // Metadata may predate redaction. Never rebuild a prompt from its sources.
  const at = text.indexOf(source);
  if (at < 0 || text.lastIndexOf(source) !== at) return;
  const compact = compactSource(source);
  if (compact && compact.length < source.length) {
    part.text = text.slice(0, at) + compact + text.slice(at + source.length);
  }
}
// END_BLOCK_SOURCE
