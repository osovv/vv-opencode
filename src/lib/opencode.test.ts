// FILE: src/lib/opencode.test.ts
// VERSION: 1.6.0
// START_MODULE_CONTRACT
//   INVARIANT: New profiles materialize routing under edit-routing, not the legacy tool-derived name.
//   PURPOSE: Verify the stable OpenCode 2.x window from 2.5.1, scoped setup, current native agent inventory, global plugin defaults and selector precedence, external skill registration, asset ownership and idempotent sync of sparse cache overrides and legacy settings.
//   SCOPE: Runtime/TUI plugin specifier writes and legacy migration, OpenCode host compatibility, role-reference OpenCode defaults/agent/tool rewrites, managed prompt/skill scaffolding and complete native and legacy controller delivery, canonical vvoc schema v3 writes, strict pre-role schema rejection, inspection, and scope-aware path resolution behavior. Preserve external skills and native setup boundaries.
//   DEPENDS: [bun:test, jsonc-parser, src/lib/opencode.ts, src/lib/managed-agents.ts, src/lib/opencode/shared-utils.ts]
//   LINKS: [M-CLI-CONFIG, V-M-CLI-CONFIG]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   exists - Checks whether a fixture path exists.
//   expectControllerBody - Compares managed Markdown after frontmatter to the current controller body.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-001 - Check fresh profile routing defaults.]
//   PREVIOUS: [C-AUTOMATIC-CACHE-POLICY T-002 - Preserve disabled routes and reject invalid TTLs before sync writes.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import { Config as NativeConfig } from "@opencode/schema/config";
import { ConfigAgent as NativeConfigAgent } from "@opencode/schema/config/agent";
import { ConfigPlugin as NativeConfigPlugin } from "@opencode/schema/config/plugin";
import { link, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parse } from "jsonc-parser";
import {
  getManagedNativeAgentFrontmatter,
  loadManagedAgentPromptTemplate,
} from "./managed-agents.js";
import { stripMarkdownFrontmatter } from "./opencode/shared-utils.js";
import {
  OPENCODE_SCHEMA_URL,
  MIN_SUPPORTED_OPENCODE_VERSION,
  MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE,
  SUPPORTED_OPENCODE_VERSION_RANGE,
  PACKAGE_NAME,
  ensureManagedAgentRegistrationsConfigText,
  ensurePackageConfigText,
  ensurePackageInstalled,
  ensureProviderBaseUrlConfigText,
  installManagedAgentPrompts,
  installManagedSkillFiles,
  installVvocConfig,
  inspectInstallation,
  inspectOpenCodeRuntime,
  assertSupportedOpenCodeRuntime,
  isSupportedOpenCodeVersion,
  parseGuardianConfigText,
  readManagedAgentModels,
  readOpenCodeAgentModel,
  readOpenCodeDefaultModel,
  readVvocConfig,
  renderGuardianConfig,
  resolvePaths,
  syncManagedAgentPrompts,
  syncManagedAgentRegistrations,
  syncManagedSkillFiles,
  syncVvocConfig,
  writeGuardianConfig,
  writeManagedAgentModel,
  writeOpenCodeAgentModel,
  writeOpenCodeDefaultModel,
  writeProviderBaseUrl,
  writeOpenCodeProviderObject,
} from "./opencode.js";
import {
  materializeHashlineEditEntry,
  materializeToolHistoryCompactionEntry,
  materializePeakHoursEntry,
} from "./plugin-toggle-config.js";
import {
  createDefaultVvocConfig,
  parseVvocConfigText,
  renderVvocConfig,
  VVOC_CONFIG_SCHEMA_URL,
} from "./vvoc-config.js";

describe("ensurePackageConfigText", () => {
  test("creates a new config when none exists", () => {
    const output = ensurePackageConfigText(undefined, `${PACKAGE_NAME}@0.2.3`);
    const parsed = parse(output) as { $schema?: string; plugins?: unknown[] };

    expect(parsed.$schema).toBe(OPENCODE_SCHEMA_URL);
    expect(parsed.plugins).toEqual([{ package: `${PACKAGE_NAME}@0.2.3` }]);
  });

  test("preserves comments while appending the plugin", () => {
    const input = `{
  // existing plugin comment
  "plugins": ["foo"]
}\n`;
    const output = ensurePackageConfigText(input, `${PACKAGE_NAME}@0.2.3`);
    const parsed = parse(output) as { plugins?: unknown[] };

    expect(output).toContain("// existing plugin comment");
    expect(parsed.plugins).toEqual(["foo", { package: `${PACKAGE_NAME}@0.2.3` }]);
  });

  test("upgrades bare or old pinned package entries to the requested version", () => {
    const input = `{
  "plugins": ["foo", "${PACKAGE_NAME}", "${PACKAGE_NAME}@0.2.2"]
}\n`;
    const output = ensurePackageConfigText(input, `${PACKAGE_NAME}@0.2.3`);
    const parsed = parse(output) as { plugins?: unknown[] };

    expect(parsed.plugins).toEqual(["foo", { package: `${PACKAGE_NAME}@0.2.3` }]);
  });
});

describe("ensurePackageConfigText native plugins", () => {
  test("global defaults respect exact selectors, object entries, re-enabling and namespace boundaries", () => {
    const entries = [
      "-opencode.prompt.identity",
      "opencode.prompt.identity",
      { package: "opencode.tool.image-generate", options: { keep: true } },
      "-opencode.tool.video-generate",
      "opencode.tool.automation.extra",
      "opencode.tools.*",
      { package: PACKAGE_NAME, options: { custom: true } },
    ];
    const input = `{"plugins": ${JSON.stringify(entries).replace("[", "[\n // keep user preferences\n")}}`;
    const output = ensurePackageConfigText(input, PACKAGE_NAME, { scope: "global" });
    expect(output).toContain("// keep user preferences");
    expect(parse(output).plugins).toEqual([
      ...entries,
      "-opencode.tool.automation",
      "-opencode.tool.classify",
    ]);
    expect(ensurePackageConfigText(output, PACKAGE_NAME, { scope: "global" })).toBe(output);
    expect(
      parse(ensurePackageConfigText(input, PACKAGE_NAME, { scope: "project" })).plugins,
    ).toEqual(entries);
  });

  test("global setup preserves positive and negative wildcard choices", () => {
    for (const selector of ["*", "-*", "opencode.*", "-opencode.*", { package: "opencode.*" }]) {
      const input = JSON.stringify({ plugins: [selector] });
      expect(
        parse(ensurePackageConfigText(input, PACKAGE_NAME, { scope: "global" })).plugins,
      ).toEqual([selector, { package: PACKAGE_NAME }]);
    }
    const input = JSON.stringify({ plugins: ["opencode.tool.*"] });
    expect(
      parse(ensurePackageConfigText(input, PACKAGE_NAME, { scope: "global" })).plugins,
    ).toEqual(["opencode.tool.*", { package: PACKAGE_NAME }, "-opencode.prompt.identity"]);
  });

  test("preserves string entries, object options, and removal directives", () => {
    const input = `{
  // preserve theme
  "theme": "catppuccin",
  "plugins": [
    "other-plugin",
    { "package": "needs-options", "options": { "mode": "compact" } },
    { "package": "${PACKAGE_NAME}@0.9.0", "options": { "keep": true } },
    "-remove-me"
  ]
}\n`;
    const output = ensurePackageConfigText(input, `${PACKAGE_NAME}@0.2.3`);
    const parsed = parse(output) as { theme?: string; plugins?: unknown[] };

    expect(output).toContain("// preserve theme");
    expect(parsed.theme).toBe("catppuccin");
    expect(parsed.plugins).toEqual([
      "other-plugin",
      { package: "needs-options", options: { mode: "compact" } },
      { package: `${PACKAGE_NAME}@0.2.3`, options: { keep: true } },
      "-remove-me",
    ]);
    expect(ensurePackageConfigText(output, `${PACKAGE_NAME}@0.2.3`)).toBe(output);
  });

  test("rejects malformed plugin entries instead of rewriting user config", () => {
    expect(() => ensurePackageConfigText('{ "plugins": [["broken"]] }\n')).toThrow(
      'expected "plugins[0]"',
    );
  });

  test("refuses conflicting managed plugin entries instead of dropping options", () => {
    const input = `{
  "plugins": [
    { "package": "${PACKAGE_NAME}@0.9.0", "options": { "keep": true } },
    { "package": "${PACKAGE_NAME}@1.0.0", "options": { "other": true } }
  ]
}\n`;
    expect(() => ensurePackageConfigText(input, `${PACKAGE_NAME}@0.2.3`)).toThrow(
      "conflicting managed plugin entries",
    );
  });
});

