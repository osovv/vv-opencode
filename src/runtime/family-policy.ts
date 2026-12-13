// FILE: src/runtime/family-policy.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Resolve host-verified family policy. Keep observation strictly separate from migration and admission.
//   SCOPE: Coalesce only reads not yet dispatched, initialize absent local roots under writer exclusion, retry deferred migration. Never cache policy across reads.
//   DEPENDS: [src/runtime/session-settings.ts, src/runtime/snapshot-config.ts, src/runtime/types.ts, src/runtime/coordination.ts]
//   LINKS: [M-NATIVE-RUNTIME, V-M-NATIVE-RUNTIME]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   createFamilyPolicy - Bind read-only inspection and work admission to a single native location.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-003 - Separate family policy and side effects from runtime assembly.]
// END_CHANGE_SUMMARY

import { withFamilyLock } from "./coordination.js";
import { parseRoleSelections } from "./snapshot-config.js";
import {
  isFamilyRootView,
  mergeSettingsIntoMetadata,
  migrateFamilyBindings,
  fileLegacyBindingsReader,
  projectFamilyConfig,
  readSettingsFromMetadata,
  resolveSessionFamily,
  settingsFromConfig,
  settingsId,
  type FamilySettings,
  type FamilySettingsView,
} from "./session-settings.js";
import type { EffectiveRuntimeConfig, NativeSessionView } from "./types.js";

export async function createFamilyPolicy(deps: {
  projectID: string;
  readSession(id: string): Promise<NativeSessionView>;
  update(sessionID: string, metadata: Record<string, unknown>): Promise<void>;
  ownsDirectory(directory: string | undefined): boolean;
  config(): EffectiveRuntimeConfig;
  freshConfig(): Promise<EffectiveRuntimeConfig>;
  diagnostic(message: string): void;
}) {
  const { readSession, ownsDirectory, diagnostic } = deps;
  // A later consumer must never join a read which already sampled a pre-move
  // location or pre-edit policy. Drop the promise BEFORE calling the host.
  const queued = new Map<string, Promise<NativeSessionView>>();
  function read(id: string) {
    const pending = queued.get(id);
    if (pending) return pending;
    const request = Promise.resolve().then(() => {
      queued.delete(id);
      return readSession(id);
    });
    queued.set(id, request);
    return request;
  }
  function view(
    root: NativeSessionView,
    settings: FamilySettings,
    source: FamilySettingsView["source"],
  ): FamilySettingsView | undefined {
    try {
      return {
        familyId: root.id,
        locationDirectory: root.locationDirectory,
        rootModel: root.model,
        settings,
        vvoc: projectFamilyConfig(settings, deps.config().vvoc),
        roleModels: parseRoleSelections(settings.roles),
        source,
        settingsId: settingsId(settings),
      };
    } catch {
      diagnostic("Family settings roles are invalid.");
      return undefined;
    }
  }

  async function rootOf(requester: NativeSessionView) {
    return resolveSessionFamily({
      sessionID: requester.id,
      readSession: async (id) => (id === requester.id ? requester : read(id)),
    });
  }
  // The inspection handler already checked the requester against both project
  // and directory. No defaults, migration retries or creation on this path.
  async function inspect(requester: NativeSessionView) {
    const root = await rootOf(requester);
    const recorded = readSettingsFromMetadata(root.metadata)?.settings;
    return recorded && view(root, recorded, "metadata");
  }

  // Migration and first use compete with explicit CLI/TUI edits. Only the
  // owner can initialize a root. An intervening valid record always wins.
  async function initialize(id: string, legacy?: FamilySettings) {
    return withFamilyLock(id, async () => {
      let settings = legacy;
      if (!settings) {
        const config = await deps.freshConfig().catch(() => {
          diagnostic("Fresh config read failed at birth; using cached configuration.");
          return deps.config();
        });
        settings = settingsFromConfig(config.vvoc);
      }
      const root = await readSession(id);
      if (root.id !== id || !isFamilyRootView(root) || !ownsDirectory(root.locationDirectory))
        throw Error("Family initialization requires a locally owned root.");
      const current = readSettingsFromMetadata(root.metadata);
      if (current?.settings || (legacy && current)) return current.settings;
      try {
        await deps.update(id, mergeSettingsIntoMetadata(root.metadata, settings));
      } catch (error) {
        if (legacy) throw error;
        diagnostic("Family settings write failed; using live configuration until retry.");
        return undefined;
      }
      return settings;
    });
  }

  let deferred: ReadonlySet<string> | undefined;
  let migration: Promise<void> | undefined;
  const ensureMigration = () =>
    (migration ??= migrateFamilyBindings({
      reader: fileLegacyBindingsReader({ scopeKey: deps.projectID }),
      readSession: async (id) => {
        try {
          return await readSession(id);
        } catch (error) {
          if ((error as { _tag?: string })?._tag === "Session.NotFoundError") return undefined;
          throw error;
        }
      },
      writeSettings: async (id, settings) => {
        await initialize(id, settings);
      },
    })
      .then((outcome) => {
        deferred = outcome.inventoryUnavailable ? undefined : new Set(outcome.failed);
        if (!outcome.pruned) diagnostic("Legacy migration or cleanup remains pending.");
      })
      .catch(() => {
        deferred = undefined;
        diagnostic("Legacy migration deferred.");
      })
      .finally(() => {
        migration = undefined;
      }));
  await ensureMigration();
  const births = new Map<string, Promise<FamilySettings | undefined>>();
  async function configFor(id: string): Promise<FamilySettingsView | undefined> {
    try {
      const requester = await read(id);
      if (requester.id !== id || !ownsDirectory(requester.locationDirectory)) return undefined;
      const root = await rootOf(requester);
      const recorded = readSettingsFromMetadata(root.metadata);
      let settings = recorded?.settings;
      if (recorded?.error) diagnostic("Family settings are invalid.");
      if (!settings && isFamilyRootView(root)) {
        if (!ownsDirectory(root.locationDirectory)) return undefined;
        if (!deferred || deferred.has(root.id)) {
          await ensureMigration();
          if (!deferred || deferred.has(root.id)) return undefined;
        }
        let birth = births.get(root.id);
        if (!birth) {
          birth = initialize(root.id).finally(() => {
            births.delete(root.id);
          });
          births.set(root.id, birth);
        }
        settings = await birth;
      }
      return (
        (settings && view(root, settings, "metadata")) ??
        view({ id: root.id }, settingsFromConfig(deps.config().vvoc), "config")
      );
    } catch {
      diagnostic("Family resolution failed.");
      return undefined;
    }
  }
  async function readOnly(id: string) {
    const requester = await read(id);
    if (requester.id !== id || !ownsDirectory(requester.locationDirectory)) return undefined;
    return inspect(requester);
  }
  return { inspect, configFor, readOnly };
}
