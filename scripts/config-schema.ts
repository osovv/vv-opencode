import { Ajv2020 } from "ajv/dist/2020.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { noDefault } from "../src/lib/config-schema.js";
import { parsePeakHoursEntry, parsePeakWindow } from "../src/lib/peak-hours.js";
import {
  DEFAULT_COMPACT_SKILL_DISCOVERY,
  DEFAULT_DECISION_ANALYTICS,
  DEFAULT_DECISION_MODEL,
  DEFAULT_GUARDIAN_BACKEND,
  DEFAULT_LOW_RISK_THRESHOLD,
} from "../src/lib/plugin-defaults.js";
import { isPluginEnabled, PLUGIN_TOGGLE_NAMES } from "../src/lib/plugin-toggle-config.js";
import {
  createDefaultVvocConfig,
  validateVvocConfigDocument,
  VVOC_CONFIG_SCHEMA,
} from "../src/lib/vvoc-config.js";
import { readIdlePolicy } from "../src/plugins/context-management/idle-decision.js";
import { parseRoutingConfig } from "../src/plugins/hashline-edit/routing.js";
import { buildPatternSet } from "../src/plugins/secrets-redaction/patterns.js";
import { resolveTelegramConfig } from "../src/plugins/telegram/config.js";
import { resolveWebRuntimeConfig } from "../src/plugins/web-tools/config.js";

const artifact = new URL("../schemas/vvoc/v4.json", import.meta.url);

// A plugin can default to true while its object form has separate defaults.
// Read the sparse cases through the real resolvers, without user profiles or credentials.
function runtimeDefaults() {
  const profile = createDefaultVvocConfig();
  const errors = validateVvocConfigDocument(profile);
  if (errors.length) throw new Error(`Invalid default profile: ${errors.join("; ")}`);
  const web = resolveWebRuntimeConfig(
    { config: profile, source: { kind: "default" }, warnings: [] },
    {},
  );
  const telegram = resolveTelegramConfig({ botToken: "fixture", allowedUserIds: [1] }, {});
  const idle = readIdlePolicy(profile);
  const keyword = buildPatternSet({ keywords: [{ value: "fixture" }] }).rules[0];
  const window = parsePeakWindow({ start: "01:00", end: "03:00" }).window;
  if (!telegram.enabled || !idle.ok || !keyword || !window)
    throw new Error("Invalid default fixture");

  const defaults = new Map<string, unknown>();
  function add(path: string, fields: object) {
    for (const [key, value] of Object.entries(fields)) defaults.set(`${path}.${key}`, value);
  }
  add("vvoc", {
    roles: profile.roles,
    decisionModel: DEFAULT_DECISION_MODEL,
    decisionAnalytics: DEFAULT_DECISION_ANALYTICS,
  });
  add("vvoc.guardian", {
    ...profile.guardian,
    decisionBackend: DEFAULT_GUARDIAN_BACKEND,
    lowRiskThreshold: DEFAULT_LOW_RISK_THRESHOLD,
  });
  const { patterns, ...redaction } = profile.secretsRedaction;
  add("vvoc.secretsRedaction", redaction);
  add("vvoc.secretsRedaction.patterns", patterns);
  add("vvoc.secretsRedaction.patterns.keywords.*", {
    category: keyword.category,
    caseSensitive: !keyword.pattern.ignoreCase,
  });
  add("vvoc.telegram", {
    enabled: telegram.enabled,
    activityWindowMinutes: telegram.activityWindowMinutes,
    maxTopics: telegram.maxTopics,
  });
  add("vvoc.telegram.settings", telegram.settings);
  add("vvoc.web.search", web.search);
  add("vvoc.web.fetch", web.fetch);
  add("vvoc.plugins", profile.plugins);
  for (const name of PLUGIN_TOGGLE_NAMES) {
    add(`vvoc.plugins.${name}`, { enabled: isPluginEnabled({ plugins: { [name]: {} } }, name) });
  }
  add("vvoc.plugins.context-management", {
    idleCompaction: idle.ok,
    resumeProbability: idle.policy.resumeProbability,
    compactSkillDiscovery: DEFAULT_COMPACT_SKILL_DISCOVERY,
  });
  add("vvoc.plugins.peak-hours", parsePeakHoursEntry({}).entry);
  add("vvoc.plugins.peak-hours.schedules.*.windows.*", window);
  for (const input of [undefined, {}]) {
    const { default: fallback, rules } = parseRoutingConfig(input);
    const routing = {
      default: fallback,
      rules: Object.fromEntries(rules.map(({ pattern, mode }) => [pattern, mode])),
    };
    if (input === undefined) add("vvoc.plugins.edit-routing", { routing });
    else add("vvoc.plugins.edit-routing.routing", routing);
  }
  return defaults;
}

type Node = {
  description?: string;
  default?: unknown;
  $comment?: string;
  properties?: Record<string, Node>;
  items?: Node;
  additionalProperties?: Node | boolean;
  anyOf?: Node[];
};

export function checkSettings(schema: Node): string[] {
  const issues: string[] = [];
  const ajv = new Ajv2020({ strict: false });
  const defaults = runtimeDefaults();
  const reasons = new Set<string>(Object.values(noDefault));
  function visit(node: Node, path: string) {
    for (const [key, field] of Object.entries(node.properties ?? {})) {
      const name = `${path}.${key}`;
      if (!field.description?.trim()) issues.push(`${name}: missing description`);
      if (Object.hasOwn(field, "default")) {
        if (field.$comment !== undefined)
          issues.push(`${name}: choose default or noDefault, not both`);
        if (!ajv.validate(field, field.default))
          issues.push(`${name}: invalid default (${ajv.errorsText()})`);
        if (!defaults.has(name)) issues.push(`${name}: missing runtime default probe`);
        else if (!isDeepStrictEqual(field.default, defaults.get(name)))
          issues.push(`${name}: default differs from runtime`);
      } else if (!reasons.has(field.$comment ?? "")) {
        issues.push(`${name}: provide a default or explicit noDefault reason`);
      } else if (defaults.has(name)) {
        issues.push(`${name}: runtime supplies a default; document it`);
      }
      visit(field, name);
    }
    if (node.items) visit(node.items, `${path}.*`);
    if (typeof node.additionalProperties === "object")
      visit(node.additionalProperties, `${path}.*`);
    for (const branch of node.anyOf ?? []) visit(branch, path);
  }
  visit(schema, "vvoc");
  return issues;
}

export function syncSchema(file: URL, write: boolean) {
  const expected = JSON.stringify(VVOC_CONFIG_SCHEMA, null, 2) + "\n";
  const issues = checkSettings(JSON.parse(expected));
  if (issues.length) throw new Error(issues.join("\n"));
  if (existsSync(file) && readFileSync(file, "utf8") === expected) return;
  if (!write) throw new Error("Stale or missing vvoc schema. Run bun run config:generate.");
  writeFileSync(file, expected);
}

if (import.meta.main) {
  try {
    const [mode, ...extra] = process.argv.slice(2);
    if (extra.length || (mode !== "check" && mode !== "generate"))
      throw new Error("Expected check or generate");
    syncSchema(artifact, mode === "generate");
    console.log("✓ vvoc.json settings, defaults and schema match.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