describe("OpenCode runtime compatibility", () => {
  test("exports the major-bounded supported window", () => {
    expect(MIN_SUPPORTED_OPENCODE_VERSION).toBe("2.5.1");
    expect(MAX_SUPPORTED_OPENCODE_VERSION_EXCLUSIVE).toBe("3.0.0");
    expect(SUPPORTED_OPENCODE_VERSION_RANGE).toBe(">=2.5.1 <3.0.0");
    expect(isSupportedOpenCodeVersion("2.5.1")).toBe(true);
    expect(isSupportedOpenCodeVersion("v2.5.2")).toBe(true);
  });

  test("rejects older, next-major, prerelease, and malformed versions", () => {
    expect(isSupportedOpenCodeVersion("2.5.0")).toBe(false);
    expect(isSupportedOpenCodeVersion("2.2.5")).toBe(false);
    expect(isSupportedOpenCodeVersion("1.18.33")).toBe(false);
    expect(isSupportedOpenCodeVersion("3.0.0")).toBe(false);
    expect(isSupportedOpenCodeVersion("2.5.1-beta.1")).toBe(false);
    expect(isSupportedOpenCodeVersion("2.5.1-rc.1")).toBe(false);
    expect(isSupportedOpenCodeVersion("latest")).toBe(false);
  });

  test("inspects supported, tolerated, and unsupported command output deterministically", async () => {
    const verified = await inspectOpenCodeRuntime(async () => ({
      exitCode: 0,
      stdout: "v2.5.1\n",
      stderr: "",
    }));
    const tolerated = await inspectOpenCodeRuntime(async () => ({
      exitCode: 0,
      stdout: "2.5.2\n",
      stderr: "",
    }));
    const older = await inspectOpenCodeRuntime(async () => ({
      exitCode: 0,
      stdout: "1.18.33\n",
      stderr: "",
    }));
    const nextMajor = await inspectOpenCodeRuntime(async () => ({
      exitCode: 0,
      stdout: "3.0.0\n",
      stderr: "",
    }));
    const prerelease = await inspectOpenCodeRuntime(async () => ({
      exitCode: 0,
      stdout: "2.5.1-rc.1\n",
      stderr: "",
    }));

    expect(verified.versionSupported).toBe(true);
    expect(verified.support).toBe("verified");
    expect(verified.verifiedHosts).toContain("2.5.1");
    expect(tolerated.versionSupported).toBe(true);
    expect(tolerated.support).toBe("tolerated");
    expect(older.versionSupported).toBe(false);
    expect(older.support).toBe("unsupported");
    expect(nextMajor.versionSupported).toBe(false);
    expect(prerelease.versionSupported).toBe(false);
  });

  test("assertSupportedOpenCodeRuntime refuses out-of-window and unavailable hosts", async () => {
    const supported = await assertSupportedOpenCodeRuntime(async () => ({
      version: "2.5.1",
      supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
      versionSupported: true,
      support: "verified",
      verifiedHosts: ["2.5.1"],
    }));
    expect(supported.version).toBe("2.5.1");

    await expect(
      assertSupportedOpenCodeRuntime(async () => ({
        version: "1.18.33",
        supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
        versionSupported: false,
        support: "unsupported",
        verifiedHosts: ["2.5.1"],
      })),
    ).rejects.toThrow("OpenCode 1.18.33 is not supported");
    await expect(
      assertSupportedOpenCodeRuntime(async () => ({
        version: "3.0.0",
        supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
        versionSupported: false,
        support: "unsupported",
        verifiedHosts: ["2.5.1"],
      })),
    ).rejects.toThrow("OpenCode 3.0.0 is not supported");
    await expect(
      assertSupportedOpenCodeRuntime(async () => ({
        supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
        verifiedHosts: ["2.5.1"],
        error: "opencode --version failed: ENOENT",
      })),
    ).rejects.toThrow("OpenCode host is not verifiable");
  });
});

describe("guardian config helpers", () => {
  test("round-trips managed guardian config values", () => {
    const output = renderGuardianConfig({
      timeoutMs: 12_345,
      approvalRiskThreshold: 55,
      reviewToastDurationMs: 6_789,
    });
    const parsed = parseGuardianConfigText(output, "test guardian config");

    expect(parsed).toEqual({
      timeoutMs: 12_345,
      approvalRiskThreshold: 55,
      reviewToastDurationMs: 6_789,
    });
  });
});

