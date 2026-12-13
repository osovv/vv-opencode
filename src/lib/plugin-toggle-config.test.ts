// FILE: src/lib/plugin-toggle-config.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify the canonical inventory and single-toggle compatibility with legacy editor configurations.
//   SCOPE: Deterministic assertions for the utility module, including idempotent fresh and user-owned edit routing. Prevent defaults from restoring the retired guard.
//   DEPENDS: [bun:test, src/lib/plugin-toggle-config.js]
//   LINKS: [M-PLUGIN-TOGGLE-CONFIG, V-M-PLUGIN-TOGGLE-CONFIG]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   WEB_TOOLS_PLUGIN_NAME - Canonical web-tools toggle key used by focused assertions.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-001 - Exercise both spellings of the editor policy.]
//   PREVIOUS: [C-SYSTEMONE-DECISION-BACKEND T-003 - Added systemone toggle coverage and updated the canonical plugin count.]
// END_CHANGE_SUMMARY

import { describe, test, expect } from "bun:test";

// START_BLOCK_IMPORT_HELPERS
// We import the module under test
import {
  PLUGIN_TOGGLE_NAMES,
  createDefaultPluginToggleConfig,
  isPluginEnabled,
  materializeHashlineEditEntry,
  materializeToolHistoryCompactionEntry,
  materializePeakHoursEntry,
  DEFAULT_HASHLINE_EDIT_ROUTING,
  DEFAULT_TOOL_HISTORY_COMPACTION_ENTRY,
  DEFAULT_PEAK_HOURS_SCHEDULES,
  DEFAULT_PEAK_HOURS_ENTRY,
} from "./plugin-toggle-config.js";
// END_BLOCK_IMPORT_HELPERS

const WEB_TOOLS_PLUGIN_NAME = "web-tools";

// START_BLOCK_CONSTANTS_TEST
describe("PLUGIN_TOGGLE_NAMES", () => {
  test("contains exactly the vvoc-managed plugins", () => {
    expect(PLUGIN_TOGGLE_NAMES).toEqual([
      "guardian",
      "edit-routing",
      "model-roles",
      "system-context-injection",
      "secrets-redaction",
      "context",
      WEB_TOOLS_PLUGIN_NAME,
      "tool-history-compaction",
      "context-management",
      "analytics",
      "peak-hours",
      "systemone",
      "telegram",
    ]);
  });
  test("is a readonly tuple", () => {
    // Type-level guarantee, but verify the values are as expected
    expect(PLUGIN_TOGGLE_NAMES.length).toBe(13);
  });
});
// END_BLOCK_CONSTANTS_TEST

// START_BLOCK_DEFAULT_CONFIG_TEST
describe("createDefaultPluginToggleConfig", () => {
  test("both editor spellings read the same disabled policy", () => {
    for (const stored of ["hashline-edit", "edit-routing"]) {
      for (const query of ["hashline-edit", "edit-routing"]) {
        expect(isPluginEnabled({ plugins: { [stored]: { enabled: false } } }, query)).toBe(false);
      }
    }
  });
  test("returns all-known-plugins with all values set to true", () => {
    const config = createDefaultPluginToggleConfig();
    expect(Object.keys(config).sort()).toEqual([...PLUGIN_TOGGLE_NAMES].sort());
    for (const name of PLUGIN_TOGGLE_NAMES) {
      expect(config[name]).toBe(true);
    }
  });

  test("is deterministic across calls", () => {
    const a = createDefaultPluginToggleConfig();
    const b = createDefaultPluginToggleConfig();
    expect(a).toEqual(b);
  });
});
// END_BLOCK_DEFAULT_CONFIG_TEST

// START_BLOCK_IS_PLUGIN_ENABLED_TESTS
describe("isPluginEnabled", () => {
  test("returns true when plugins section is absent", () => {
    const result = isPluginEnabled({}, "guardian");
    expect(result).toBe(true);
  });

  test("returns true when plugin is set to true", () => {
    const guardian = isPluginEnabled(
      { plugins: { guardian: true, "hashline-edit": false } },
      "guardian",
    );
    expect(guardian).toBe(true);
  });

  test("returns false when plugin is set to false", () => {
    const guardian = isPluginEnabled(
      { plugins: { guardian: false, "hashline-edit": true } },
      "guardian",
    );
    expect(guardian).toBe(false);
  });

  test("returns true for unknown plugin name (safe default)", () => {
    const result = isPluginEnabled({ plugins: { guardian: true } }, "nonexistent-plugin");
    expect(result).toBe(true);
  });
});
// END_BLOCK_IS_PLUGIN_ENABLED_TESTS

