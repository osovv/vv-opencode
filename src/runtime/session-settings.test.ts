import { describe, expect, test } from "bun:test";
import { createDefaultVvocConfig, type VvocConfig } from "../lib/vvoc-config.js";
import type { NativeSessionView } from "./types.js";
import {
  decodeFamilySettings,
  FAMILY_SETTINGS_VERSION,
  INTERNAL_PRIMARY_AGENTS,
  isFamilyRootView,
  mergeSettingsIntoMetadata,
  projectFamilyConfig,
  readSettingsFromMetadata,
  resolveSessionFamily,
  SESSION_SETTINGS_METADATA_KEY,
  SessionLineageError,
  settingsFromConfig,
  settingsId,
} from "./session-settings.js";

function baseConfig(): VvocConfig {
  const config = createDefaultVvocConfig();
  config.roles = { smart: "prov/m-smart", fast: "prov/m-fast" };
  config.plugins = { ...config.plugins, guardian: false, "peak-hours": { enabled: true } };
  return config;
}

describe("decodeFamilySettings", () => {
  test("accepts a valid record and normalizes the preset", () => {
    const decoded = decodeFamilySettings({
      version: 1,
      preset: " vv-codex ",
      roles: { smart: "prov/m1" },
      plugins: { guardian: false },
    });
    expect(decoded.error).toBeUndefined();
    expect(decoded.settings).toEqual({
      version: 1,
      preset: "vv-codex",
      roles: { smart: "prov/m1" },
      plugins: { guardian: false },
    });
  });

  test("ignores an obsolete recorded profile instead of rejecting the record", () => {
    for (const profile of ["delegated", "no-such-profile", 42, null]) {
      const decoded = decodeFamilySettings({
        version: FAMILY_SETTINGS_VERSION,
        roles: {},
        profile,
        plugins: { "secrets-redaction": false },
      });
      expect(decoded.error).toBeUndefined();
      expect(decoded.settings).toEqual({
        version: 1,
        roles: {},
        plugins: { "secrets-redaction": false },
      });
      expect(decoded.settings).not.toHaveProperty("profile");
    }
  });

  test("an obsolete profile does not discard recorded toggles to live defaults", () => {
    // The retired profile used to invalidate the record, which fell back to the
    // live config and re-enabled plugins the family had recorded as disabled.
    const decoded = decodeFamilySettings({
      version: FAMILY_SETTINGS_VERSION,
      roles: { smart: "prov/m1" },
      profile: "orchestrated",
      plugins: { guardian: false },
    });
    expect(decoded.settings).toEqual({
      version: 1,
      roles: { smart: "prov/m1" },
      plugins: { guardian: false },
    });
    const projected = projectFamilyConfig(decoded.settings!, baseConfig());
    expect(projected.plugins["guardian"]).toBe(false);
  });

  test("rejects wrong version, malformed maps, and bad presets", () => {
    expect(decodeFamilySettings({}).error).toBeDefined();
    expect(decodeFamilySettings({ version: 2 }).error).toBeDefined();
    expect(
      decodeFamilySettings({
        version: FAMILY_SETTINGS_VERSION,
        roles: { r: "" },
        plugins: {},
      }).error,
    ).toBeDefined();
    expect(
      decodeFamilySettings({
        version: FAMILY_SETTINGS_VERSION,
        roles: {},
        plugins: { guardian: "yes" },
      }).error,
    ).toBeDefined();
    expect(
      decodeFamilySettings({
        version: FAMILY_SETTINGS_VERSION,
        roles: {},
        plugins: {},
        preset: "  ",
      }).error,
    ).toBeDefined();
  });
});

