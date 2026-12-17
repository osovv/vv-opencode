import { describe, expect, test } from "bun:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseRoutingConfig } from "../plugins/hashline-edit/routing.js";
import { parsePeakHoursEntry } from "./peak-hours.js";
import {
  createDefaultSecretsRedactionConfig,
  createDefaultVvocConfig,
  createGuardianConfig,
  createWebConfig,
  parseVvocConfigText,
  renderVvocConfig,
  validateVvocConfigDocument,
  VVOC_CONFIG_SCHEMA,
  type VvocConfig,
} from "./vvoc-config.js";

const SCHEMA_PATH = join(import.meta.dir, "..", "..", "schemas", "vvoc", "v4.json");

test("compact skill discovery accepts only explicit booleans and stays sparse", () => {
  const config = createDefaultVvocConfig();
  for (const compactSkillDiscovery of [true, false]) {
    const entry = { compactSkillDiscovery };
    config.plugins["context-management"] = entry;
    expect(
      parseVvocConfigText(renderVvocConfig(config), "test").plugins["context-management"],
    ).toEqual(entry);
  }
  for (const compactSkillDiscovery of ["true", 1, null, [], {}]) {
    config.plugins["context-management"] = { compactSkillDiscovery };
    expect(validateVvocConfigDocument(config).length).toBeGreaterThan(0);
  }
});

test("context defaults remain implicit and sparse cache settings round-trip", () => {
  const config = createDefaultVvocConfig();
  expect(config.plugins["context-management"]).toBe(true);
  const entry = {
    enabled: false,
    idleCompaction: true,
    resumeProbability: 0.6,
    cacheTtl: { openai: "30m", "openai/gpt-6.3-astra-fast": "12h", deepseek: false },
  };
  config.plugins["context-management"] = entry;
  expect(
    parseVvocConfigText(renderVvocConfig(config), "test").plugins["context-management"],
  ).toEqual(entry);
  for (const invalid of [
    { idleCompaction: "true" },
    ...["", "0m", "25h", "2ms", "auto", true, 10, null].map((value) => ({
      cacheTtl: { openai: value },
    })),
    ...["", "/bad", "bad/", "bad//model", "spaces here"].map((key) => ({
      cacheTtl: { [key]: "5m" },
    })),
    { resumeProbability: 1.1 },
    { decisionModel: "provider/model" },
    { mode: "warn" },
  ]) {
    config.plugins["context-management"] = invalid;
    expect(validateVvocConfigDocument(config).length).toBeGreaterThan(0);
  }
});

/** Render a fully valid canonical document carrying an arbitrary web value, bypassing normalization. */
function docWithWeb(web: unknown): string {
  return JSON.stringify({ ...createDefaultVvocConfig(), web }, null, 2);
}

/** Render a fully valid canonical document carrying an arbitrary telegram value. */
function docWithTelegram(telegram: unknown): string {
  return JSON.stringify({ ...createDefaultVvocConfig(), telegram }, null, 2);
}