describe("managed native agent registration", () => {
  test("creates native default_agent and skills registration without V1 fields", async () => {
    const paths = await resolvePaths({
      scope: "global",
      cwd: "/workspace/project",
      configDir: "/tmp/vvoc-config-home",
    });

    const output = ensureManagedAgentRegistrationsConfigText(undefined, paths);
    const parsed = parse(output) as {
      model?: string;
      small_model?: string;
      default_agent?: string;
      tools?: unknown;
      agent?: unknown;
      plugins?: unknown;
      skills?: string[];
    };

    expect(parsed.model).toBeUndefined();
    expect(parsed.small_model).toBeUndefined();
    expect(parsed.tools).toBeUndefined();
    expect(parsed.agent).toBeUndefined();
    expect(parsed.default_agent).toBe("vv-controller");
    expect(parsed.skills).toEqual(["/tmp/vvoc-config-home/vvoc/skills"]);
  });

  test("preserves comments and unrelated native fields while adding skills", async () => {
    const paths = await resolvePaths({
      scope: "project",
      cwd: "/workspace/project",
      configDir: "/tmp/vvoc-config-home",
    });

    const input = `{
  // keep root note
  "model": "openai/gpt-5",
  "skills": ["./custom-skills"],
  "plugins": [
    // keep plugin note
    "other-plugin"
  ]
}\n`;
    const output = ensureManagedAgentRegistrationsConfigText(input, paths);
    const parsed = parse(output) as {
      model?: string;
      skills?: string[];
      plugins?: unknown[];
    };

    expect(output).toContain("// keep root note");
    expect(output).toContain("// keep plugin note");
    expect(parsed.model).toBe("openai/gpt-5");
    expect(parsed.skills).toEqual(["./custom-skills", ".vvoc/skills"]);
    expect(parsed.plugins).toEqual(["other-plugin"]);
    expect(ensureManagedAgentRegistrationsConfigText(output, paths)).toBe(output);
  });

  test("deduplicates skills roots that resolve to the managed directory", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-skills-dedupe-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      const managed = join(configHome, "vvoc", "skills");
      const input = JSON.stringify(
        { skills: ["../vvoc/skills", "./custom-skills", managed] },
        null,
        2,
      );

      const output = ensureManagedAgentRegistrationsConfigText(input, paths);
      const parsed = parse(output) as { skills?: string[] };
      expect(parsed.skills).toEqual(["../vvoc/skills", "./custom-skills"]);
      expect(ensureManagedAgentRegistrationsConfigText(output, paths)).toBe(output);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("a linked managed root never claims a user's external registration", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "vvoc-linked-skills-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd });
      const external = join(cwd, "third-party");
      await mkdir(external);
      await mkdir(paths.vvocBaseDir);
      await symlink(external, paths.managedSkillsDirPath);
      for (const skills of [[external, ".vvoc/skills"], [".vvoc/skills", external], [external]]) {
        const next = ensureManagedAgentRegistrationsConfigText(JSON.stringify({ skills }), paths);
        expect(JSON.parse(next).skills).toEqual(skills);
        expect(ensureManagedAgentRegistrationsConfigText(next, paths)).toBe(next);
      }
      await rm(paths.managedSkillsDirPath);
      const fixed = ensureManagedAgentRegistrationsConfigText(
        JSON.stringify({ skills: [external] }),
        paths,
      );
      expect(JSON.parse(fixed).skills).toEqual([external, ".vvoc/skills"]);
    } finally {
      await rm(cwd, { force: true, recursive: true });
    }
  });

  test("refuses a V1-shaped document before any mutation", async () => {
    const paths = await resolvePaths({
      scope: "global",
      cwd: "/workspace/project",
      configDir: "/tmp/vvoc-config-home",
    });

    expect(() =>
      ensureManagedAgentRegistrationsConfigText('{ "agent": { "explore": {} } }\n', paths),
    ).toThrow('unsupported V1 field "agent"');
    expect(() => ensureManagedAgentRegistrationsConfigText('{ "plugin": ["x"] }\n', paths)).toThrow(
      'unsupported V1 field "plugin"',
    );
  });

  test("writes native discovered agent markdown with native frontmatter only", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-native-agent-files-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await installManagedAgentPrompts(paths, { force: true });

      const reviewer = await readFile(join(paths.managedAgentsDirPath, "vv-reviewer.md"), "utf8");
      expect(reviewer).toContain("mode: subagent");
      expect(reviewer).toContain("permissions:");
      expect(reviewer).toContain('action: "edit"');
      expect(reviewer).not.toContain("prompt:");
      expect(reviewer).toContain("Managed by vvoc");

      const guardian = await readFile(join(paths.managedAgentsDirPath, "guardian.md"), "utf8");
      expect(guardian).toContain("hidden: true");
      expect(guardian).toContain("steps: 2");
      expect(guardian).not.toContain("permission:");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("canonical vvoc config helpers", () => {
  test("ships a versioned schema file at the canonical hosted URL", async () => {
    const schemaText = await readFile(
      new URL("../../schemas/vvoc/v3.json", import.meta.url),
      "utf8",
    );
    const schema = JSON.parse(schemaText) as {
      $id?: string;
      plugins?: unknown;
      required?: string[];
      properties?: {
        version?: { const?: number };
        plugins?: unknown;
        orchestration?: unknown;
        presets?: {
          additionalProperties?: {
            properties?: { orchestration?: unknown };
          };
        };
      };
    };

    expect(schema.$id).toBe(VVOC_CONFIG_SCHEMA_URL);
    expect(schema.properties?.version?.const).toBe(3);
    expect(schema.required).toContain("plugins");
    expect(schema.required).not.toContain("orchestration");
    expect(schema.properties?.plugins).toBeDefined();
    expect(schema.properties?.orchestration).toBeUndefined();
    expect(
      schema.properties?.presets?.additionalProperties?.properties?.orchestration,
    ).toBeUndefined();
    expect(schema.plugins).toBeUndefined();
  });

  test("rendered default vvoc config validates against runtime and published schemas", async () => {
    const rendered = renderVvocConfig(createDefaultVvocConfig());
    expect(() => parseVvocConfigText(rendered, "rendered vvoc config")).not.toThrow();

    const publishedSchema = JSON.parse(
      await readFile(new URL("../../schemas/vvoc/v3.json", import.meta.url), "utf8"),
    ) as Record<string, unknown>;
    const ajv = new Ajv2020({ allErrors: true, strict: false });
    const validate = ajv.compile(publishedSchema);
    const valid = validate(JSON.parse(rendered));
    const renderedConfig = JSON.parse(rendered) as ReturnType<typeof createDefaultVvocConfig>;

    expect(validate.errors ?? []).toEqual([]);
    expect(valid).toBe(true);
    expect(renderedConfig).not.toHaveProperty("orchestration");
    expect(renderedConfig.presets["vv-codex"]).not.toHaveProperty("orchestration");
    expect(renderedConfig.presets["vv-deepseek"]).not.toHaveProperty("orchestration");
  });

  test("a v3 config that still carries orchestration sections fails loudly", () => {
    const legacy = createDefaultVvocConfig() as ReturnType<typeof createDefaultVvocConfig> &
      Record<string, unknown>;
    legacy.orchestration = { profile: "balanced" };
    const legacyPresets = legacy.presets as unknown as Record<string, Record<string, unknown>>;
    legacyPresets["vv-codex"] = {
      ...legacyPresets["vv-codex"],
      orchestration: { profile: "single-session" },
    };

    expect(() => parseVvocConfigText(JSON.stringify(legacy), "legacy v3 config")).toThrow(
      /orchestration/,
    );
  });

  test("parseVvocConfigText rejects old, incomplete, and old-field documents", () => {
    const current = createDefaultVvocConfig();
    const withoutVersion = { ...current } as Record<string, unknown>;
    delete withoutVersion.version;
    const withoutPlugins = { ...current } as Record<string, unknown>;
    delete withoutPlugins.plugins;

    const invalidDocuments: Array<[string, Record<string, unknown>]> = [
      ["version 1", { ...current, version: 1 }],
      ["version 2", { ...current, version: 2 }],
      ["missing version", withoutVersion],
      ["missing plugins", withoutPlugins],
      [
        "old secretsRedaction.enabled",
        {
          ...current,
          secretsRedaction: {
            ...current.secretsRedaction,
            enabled: false,
          },
        },
      ],
    ];

    for (const [label, document] of invalidDocuments) {
      expect(() => parseVvocConfigText(JSON.stringify(document), label)).toThrow();
    }
  });

  test("fresh install creates schema v3 vvoc config and pins package in plugin array", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-fresh-install-v3-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      const pluginResult = await ensurePackageInstalled(paths);
      const registrationResult = await syncManagedAgentRegistrations(paths);
      const vvocResult = await installVvocConfig(paths);

      expect(pluginResult.changed).toBe(true);
      expect(registrationResult.changed).toBe(true);
      expect(vvocResult.action).toBe("created");

      const openCodeConfig = parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        plugins?: Array<string | { package: string }>;
        model?: string;
        small_model?: string;
        default_agent?: string;
        tools?: unknown;
        agent?: unknown;
        skills?: string[];
      };
      const vvocConfig = await readVvocConfig(paths);

      expect(
        openCodeConfig.plugins?.some((entry) =>
          typeof entry === "string"
            ? entry.startsWith(`${PACKAGE_NAME}@`)
            : entry.package.startsWith(`${PACKAGE_NAME}@`),
        ),
      ).toBe(true);
      expect(openCodeConfig.model).toBeUndefined();
      expect(openCodeConfig.small_model).toBeUndefined();
      expect(openCodeConfig.default_agent).toBe("vv-controller");
      expect(openCodeConfig.tools).toBeUndefined();
      expect(openCodeConfig.agent).toBeUndefined();
      expect(openCodeConfig.skills).toContain(join(configHome, "vvoc", "skills"));

      expect(vvocConfig?.version).toBe(3);
      expect(vvocConfig?.$schema).toBe(VVOC_CONFIG_SCHEMA_URL);
      expect(vvocConfig?.roles.default).toBeDefined();
      expect(vvocConfig?.roles.smart).toBeDefined();
      expect(vvocConfig?.roles.fast).toBeDefined();
      expect(vvocConfig?.roles.reviewer).toBeDefined();
      expect(vvocConfig).not.toHaveProperty("orchestration");
      expect(Object.keys(vvocConfig?.presets ?? {})).toEqual([
        "vv-codex",
        "vv-zai",
        "vv-deepseek",
        "vv-alibaba",
        "vv-osovv-ds",
        "vv-osovv-mimo",
        "vv-osovv-zai",
        "vv-osovv-qwen",
        "vv-astra-solo",
        "vv-astra-workers",
      ]);
      expect(vvocConfig?.presets["vv-codex"]).not.toHaveProperty("orchestration");
      expect(vvocConfig?.presets["vv-zai"]).not.toHaveProperty("orchestration");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("syncVvocConfig preserves unrelated sections, restores drifted vv-deepseek, and keeps custom presets", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-v3-preset-refresh-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      await mkdir(join(configHome, "vvoc"), { recursive: true });
      await writeFile(
        paths.vvocConfigPath,
        JSON.stringify(
          {
            ...createDefaultVvocConfig(),
            guardian: {
              ...createDefaultVvocConfig().guardian,
              model: "openai/gpt-5.4",
              timeoutMs: 12_345,
            },
            roles: {
              ...createDefaultVvocConfig().roles,
              custom: "openai/gpt-5.4-mini",
            },
            presets: {
              "vv-deepseek": {
                description: "user drifted managed preset",
                agents: {
                  default: "openai/gpt-5",
                },
              },
              custom: {
                description: "user preset",
                agents: {
                  custom: "openai/gpt-5.4-mini",
                },
              },
            },
            plugins: {
              ...createDefaultVvocConfig().plugins,
              "secrets-redaction": false,
            },
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      const driftedBeforeSync = JSON.parse(
        await readFile(paths.vvocConfigPath, "utf8"),
      ) as ReturnType<typeof createDefaultVvocConfig>;
      expect(driftedBeforeSync.presets["vv-deepseek"]?.description).toBe(
        "user drifted managed preset",
      );
      expect(driftedBeforeSync.presets["vv-deepseek"]?.agents.default).toBe("openai/gpt-5");

      const syncResult = await syncVvocConfig(paths);
      expect(syncResult.action).toBe("updated");

      const synced = await readVvocConfig(paths);
      expect(synced?.guardian.model).toBe("openai/gpt-5.4");
      expect(synced?.guardian.timeoutMs).toBe(12_345);
      expect(synced?.roles.custom).toBe("openai/gpt-5.4-mini");
      expect(synced).not.toHaveProperty("orchestration");
      expect(synced?.presets.custom?.agents.custom).toBe("openai/gpt-5.4-mini");
      expect(synced?.presets.custom?.description).toBe("user preset");
      expect(synced?.presets.custom).not.toHaveProperty("orchestration");
      expect(synced?.presets["vv-deepseek"]?.description).toBe(
        "Starter DeepSeek role assignments for built-in vvoc roles.",
      );
      expect(synced?.presets["vv-deepseek"]?.agents.default).toBe("deepseek/deepseek-flash#max");
      expect(synced?.presets["vv-deepseek"]?.agents.fast).toBe("deepseek/deepseek-flash#max");
      expect(synced?.presets["vv-deepseek"]).not.toHaveProperty("orchestration");
      expect(synced?.presets["vv-zai"]?.agents.default).toBe("zai-coding-plan/glm-5.3-flash#max");
      expect(synced?.plugins["secrets-redaction"]).toBe(false);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("syncVvocConfig preserves retired saved presets, custom presets, and active roles", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-retired-presets-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      const defaults = createDefaultVvocConfig();
      const retiredPresets = {
        "vv-osovv-sol": {
          description: "saved retired sol preset",
          agents: {
            default: "deepseek/deepseek-v4-flash",
            smart: "openai/gpt-5.6-sol#xhigh",
          },
        },
        "vv-osovv-flash": {
          description: "saved retired flash preset",
          agents: { default: "deepseek/deepseek-v4-flash" },
        },
        "vv-osovv-kimi": {
          description: "saved retired kimi preset",
          agents: {
            default: "deepseek/deepseek-v4-flash",
            smart: "kimi-for-coding/vv-kimi-k3-max",
          },
        },
      } as const;
      const savedConfig = {
        ...defaults,
        roles: {
          ...defaults.roles,
          default: "deepseek/deepseek-v4-flash",
          custom: "openai/gpt-5.4-mini",
        },
        presets: {
          ...defaults.presets,
          ...retiredPresets,
          custom: {
            description: "user preset",
            agents: { custom: "openai/gpt-5.4-mini" },
          },
        },
      };

      await mkdir(join(configHome, "vvoc"), { recursive: true });
      await writeFile(paths.vvocConfigPath, `${JSON.stringify(savedConfig, null, 2)}\n`, "utf8");

      const first = await syncVvocConfig(paths);
      expect(first.action).toBe("updated");
      const firstText = await readFile(paths.vvocConfigPath, "utf8");
      expect(firstText).toContain("vv-osovv-sol");
      expect(firstText).toContain("vv-osovv-flash");
      expect(firstText).toContain("vv-osovv-kimi");
      const synced = JSON.parse(firstText) as ReturnType<typeof createDefaultVvocConfig>;

      expect(synced.presets["vv-osovv-sol"]).toEqual(retiredPresets["vv-osovv-sol"]);
      expect(synced.presets["vv-osovv-flash"]).toEqual(retiredPresets["vv-osovv-flash"]);
      expect(synced.presets["vv-osovv-kimi"]).toEqual(retiredPresets["vv-osovv-kimi"]);
      expect(synced.presets.custom).toEqual({
        description: "user preset",
        agents: { custom: "openai/gpt-5.4-mini" },
      });
      expect(synced.roles.default).toBe("deepseek/deepseek-v4-flash");
      expect(synced.roles.custom).toBe("openai/gpt-5.4-mini");
      expect(synced).not.toHaveProperty("orchestration");
      expect(synced.presets["vv-osovv-ds"]).toBeDefined();
      expect(synced.presets["vv-osovv-zai"]).toBeDefined();
      expect(synced.presets["vv-zai"]?.agents.default).toBe("zai-coding-plan/glm-5.3-flash#max");

      // The first write materializes boolean plugin toggles into objects; the
      // next writes must then settle to byte-identical output.
      await syncVvocConfig(paths);
      const settledText = await readFile(paths.vvocConfigPath, "utf8");
      const repeated = await syncVvocConfig(paths);
      expect(repeated.action).toBe("kept");
      expect(await readFile(paths.vvocConfigPath, "utf8")).toBe(settledText);
      const settled = JSON.parse(settledText) as ReturnType<typeof createDefaultVvocConfig>;
      expect(settled.presets["vv-osovv-sol"]).toEqual(retiredPresets["vv-osovv-sol"]);
      expect(settled.presets.custom).toEqual(synced.presets.custom);
      expect(settled.roles.default).toBe("deepseek/deepseek-v4-flash");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("readVvocConfig returns undefined only when absent and sync creates canonical config", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-strict-absent-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      expect(await readVvocConfig(paths)).toBeUndefined();
      const syncResult = await syncVvocConfig(paths);
      expect(syncResult.action).toBe("created");
      const created = await readVvocConfig(paths);
      expect(created?.version).toBe(3);
      const expectedPlugins = { ...createDefaultVvocConfig().plugins };
      expectedPlugins["edit-routing"] = materializeHashlineEditEntry(true);
      expectedPlugins["tool-history-compaction"] = materializeToolHistoryCompactionEntry(true);
      expectedPlugins["peak-hours"] = materializePeakHoursEntry(true);
      expect(created?.plugins).toEqual(expectedPlugins);
      expect(created?.plugins["context-management"]).toBe(true);
      const settings = {
        enabled: false,
        idleCompaction: false,
        resumeProbability: 0.3,
        cacheTtl: { openai: "30m", "openai/gpt-6.3-astra": false },
      };
      const custom = createDefaultVvocConfig();
      custom.plugins["context-management"] = settings;
      custom.plugins["tool-history-compaction"] = { enabled: true, protectRecentMessages: 17 };
      await writeFile(paths.vvocConfigPath, JSON.stringify(custom));
      await syncVvocConfig(paths);
      const synced = await readVvocConfig(paths);
      expect(synced?.plugins["context-management"]).toEqual(settings);
      expect(synced?.plugins["tool-history-compaction"]).toMatchObject({
        protectRecentMessages: 17,
      });
      expect((await syncVvocConfig(paths)).action).toBe("kept");
      settings.cacheTtl.openai = "0m";
      const broken = JSON.stringify(custom);
      await writeFile(paths.vvocConfigPath, broken);
      await expect(syncVvocConfig(paths)).rejects.toThrow();
      expect(await readFile(paths.vvocConfigPath, "utf8")).toBe(broken);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("strict reads and sync reject unsupported pre-role vvoc schemas without rewriting", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-v2-reject-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(join(configHome, "vvoc"), { recursive: true });

      await writeFile(
        paths.vvocConfigPath,
        JSON.stringify(
          {
            $schema: "https://cdn.jsdelivr.net/npm/@osovv/vv-opencode@0.30.0/schemas/vvoc/v2.json",
            version: 2,
            guardian: {
              timeoutMs: 12345,
              approvalRiskThreshold: 70,
              reviewToastDurationMs: 54321,
            },
            secretsRedaction: createDefaultVvocConfig().secretsRedaction,
            presets: createDefaultVvocConfig().presets,
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      const originalText = await readFile(paths.vvocConfigPath, "utf8");

      await expect(readVvocConfig(paths)).rejects.toThrow();
      await expect(syncVvocConfig(paths)).rejects.toThrow();
      expect(await readFile(paths.vvocConfigPath, "utf8")).toBe(originalText);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("writeGuardianConfig rejects invalid existing vvoc config without rewriting", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-guardian-invalid-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(join(configHome, "vvoc"), { recursive: true });
      const invalidText =
        JSON.stringify({ ...createDefaultVvocConfig(), plugins: undefined }) + "\n";
      await writeFile(paths.vvocConfigPath, invalidText, "utf8");

      await expect(writeGuardianConfig(paths, { timeoutMs: 12_345 })).rejects.toThrow();
      expect(await readFile(paths.vvocConfigPath, "utf8")).toBe(invalidText);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("managed prompt install", () => {
  test("writes managed prompt files and keeps project-scope prompt refs", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-agents-"));

    try {
      const paths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
      });

      const promptResults = await installManagedAgentPrompts(paths, { force: true });
      expect(promptResults).toHaveLength(6);

      const openCode = ensureManagedAgentRegistrationsConfigText(undefined, paths);
      const parsed = parse(openCode) as {
        agent?: unknown;
        default_agent?: string;
        skills?: string[];
      };
      expect(parsed.agent).toBeUndefined();
      expect(parsed.default_agent).toBe("vv-controller");
      expect(parsed.skills).toEqual([".vvoc/skills"]);
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});
describe("managed skill files", () => {
  async function expectedManagedSkillResultCount(
    options: { skippedSkill?: import("./managed-skills.js").ManagedSkillName } = {},
  ) {
    const { MANAGED_SKILL_NAMES, listManagedSkillReferenceNames, listManagedSkillScriptNames } =
      await import("./managed-skills.js");
    let count = 0;
    for (const name of MANAGED_SKILL_NAMES) {
      count +=
        1 +
        (await listManagedSkillReferenceNames(name)).length +
        (await listManagedSkillScriptNames(name)).length;
    }
    if (options.skippedSkill) {
      // A skipped skill still yields one result entry for its SKILL.md, but its
      // references and scripts are not synced, so only those counts drop.
      count -= (await listManagedSkillReferenceNames(options.skippedSkill)).length;
      count -= (await listManagedSkillScriptNames(options.skippedSkill)).length;
    }
    return count;
  }

  test("installManagedSkillFiles creates skill files for all managed skills", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skills-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      const results = await installManagedSkillFiles(paths, { force: true });
      expect(results).toHaveLength(await expectedManagedSkillResultCount()); // one SKILL.md plus its references per managed skill
      expect(results.every((r) => r.action === "created")).toBe(true);
      expect(
        results.map((r) => r.path.slice(paths.managedSkillsDirPath.length + 1)).sort(),
      ).toEqual([
        "vvoc-project-session-history/SKILL.md",
        "vvoc-project-session-history/scripts/context_history.py",
        "vvoc-project-session-history/scripts/project_history.py",
        "vvoc-project-session-history/scripts/session-graph.py",
        "vvoc-usage-analytics/SKILL.md",
        "vvoc-usage-analytics/references/opencode-db-queries.md",
      ]);
      expect(await exists(join(projectDir, ".vvoc", "lessons"))).toBe(false);
      expect(await exists(join(projectDir, ".vvoc", "runbooks"))).toBe(false);
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("installManagedSkillFiles skips non-managed files without force", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skills-skip-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      const saveDir = join(paths.managedSkillsDirPath, "vvoc-usage-analytics");
      await mkdir(saveDir, { recursive: true });
      await writeFile(join(saveDir, "SKILL.md"), "# My custom skill\n", "utf8");

      const results = await installManagedSkillFiles(paths, { force: false });
      expect(results).toHaveLength(
        await expectedManagedSkillResultCount({ skippedSkill: "vvoc-usage-analytics" }),
      ); // vvoc-usage-analytics yields a skipped SKILL.md entry; its references are not synced
      const analytics = results.find((r) => r.path.includes("vvoc-usage-analytics"));
      expect(analytics?.action).toBe("skipped");
      expect(analytics?.reason).toContain("inspect manually");
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("sync upgrades the exact previous history skill, not an edited copy", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "vvoc-history-refresh-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd });
      const dir = join(paths.managedSkillsDirPath, "vvoc-project-session-history");
      const file = join(dir, "SKILL.md");
      const shipped = await readFile(
        new URL("../../templates/skills/vvoc-project-session-history/SKILL.md", import.meta.url),
        "utf8",
      );
      const prior = shipped.replace(/^- For a recap, use only .*?\n/m, "");
      expect(prior).not.toBe(shipped);
      await mkdir(dir, { recursive: true });
      await writeFile(file, prior + "User notes\n");
      await syncManagedSkillFiles(paths, { force: true });
      expect(await readFile(file, "utf8")).toBe(prior + "User notes\n");
      expect(await exists(join(dir, "scripts"))).toBe(false);
      await writeFile(file, prior);
      await syncManagedSkillFiles(paths, { force: false });
      expect(await readFile(file, "utf8")).toBe(shipped);
      expect(await exists(join(dir, "scripts", "session-graph.py"))).toBe(true);
    } finally {
      await rm(cwd, { force: true, recursive: true });
    }
  });

  test("force and YAML do not authorize a native skill overwrite", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skills-force-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      const saveDir = join(paths.managedSkillsDirPath, "vvoc-usage-analytics");
      await mkdir(saveDir, { recursive: true });
      const path = join(saveDir, "SKILL.md");
      for (const body of [
        "",
        "# My custom skill\n",
        "---\nname: vvoc-usage-analytics\n---\nCustom\n",
        "<!-- Managed by vvoc -->\nCustom\n",
      ]) {
        await writeFile(path, body);
        for (const run of [installManagedSkillFiles, syncManagedSkillFiles]) {
          const results = await run(paths, { force: true });
          expect(results.find((r) => r.path === path)?.action).toBe("skipped");
          expect(await readFile(path, "utf8")).toBe(body);
          expect(await exists(join(saveDir, "references"))).toBe(false);
        }
      }
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("syncManagedSkillFiles creates missing skill files", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skills-sync-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      const results = await syncManagedSkillFiles(paths, { force: false });
      expect(results).toHaveLength(await expectedManagedSkillResultCount()); // one SKILL.md plus its references per managed skill
      expect(results.every((r) => r.action === "created")).toBe(true);
      expect(
        results.map((r) => r.path.slice(paths.managedSkillsDirPath.length + 1)).sort(),
      ).toEqual([
        "vvoc-project-session-history/SKILL.md",
        "vvoc-project-session-history/scripts/context_history.py",
        "vvoc-project-session-history/scripts/project_history.py",
        "vvoc-project-session-history/scripts/session-graph.py",
        "vvoc-usage-analytics/SKILL.md",
        "vvoc-usage-analytics/references/opencode-db-queries.md",
      ]);
      expect(await exists(join(projectDir, ".vvoc", "lessons"))).toBe(false);
      expect(await exists(join(projectDir, ".vvoc", "runbooks"))).toBe(false);
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("syncManagedSkillFiles skips non-managed files", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skills-sync-skip-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      const saveDir = join(paths.managedSkillsDirPath, "vvoc-project-session-history");
      await mkdir(saveDir, { recursive: true });
      await writeFile(join(saveDir, "SKILL.md"), "# Custom history\n", "utf8");

      const results = await syncManagedSkillFiles(paths, { force: false });
      const history = results.find((r) => r.path.includes("vvoc-project-session-history"));
      expect(history?.action).toBe("skipped");
      expect(history?.reason).toContain("inspect manually");
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("syncManagedSkillFiles does not sync references when parent skill is skipped", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-skills-skip-ref-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      // Create custom vvoc-usage-analytics SKILL.md (no YAML frontmatter)
      const specDir = join(paths.managedSkillsDirPath, "vvoc-usage-analytics");
      await mkdir(specDir, { recursive: true });
      await writeFile(
        join(specDir, "SKILL.md"),
        "# My custom vvoc-usage-analytics skill\n",
        "utf8",
      );

      // Create custom reference file with content different from template
      const refDir = join(specDir, "references");
      await mkdir(refDir, { recursive: true });
      const customRefContent = "<custom>user-owned reference</custom>\n";
      await writeFile(join(refDir, "opencode-db-queries.md"), customRefContent, "utf8");

      const results = await syncManagedSkillFiles(paths, { force: false });

      // vvoc-usage-analytics skill should be skipped
      const analytics = results.find((r) =>
        r.path.endsWith(join("vvoc-usage-analytics", "SKILL.md")),
      );
      expect(analytics?.action).toBe("skipped");
      expect(analytics?.reason).toContain("inspect manually");

      // No vvoc-usage-analytics reference file should appear in results (references not synced)
      const specRefResults = results.filter((r) =>
        r.path.includes(join("vvoc-usage-analytics", "references")),
      );
      expect(specRefResults).toHaveLength(0);

      // Custom reference file content on disk must be unchanged
      const actualRefContent = await readFile(join(refDir, "opencode-db-queries.md"), "utf8");
      expect(actualRefContent).toBe(customRefContent);
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("syncManagedSkillFiles keeps unchanged managed files", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skills-keep-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      await installManagedSkillFiles(paths, { force: true });
      const results = await syncManagedSkillFiles(paths, { force: false });
      const kept = results.filter((r) => r.action === "kept");
      expect(kept).toHaveLength(await expectedManagedSkillResultCount()); // one SKILL.md plus its references per managed skill
      expect(
        kept.some((r) => r.path.endsWith(join("vvoc-project-session-history", "SKILL.md"))),
      ).toBe(true);
      expect(
        kept.some((r) =>
          r.path.endsWith(join("vvoc-usage-analytics", "references", "opencode-db-queries.md")),
        ),
      ).toBe(true);
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("syncManagedSkillFiles force-updates content", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-managed-skills-force-update-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd: projectDir });
      await installManagedSkillFiles(paths, { force: true });
      const results = await syncManagedSkillFiles(paths, { force: true });
      expect(results).toHaveLength(await expectedManagedSkillResultCount()); // one SKILL.md plus its references per managed skill
      for (const r of results) {
        expect(["kept", "updated"]).toContain(r.action);
      }
    } finally {
      await rm(projectDir, { recursive: true, force: true });
    }
  });
});

async function expectControllerBody(markdown: string): Promise<void> {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  expect(markdown).toStartWith("<!-- Managed by vvoc.");
  expect(markdown.replace(/^<!--[\s\S]*?-->\s*/, "").trim()).toBe(
    stripMarkdownFrontmatter(template).trim(),
  );
}

/** Returns true when the path exists and false for ENOENT. */
async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
describe("provider baseURL helpers", () => {
  test("creates a new config with a provider baseURL override", () => {
    const output = ensureProviderBaseUrlConfigText(
      undefined,
      "stepfun",
      "https://api.stepfun.ai/v1",
    );
    const parsed = parse(output) as {
      $schema?: string;
      providers?: Record<string, { settings?: { baseURL?: string } }>;
    };

    expect(parsed.$schema).toBe(OPENCODE_SCHEMA_URL);
    expect(parsed.providers?.stepfun?.settings?.baseURL).toBe("https://api.stepfun.ai/v1");
  });

  test("preserves comments while patching provider baseURL", () => {
    const input = `{
  // keep provider docs
  "providers": {
    "stepfun": {
      "settings": {
        // keep timeout
        "timeout": 1000
      }
    }
  }
}\n`;
    const output = ensureProviderBaseUrlConfigText(input, "stepfun", "https://api.stepfun.ai/v1");
    const parsed = parse(output) as {
      providers?: Record<string, { settings?: { baseURL?: string; timeout?: number } }>;
    };

    expect(output).toContain("// keep provider docs");
    expect(output).toContain("// keep timeout");
    expect(parsed.providers?.stepfun?.settings?.timeout).toBe(1000);
    expect(parsed.providers?.stepfun?.settings?.baseURL).toBe("https://api.stepfun.ai/v1");
  });

  test("writes provider override idempotently", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-provider-patch-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      const first = await writeProviderBaseUrl(paths, "stepfun", "https://api.stepfun.ai/v1");
      const second = await writeProviderBaseUrl(paths, "stepfun", "https://api.stepfun.ai/v1");
      const content = await readFile(paths.opencodeConfigPath, "utf8");
      const parsed = parse(content) as {
        providers?: Record<string, { settings?: { baseURL?: string } }>;
      };

      expect(first.action).toBe("created");
      expect(second.action).toBe("kept");
      expect(parsed.providers?.stepfun?.settings?.baseURL).toBe("https://api.stepfun.ai/v1");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("provider object helpers", () => {
  test("merges provider-specific object patches without clobbering sibling models", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-opencode-provider-object-"));
    const zaiPatch = {
      models: {
        "glm-5.2": {
          name: "GLM-5.2",
          limit: {
            context: 1000000,
            output: 131072,
          },
        },
      },
    };

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });

      await mkdir(join(configHome, "opencode"), { recursive: true });

      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          {
            $schema: OPENCODE_SCHEMA_URL,
            providers: {
              "zai-coding-plan": {
                models: {
                  Existing: {
                    name: "Existing",
                  },
                },
              },
            },
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      const first = await writeOpenCodeProviderObject(paths, "zai-coding-plan", zaiPatch);
      const second = await writeOpenCodeProviderObject(paths, "zai-coding-plan", zaiPatch);
      const content = await readFile(paths.opencodeConfigPath, "utf8");
      const parsed = JSON.parse(content) as {
        providers?: Record<string, { models?: Record<string, Record<string, unknown>> }>;
      };

      expect(first.action).toBe("updated");
      expect(second.action).toBe("kept");
      expect(parsed.providers?.["zai-coding-plan"]?.models?.Existing).toEqual({
        name: "Existing",
      });
      expect(parsed.providers?.["zai-coding-plan"]?.models?.["glm-5.2"]).toEqual({
        name: "GLM-5.2",
        limit: {
          context: 1000000,
          output: 131072,
        },
      });
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("resolvePaths", () => {
  test("separates global opencode and vvoc config roots", async () => {
    const paths = await resolvePaths({
      scope: "global",
      cwd: "/workspace/project",
      configDir: "/tmp/vvoc-config-home",
    });

    expect(paths.configHome).toBe("/tmp/vvoc-config-home");
    expect(paths.opencodeBaseDir).toBe("/tmp/vvoc-config-home/opencode");
    expect(paths.vvocBaseDir).toBe("/tmp/vvoc-config-home/vvoc");
    expect(paths.vvocConfigPath).toBe("/tmp/vvoc-config-home/vvoc/vvoc.json");
    expect(paths.managedAgentsDirPath).toBe("/tmp/vvoc-config-home/opencode/agents");
    expect(paths.opencodeConfigPath).toBe("/tmp/vvoc-config-home/opencode/opencode.json");
    expect(paths.opencodeSkillsDirPath).toBe("/tmp/vvoc-config-home/opencode/skills");
  });

  test("keeps project config, prompts, and skills in canonical local layers", async () => {
    const paths = await resolvePaths({
      scope: "project",
      cwd: "/workspace/project",
      configDir: "/tmp/vvoc-config-home",
    });

    expect(paths.opencodeBaseDir).toBe("/workspace/project/.opencode");
    expect(paths.opencodeConfigPath).toBe("/workspace/project/.opencode/opencode.json");
    expect(paths.vvocBaseDir).toBe("/workspace/project/.vvoc");
    expect(paths.vvocConfigPath).toBe("/workspace/project/.vvoc/vvoc.json");
    expect(paths.managedAgentsDirPath).toBe("/workspace/project/.opencode/agents");
    expect(paths.managedSkillsDirPath).toBe("/workspace/project/.vvoc/skills");
  });

  test("honors the native OPENCODE_CONFIG_DIR global root without an explicit config dir", async () => {
    const prev = process.env.OPENCODE_CONFIG_DIR;
    try {
      process.env.OPENCODE_CONFIG_DIR = "/tmp/opencode/native-root-probe";
      const paths = await resolvePaths({ scope: "global", cwd: "/workspace/project" });
      expect(paths.opencodeBaseDir).toBe("/tmp/opencode/native-root-probe");
      expect(paths.opencodeConfigPath).toBe("/tmp/opencode/native-root-probe/opencode.json");
      expect(paths.managedAgentsDirPath).toBe("/tmp/opencode/native-root-probe/agents");
      expect(paths.opencodeSkillsDirPath).toBe("/tmp/opencode/native-root-probe/skills");
    } finally {
      if (prev === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prev;
    }
  });

  test("an explicit config dir wins over the native root override", async () => {
    const prev = process.env.OPENCODE_CONFIG_DIR;
    try {
      process.env.OPENCODE_CONFIG_DIR = "/tmp/opencode/native-root-probe";
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: "/tmp/vvoc-config-home",
      });
      expect(paths.opencodeBaseDir).toBe("/tmp/vvoc-config-home/opencode");
    } finally {
      if (prev === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prev;
    }
  });
});

describe("inspectInstallation", () => {
  test("reports the managed native combined package registration", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-native-inspect-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await ensurePackageInstalled(paths);
      await installVvocConfig(paths);

      const inspection = await inspectInstallation(paths);

      expect(inspection.opencode.pluginConfigured).toBe(true);
      expect(inspection.tui.registered).toBe(true);
      expect(inspection.tui.note).toContain("live native host plugin inventory");
      expect(inspection.opencode.plugins.slice(1)).toEqual([
        "-opencode.prompt.identity",
        "-opencode.tool.image-generate",
        "-opencode.tool.video-generate",
        "-opencode.tool.automation",
        "-opencode.tool.classify",
      ]);
      const registered = inspection.opencode.plugins[0];
      expect(typeof registered === "object" && registered.package.startsWith(PACKAGE_NAME)).toBe(
        true,
      );

      const incompatible = await inspectInstallation(paths, {
        runtime: {
          version: "1.18.33",
          supportedRange: SUPPORTED_OPENCODE_VERSION_RANGE,
          versionSupported: false,
        },
      });
      expect(incompatible.problems).toContain(
        "OpenCode 1.18.33 is not supported; vvoc requires >=2.5.1 <3.0.0",
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("reports missing native plugins registration as unconfigured", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-native-missing-inspect-"));

    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(paths.opencodeConfigPath, '{ "plugins": ["other"] }\n', "utf8");
      await installVvocConfig(paths);

      const inspection = await inspectInstallation(paths);
      expect(inspection.opencode.pluginConfigured).toBe(false);
      expect(inspection.tui.registered).toBe(false);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("reports canonical role inventory and unresolved vv-role references", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-install-inspect-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-install-inspect-project-"));

    try {
      const paths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
        configDir: configHome,
      });

      await mkdir(dirname(paths.vvocConfigPath), { recursive: true });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });

      await writeFile(
        paths.vvocConfigPath,
        renderVvocConfig({
          ...createDefaultVvocConfig(),
          roles: {
            ...createDefaultVvocConfig().roles,
            custom: "openai/gpt-5.4-mini",
          },
        }),
        "utf8",
      );

      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          {
            $schema: OPENCODE_SCHEMA_URL,
            plugins: [
              {
                package: PACKAGE_NAME,
                options: {
                  modelIntent: {
                    model: "vv-role:missing",
                    smallModel: "vv-role:fast",
                    agents: {
                      general: "vv-role:default",
                    },
                    commands: {
                      plan: "vv-role:another-missing",
                    },
                  },
                },
              },
            ],
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      const inspection = await inspectInstallation(paths);

      expect(inspection).not.toHaveProperty("orchestration");
      expect(inspection.roles.assignments.map((entry) => entry.roleId)).toEqual([
        "default",
        "smart",
        "fast",
        "reviewer",
        "custom",
        "reflector",
      ]);
      expect(inspection.roles.unresolvedReferences).toEqual([
        {
          fieldPath: "modelIntent.model",
          roleRef: "vv-role:missing",
          roleId: "missing",
        },
        {
          fieldPath: "modelIntent.commands.plan",
          roleRef: "vv-role:another-missing",
          roleId: "another-missing",
        },
      ]);
      expect(inspection.problems).toContain(
        "unresolved role reference at modelIntent.model: vv-role:missing (missing role: missing)",
      );
      expect(inspection.problems).toContain(
        "unresolved role reference at modelIntent.commands.plan: vv-role:another-missing (missing role: another-missing)",
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("reader repair refuses untrusted links and forged ownership, and respects a customized parent", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "vvoc-repair-"));
    try {
      const paths = await resolvePaths({ scope: "project", cwd });
      await ensurePackageInstalled(paths);
      await installVvocConfig(paths);
      const sync = () => syncManagedSkillFiles(paths, { force: true });
      const errors = async () => (await inspectInstallation(paths)).problems.join("\n");
      await sync();
      const skill = join(paths.managedSkillsDirPath, "vvoc-project-session-history");
      const reader = join(skill, "scripts", "session-graph.py");
      const original = await readFile(reader, "utf8");
      const receipt = join(paths.vvocBaseDir, ".vvoc-native-assets.json");
      const metadata = JSON.parse(await readFile(receipt, "utf8"));
      const key = "vvoc-project-session-history/scripts/session-graph.py";
      expect(metadata.files[key]).toHaveLength(64);
      await rm(reader);
      expect(await errors()).toContain(`${reader} is missing`);
      await sync();
      expect(await readFile(reader, "utf8")).toBe(original);
      const outside = join(cwd, "external");
      await writeFile(outside, original);
      for (const connect of [symlink, link]) {
        await rm(reader);
        await connect(outside, reader);
        expect(await errors()).toContain(`${reader} is untrusted`);
        expect((await sync()).find((result) => result.path === reader)?.action).toBe("skipped");
      }
      await rm(reader);
      await writeFile(reader, "edited");
      metadata.files[key] = new Bun.CryptoHasher("sha256").update("edited").digest("hex");
      await writeFile(receipt, JSON.stringify(metadata));
      await sync();
      expect(await readFile(reader, "utf8")).toBe("edited");
      expect(await errors()).toContain(`${reader} is customized`);
      await rm(reader);
      await writeFile(receipt, "{");
      await sync();
      expect(await readFile(receipt, "utf8")).toBe("{");
      expect(await readFile(reader, "utf8")).toBe(original);
      await rm(reader);
      await writeFile(join(skill, "SKILL.md"), "custom");
      await sync();
      expect(await errors()).toContain("parent SKILL.md");
      expect(await exists(reader)).toBe(false);
    } finally {
      await rm(cwd, { force: true, recursive: true });
    }
  });

  test("warns when an installed managed skill script drifts from the template", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-managed-script-drift-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await ensurePackageInstalled(paths);
      await installVvocConfig(paths);
      await installManagedSkillFiles(paths, { force: true });

      const scriptPath = join(
        paths.managedSkillsDirPath,
        "vvoc-project-session-history",
        "scripts",
        "project_history.py",
      );

      const fresh = await inspectInstallation(paths);
      expect(fresh.warnings.some((warning) => warning.startsWith("managed skill script"))).toBe(
        false,
      );

      await writeFile(scriptPath, "# drifted script\n", "utf8");
      const drifted = await inspectInstallation(paths);
      expect(drifted.warnings).toContain(
        `managed skill asset ${scriptPath} is customized; inspect manually before replacing it`,
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("modelIntent envelope write semantics", () => {
  function managedEntry(parsed: {
    plugins?: Array<string | { package: string; options?: Record<string, unknown> }>;
  }) {
    const entry = parsed.plugins?.find(
      (candidate) => typeof candidate === "object" && candidate.package.includes("vv-opencode"),
    );
    return entry && typeof entry === "object" ? entry : undefined;
  }

  test("writes root role intent to the vvoc plugins modelIntent envelope", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-intent-model-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      const result = await writeOpenCodeDefaultModel(paths, "model", {
        model: "vv-role:default",
        ensureEntry: true,
      });
      const parsed = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        model?: unknown;
        small_model?: unknown;
        plugins?: Array<string | { package: string; options?: Record<string, unknown> }>;
      };

      expect(result.action).toBe("created");
      expect(parsed.model).toBeUndefined();
      expect(parsed.small_model).toBeUndefined();
      expect(managedEntry(parsed)?.options?.modelIntent).toEqual({ model: "vv-role:default" });
      expect(await readOpenCodeDefaultModel(paths, "model")).toBe("vv-role:default");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("writes small_model intent to the envelope without any V1 field", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-intent-small-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await writeOpenCodeDefaultModel(paths, "small_model", {
        model: "vv-role:fast",
        ensureEntry: true,
      });
      const parsed = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        small_model?: unknown;
        plugins?: Array<string | { package: string; options?: Record<string, unknown> }>;
      };

      expect(parsed.small_model).toBeUndefined();
      expect(await readFile(paths.opencodeConfigPath, "utf8")).not.toContain('"small_model"');
      expect(managedEntry(parsed)?.options?.modelIntent).toEqual({ smallModel: "vv-role:fast" });
      expect(await readOpenCodeDefaultModel(paths, "small_model")).toBe("vv-role:fast");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("writes a native explicit literal and clears root role intent", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-intent-literal-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await writeOpenCodeDefaultModel(paths, "model", {
        model: "vv-role:default",
        ensureEntry: true,
      });
      await writeOpenCodeDefaultModel(paths, "model", {
        model: "openai/gpt-5.6-terra#high",
        ensureEntry: false,
      });
      const parsed = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        model?: unknown;
        plugins?: Array<string | { package: string; options?: Record<string, unknown> }>;
      };

      expect(parsed.model).toBe("openai/gpt-5.6-terra#high");
      expect(managedEntry(parsed)?.options?.modelIntent).toBeUndefined();
      expect(await readOpenCodeDefaultModel(paths, "model")).toBe("openai/gpt-5.6-terra#high");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("preserves unrelated plugin entries and options when writing intent", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-intent-preserve-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          {
            plugins: [
              "other-plugin",
              { package: "@osovv/vv-opencode@1.7.0", options: { keep: true } },
              "-remove-me",
            ],
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      await writeOpenCodeAgentModel(paths, "build", {
        model: "vv-role:smart",
        ensureEntry: true,
      });
      const parsed = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        plugins?: Array<string | { package: string; options?: Record<string, unknown> }>;
      };

      expect(parsed.plugins?.[0]).toBe("other-plugin");
      expect(parsed.plugins?.[2]).toBe("-remove-me");
      const entry = managedEntry(parsed);
      expect(entry?.options?.keep).toBe(true);
      expect(entry?.options?.modelIntent).toEqual({ agents: { build: "vv-role:smart" } });
      expect(await readOpenCodeAgentModel(paths, "build")).toBe("vv-role:smart");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("moves a managed agent between the envelope and a native literal", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-intent-agent-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await writeOpenCodeAgentModel(paths, "build", {
        model: "vv-role:smart",
        ensureEntry: true,
      });
      let parsed = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        agents?: Record<string, { model?: string }>;
        plugins?: Array<string | { package: string; options?: Record<string, unknown> }>;
      };
      expect(parsed.agents?.["build"]?.model).toBeUndefined();
      expect(managedEntry(parsed)?.options?.modelIntent).toEqual({
        agents: { build: "vv-role:smart" },
      });

      await writeOpenCodeAgentModel(paths, "build", {
        model: "openai/gpt-5.6-sol#xhigh",
        ensureEntry: false,
      });
      parsed = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as typeof parsed;
      expect(parsed.agents?.["build"]?.model).toBe("openai/gpt-5.6-sol#xhigh");
      expect(managedEntry(parsed)?.options?.modelIntent).toBeUndefined();
      expect(await readOpenCodeAgentModel(paths, "build")).toBe("openai/gpt-5.6-sol#xhigh");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("managed agent user ownership", () => {
  test("preserves user-owned frontmatter while refreshing the managed body", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-agent-ownership-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await installManagedAgentPrompts(paths, { force: true });
      const agentPath = join(paths.managedAgentsDirPath, "vv-implementer.md");

      const installed = await readFile(agentPath, "utf8");
      const customized = installed.replace(
        "mode: subagent",
        'mode: subagent\nmodel: "openai/gpt-5.6-sol#xhigh"\nhidden: true',
      );
      await writeFile(agentPath, customized, "utf8");

      const results = await syncManagedAgentPrompts(paths, { force: true });
      expect(results.some((result) => result.path === agentPath)).toBe(true);
      const synced = await readFile(agentPath, "utf8");

      expect(synced).toContain('model: "openai/gpt-5.6-sol#xhigh"');
      expect(synced).toContain("hidden: true");
      expect(synced).toContain("Managed by vvoc");
      expect(synced).toBe(customized);
      // The opening frontmatter fence must survive a re-sync or native
      // discovery would treat the whole file as the system body.
      expect(synced.startsWith("---\n")).toBe(true);
      await syncManagedAgentPrompts(paths, { force: true });
      expect(await readFile(agentPath, "utf8")).toBe(synced);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("incremental inline overrides win over generated markdown after install", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-agent-inline-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      // Initial install writes canonical managed markdown.
      await installManagedAgentPrompts(paths, { force: true });
      const controllerPath = join(paths.managedAgentsDirPath, "vv-controller.md");
      const guardianPath = join(paths.managedAgentsDirPath, "guardian.md");
      const controller = await readFile(controllerPath, "utf8");
      expect(controller).toContain("mode: primary");
      await expectControllerBody(stripMarkdownFrontmatter(controller));

      // The user then adds inline native agent overrides.
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          {
            agents: {
              "vv-controller": { system: "custom inline system" },
              guardian: {
                steps: 7,
                permissions: [{ action: "edit", resource: "*", effect: "allow" }],
              },
            },
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      await syncManagedAgentPrompts(paths, { force: true });

      // Inline system wins because the canonical generated body is removed.
      await expect(readFile(controllerPath, "utf8")).rejects.toBeDefined();

      // Only the inline-owned keys are stripped; other preserved keys stay.
      const guardian = await readFile(guardianPath, "utf8");
      expect(guardian.startsWith("---\n")).toBe(true);
      expect(guardian).toContain("mode: subagent");
      expect(guardian).toContain("hidden: true");
      expect(guardian).not.toContain("steps:");
      expect(guardian).not.toContain("permissions:");
      expect(guardian).toContain("Managed by vvoc");

      // Repeated sync keeps the reconciliation stable.
      await syncManagedAgentPrompts(paths, { force: true });
      expect(await readFile(guardianPath, "utf8")).toBe(guardian);
      await expect(readFile(controllerPath, "utf8")).rejects.toBeDefined();

      // The resulting native document is valid and carries the effective
      // inline overrides (the unit-level mirror of the real /api/agent check).
      const schemaRequire = createRequire(import.meta.resolve("@opencode/schema/config"));
      const decodeConfig = (
        schemaRequire("effect") as {
          Schema: { decodeUnknownSync: (target: unknown) => (input: unknown) => unknown };
        }
      ).Schema.decodeUnknownSync(NativeConfig.Info);
      const decoded = decodeConfig(
        JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")),
      ) as {
        agents?: Record<string, { system?: string; steps?: number; permissions?: unknown[] }>;
      };
      expect(decoded.agents?.["vv-controller"]?.system).toBe("custom inline system");
      expect(decoded.agents?.guardian?.steps).toBe(7);
      expect(decoded.agents?.guardian?.permissions).toEqual([
        { action: "edit", resource: "*", effect: "allow" },
      ]);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("fails closed when an inline system override conflicts with user-customized markdown", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-agent-conflict-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await installManagedAgentPrompts(paths, { force: true });
      const controllerPath = join(paths.managedAgentsDirPath, "vv-controller.md");
      const customized = (await readFile(controllerPath, "utf8")).replace(
        "mode: primary",
        'mode: primary\nmodel: "openai/gpt-5.6-sol#xhigh"',
      );
      await writeFile(controllerPath, customized, "utf8");

      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          { agents: { "vv-controller": { system: "custom inline system" } } },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      await expect(syncManagedAgentPrompts(paths, { force: true })).rejects.toThrow(
        "conflicts with the user-customized managed markdown",
      );
      // No partial mutation of the user-customized file.
      expect(await readFile(controllerPath, "utf8")).toBe(customized);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("resolves {file:} tokens from the declaring config dir during prompt sync", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-agent-file-token-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await installManagedAgentPrompts(paths, { force: true });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        join(dirname(paths.opencodeConfigPath), "prompt.md"),
        "Resolved helper system.\n",
        "utf8",
      );

      // A user agent whose system points at a file relative to the declaring
      // config directory. Prompt sync validates this document before writing,
      // so it must supply the config dir instead of failing on the unresolved
      // token (regression for the inline-override preflight).
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify({ agents: { helper: { system: "{file:./prompt.md}" } } }, null, 2) + "\n",
        "utf8",
      );

      await expect(syncManagedAgentPrompts(paths, { force: true })).resolves.toBeDefined();
      expect(await readFile(paths.opencodeConfigPath, "utf8")).toContain("{file:./prompt.md}");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("recognizes stock legacy inline prompts but preserves marker-bearing edits", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-agent-legacy-file-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await mkdir(paths.vvocAgentsDirPath, { recursive: true });
      const legacyPath = join(paths.vvocAgentsDirPath, "vv-controller.md");
      await installManagedAgentPrompts(paths, { force: false });
      const native = join(paths.managedAgentsDirPath, "vv-controller.md");
      await writeFile(legacyPath, stripMarkdownFrontmatter(await readFile(native, "utf8")));
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          { agents: { "vv-controller": { system: "{file:../vvoc/agents/vv-controller.md}" } } },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      const results = await syncManagedAgentPrompts(paths, { force: true });
      const legacy = await readFile(legacyPath, "utf8");
      await expectControllerBody(legacy);
      expect(results).toContainEqual(expect.objectContaining({ action: "kept", path: legacyPath }));
      expect(await readFile(paths.opencodeConfigPath, "utf8")).toContain(
        "{file:../vvoc/agents/vv-controller.md}",
      );

      const edited = legacy + "\nPrivate instructions\n";
      await writeFile(legacyPath, edited);
      const second = await syncManagedAgentPrompts(paths, { force: true });
      expect(second).toContainEqual(
        expect.objectContaining({ action: "skipped", path: legacyPath }),
      );
      expect(await readFile(legacyPath, "utf8")).toBe(edited);
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("reports the source for a user-owned inline system prompt", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-agent-inline-source-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        join(dirname(paths.opencodeConfigPath), "custom.md"),
        "Custom instructions.\n",
        "utf8",
      );
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify({ agents: { "vv-controller": { system: "{file:./custom.md}" } } }, null, 2) +
          "\n",
        "utf8",
      );

      const results = await syncManagedAgentPrompts(paths, { force: true });
      const generated = results.find((result) =>
        result.path.endsWith(join("agents", "vv-controller.md")),
      );
      expect(generated?.reason).toContain("source is");
      expect(generated?.reason).toContain("custom.md");
      expect(await readFile(join(dirname(paths.opencodeConfigPath), "custom.md"), "utf8")).toBe(
        "Custom instructions.\n",
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("native root isolation", () => {
  test("project-scope writes never touch the native global root", async () => {
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-root-iso-project-"));
    const globalRoot = await mkdtemp(join(tmpdir(), "vvoc-root-iso-global-"));
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-root-iso-config-"));
    const prev = process.env.OPENCODE_CONFIG_DIR;
    process.env.OPENCODE_CONFIG_DIR = globalRoot;
    try {
      const paths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
        configDir: configHome,
      });
      expect(paths.opencodeBaseDir).toBe(join(projectDir, ".opencode"));
      await ensurePackageInstalled(paths);
      await syncManagedAgentRegistrations(paths);

      expect(await readFile(join(projectDir, ".opencode", "opencode.json"), "utf8")).toContain(
        "plugins",
      );
      await expect(readFile(join(globalRoot, "opencode.json"), "utf8")).rejects.toBeDefined();
    } finally {
      if (prev === undefined) delete process.env.OPENCODE_CONFIG_DIR;
      else process.env.OPENCODE_CONFIG_DIR = prev;
      await rm(projectDir, { recursive: true, force: true });
      await rm(globalRoot, { recursive: true, force: true });
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("native schema verification", () => {
  // Resolve the schema package's own Effect 4 runtime instead of the root Effect 3 copy.
  const schemaRequire = createRequire(import.meta.resolve("@opencode/schema/config"));
  type NativeDecoder = (input: unknown) => Record<string, unknown>;
  const nativeDecode = (schema: unknown): NativeDecoder => {
    const runtime = schemaRequire("effect") as {
      Schema: { decodeUnknownSync: (target: unknown) => NativeDecoder };
    };
    return runtime.Schema.decodeUnknownSync(schema);
  };
  const decodeConfig = nativeDecode(NativeConfig.Info);
  const decodeAgent = nativeDecode(NativeConfigAgent.Info);
  const decodePluginEntry = nativeDecode(NativeConfigPlugin.Entry);

  test("generated OpenCode config decodes with the pinned native schema unmodified", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-native-decode-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-native-decode-project-"));
    try {
      const paths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
        configDir: configHome,
      });
      await ensurePackageInstalled(paths);
      await syncManagedAgentRegistrations(paths);
      await installManagedAgentPrompts(paths, { force: true });

      const raw = await readFile(paths.opencodeConfigPath, "utf8");
      const document = JSON.parse(raw) as Record<string, unknown>;
      const decoded = decodeConfig(document) as {
        default_agent?: string;
        skills?: string[];
        plugins?: unknown[];
      };

      expect(decoded.default_agent).toBe("vv-controller");
      expect(decoded.skills).toEqual([".vvoc/skills"]);
      expect(decoded.plugins).toBeDefined();
      const pluginEntry = decoded.plugins?.[0];
      expect(() => decodePluginEntry(pluginEntry)).not.toThrow();
      // No V1 fields survive.
      expect(document).not.toHaveProperty("agent");
      expect(document).not.toHaveProperty("plugin");
      expect(document).not.toHaveProperty("small_model");
    } finally {
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("generated agent markdown frontmatter decodes with the pinned native agent schema", () => {
    for (const name of [
      "guardian",
      "vv-controller",
      "vv-implementer",
      "vv-reviewer",
      "vv-reflector",
    ] as const) {
      const frontmatter = getManagedNativeAgentFrontmatter(name);
      expect(() => decodeAgent({ ...frontmatter, system: "prompt body" })).not.toThrow();
    }
  });
});

describe("native schema preflight", () => {
  const malformed: Array<[string, Record<string, unknown>]> = [
    ["providers as an array", { providers: [] }],
    [
      "model limit context as a string",
      { providers: { x: { models: { m: { limit: { context: "big" } } } } } },
    ],
    ["agent permissions as a string", { agents: { a: { permissions: "nope" } } }],
    ["agent mode literal", { agents: { a: { mode: "bogus" } } }],
  ];

  for (const [name, document] of malformed) {
    test(`rejects malformed native config before writes: ${name}`, () => {
      const text = JSON.stringify(document, null, 2) + "\n";
      expect(() => ensurePackageConfigText(text)).toThrow(
        "document does not satisfy the pinned native OpenCode config schema",
      );
    });
  }

  test("sync and asset install refuse a malformed existing config with no writes", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-preflight-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-preflight-project-"));
    try {
      const paths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      const malformedText = '{ "providers": [] }\n';
      await writeFile(paths.opencodeConfigPath, malformedText, "utf8");

      await expect(syncManagedAgentRegistrations(paths)).rejects.toThrow(
        "does not satisfy the pinned native OpenCode config schema",
      );
      await expect(installManagedAgentPrompts(paths, { force: true })).rejects.toThrow(
        "document does not satisfy the pinned native OpenCode config schema",
      );
      // Byte-unchanged config and no generated assets.
      expect(await readFile(paths.opencodeConfigPath, "utf8")).toBe(malformedText);
      await expect(
        readFile(join(paths.managedAgentsDirPath, "guardian.md"), "utf8"),
      ).rejects.toBeDefined();
    } finally {
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("rejects a structural error even when an unrelated token is present, before writes", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-preflight-token-"));
    const projectDir = await mkdtemp(join(tmpdir(), "vvoc-preflight-token-project-"));
    const prevSecret = process.env.VVOC_SECRET;
    process.env.VVOC_SECRET = "supersecretvalue";
    try {
      const text = JSON.stringify({ providers: [], note: "{env:VVOC_SECRET}" }, null, 2) + "\n";
      let message = "";
      expect(() => ensurePackageConfigText(text)).toThrow();
      try {
        ensurePackageConfigText(text);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toContain("does not satisfy the pinned native OpenCode config schema");
      expect(message).not.toContain("supersecretvalue");

      const paths = await resolvePaths({
        scope: "project",
        cwd: projectDir,
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(paths.opencodeConfigPath, text, "utf8");
      await expect(syncManagedAgentRegistrations(paths)).rejects.toThrow();
      await expect(installManagedAgentPrompts(paths, { force: true })).rejects.toThrow();
      expect(await readFile(paths.opencodeConfigPath, "utf8")).toBe(text);
      await expect(
        readFile(join(paths.managedAgentsDirPath, "guardian.md"), "utf8"),
      ).rejects.toBeDefined();
    } finally {
      if (prevSecret === undefined) delete process.env.VVOC_SECRET;
      else process.env.VVOC_SECRET = prevSecret;
      await rm(configHome, { recursive: true, force: true });
      await rm(projectDir, { recursive: true, force: true });
    }
  });

  test("rejects an invalid nested field alongside a valid secret token", () => {
    const prevSecret = process.env.VVOC_SECRET;
    process.env.VVOC_SECRET = "anothersecret";
    try {
      const text =
        JSON.stringify(
          {
            providers: { x: { models: { m: { limit: { context: "big" } } } } },
            note: "{env:VVOC_SECRET}",
          },
          null,
          2,
        ) + "\n";
      let message = "";
      try {
        ensurePackageConfigText(text);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toContain("does not satisfy the pinned native OpenCode config schema");
      expect(message).not.toContain("anothersecret");
    } finally {
      if (prevSecret === undefined) delete process.env.VVOC_SECRET;
      else process.env.VVOC_SECRET = prevSecret;
    }
  });

  test("fails closed when a missing env token yields an invalid model", () => {
    const prev = process.env.VVOC_UNSET_MODEL;
    delete process.env.VVOC_UNSET_MODEL;
    try {
      expect(() => ensurePackageConfigText('{ "model": "{env:VVOC_UNSET_MODEL}" }\n')).toThrow(
        "document does not satisfy the pinned native OpenCode config schema",
      );
    } finally {
      if (prev !== undefined) process.env.VVOC_UNSET_MODEL = prev;
    }
  });

  test("resolves a valid env model and preserves the original token on write", () => {
    const prev = process.env.VVOC_MODEL;
    process.env.VVOC_MODEL = "openai/gpt-5.6-terra#high";
    try {
      const output = ensurePackageConfigText('{ "model": "{env:VVOC_MODEL}" }\n');
      expect(output).toContain("{env:VVOC_MODEL}");
    } finally {
      if (prev === undefined) delete process.env.VVOC_MODEL;
      else process.env.VVOC_MODEL = prev;
    }
  });

  test("resolves a source-relative file ref from the declaring config dir, not cwd", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-preflight-file-"));
    try {
      await writeFile(join(configHome, "model.txt"), "openai/gpt-5.6-terra#high\n", "utf8");
      const text = '{ "model": "{file:./model.txt}" }\n';
      expect(() =>
        ensurePackageConfigText(text, PACKAGE_NAME, { configDir: configHome }),
      ).not.toThrow();
      const output = ensurePackageConfigText(text, PACKAGE_NAME, { configDir: configHome });
      expect(output).toContain("{file:./model.txt}");

      // A different (cwd-like) directory without the file must not be used.
      const otherDir = await mkdtemp(join(tmpdir(), "vvoc-preflight-other-"));
      try {
        let message = "";
        try {
          ensurePackageConfigText(text, PACKAGE_NAME, { configDir: otherDir });
        } catch (error) {
          message = error instanceof Error ? error.message : String(error);
        }
        expect(message).toContain("unresolved {file:} reference");
        expect(message).not.toContain("model.txt");
      } finally {
        await rm(otherDir, { recursive: true, force: true });
      }
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("accepts valid native user extras and a real agent system file", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-preflight-extras-"));
    try {
      await writeFile(join(configHome, "prompt.md"), "You are a helper.\n", "utf8");
      const text =
        JSON.stringify(
          {
            plugins: [{ package: "custom/plugin", options: { custom: { nested: [1, 2, 3] } } }],
            "my-user-field": true,
            permissions: [{ action: "*", resource: "*", effect: "allow" }],
            agents: { a: { system: "{file:./prompt.md}" } },
          },
          null,
          2,
        ) + "\n";
      expect(() =>
        ensurePackageConfigText(text, PACKAGE_NAME, { configDir: configHome }),
      ).not.toThrow();
      const output = ensurePackageConfigText(text, PACKAGE_NAME, { configDir: configHome });
      expect(output).toContain("{file:./prompt.md}");
      expect(output).toContain('"my-user-field": true');
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("modelIntent regression: string plugin entries and managed agent models", () => {
  const STRING_ENTRY_CONFIG =
    JSON.stringify({ plugins: ["@osovv/vv-opencode@1.7.0"] }, null, 2) + "\n";

  test("upgrades a string managed entry in place instead of appending a duplicate", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-intent-string-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(paths.opencodeConfigPath, STRING_ENTRY_CONFIG, "utf8");

      await writeOpenCodeDefaultModel(paths, "model", {
        model: "vv-role:default",
        ensureEntry: false,
      });
      const content = await readFile(paths.opencodeConfigPath, "utf8");
      const parsed = JSON.parse(content) as { plugins?: unknown[] };

      expect(parsed.plugins).toHaveLength(1);
      expect(parsed.plugins?.[0]).toMatchObject({
        options: { modelIntent: { model: "vv-role:default" } },
      });
      expect(await readOpenCodeDefaultModel(paths, "model")).toBe("vv-role:default");
      // A subsequent sync-style rewrite must not see conflicting managed entries.
      expect(() => ensurePackageConfigText(content)).not.toThrow();
      expect(ensurePackageConfigText(ensurePackageConfigText(content))).toBe(
        ensurePackageConfigText(content),
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("preserves ordered directives and unrelated options while writing intent", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-intent-order-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          {
            plugins: [
              "-remove-me",
              { package: "other-plugin", options: { keep: true } },
              "@osovv/vv-opencode@1.7.0",
            ],
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      await writeOpenCodeAgentModel(paths, "build", { model: "vv-role:smart", ensureEntry: true });
      const parsed = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        plugins?: Array<string | { package: string; options?: Record<string, unknown> }>;
      };
      expect(parsed.plugins?.[0]).toBe("-remove-me");
      expect(parsed.plugins?.[1]).toEqual({ package: "other-plugin", options: { keep: true } });
      expect(parsed.plugins?.[2]).toMatchObject({
        options: { modelIntent: { agents: { build: "vv-role:smart" } } },
      });
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("managed agent role ref goes to the envelope and a literal to native agents", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-managed-agent-model-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(paths.opencodeConfigPath, STRING_ENTRY_CONFIG, "utf8");

      await writeManagedAgentModel(paths, "vv-controller", {
        model: "vv-role:smart",
        ensureEntry: true,
      });
      const roleDoc = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        agents?: Record<string, { model?: string }>;
        plugins?: Array<{
          package?: string;
          options?: { modelIntent?: { agents?: Record<string, string> } };
        }>;
      };
      expect(roleDoc.agents?.["vv-controller"]?.model).toBeUndefined();
      expect(roleDoc.plugins?.[0]?.options?.modelIntent?.agents?.["vv-controller"]).toBe(
        "vv-role:smart",
      );
      expect(await readFile(paths.opencodeConfigPath, "utf8")).not.toContain(
        '"agents": {\n      "vv-controller": {\n        "model": "vv-role:smart"',
      );
      expect((await readManagedAgentModels(paths))["vv-controller"]).toBe("vv-role:smart");

      await writeManagedAgentModel(paths, "vv-controller", {
        model: "openai/gpt-5.6-sol#xhigh",
        ensureEntry: false,
      });
      const literalDoc = JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")) as {
        agents?: Record<string, { model?: string }>;
        plugins?: Array<{ options?: { modelIntent?: unknown } }>;
      };
      expect(literalDoc.agents?.["vv-controller"]?.model).toBe("openai/gpt-5.6-sol#xhigh");
      expect(literalDoc.plugins?.[0]?.options?.modelIntent).toBeUndefined();
      expect((await readManagedAgentModels(paths))["vv-controller"]).toBe(
        "openai/gpt-5.6-sol#xhigh",
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});

describe("native model struct readers", () => {
  test("normalizes provider/model/variant structs across public readers", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-struct-read-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify(
          {
            model: { providerID: "openai", model: "gpt-6-astra", variant: "max" },
            agents: {
              "vv-controller": {
                model: { providerID: "openai", model: "gpt-5.6-sol", variant: "xhigh" },
              },
              build: { model: "openai/gpt-5.6-terra#high" },
            },
            plugins: [
              {
                package: "@osovv/vv-opencode@1.7.0",
                options: { modelIntent: { agents: { "vv-reviewer": "vv-role:smart" } } },
              },
            ],
          },
          null,
          2,
        ) + "\n",
        "utf8",
      );

      expect(await readOpenCodeDefaultModel(paths, "model")).toBe("openai/gpt-6-astra#max");
      expect(await readOpenCodeAgentModel(paths, "build")).toBe("openai/gpt-5.6-terra#high");
      const managed = await readManagedAgentModels(paths);
      expect(managed["vv-controller"]).toBe("openai/gpt-5.6-sol#xhigh");
      // Envelope role intent still surfaces for a managed agent without a literal.
      expect(managed["vv-reviewer"]).toBe("vv-role:smart");
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });

  test("rejects an invalid model struct instead of silently defaulting", async () => {
    const configHome = await mkdtemp(join(tmpdir(), "vvoc-struct-invalid-"));
    try {
      const paths = await resolvePaths({
        scope: "global",
        cwd: "/workspace/project",
        configDir: configHome,
      });
      await mkdir(dirname(paths.opencodeConfigPath), { recursive: true });
      await writeFile(
        paths.opencodeConfigPath,
        JSON.stringify({ model: { providerID: "openai" } }, null, 2) + "\n",
        "utf8",
      );
      await expect(readOpenCodeDefaultModel(paths, "model")).rejects.toThrow(
        "expected model selection model id",
      );
    } finally {
      await rm(configHome, { recursive: true, force: true });
    }
  });
});