describe("settingsFromConfig and projection", () => {
  test("a recorded editor opt-out survives a default-on upgrade without rewriting metadata", () => {
    const stored = { "hashline-edit": false };
    const decoded = decodeFamilySettings({
      version: 1,
      roles: {},
      plugins: stored,
    });
    expect(decoded.settings?.plugins).toEqual({ "edit-routing": false });
    const live = baseConfig();
    live.plugins["edit-routing"] = { enabled: true, routing: { default: "native" } };
    expect(projectFamilyConfig(decoded.settings!, live).plugins["edit-routing"]).toEqual({
      enabled: false,
      routing: { default: "native" },
    });
    expect(stored).toEqual({ "hashline-edit": false });

    const both = decodeFamilySettings({
      version: 1,
      roles: {},
      plugins: { "edit-routing": true, "hashline-edit": false },
    });
    expect(both.error).toBeUndefined();
    expect(both.settings?.plugins).toEqual({ "edit-routing": true });

    const family = settingsFromConfig(baseConfig());
    expect(family.plugins["edit-routing"]).toBe(true);
    expect(family.plugins).not.toHaveProperty("hashline-edit");
  });

  test("the canonical editor key governs the live routing table", () => {
    const live = baseConfig();
    live.plugins = { "edit-routing": false };
    const family = settingsFromConfig(live);
    expect(family.plugins["edit-routing"]).toBe(false);
    const routing = { default: "native", rules: { kimi: "edit" } } as const;
    live.plugins = { "edit-routing": { enabled: true, routing } };
    const disabled = projectFamilyConfig(family, live);
    expect(disabled.plugins["edit-routing"]).toEqual({ enabled: false, routing });
    const enabled = projectFamilyConfig({ ...family, plugins: { "edit-routing": true } }, disabled);
    expect(enabled.plugins["edit-routing"]).toEqual({ enabled: true, routing });
  });

  test("old families do not adopt new context defaults or idle consent", () => {
    const live = baseConfig();
    const family = settingsFromConfig(live);
    expect(family.plugins["context-management"]).toBe(true);
    live.plugins["context-management"] = { enabled: true, idleCompaction: true };
    const records: Record<string, boolean>[] = [{}, { "context-management": false }];
    for (const plugins of records) {
      expect(projectFamilyConfig({ ...family, plugins }, live).plugins["context-management"]).toBe(
        false,
      );
    }
    expect(projectFamilyConfig(family, live).plugins["context-management"]).toEqual(
      live.plugins["context-management"],
    );
  });

  test("resolves toggles and roles from the effective config", () => {
    const settings = settingsFromConfig(baseConfig());
    expect(settings.version).toBe(1);
    expect(settings.roles).toEqual({ smart: "prov/m-smart", fast: "prov/m-fast" });
    expect(settings.plugins.guardian).toBe(false);
    expect(settings.plugins["peak-hours"]).toBe(true);
    // Retired plugins are never re-recorded from live defaults.
    expect(settings.plugins).not.toHaveProperty("tool-history-compaction");
    expect(settings.plugins).not.toHaveProperty("system-context-injection");
    expect(settings.preset).toBeUndefined();
    expect(settings).not.toHaveProperty("profile");
  });

  test("projection keeps live detail and credentials while settings govern toggles", () => {
    const settings = settingsFromConfig(baseConfig());
    const live = baseConfig();
    live.roles = { smart: "prov/m-new" };
    live.plugins = {
      ...live.plugins,
      guardian: true,
      "peak-hours": { enabled: false, schedules: { p: { windows: [] } } },
    };
    const projected = projectFamilyConfig(settings, live);
    // Family-governed fields come from the settings record.
    expect(projected.roles).toEqual({ smart: "prov/m-smart", fast: "prov/m-fast" });
    // Orchestration is not part of the projected document at all.
    expect(projected).not.toHaveProperty("orchestration");
    expect(projected.plugins.guardian).toBe(false);
    // Resolved-enabled overrides a later live disable while live detail survives.
    expect(projected.plugins["peak-hours"]).toEqual({
      enabled: true,
      schedules: { p: { windows: [] } },
    });
    // Credential-bearing sections pass through from live untouched.
    expect(projected.web).toEqual(live.web);
  });

  test("projection does not mutate the live config", () => {
    const settings = settingsFromConfig(baseConfig());
    const live = baseConfig();
    const before = structuredClone(live);
    projectFamilyConfig(settings, live);
    expect(live).toEqual(before);
  });

  test("settingsId is stable and differs across values", () => {
    const a = settingsFromConfig(baseConfig());
    expect(settingsId(a)).toBe(settingsId(a));
    const changed = { ...a, preset: "vv-test" };
    expect(settingsId(a)).not.toBe(settingsId(changed));
  });
});