describe("optional telegram section parsing", () => {
  test("a document without a telegram section parses unchanged and renders without telegram", () => {
    const rendered = renderVvocConfig(createDefaultVvocConfig());
    expect(JSON.parse(rendered).telegram).toBeUndefined();
    const parsed = parseVvocConfigText(rendered, "test");
    expect(parsed.telegram).toBeUndefined();
  });

  test("a complete telegram section parses with every field preserved", () => {
    const parsed = parseVvocConfigText(
      docWithTelegram({
        enabled: true,
        botToken: "${TELEGRAM_BOT_TOKEN}",
        allowedUserIds: [42, 1001],
        activityWindowMinutes: 120,
        apiRoot: "https://tg.example.com",
        settings: { showReasoning: true, formatMode: "raw" },
      }),
      "test",
    );
    expect(parsed.telegram).toEqual({
      enabled: true,
      botToken: "${TELEGRAM_BOT_TOKEN}",
      allowedUserIds: [42, 1001],
      activityWindowMinutes: 120,
      apiRoot: "https://tg.example.com",
      settings: { showReasoning: true, formatMode: "raw" },
    });
  });

  test("a minimal telegram section parses with only token and allowlist", () => {
    const parsed = parseVvocConfigText(
      docWithTelegram({ botToken: "123:abc", allowedUserIds: [7] }),
      "test",
    );
    expect(parsed.telegram?.botToken).toBe("123:abc");
    expect(parsed.telegram?.allowedUserIds).toEqual([7]);
    expect(parsed.telegram?.enabled).toBeUndefined();
  });

  test("missing botToken or allowlist is rejected", () => {
    expect(() => parseVvocConfigText(docWithTelegram({ allowedUserIds: [7] }), "test")).toThrow();
    expect(() => parseVvocConfigText(docWithTelegram({ botToken: "123:abc" }), "test")).toThrow();
  });

  test("an empty allowlist, empty token, or non-integer ids are rejected", () => {
    expect(() =>
      parseVvocConfigText(docWithTelegram({ botToken: "123:abc", allowedUserIds: [] }), "test"),
    ).toThrow();
    expect(() =>
      parseVvocConfigText(docWithTelegram({ botToken: "", allowedUserIds: [7] }), "test"),
    ).toThrow();
    expect(() =>
      parseVvocConfigText(docWithTelegram({ botToken: "123:abc", allowedUserIds: ["7"] }), "test"),
    ).toThrow();
  });

  test("apiRoot and proxyUrl together are rejected as mutually exclusive connectivity", () => {
    expect(() =>
      parseVvocConfigText(
        docWithTelegram({
          botToken: "123:abc",
          allowedUserIds: [7],
          apiRoot: "https://tg.example.com",
          proxyUrl: "socks5://127.0.0.1:9050",
        }),
        "test",
      ),
    ).toThrow();
  });

  test("unknown keys, bad formats, and invalid settings are rejected", () => {
    expect(() =>
      parseVvocConfigText(
        docWithTelegram({ botToken: "123:abc", allowedUserIds: [7], bogus: true }),
        "test",
      ),
    ).toThrow();
    expect(() =>
      parseVvocConfigText(
        docWithTelegram({ botToken: "123:abc", allowedUserIds: [7], activityWindowMinutes: 0 }),
        "test",
      ),
    ).toThrow();
    expect(() =>
      parseVvocConfigText(
        docWithTelegram({
          botToken: "123:abc",
          allowedUserIds: [7],
          settings: { formatMode: "html" },
        }),
        "test",
      ),
    ).toThrow();
  });

  test("a telegram section survives a render and reparse round-trip", () => {
    const parsed = parseVvocConfigText(
      docWithTelegram({ botToken: "123:abc", allowedUserIds: [7], activityWindowMinutes: 90 }),
      "test",
    );
    const reparsed = parseVvocConfigText(renderVvocConfig(parsed), "test");
    expect(reparsed.telegram).toEqual(parsed.telegram);
  });
});

describe("telegram schema parity", () => {
  test("embedded TELEGRAM_CONFIG_SCHEMA matches schemas/vvoc/v4.json telegram property", () => {
    const fileSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as {
      properties: Record<string, unknown>;
    };
    expect((VVOC_CONFIG_SCHEMA.properties as Record<string, unknown>).telegram).toEqual(
      fileSchema.properties.telegram,
    );
  });
});

