// FILE: src/lib/opencode/vvoc-orchestration-migration.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Remove retired settings before setup writes. Sync alone accepts file symlinks, backs up the resolved document and replaces its target without replacing the link.
//   SCOPE: Scope-aware removal of plugins.spec-guard and legacy orchestration, rejecting unsafe inputs before replacement. Preflight obsolete settings across affected scopes, back up originals privately and apply only validated edits.
//   DEPENDS: [jsonc-parser, node:fs/promises, node:path, src/lib/vvoc-config.ts, src/lib/opencode/migration-backup.ts]
//   LINKS: [M-CLI-CONFIG, V-M-CLI-CONFIG]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   MigratedVvocDocument - One migrated document with its removed sections and backup path.
//   migrateVvocConfig - Validate all affected profiles, back up originals, then replace and report changed files.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-STAGED-MIGRATION T-001 - Delegate guarded replacement while retaining multi-profile recovery reporting.]
// END_CHANGE_SUMMARY

import { parseVvocConfigText, retiredPluginError } from "../vvoc-config.js";
import { applyEdits, modify, visit } from "jsonc-parser";
import { lstat, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import {
  BackupSafetyError,
  readMigrationInput,
  replaceMigrationFile,
  saveMigrationBackup,
} from "./migration-backup.js";

/** One migrated document with its removed sections and backup path. */
export interface MigratedVvocDocument {
  readonly path: string;
  readonly sections: readonly string[];
  readonly backupPath: string;
}

const EDIT_OPTIONS = {
  formattingOptions: { insertSpaces: true, tabSize: 2, eol: "\n" },
} as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// START_BLOCK_MIGRATION_PREFLIGHT
function readDocument(bytes: Buffer, path: string): Record<string, unknown> {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    const document: unknown = JSON.parse(text);
    if (!isRecord(document)) throw new Error();
    // JSON.parse alone silently chooses the last occurrence, whereas modify can edit the first.
    const stack: Set<string>[] = [];
    visit(text, {
      onObjectBegin() {
        stack.push(new Set());
      },
      onObjectProperty(name) {
        const keys = stack[stack.length - 1]!;
        if (keys.has(name)) throw new Error();
        keys.add(name);
      },
      onObjectEnd() {
        stack.pop();
      },
    });
    return document;
  } catch {
    throw new Error(`${path}: invalid JSON or duplicate keys; correct the file before setup.`);
  }
}

// END_BLOCK_MIGRATION_PREFLIGHT

// START_BLOCK_MIGRATE_VVOC_CONFIG
/** Sync handles legacy orchestration too. Setup only migrates profiles carrying the retired guard. */
export async function migrateVvocConfig(
  paths: ReadonlyArray<{ readonly vvocConfigPath: string; readonly projectRoot?: string }>,
  mode: "sync" | "setup",
  report: (message: string) => void = console.log,
) {
  const migrated: MigratedVvocDocument[] = [];
  const unchanged: string[] = [];
  const linked = new Set<string>();
  const targets = new Set<string>();
  const pending: Array<{
    path: string;
    source: string;
    original: Buffer;
    edited: string;
    sections: string[];
  }> = [];
  for (const filePath of new Set(paths.map((entry) => resolve(entry.vvocConfigPath)))) {
    let target = filePath;
    if (mode === "sync") {
      const entry = await lstat(filePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error;
      });
      if (entry?.isSymbolicLink()) {
        if ((await lstat(dirname(filePath))).isSymbolicLink())
          throw new Error(`${filePath}: refuse linked configuration directory.`);
        target = await realpath(filePath).catch(() => {
          throw new Error(`${filePath}: cannot resolve configuration link; check its target.`);
        });
        linked.add(filePath);
      }
    }
    const original = (await readMigrationInput(target))?.bytes;
    if (!original) {
      if (linked.has(filePath)) throw new Error(`${filePath}: missing configuration link target.`);
      unchanged.push(filePath);
      continue;
    }
    if (targets.has(target)) throw new Error(`${filePath}: linked profiles share a target.`);
    targets.add(target);
    const document = readDocument(original, filePath);
    const text = original.toString("utf8");
    let edited = text;
    const sections: string[] = [];
    if (retiredPluginError(document)) {
      edited = applyEdits(
        edited,
        modify(edited, ["plugins", "spec-guard"], undefined, EDIT_OPTIONS),
      );
      sections.push("plugins.spec-guard");
    } else if (mode === "setup") {
      unchanged.push(filePath);
      continue;
    }
    if (Object.hasOwn(document, "orchestration")) {
      edited = applyEdits(edited, modify(edited, ["orchestration"], undefined, EDIT_OPTIONS));
      sections.push("orchestration");
    }
    if (isRecord(document.presets)) {
      for (const [presetName, preset] of Object.entries(document.presets)) {
        if (!isRecord(preset) || !Object.hasOwn(preset, "orchestration")) continue;
        edited = applyEdits(
          edited,
          modify(edited, ["presets", presetName, "orchestration"], undefined, EDIT_OPTIONS),
        );
        sections.push(`presets.${presetName}.orchestration`);
      }
    }

    try {
      parseVvocConfigText(edited, filePath);
    } catch {
      throw new Error(
        `${filePath}: invalid configuration. Correct the settings before setup; no migration has been written.`,
      );
    }
    if (sections.length === 0) {
      unchanged.push(filePath);
      continue;
    }
    pending.push({ path: target, source: filePath, original, edited, sections });
  }

  const backups: Awaited<ReturnType<typeof saveMigrationBackup>>[] = [];
  let action = "";
  try {
    for (const { path, source, original } of pending) {
      action = `create backup for ${path}`;
      const profile = paths.find((item) => resolve(item.vvocConfigPath) === source);
      backups.push(await saveMigrationBackup(path, original, source, profile?.projectRoot));
    }
    for (const [i, { path, edited, sections }] of pending.entries()) {
      const backup = backups[i]!;
      const { backupPath } = backup;
      action = `replace ${path}`;
      await replaceMigrationFile(backup, edited, "vvoc");
      migrated.push({ path, sections, backupPath });
      report(`Migrated ${path} (removed: ${sections.join(", ")}; backup: ${backupPath})`);
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const reason = error instanceof BackupSafetyError ? error.message : code;
    throw new Error(
      `Could not ${action}${reason ? ` (${reason})` : ""}. Changed: ${migrated.map((item) => item.path).join(", ") || "none"}. Backups: ${backups.map((item) => item.backupPath).join(", ") || "none"}. Inspect files and restore affected originals if needed before retrying vvoc sync.`,
    );
  }
  return { migrated, unchanged, linked };
}
// END_BLOCK_MIGRATE_VVOC_CONFIG
