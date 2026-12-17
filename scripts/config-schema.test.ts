import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { noDefault, type SchemaFor, type Setting } from "../src/lib/config-schema.js";
import { createDefaultVvocConfig, VVOC_CONFIG_SCHEMA } from "../src/lib/vvoc-config.js";
import { checkSettings, syncSchema } from "./config-schema.ts";

// These failures must be caught by the typecheck even when the JSON is up to date.
type AssertSchema<T extends SchemaFor<{ extra?: boolean }>> = T;
// @ts-expect-error Adding even an optional config field requires a schema entry.
type MissingField = AssertSchema<{ type: "object"; properties: {}; additionalProperties: false }>;
type AssertSetting<T extends Setting<boolean>> = T;
// @ts-expect-error A setting must explain what it does.
type MissingDescription = AssertSetting<{ type: "boolean"; default: false }>;
// @ts-expect-error A setting must declare a default or an explicit exception.
type MissingDefault = AssertSetting<{ type: "boolean"; description: "Example" }>;
// @ts-expect-error A default cannot have the wrong type.
type WrongDefault = AssertSetting<{ type: "boolean"; description: "Example"; default: 1 }>;

function fixture() {
  return JSON.parse(JSON.stringify(VVOC_CONFIG_SCHEMA));
}

test("covers nested plugin options, dictionary entries and array items", () => {
  const schema = fixture();
  expect(checkSettings(schema)).toEqual([]);
  const plugins = schema.properties.plugins.properties;
  const context = plugins["context-management"].anyOf[1].properties;
  context.idleCompaction.description = "  ";
  delete context.resumeProbability.default;
  const schedule = plugins["peak-hours"].anyOf[1].properties.schedules.additionalProperties;
  delete schedule.properties.windows.items.properties.start.$comment;
  expect(checkSettings(schema)).toEqual([
    "vvoc.plugins.context-management.idleCompaction: missing description",
    "vvoc.plugins.context-management.resumeProbability: provide a default or explicit noDefault reason",
    "vvoc.plugins.peak-hours.schedules.*.windows.*.start: provide a default or explicit noDefault reason",
  ]);
});

test("a new factory setting cannot hide behind noDefault", () => {
  const schema = fixture();
  schema.properties.extra = {
    type: "boolean",
    description: "Example",
    $comment: noDefault.optional,
  };
  const profile = { ...createDefaultVvocConfig(), extra: false };
  expect(checkSettings(schema, profile)).toEqual([
    "vvoc.extra: runtime supplies a default; document it",
  ]);
});

test("explicit factory values take precedence over decision and Guardian fallbacks", () => {
  const profile = createDefaultVvocConfig();
  profile.decisionModel = false;
  profile.decisionAnalytics = false;
  profile.guardian.decisionBackend = "native";
  profile.guardian.lowRiskThreshold = 0;
  expect(checkSettings(fixture(), profile)).toEqual([
    "vvoc.decisionAnalytics: default differs from runtime",
    "vvoc.decisionModel: default differs from runtime",
    "vvoc.guardian.decisionBackend: default differs from runtime",
    "vvoc.guardian.lowRiskThreshold: default differs from runtime",
  ]);
});

test("a valid but different default cannot drift away from the resolver", () => {
  const schema = fixture();
  schema.properties.telegram.properties.settings.properties.mergeWindowMs.default = 0;
  expect(checkSettings(schema)).toEqual([
    "vvoc.telegram.settings.mergeWindowMs: default differs from runtime",
  ]);
});

test("Telegram resolver values cannot be marked as absent", () => {
  const schema = fixture();
  const profile = createDefaultVvocConfig();
  profile.telegram = { botToken: "fixture", allowedUserIds: [1], proxyUrl: "https://example.org" };
  expect(checkSettings(schema, profile)).toEqual([
    "vvoc.telegram.proxyUrl: runtime supplies a default; document it",
  ]);
});

test("rejects invalid defaults, missing probes and conflicting or unknown policies", () => {
  const schema = fixture();
  schema.properties.guardian.properties.timeoutMs.default = -1;
  schema.properties.newOption = { type: "boolean", description: "Example", default: true };
  schema.properties.decisionModel.$comment = noDefault.optional;
  schema.properties.web.properties.fetch.properties.apiKey.$comment = "TBD";
  const issues = checkSettings(schema);
  expect(issues.some((issue) => issue.startsWith("vvoc.guardian.timeoutMs: invalid default"))).toBe(
    true,
  );
  expect(issues).toContain("vvoc.newOption: missing runtime default probe");
  expect(issues).toContain("vvoc.decisionModel: choose default or noDefault, not both");
  expect(issues).toContain("vvoc.web.fetch.apiKey: provide a default or explicit noDefault reason");
});

test("check never edits a stale file; generation repairs it once", () => {
  const dir = mkdtempSync(join(tmpdir(), "vvoc-schema-"));
  try {
    const target = pathToFileURL(join(dir, "v4.json"));
    expect(() => syncSchema(target, false)).toThrow("config:generate");
    writeFileSync(target, "{}");
    expect(() => syncSchema(target, false)).toThrow("config:generate");
    expect(readFileSync(target, "utf8")).toBe("{}");
    syncSchema(target, true);
    expect(JSON.parse(readFileSync(target, "utf8"))).toEqual(VVOC_CONFIG_SCHEMA);
    const before = statSync(target, { bigint: true }).mtimeNs;
    syncSchema(target, false);
    syncSchema(target, true);
    expect(statSync(target, { bigint: true }).mtimeNs).toBe(before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