describe("optional web section parsing", () => {
  test("a document without a web section parses unchanged and renders without web", () => {
    const rendered = renderVvocConfig(createDefaultVvocConfig());
    expect(rendered).not.toContain('"web"');
    const parsed = parseVvocConfigText(rendered, "test");
    expect(parsed.web).toBeUndefined();
  });

  test("a full web section with search and fetch providers parses", () => {
    const parsed = parseVvocConfigText(
      docWithWeb({ search: { provider: "brave" }, fetch: { provider: "spider" } }),
      "test",
    );
    expect(parsed.web?.search?.provider).toBe("brave");
    expect(parsed.web?.fetch?.provider).toBe("spider");
  });

  test("a partial web section preserves exactly the given fields", () => {
    const parsed = parseVvocConfigText(docWithWeb({ fetch: { provider: "spider" } }), "test");
    expect(parsed.web?.fetch?.provider).toBe("spider");
    expect(parsed.web?.search).toBeUndefined();
  });

  test("zai search and fetch require and preserve explicit regions", () => {
    const parsed = parseVvocConfigText(
      docWithWeb({
        search: { provider: "zai", region: "international" },
        fetch: { provider: "zai", region: "china" },
      }),
      "test",
    );
    expect(parsed.web?.search).toEqual({ provider: "zai", region: "international" });
    expect(parsed.web?.fetch).toEqual({ provider: "zai", region: "china" });
  });

  test("deepseek search and fetch parse without a region", () => {
    const parsed = parseVvocConfigText(
      docWithWeb({ search: { provider: "deepseek" }, fetch: { provider: "deepseek" } }),
      "test",
    );
    expect(parsed.web?.search).toEqual({ provider: "deepseek" });
    expect(parsed.web?.fetch).toEqual({ provider: "deepseek" });
    expect(
      validateVvocConfigDocument(
        JSON.parse(
          docWithWeb({
            search: { provider: "deepseek" },
            fetch: { provider: "deepseek" },
          }),
        ),
      ).length,
    ).toBe(0);
  });

  test("zai provider without a region is rejected", () => {
    expect(() =>
      parseVvocConfigText(docWithWeb({ search: { provider: "zai" } }), "test"),
    ).toThrow();
    expect(() => parseVvocConfigText(docWithWeb({ fetch: { provider: "zai" } }), "test")).toThrow();
  });

  test("an unknown zai region is rejected", () => {
    expect(() =>
      parseVvocConfigText(docWithWeb({ search: { provider: "zai", region: "global" } }), "test"),
    ).toThrow();
  });

  test("an unknown provider value is rejected with a schema error", () => {
    expect(() =>
      parseVvocConfigText(docWithWeb({ search: { provider: "google" } }), "test"),
    ).toThrow();
    const errors = validateVvocConfigDocument(
      JSON.parse(docWithWeb({ search: { provider: "google" } })),
    );
    expect(errors.length).toBeGreaterThan(0);
  });

  test("an unknown property inside web.search is rejected", () => {
    expect(() =>
      parseVvocConfigText(docWithWeb({ search: { provider: "exa", bogus: true } }), "test"),
    ).toThrow();
  });

  test("an empty apiKey is rejected by the minLength constraint", () => {
    expect(() => parseVvocConfigText(docWithWeb({ search: { apiKey: "" } }), "test")).toThrow();
  });
});

describe("web section rendering and defaults", () => {
  test("renderVvocConfig round-trips a configured apiKey without losing it", () => {
    const config: VvocConfig = {
      ...createDefaultVvocConfig(),
      web: { search: { provider: "exa", apiKey: "sk-test-123" } },
    };
    const rendered = renderVvocConfig(config);
    expect(rendered).toContain("sk-test-123");
    const parsed = parseVvocConfigText(rendered, "test");
    expect(parsed.web?.search?.apiKey).toBe("sk-test-123");
    expect(parsed.web?.search?.provider).toBe("exa");
  });

  test("createDefaultVvocConfig produces no web section", () => {
    expect(createDefaultVvocConfig().web).toBeUndefined();
  });
});

describe("createWebConfig normalization", () => {
  test("returns undefined for absent or empty input", () => {
    expect(createWebConfig(undefined)).toBeUndefined();
    expect(createWebConfig({})).toBeUndefined();
    expect(createWebConfig({ search: {} })).toBeUndefined();
  });

  test("normalizes a populated section and drops empty subsections", () => {
    expect(createWebConfig({ search: { provider: "exa" }, fetch: {} })).toEqual({
      search: { provider: "exa" },
    });
  });

  test("normalizes and renders explicit zai regions", () => {
    const web = createWebConfig({
      search: { provider: "zai", region: "international", apiKey: "search-key" },
      fetch: { provider: "zai", region: "china", apiKey: "fetch-key" },
    });
    expect(web).toEqual({
      search: { provider: "zai", region: "international", apiKey: "search-key" },
      fetch: { provider: "zai", region: "china", apiKey: "fetch-key" },
    });
    const rendered = renderVvocConfig({ ...createDefaultVvocConfig(), web });
    expect(parseVvocConfigText(rendered, "test").web).toEqual(web);
  });
});