// START_BLOCK_WEB_TOOLS_TOGGLE_TESTS
describe("web-tools toggle", () => {
  test("createDefaultPluginToggleConfig sets web-tools to true", () => {
    expect(createDefaultPluginToggleConfig()[WEB_TOOLS_PLUGIN_NAME]).toBe(true);
  });

  test("isPluginEnabled returns true for web-tools when the plugins section is absent", () => {
    expect(isPluginEnabled({}, WEB_TOOLS_PLUGIN_NAME)).toBe(true);
  });

  test("isPluginEnabled returns false when web-tools is explicitly false", () => {
    expect(
      isPluginEnabled({ plugins: { [WEB_TOOLS_PLUGIN_NAME]: false } }, WEB_TOOLS_PLUGIN_NAME),
    ).toBe(false);
  });
});
// END_BLOCK_WEB_TOOLS_TOGGLE_TESTS

// START_BLOCK_OBJECT_ENTRY_TESTS
describe("object-form plugin entries", () => {
  test("object entry without enabled defaults to enabled", () => {
    expect(
      isPluginEnabled(
        { plugins: { "hashline-edit": { routing: { default: "hashline" } } } },
        "hashline-edit",
      ),
    ).toBe(true);
    expect(isPluginEnabled({ plugins: { "hashline-edit": {} } }, "hashline-edit")).toBe(true);
  });

  test("object entry respects the enabled flag", () => {
    expect(
      isPluginEnabled({ plugins: { "hashline-edit": { enabled: false } } }, "hashline-edit"),
    ).toBe(false);
    expect(
      isPluginEnabled(
        { plugins: { "hashline-edit": { enabled: true, routing: { default: "replace" } } } },
        "hashline-edit",
      ),
    ).toBe(true);
  });

  test("boolean entries keep their behavior next to object entries", () => {
    const config = {
      plugins: {
        guardian: false,
        "hashline-edit": { enabled: true, routing: { default: "hashline" } },
      },
    };
    expect(isPluginEnabled(config, "guardian")).toBe(false);
    expect(isPluginEnabled(config, "hashline-edit")).toBe(true);
  });
});
// END_BLOCK_OBJECT_ENTRY_TESTS

// START_BLOCK_MATERIALIZE_TESTS
describe("materializeHashlineEditEntry", () => {
  test("expands undefined and boolean entries to the full object with default routing", () => {
    expect(materializeHashlineEditEntry(undefined)).toEqual({
      enabled: true,
      routing: DEFAULT_HASHLINE_EDIT_ROUTING,
    });
    expect(materializeHashlineEditEntry(true)).toEqual({
      enabled: true,
      routing: DEFAULT_HASHLINE_EDIT_ROUTING,
    });
    expect(materializeHashlineEditEntry(false)).toEqual({
      enabled: false,
      routing: DEFAULT_HASHLINE_EDIT_ROUTING,
    });
  });

  test("repeated materialization keeps fresh profiles and previously stored modes intact", () => {
    const fresh = materializeHashlineEditEntry(undefined);
    expect(fresh.routing?.rules).toMatchObject({ deepseek: "dsh", gpt: "native", codex: "native" });
    expect(materializeHashlineEditEntry(fresh)).toEqual(fresh);
    const stored = {
      enabled: true,
      routing: {
        default: "hashline",
        rules: { deepseek: "str_replace_editor", gpt: "apply_patch", "=GPT-X": "passthrough" },
      },
    };
    expect(materializeHashlineEditEntry(materializeHashlineEditEntry(stored))).toEqual(stored);
  });

  test("preserves a user routing block that differs from the default", () => {
    const customRouting = { default: "hashline_edit", rules: { qwen: "hashline_edit" } };
    expect(materializeHashlineEditEntry({ enabled: true, routing: customRouting })).toEqual({
      enabled: true,
      routing: customRouting,
    });
  });

  test("keeps enabled=false and fills routing when absent on an object entry", () => {
    expect(materializeHashlineEditEntry({ enabled: false })).toEqual({
      enabled: false,
      routing: DEFAULT_HASHLINE_EDIT_ROUTING,
    });
  });

  test("does not mutate the shared default routing table", () => {
    const first = materializeHashlineEditEntry(true);
    (first.routing as { rules: Record<string, string> }).rules.qwen = "hashline_edit";
    const second = materializeHashlineEditEntry(true);
    expect((second.routing as { rules: Record<string, string> }).rules.qwen).toBe("edit");
    expect(DEFAULT_HASHLINE_EDIT_ROUTING.rules.qwen).toBe("edit");
  });
});
// END_BLOCK_MATERIALIZE_TESTS