describe("read-modify-write merge", () => {
  test("merge sets only the settings key and preserves foreign keys", () => {
    const foreign = { user: { note: "keep me" }, count: 3 };
    const settings = settingsFromConfig(baseConfig());
    const merged = mergeSettingsIntoMetadata(foreign, settings);
    expect(merged.user).toEqual({ note: "keep me" });
    expect(merged.count).toBe(3);
    expect(merged[SESSION_SETTINGS_METADATA_KEY]).toEqual(settings);
  });

  test("merge tolerates absent metadata and readSettingsFromMetadata round-trips", () => {
    const settings = settingsFromConfig(baseConfig());
    const merged = mergeSettingsIntoMetadata(undefined, settings);
    const read = readSettingsFromMetadata(merged);
    expect(read && "settings" in read ? read.settings : undefined).toEqual(settings);
    expect(readSettingsFromMetadata(undefined)).toBeUndefined();
    const missing = readSettingsFromMetadata({ other: 1 });
    expect(missing).toBeUndefined();
    const broken = readSettingsFromMetadata({ [SESSION_SETTINGS_METADATA_KEY]: { version: 9 } });
    expect(broken && "error" in broken ? broken.error : undefined).toBeDefined();
  });
});

describe("lineage resolution", () => {
  const sessions = new Map<string, NativeSessionView>([
    ["ses_root", { id: "ses_root", locationDirectory: "/w" }],
    ["ses_child", { id: "ses_child", parentID: "ses_root" }],
    ["ses_grand", { id: "ses_grand", forkSessionID: "ses_child" }],
    [
      "ses_aux",
      { id: "ses_aux", parentID: "ses_root", metadata: { vvocAuxiliary: { kind: "title" } } },
    ],
  ]);
  const readSession = async (sessionID: string) => sessions.get(sessionID);

  test("walks parentID and fork links to the root", async () => {
    await expect(resolveSessionFamily({ sessionID: "ses_grand", readSession })).resolves.toEqual(
      sessions.get("ses_root")!,
    );
    await expect(resolveSessionFamily({ sessionID: "ses_child", readSession })).resolves.toEqual(
      sessions.get("ses_root")!,
    );
    await expect(resolveSessionFamily({ sessionID: "ses_root", readSession })).resolves.toEqual(
      sessions.get("ses_root")!,
    );
  });

  test("refuses cycles and missing sessions", async () => {
    const cyclic = new Map<string, NativeSessionView>([
      ["a", { id: "a", parentID: "b" }],
      ["b", { id: "b", parentID: "a" }],
    ]);
    await expect(
      resolveSessionFamily({ sessionID: "a", readSession: async (id) => cyclic.get(id) }),
    ).rejects.toBeInstanceOf(SessionLineageError);
    await expect(
      resolveSessionFamily({ sessionID: "ses_ghost", readSession }),
    ).rejects.toBeInstanceOf(SessionLineageError);
  });

  test("birthable roots exclude parented sessions and internal agents", () => {
    expect(isFamilyRootView(sessions.get("ses_root")!)).toBe(true);
    expect(isFamilyRootView(sessions.get("ses_child")!)).toBe(false);
    expect(isFamilyRootView({ id: "t", agent: "title" })).toBe(false);
    expect(isFamilyRootView({ id: "s", agent: "summary" })).toBe(false);
    expect(isFamilyRootView({ id: "c", agent: "compaction" })).toBe(false);
    expect(INTERNAL_PRIMARY_AGENTS.has("title")).toBe(true);
  });
});