describe("guardian decisions", () => {
  test("optional retrospective switch preserves absence and rejects non-booleans", () => {
    const config = createDefaultVvocConfig();
    for (const decisionAnalytics of [undefined, true, false]) {
      const text = renderVvocConfig({ ...config, decisionAnalytics });
      expect(Object.hasOwn(JSON.parse(text), "decisionAnalytics")).toBe(
        decisionAnalytics !== undefined,
      );
      expect(parseVvocConfigText(text, "test").decisionAnalytics).toBe(decisionAnalytics);
    }
    for (const decisionAnalytics of [null, "false", 1])
      expect(validateVvocConfigDocument({ ...config, decisionAnalytics }).length).toBeGreaterThan(
        0,
      );
  });
  test("only the top-level decision selector round-trips, including false", () => {
    const config = createDefaultVvocConfig();
    config.guardian.decisionBackend = "native";
    for (const decisionModel of [undefined, false, "auto", "p/group/m"] as const) {
      config.decisionModel = decisionModel;
      const parsed = parseVvocConfigText(renderVvocConfig(config), "test");
      expect(parsed.decisionModel).toBe(decisionModel);
      expect(parsed.guardian).toEqual(config.guardian);
    }
    for (const decisionModel of [true, "bare", "p/", null, "p//m"])
      expect(validateVvocConfigDocument({ ...config, decisionModel }).length).toBeGreaterThan(0);
    expect(
      validateVvocConfigDocument({
        ...config,
        guardian: { ...config.guardian, decisionModel: "p/m" },
      }).length,
    ).toBeGreaterThan(0);
  });
  test("native threshold round trips without an obsolete provider", () => {
    const config = createDefaultVvocConfig();
    config.guardian = createGuardianConfig({ decisionBackend: "native", lowRiskThreshold: 0.91 });
    expect(parseVvocConfigText(renderVvocConfig(config), "fixture").guardian).toEqual(
      config.guardian,
    );
    for (const fields of [
      { lowRiskThreshold: 2 },
      { decisionBackend: "systemone" },
      { systemone: { lowRiskThreshold: 0.9 } },
    ]) {
      expect(
        validateVvocConfigDocument({ ...config, guardian: { ...config.guardian, ...fields } }),
      ).not.toEqual([]);
    }
    expect(validateVvocConfigDocument({ ...config, systemone: {} })).not.toEqual([]);
  });

  test("createGuardianConfig keeps backend fields absent unless provided", () => {
    expect(createGuardianConfig().decisionBackend).toBeUndefined();
    expect(createGuardianConfig({ decisionBackend: "fast" }).decisionBackend).toBe("fast");
  });
});

test("the published schema matches the runtime contract", () => {
  expect(JSON.parse(readFileSync(SCHEMA_PATH, "utf8"))).toEqual(VVOC_CONFIG_SCHEMA);
});

test("published settings explain each field and suggest valid values", () => {
  const ajv = new Ajv2020({ strict: false });
  function visit(node: Record<string, unknown>, path: string) {
    for (const [key, child] of Object.entries(node.properties ?? {})) {
      expect(child.description?.trim(), `${path}.${key}`).toBeTruthy();
      visit(child, `${path}.${key}`);
    }
    if (Object.hasOwn(node, "default")) {
      expect(ajv.validate(node, node.default), path).toBe(true);
    }
    for (const key of ["items", "additionalProperties"]) {
      const child = node[key];
      if (child && typeof child === "object") visit(child as Record<string, unknown>, `${path}.*`);
    }
    if (Array.isArray(node.anyOf)) node.anyOf.forEach((child) => visit(child, path));
  }
  visit(JSON.parse(readFileSync(SCHEMA_PATH, "utf8")), "vvoc");
});