// START_BLOCK_TOOL_HISTORY_MATERIALIZE_TESTS
describe("materializeToolHistoryCompactionEntry", () => {
  test("expands undefined and boolean entries to the full default entry", () => {
    expect(materializeToolHistoryCompactionEntry(undefined)).toEqual({
      ...DEFAULT_TOOL_HISTORY_COMPACTION_ENTRY,
    });
    expect(materializeToolHistoryCompactionEntry(false)).toEqual({
      ...DEFAULT_TOOL_HISTORY_COMPACTION_ENTRY,
      enabled: false,
    });
  });

  test("preserves user config keys that differ from defaults", () => {
    const custom = materializeToolHistoryCompactionEntry({
      enabled: true,
      readSlim: false,
      outputMaxChars: 4096,
    });
    expect(custom.readSlim).toBe(false);
    expect(custom.outputMaxChars).toBe(4096);
    expect(custom.protectLastCalls).toBe(DEFAULT_TOOL_HISTORY_COMPACTION_ENTRY.protectLastCalls);
  });

  test("keeps enabled=false on an object entry", () => {
    expect(materializeToolHistoryCompactionEntry({ enabled: false }).enabled).toBe(false);
  });
});

// END_BLOCK_TOOL_HISTORY_MATERIALIZE_TESTS

// START_BLOCK_PEAK_HOURS_MATERIALIZE_TESTS
describe("materializePeakHoursEntry", () => {
  test("expands undefined and boolean entries to the full default entry", () => {
    expect(materializePeakHoursEntry(undefined)).toEqual({
      ...DEFAULT_PEAK_HOURS_ENTRY,
    });
    expect(materializePeakHoursEntry(false)).toEqual({
      ...DEFAULT_PEAK_HOURS_ENTRY,
      enabled: false,
    });
  });

  test("fills only absent keys on object entries", () => {
    const materialized = materializePeakHoursEntry({ enabled: true, mode: "soft" });
    expect(materialized.mode).toBe("soft");
    expect(materialized.graceActiveSessions).toBe(DEFAULT_PEAK_HOURS_ENTRY.graceActiveSessions);
    expect(materialized.schedules).toEqual(DEFAULT_PEAK_HOURS_ENTRY.schedules);
  });

  test("preserves user-edited schedules without overwriting", () => {
    const userSchedules = { deepseek: { windows: [{ start: "09:00", end: "11:00", tz: "UTC" }] } };
    const materialized = materializePeakHoursEntry({
      enabled: true,
      graceActiveSessions: false,
      schedules: userSchedules,
    });
    expect(materialized.schedules).toBe(userSchedules);
    expect(materialized.graceActiveSessions).toBe(false);
  });

  test("does not mutate the shared default schedules", () => {
    const first = materializePeakHoursEntry(true);
    const firstSchedules = first.schedules as {
      deepseek: { windows: Array<{ start: string }> };
    };
    firstSchedules.deepseek.windows[0]!.start = "99:00";
    const second = materializePeakHoursEntry(true);
    const secondSchedules = second.schedules as {
      deepseek: { windows: Array<{ start: string }> };
    };
    expect(secondSchedules.deepseek.windows[0]!.start).toBe("01:00");
    expect(DEFAULT_PEAK_HOURS_SCHEDULES.deepseek.windows[0]!.start).toBe("01:00");
  });
});
// END_BLOCK_PEAK_HOURS_MATERIALIZE_TESTS

describe("systemone toggle", () => {
  test("is canonical, defaults enabled, and can be disabled", () => {
    expect(PLUGIN_TOGGLE_NAMES).toContain("systemone");
    expect(createDefaultPluginToggleConfig().systemone).toBe(true);
    expect(isPluginEnabled({ plugins: { systemone: false } }, "systemone")).toBe(false);
    expect(isPluginEnabled({ plugins: { systemone: { enabled: false } } }, "systemone")).toBe(
      false,
    );
    expect(isPluginEnabled({ plugins: {} }, "systemone")).toBe(true);
  });
});
