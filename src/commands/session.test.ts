import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applySessionSettingsAction,
  describeFamilySettings,
  parseSessionSettingsAction,
  readFamilySettingsViaClient,
} from "./session.js";
import type { SessionSettingsClient } from "../runtime/session-settings.js";
import { readSettingsFromMetadata } from "../runtime/session-settings.js";
import { createDefaultVvocConfig, renderVvocConfig } from "../lib/vvoc-config.js";

const tempDirs: string[] = [];
let previousDataHome: string | undefined;
beforeEach(async () => {
  previousDataHome = process.env.XDG_DATA_HOME;
  const dataHome = await makeProject();
  tempDirs.push(dataHome);
  process.env.XDG_DATA_HOME = dataHome;
});
afterEach(async () => {
  if (previousDataHome === undefined) delete process.env.XDG_DATA_HOME;
  else process.env.XDG_DATA_HOME = previousDataHome;
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

interface FakeSession {
  readonly id: string;
  parentID?: string;
  forkSessionID?: string;
  metadata?: Record<string, unknown>;
}

class FakeHost {
  readonly sessions = new Map<string, FakeSession>();
  readonly updates: Array<{ sessionID: string; metadata: Record<string, unknown> }> = [];

  add(session: FakeSession): void {
    this.sessions.set(session.id, { ...session });
  }

  client(): SessionSettingsClient {
    return {
      session: {
        get: async ({ sessionID }) => {
          const session = this.sessions.get(sessionID);
          if (session === undefined) throw new Error(`unknown session ${sessionID}`);
          return {
            id: session.id,
            ...(session.parentID === undefined ? {} : { parentID: session.parentID }),
            ...(session.forkSessionID === undefined
              ? {}
              : { forkSessionID: session.forkSessionID }),
            ...(session.metadata === undefined ? {} : { metadata: session.metadata }),
          };
        },
        update: async ({
          sessionID,
          metadata,
        }: {
          sessionID: string;
          metadata?: Record<string, unknown>;
        }) => {
          const session = this.sessions.get(sessionID);
          if (session === undefined) throw new Error(`unknown session ${sessionID}`);
          // Native semantics: the whole metadata map is replaced.
          this.sessions.set(sessionID, { ...session, metadata });
          this.updates.push({ sessionID, metadata: { ...metadata } });
          return { id: sessionID };
        },
      },
    };
  }
}

async function writeProjectConfig(
  dir: string,
  mutate: (config: ReturnType<typeof createDefaultVvocConfig>) => void,
): Promise<string> {
  await mkdir(join(dir, ".vvoc"), { recursive: true });
  const config = createDefaultVvocConfig();
  mutate(config);
  await writeFile(join(dir, ".vvoc", "vvoc.json"), renderVvocConfig(config), "utf8");
  return dir;
}

function makeProject(): Promise<string> {
  return mkdtemp(join(tmpdir(), "vvoc-session-set-"));
}

describe("parseSessionSettingsAction", () => {
  test("parses every shared text action", () => {
    expect(parseSessionSettingsAction("preset vv-zai")).toEqual({
      kind: "preset",
      name: "vv-zai",
    });
    expect(() => parseSessionSettingsAction("profile orchestrated")).toThrow(
      /unknown settings action/,
    );
    expect(parseSessionSettingsAction("role smart prov/m2#high")).toEqual({
      kind: "role-set",
      roleId: "smart",
      model: "prov/m2#high",
    });
    expect(parseSessionSettingsAction("role unset smart")).toEqual({
      kind: "role-unset",
      roleId: "smart",
    });
    expect(parseSessionSettingsAction("plugin secrets-redaction off")).toEqual({
      kind: "plugin",
      plugin: "secrets-redaction",
      enabled: false,
    });
    expect(parseSessionSettingsAction("pull-defaults")).toEqual({ kind: "pull-defaults" });
  });

  test("rejects empty and unknown actions with the accepted syntax", () => {
    expect(() => parseSessionSettingsAction("")).toThrow("settings action required");
    expect(() => parseSessionSettingsAction("freeze")).toThrow(/unknown settings action/);
    expect(() => parseSessionSettingsAction("plugin secrets-redaction")).toThrow(/usage: plugin/);
  });
});

describe("applySessionSettingsAction", () => {
  test("independent clients editing siblings concurrently retain both changes", async () => {
    const host = new FakeHost();
    host.add({
      id: "root",
      metadata: { "vvoc:settings": { version: 1, roles: {}, plugins: {} } },
    });
    host.add({ id: "left", parentID: "root" });
    host.add({ id: "right", parentID: "root" });

    await Promise.all([
      applySessionSettingsAction({
        client: host.client(),
        sessionID: "left",
        action: { kind: "role-set", roleId: "smart", model: "prov/m2" },
      }),
      applySessionSettingsAction({
        client: host.client(),
        sessionID: "right",
        action: parseSessionSettingsAction("plugin secrets-redaction off"),
      }),
    ]);

    expect(host.sessions.get("root")?.metadata?.["vvoc:settings"]).toMatchObject({
      version: 1,
      roles: { smart: "prov/m2" },
      plugins: { "secrets-redaction": false },
    });
  });

  test("CLI and TUI actions write the canonical editor toggle and reject the retired alias", async () => {
    const host = new FakeHost();
    const record = { version: 1, roles: {}, plugins: { "edit-routing": false } };
    host.add({ id: "root", metadata: { "vvoc:settings": record } });
    const target = { client: host.client(), sessionID: "root" };
    await applySessionSettingsAction({
      ...target,
      action: { kind: "plugin", plugin: "edit-routing", enabled: true },
    });
    expect(host.updates[0]?.metadata["vvoc:settings"]).toEqual({
      ...record,
      plugins: { "edit-routing": true },
    });
    await expect(
      applySessionSettingsAction({
        ...target,
        action: parseSessionSettingsAction("plugin hashline-edit off"),
      }),
    ).rejects.toThrow(/unknown plugin/);
    expect(host.updates).toHaveLength(1);
  });

  test("changes only the named family and preserves foreign metadata keys", async () => {
    const host = new FakeHost();
    host.add({ id: "root_a", metadata: { user: { note: "keep me" } } });
    host.add({ id: "child_a", parentID: "root_a" });
    host.add({ id: "root_b", metadata: { other: 1 } });

    const project = await makeProject();
    try {
      const result = await applySessionSettingsAction({
        client: host.client(),
        sessionID: "child_a",
        action: { kind: "role-set", roleId: "smart", model: "prov/m2#high" },
        cwd: project,
        configDir: project,
      });
      expect(result.rootID).toBe("root_a");
      // Family A was written through a child id, exactly once, at the root.
      expect(host.updates).toHaveLength(1);
      expect(host.updates[0]?.sessionID).toBe("root_a");
      // The foreign metadata key survived the replace-semantics write.
      expect(host.sessions.get("root_a")?.metadata?.user).toEqual({ note: "keep me" });
      expect(readSettingsFromMetadata(host.sessions.get("root_a")?.metadata)).toMatchObject({
        settings: { roles: { smart: "prov/m2#high" } },
      });
      // Family B was not touched.
      expect(host.sessions.get("root_b")?.metadata).toEqual({ other: 1 });
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("preset merges its roles into the effective default roles", async () => {
    const host = new FakeHost();
    host.add({ id: "ses_root" });
    const project = await makeProject();
    try {
      await writeProjectConfig(project, (config) => {
        config.presets["vv-test"] = {
          description: "test preset",
          agents: { smart: "prov/m-smart#high", fast: "prov/m-fast" },
        };
      });
      const result = await applySessionSettingsAction({
        client: host.client(),
        sessionID: "ses_root",
        action: { kind: "preset", name: "vv-test" },
        cwd: project,
        configDir: project,
      });
      expect(result.settings.preset).toBe("vv-test");
      expect(result.settings).not.toHaveProperty("profile");
      // Like `vvoc preset <name>`, the preset changes only its own roles.
      expect(result.settings.roles).toEqual({
        ...createDefaultVvocConfig().roles,
        smart: "prov/m-smart#high",
        fast: "prov/m-fast",
      });
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("preset keeps roles already recorded on the family", async () => {
    const host = new FakeHost();
    host.add({
      id: "ses_root",
      metadata: {
        "vvoc:settings": {
          version: 1,
          roles: { smart: "prov/m-old", fast: "prov/m-fast", custom: "prov/m-custom" },
          plugins: {},
        },
      },
    });
    const project = await makeProject();
    try {
      await writeProjectConfig(project, (config) => {
        config.presets["vv-partial"] = {
          description: "partial preset",
          agents: { smart: "prov/m-smart#high" },
        };
      });
      const result = await applySessionSettingsAction({
        client: host.client(),
        sessionID: "ses_root",
        action: { kind: "preset", name: "vv-partial" },
        cwd: project,
        configDir: project,
      });
      expect(result.settings.roles).toEqual({
        smart: "prov/m-smart#high",
        fast: "prov/m-fast",
        custom: "prov/m-custom",
      });
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("unknown preset names fail without writing metadata", async () => {
    const host = new FakeHost();
    host.add({ id: "ses_root" });
    const project = await makeProject();
    try {
      await expect(
        applySessionSettingsAction({
          client: host.client(),
          sessionID: "ses_root",
          action: { kind: "preset", name: "missing" },
          cwd: project,
          configDir: project,
        }),
      ).rejects.toThrow(/unknown preset: missing/);
      expect(host.updates).toHaveLength(0);
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("role set and role unset update exactly one role entry", async () => {
    const host = new FakeHost();
    host.add({ id: "ses_root" });
    const project = await makeProject();
    try {
      const set = await applySessionSettingsAction({
        client: host.client(),
        sessionID: "ses_root",
        action: { kind: "role-set", roleId: "smart", model: "prov/m2#high" },
        cwd: project,
        configDir: project,
      });
      expect(set.settings.roles.smart).toBe("prov/m2#high");
      const unset = await applySessionSettingsAction({
        client: host.client(),
        sessionID: "ses_root",
        action: { kind: "role-unset", roleId: "smart" },
        cwd: project,
        configDir: project,
      });
      expect(unset.settings.roles.smart).toBeUndefined();
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("invalid role ids and unknown plugin names are rejected before any write", async () => {
    const host = new FakeHost();
    host.add({ id: "ses_root" });
    const project = await makeProject();
    try {
      await expect(
        applySessionSettingsAction({
          client: host.client(),
          sessionID: "ses_root",
          action: { kind: "role-set", roleId: "Bad Role", model: "prov/m" },
          cwd: project,
          configDir: project,
        }),
      ).rejects.toThrow(/invalid role id/);
      await expect(
        applySessionSettingsAction({
          client: host.client(),
          sessionID: "ses_root",
          action: { kind: "plugin", plugin: "not-a-plugin", enabled: true },
          cwd: project,
          configDir: project,
        }),
      ).rejects.toThrow(/unknown plugin/);
      expect(host.updates).toHaveLength(0);
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("pull-defaults replaces the record with the current effective defaults", async () => {
    const host = new FakeHost();
    host.add({
      id: "ses_root",
      metadata: { keep: "me" },
    });
    const project = await makeProject();
    try {
      const result = await applySessionSettingsAction({
        client: host.client(),
        sessionID: "ses_root",
        action: { kind: "pull-defaults" },
        cwd: project,
        configDir: project,
      });
      expect(result.settings.preset).toBeUndefined();
      // The RMW write still preserves the foreign key.
      expect(host.sessions.get("ses_root")?.metadata?.keep).toBe("me");
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  test("readFamilySettingsViaClient resolves through lineage or undefined when unborn", async () => {
    const host = new FakeHost();
    host.add({ id: "ses_root" });
    host.add({ id: "ses_child", parentID: "ses_root" });
    const client = host.client();
    expect(await readFamilySettingsViaClient({ client, sessionID: "ses_child" })).toBeUndefined();
    const project = await makeProject();
    tempDirs.push(project);
    await applySessionSettingsAction({
      client,
      sessionID: "ses_child",
      action: { kind: "role-set", roleId: "smart", model: "prov/m2" },
      cwd: project,
      configDir: project,
    });
    const read = await readFamilySettingsViaClient({ client, sessionID: "ses_child" });
    expect(read?.roles.smart).toBe("prov/m2");
  });

  test("an obsolete recorded profile is ignored and dropped by an explicit rewrite", async () => {
    const host = new FakeHost();
    host.add({
      id: "ses_root",
      metadata: {
        "vvoc:settings": {
          version: 1,
          roles: { smart: "prov/m-old" },
          profile: "delegated",
          plugins: {},
        },
      },
    });
    const client = host.client();
    const project = await makeProject();
    tempDirs.push(project);

    const legacy = await readFamilySettingsViaClient({ client, sessionID: "ses_root" });
    expect(legacy?.roles.smart).toBe("prov/m-old");
    expect(legacy).not.toHaveProperty("profile");

    await applySessionSettingsAction({
      client,
      sessionID: "ses_root",
      action: { kind: "role-set", roleId: "smart", model: "prov/m2" },
      cwd: project,
      configDir: project,
    });
    const rewritten = readSettingsFromMetadata(host.sessions.get("ses_root")?.metadata);
    expect(rewritten?.settings?.roles.smart).toBe("prov/m2");
    expect(rewritten?.settings).not.toHaveProperty("profile");
  });
});

describe("describeFamilySettings", () => {
  test("renders bounded deterministic summary lines", () => {
    const lines = describeFamilySettings({
      version: 1,
      preset: "vv-zai",
      roles: { smart: "prov/m2", default: "prov/m1" },
      plugins: { "secrets-redaction": true, "edit-routing": false },
    });
    expect(lines).toEqual([
      "preset: vv-zai",
      "roles: default=prov/m1, smart=prov/m2",
      "plugins: edit-routing=off, secrets-redaction=on",
    ]);

    const defaults = describeFamilySettings({
      version: 1,
      roles: { default: "prov/m1" },
      plugins: {},
    });
    expect(defaults).toEqual(["roles: default=prov/m1", "plugins: (defaults)"]);
  });
});