test("editor and peak-hour hints match sparse settings, not just a fresh install", () => {
  const { plugins } = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")).properties;
  const routing = plugins.properties["edit-routing"].anyOf[1].properties.routing;
  expect(parseRoutingConfig(routing.default)).toEqual(parseRoutingConfig(undefined));
  expect(routing.properties.default.default).toBe(parseRoutingConfig({}).default);
  expect(parseRoutingConfig({ rules: routing.properties.rules.default })).toEqual(
    parseRoutingConfig({}),
  );
  const peak = plugins.properties["peak-hours"].anyOf[1].properties;
  expect({
    enabled: peak.enabled.default,
    mode: peak.mode.default,
    graceActiveSessions: peak.graceActiveSessions.default,
    schedules: peak.schedules.default,
  }).toEqual(parsePeakHoursEntry({}).entry);
});

test("schema defaults describe settings without populating a sparse profile", () => {
  const profile = { ...createDefaultVvocConfig(), plugins: {}, web: { search: {} } };
  const before = structuredClone(profile);
  expect(validateVvocConfigDocument(profile)).toEqual([]);
  expect(profile).toEqual(before);
  const fields = VVOC_CONFIG_SCHEMA.properties;
  expect(fields.roles.default).toEqual(profile.roles);
  expect(fields.guardian.properties.timeoutMs.default).toBe(profile.guardian.timeoutMs);
  expect(fields.secretsRedaction.properties.patterns.properties.builtin.default).toEqual(
    profile.secretsRedaction.patterns.builtin,
  );
  expect(fields.decisionAnalytics.default).toBe(true);
  expect(fields.decisionModel.default).toBe("auto");
  expect(fields.telegram.properties.botToken).not.toHaveProperty("default");
  expect(fields.web.properties.search.properties.apiKey).not.toHaveProperty("default");
});

describe("plugins union parsing and schema", () => {
  function docWithPlugins(plugins: unknown): string {
    return JSON.stringify({ ...createDefaultVvocConfig(), plugins }, null, 2);
  }

  test("boolean plugin entries parse unchanged (backward compatible)", () => {
    const parsed = parseVvocConfigText(
      docWithPlugins({ guardian: false, "edit-routing": true }),
      "test",
    );
    expect(parsed.plugins.guardian).toBe(false);
    expect(parsed.plugins["edit-routing"]).toBe(true);
  });

  test("object plugin entries parse with enabled and routing preserved", () => {
    const parsed = parseVvocConfigText(
      docWithPlugins({
        "edit-routing": {
          enabled: true,
          routing: { default: "hashline_edit", rules: { qwen: "edit" } },
        },
      }),
      "test",
    );
    expect(parsed.plugins["edit-routing"]).toEqual({
      enabled: true,
      routing: { default: "hashline_edit", rules: { qwen: "edit" } },
    });
  });

  test("native and dsh round-trip as defaults and rules, including exact exceptions", () => {
    for (const mode of ["native", "dsh"]) {
      const routing = { default: mode, rules: { family: "edit", "=Family-X": mode } };
      const text = docWithPlugins({ "edit-routing": { routing } });
      expect(parseVvocConfigText(text, "test").plugins["edit-routing"]).toEqual({ routing });
    }
  });

  test("schema rejects blank selectors and inherited mode names", () => {
    for (const routing of [
      { rules: { "=": "native" } },
      { rules: { "=  ": "dsh" } },
      { rules: { " ": "edit" } },
      { default: "constructor" },
      { rules: { glm: "toString" } },
    ]) {
      const document = JSON.parse(docWithPlugins({ "edit-routing": { routing } }));
      expect(validateVvocConfigDocument(document).length).toBeGreaterThan(0);
    }
  });

  test("schema rejects invalid routing modes and unknown routing keys", () => {
    const invalidMode = JSON.parse(
      docWithPlugins({ "edit-routing": { routing: { default: "patch" } } }),
    );
    expect(validateVvocConfigDocument(invalidMode).length).toBeGreaterThan(0);

    const invalidRule = JSON.parse(
      docWithPlugins({ "edit-routing": { routing: { rules: { qwen: "patch" } } } }),
    );
    expect(validateVvocConfigDocument(invalidRule).length).toBeGreaterThan(0);

    const unknownKey = JSON.parse(docWithPlugins({ "edit-routing": { routing: { bogus: true } } }));
    expect(validateVvocConfigDocument(unknownKey).length).toBeGreaterThan(0);

    const nonBoolean = JSON.parse(docWithPlugins({ guardian: "yes" }));
    expect(validateVvocConfigDocument(nonBoolean).length).toBeGreaterThan(0);
  });

  test("schema accepts the object form alongside booleans", () => {
    const valid = JSON.parse(
      docWithPlugins({
        guardian: false,
        "edit-routing": { enabled: true, routing: { default: "hashline_edit" } },
      }),
    );
    expect(validateVvocConfigDocument(valid)).toEqual([]);
  });

  test("one plugin cannot borrow another plugin's schema or an obsolete setting", () => {
    for (const plugins of [
      { "peak-hours": { mode: "warn" } },
      { "edit-routing": { mode: "enforce" } },
      { guardian: { routing: {} } },
      { "edit-routing": { routing: { default: "passthrough" } } },
      { "tool-history-compaction": false },
      { "system-context-injection": true },
      { systemone: false },
    ])
      expect(() => parseVvocConfigText(docWithPlugins(plugins), "fixture")).toThrow();
  });

  test("embedded plugins schema matches schemas/vvoc/v4.json plugins property", () => {
    const fileSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as {
      properties: Record<string, unknown>;
    };
    expect((VVOC_CONFIG_SCHEMA.properties as Record<string, unknown>).plugins).toEqual(
      fileSchema.properties.plugins,
    );
  });

  test("schema accepts a valid peak-hours entry with schedules and weekday windows", () => {
    const valid = JSON.parse(
      docWithPlugins({
        "peak-hours": {
          enabled: true,
          mode: "hard",
          graceActiveSessions: true,
          schedules: {
            deepseek: {
              windows: [
                { start: "01:00", end: "04:00", tz: "UTC" },
                { start: "06:00", end: "10:00" },
              ],
            },
            "z-ai": {
              mode: "soft",
              windows: [{ start: "06:00", end: "10:00", tz: "UTC", days: [1, 2, 3, 4, 5] }],
            },
          },
        },
      }),
    );
    expect(validateVvocConfigDocument(valid)).toEqual([]);
  });

  test("schema rejects malformed peak-hours entries", () => {
    const badTime = JSON.parse(
      docWithPlugins({
        "peak-hours": { schedules: { deepseek: { windows: [{ start: "24:00", end: "04:00" }] } } },
      }),
    );
    expect(validateVvocConfigDocument(badTime).length).toBeGreaterThan(0);

    const badMode = JSON.parse(docWithPlugins({ "peak-hours": { mode: "strict" } }));
    expect(validateVvocConfigDocument(badMode).length).toBeGreaterThan(0);

    const badDays = JSON.parse(
      docWithPlugins({
        "peak-hours": {
          schedules: { qwen: { windows: [{ start: "00:00", end: "9:00", days: [9] }] } },
        },
      }),
    );
    expect(validateVvocConfigDocument(badDays).length).toBeGreaterThan(0);

    const unknownKey = JSON.parse(docWithPlugins({ "peak-hours": { surcharge: true } }));
    expect(validateVvocConfigDocument(unknownKey).length).toBeGreaterThan(0);

    const missingWindows = JSON.parse(
      docWithPlugins({ "peak-hours": { schedules: { deepseek: { mode: "hard" } } } }),
    );
    expect(validateVvocConfigDocument(missingWindows).length).toBeGreaterThan(0);
  });

  test("schema accepts boolean and absent peak-hours entries for backward compatibility", () => {
    const booleanForm = JSON.parse(docWithPlugins({ "peak-hours": false }));
    expect(validateVvocConfigDocument(booleanForm)).toEqual([]);
    const absent = JSON.parse(docWithPlugins({ guardian: true }));
    expect(validateVvocConfigDocument(absent)).toEqual([]);
  });

  test("unknown and retired names are rejected even if disabled", () => {
    for (const name of ["spec-guard", "other-plugin", "hashline-edit"]) {
      expect(() => parseVvocConfigText(docWithPlugins({ [name]: false }), "fixture")).toThrow(name);
    }
  });
});

describe("secrets-redaction section", () => {
  function docWithSecretsRedaction(secretsRedaction: unknown): string {
    return JSON.stringify({ ...createDefaultVvocConfig(), secretsRedaction }, null, 2);
  }

  test("the credential-first default builtin list contains the eight default names", () => {
    const config = createDefaultSecretsRedactionConfig();
    expect(config.patterns.builtin).toEqual([
      "openai_key",
      "anthropic_key",
      "github_token",
      "aws_access_key",
      "stripe_key",
      "syn_key",
      "bearer_auth",
      "jwt",
    ]);
  });

  test("a persisted legacy builtin list round-trips verbatim without implicit repair", () => {
    const legacy = {
      ...createDefaultSecretsRedactionConfig(),
      patterns: {
        keywords: [],
        regex: [],
        builtin: [
          "email",
          "uuid",
          "ipv4",
          "mac",
          "openai_key",
          "anthropic_key",
          "github_token",
          "aws_access_key",
          "stripe_key",
          "bearer_token",
          "bearer_dot",
          "syn_key",
          "hex_token",
        ],
        exclude: [],
      },
    };
    const parsed = parseVvocConfigText(docWithSecretsRedaction(legacy), "test");
    expect(parsed.secretsRedaction.patterns.builtin).toEqual(legacy.patterns.builtin);
  });

  test("keyword rules accept caseSensitive and round-trip the value", () => {
    const parsed = parseVvocConfigText(
      docWithSecretsRedaction({
        ...createDefaultSecretsRedactionConfig(),
        patterns: {
          keywords: [
            { value: "TenantLiveSecret", category: "WEB_API_KEY", caseSensitive: true },
            { value: "legacy-key" },
          ],
          regex: [],
          builtin: ["openai_key"],
          exclude: [],
        },
      }),
      "test",
    );
    expect(parsed.secretsRedaction.patterns.keywords[0]).toEqual({
      value: "TenantLiveSecret",
      category: "WEB_API_KEY",
      caseSensitive: true,
    });
    // The default stays case-insensitive: caseSensitive is omitted.
    expect(parsed.secretsRedaction.patterns.keywords[1]).toEqual({ value: "legacy-key" });

    const rendered = renderVvocConfig(parsed);
    const reparsed = parseVvocConfigText(rendered, "test");
    expect(reparsed.secretsRedaction.patterns.keywords[0]!.caseSensitive).toBe(true);
  });

  test("unknown keyword-rule keys are rejected by the schema", () => {
    const invalid = JSON.parse(
      docWithSecretsRedaction({
        ...createDefaultSecretsRedactionConfig(),
        patterns: {
          keywords: [{ value: "k", caseInsensitive: true }],
          regex: [],
          builtin: [],
          exclude: [],
        },
      }),
    );
    expect(validateVvocConfigDocument(invalid).length).toBeGreaterThan(0);
  });

  test("embedded secretsRedaction schema matches schemas/vvoc/v4.json", () => {
    const fileSchema = JSON.parse(readFileSync(SCHEMA_PATH, "utf8")) as {
      properties: Record<string, unknown>;
    };
    expect((VVOC_CONFIG_SCHEMA.properties as Record<string, unknown>).secretsRedaction).toEqual(
      fileSchema.properties.secretsRedaction,
    );
  });
});
