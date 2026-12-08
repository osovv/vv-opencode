// FILE: src/lib/agent-tool-catalog.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Own the pure four-tool agent-tool catalog: one entry per vvoc-owned registered tool aggregating its descriptor contract, model-facing vocabularies, checked positive/negative operation fixtures, execute-time defaults, state/host prerequisites, conditional requirements, path kinds, result variants, representative errors, a deterministic generated reference renderer, a fixture runner over the actual exported validators/result schemas, and the recorded contract-size baseline.
//   SCOPE: Catalog aggregation and reference generation only. Imports descriptor modules (edit schemas, web schemas) and shared contract primitives; never imports plugin factories, config, stores, filesystem, or network, so no catalog-to-runtime cycle exists. Fixtures are pure synthetic data validated through the owning runtime validators; the catalog grants no permission, state eligibility, or acceptance.
//   DEPENDS: [src/lib/agent-tool-contract.ts, src/plugins/hashline-edit/schemas.ts, src/plugins/web-tools/schemas.ts, zod (types)]
//   LINKS: [M-AGENT-TOOL-CONTRACT, M-PLUGIN-HASHLINE-EDIT, M-PLUGIN-WEB-TOOLS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   CatalogOperation - One checked positive/negative input fixture with coverage metadata.
//   CatalogVocabulary - A model-facing closed vocabulary for one discriminated input field.
//   CatalogDefault - An execute-time default applied by a tool schema.
//   CatalogPathKind - Declared meaning and rules for one path argument.
//   CatalogResultVariant - One checked result-family fixture for a tool.
//   CatalogErrorExample - Representative failure diagnostic path/expectation.
//   CatalogValidationResult - Structural validation outcome exposed for fixture checks.
//   AgentToolCatalogEntry - Aggregated catalog entry for one owned tool.
//   CONTRACT_REFERENCE_PACKAGE_PATH - Package-relative path of the generated reference document.
//   CONTRACT_SIZE_BASELINE - Recorded pre-change contract-size baseline with provenance.
//   agentToolCatalog - The four owned tool catalog entries.
//   AGENT_TOOL_CATALOG_TOOL_IDS - Sorted tool ids covered by the catalog.
//   catalogToolIds - Sorted tool ids covered by the catalog.
//   measureCatalogContractSize - Current description/input-schema UTF-8 byte measurement.
//   validateAgentToolCatalog - Run every catalog fixture through the actual validators/result schemas.
//   ResultBranchAncestor - Nested object-path requirement a result fixture must satisfy.
//   ResultBranchLocation - One union branch location with its fixture value path.
//   collectResultBranches - Enumerate nested discriminated-union branches in a result schema.
//   resultBranchGaps - Result-schema branches a single entry's fixtures do not cover.
//   resultCoverageGaps - Result-schema union branches not covered by any catalog fixture.
//   findOpaqueInputObjects - Arbitrary (non-closed) object/unconstrained nodes in a published input schema.
//   renderToolContractsReference - Deterministic Markdown reference generated from the catalog.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-REMOVE-WORKFLOW-PLUGIN - Removed the five retired workflow tool entries and their descriptor imports; the catalog now covers the four surviving edit/web tools and the reference renders from them alone.]
//   PREVIOUS: [direct change - Added the deepseek provider result fixtures for web_search and web_fetch alongside the existing provider families. Prior: C-AGENT-TOOL-CONTRACTS T-008 correction r2 - Array-element traversal with finite-primitive (boolean/number) literal discriminators so batch item and nested provider families are coverage-checked; added the batch-failure fixture and the per-operation/branch negative fixtures for review_only, generic open paths, request_changes/rework, verify/review/bind/amend/record_approval/revoke_authority, delete/rename/replace/prepend, and every freshness/format branch.]
// END_CHANGE_SUMMARY

import { z, type ZodRawShape, type ZodType } from "zod";
import {
  AGENT_TOOL_CONTRACT_REVISION,
  PACKAGE_NAME,
  PACKAGE_VERSION,
  type ContractIssue,
  type OwnedToolContract,
} from "./agent-tool-contract.js";
import {
  HASHLINE_EDIT_TOOL_ID,
  STR_REPLACE_EDITOR_TOOL_ID,
  hashlineEditContract,
  hashlineEditMetadataSchema,
  strReplaceEditorContract,
  strReplaceEditorResultSchema,
  validateHashlineEditToolInput,
  validateStrReplaceEditorToolInput,
} from "../plugins/hashline-edit/schemas.js";
import {
  WEB_FETCH_DEFAULT_TIMEOUT_SECONDS,
  WEB_SEARCH_DEFAULT_COUNT,
  WEB_FETCH_TOOL_ID,
  WEB_SEARCH_TOOL_ID,
  validateWebFetchToolInput,
  validateWebSearchToolInput,
  webFetchContract,
  webFetchResultSchema,
  webSearchContract,
  webSearchResultSchema,
} from "../plugins/web-tools/schemas.js";

// START_BLOCK_TYPES
/** One checked positive/negative input fixture with independent coverage metadata. */
export interface CatalogOperation {
  readonly id: string;
  readonly label: string;
  readonly expect: "accept" | "reject";
  readonly input: Record<string, unknown>;
  /** Vocabulary field path to value this operation positively covers. */
  readonly covers?: Readonly<Record<string, string>>;
  /** Independent negative-scenario tags (e.g. unknown_key, missing_required). */
  readonly tags?: readonly string[];
  /** State/host prerequisites the fixture does not itself establish. */
  readonly prerequisites?: readonly string[];
}

/** A model-facing closed vocabulary for one discriminated input field. */
export interface CatalogVocabulary {
  readonly field: string;
  readonly values: readonly string[];
}

/** An execute-time default applied by a tool schema. */
export interface CatalogDefault {
  readonly field: string;
  readonly value: unknown;
  readonly note: string;
}

/** Declared meaning and rules for one path argument. */
export interface CatalogPathKind {
  readonly field: string;
  readonly kind: "exact-file" | "directory-subtree" | "absolute-file" | "url";
  readonly rules: string;
}

/** One checked result-family fixture for a tool. */
export interface CatalogResultVariant {
  readonly id: string;
  readonly label: string;
  readonly fixture: unknown;
}

/** Representative failure diagnostic path/expectation. */
export interface CatalogErrorExample {
  readonly path: string;
  readonly expectation: string;
}

/** Structural validation outcome exposed for fixture checks. */
export interface CatalogValidationResult {
  readonly ok: boolean;
  readonly data?: unknown;
  readonly issues?: readonly ContractIssue[];
}

/** Aggregated catalog entry for one owned tool. */
export interface AgentToolCatalogEntry {
  readonly toolId: string;
  readonly summary: string;
  readonly contract: OwnedToolContract<ZodRawShape>;
  readonly validate: (raw: unknown) => CatalogValidationResult;
  readonly resultSchema: ZodType;
  readonly vocabularies: readonly CatalogVocabulary[];
  readonly operations: readonly CatalogOperation[];
  readonly defaults: readonly CatalogDefault[];
  readonly prerequisites: readonly string[];
  readonly conditionals: readonly string[];
  readonly pathKinds: readonly CatalogPathKind[];
  readonly results: readonly CatalogResultVariant[];
  readonly errors: readonly CatalogErrorExample[];
  readonly normalization: readonly string[];
}
// END_BLOCK_TYPES

// START_BLOCK_EDIT_ENTRIES
/**
 * Honest aggregate of the two actual hashline_edit result surfaces: the registered
 * text/Error string return value and the separately published metadata envelope.
 * The metadata object is never presented as the registered return value. Composed
 * here from the existing descriptor schemas so no runtime producer changes.
 */
const hashlineEditResultSchema = z.union([z.string(), hashlineEditMetadataSchema]);

const editEntries: AgentToolCatalogEntry[] = [
  {
    toolId: HASHLINE_EDIT_TOOL_ID,
    summary:
      "Apply exact hash-anchored line edits, range replacements, boundary inserts, delete, or rename.",
    contract: hashlineEditContract,
    validate: validateHashlineEditToolInput,
    resultSchema: hashlineEditResultSchema,
    vocabularies: [
      { field: "edits[].op", values: ["replace", "replace_range", "append", "prepend"] },
    ],
    operations: [
      {
        id: "hashline_edit:replace",
        label: "replace one line at pos",
        expect: "accept",
        input: { filePath: "/tmp/a.ts", edits: [{ op: "replace", pos: "2#VK#ZZ", lines: ["x"] }] },
        covers: { "edits[].op": "replace" },
      },
      {
        id: "hashline_edit:replace-with-end",
        label: "replace with end is an inclusive range",
        expect: "accept",
        input: {
          filePath: "/tmp/a.ts",
          edits: [{ op: "replace", pos: "2#VK#ZZ", end: "3#MB#ZZ", lines: ["x"] }],
        },
      },
      {
        id: "hashline_edit:replace-range",
        label: "replace_range requires both anchors",
        expect: "accept",
        input: {
          filePath: "/tmp/a.ts",
          edits: [{ op: "replace_range", pos: "2#VK#ZZ", end: "3#MB#ZZ", lines: ["x"] }],
        },
        covers: { "edits[].op": "replace_range" },
      },
      {
        id: "hashline_edit:delete-lines-null",
        label: "deletion via lines null",
        expect: "accept",
        input: {
          filePath: "/tmp/a.ts",
          edits: [{ op: "replace_range", pos: "2#VK#ZZ", end: "3#MB#ZZ", lines: null }],
        },
      },
      {
        id: "hashline_edit:append-boundary",
        label: "append without an anchor inserts at the file boundary",
        expect: "accept",
        input: { filePath: "/tmp/a.ts", edits: [{ op: "append", lines: ["x"] }] },
        covers: { "edits[].op": "append" },
      },
      {
        id: "hashline_edit:prepend-end-fallback",
        label: "prepend with an end-anchor fallback",
        expect: "accept",
        input: { filePath: "/tmp/a.ts", edits: [{ op: "prepend", end: "3#MB#ZZ", lines: ["x"] }] },
        covers: { "edits[].op": "prepend" },
      },
      {
        id: "hashline_edit:delete-file",
        label: "delete mode with an empty edits list",
        expect: "accept",
        input: { filePath: "/tmp/a.ts", delete: true, edits: [] },
      },
      {
        id: "hashline_edit:rename",
        label: "rename after edits",
        expect: "accept",
        input: {
          filePath: "/tmp/a.ts",
          rename: "/tmp/b.ts",
          edits: [{ op: "append", lines: ["x"] }],
        },
      },
      {
        id: "hashline_edit:reject-unknown-nested-key",
        label: "unknown nested edit key is rejected",
        expect: "reject",
        input: { filePath: "/tmp/a.ts", edits: [{ op: "append", lines: ["x"], typo: 1 }] },
        tags: ["unknown_key"],
      },
      {
        id: "hashline_edit:reject-delete-rename",
        label: "delete and rename conflict",
        expect: "reject",
        input: { filePath: "/tmp/a.ts", delete: true, rename: "/tmp/b.ts", edits: [] },
        tags: ["conflict"],
      },
      {
        id: "hashline_edit:reject-replace-range-missing-end",
        label: "replace_range missing end is rejected",
        expect: "reject",
        input: {
          filePath: "/tmp/a.ts",
          edits: [{ op: "replace_range", pos: "2#VK#ZZ", lines: ["x"] }],
        },
        tags: ["missing_required"],
      },
      {
        id: "hashline_edit:reject-conflicting-insert-anchors",
        label: "append with conflicting pos/end anchors is rejected",
        expect: "reject",
        input: {
          filePath: "/tmp/a.ts",
          edits: [{ op: "append", pos: "2#VK#ZZ", end: "3#MB#ZZ", lines: ["x"] }],
        },
        tags: ["conflict"],
      },
      {
        id: "hashline_edit:reject-unsupported-op",
        label: "unsupported op is rejected",
        expect: "reject",
        input: { filePath: "/tmp/a.ts", edits: [{ op: "set_line", pos: "2#VK#ZZ", lines: ["x"] }] },
        tags: ["invalid_value"],
      },
      {
        id: "hashline_edit:reject-replace-missing-pos",
        label: "replace without a pos anchor is rejected",
        expect: "reject",
        input: { filePath: "/tmp/a.ts", edits: [{ op: "replace", lines: ["x"] }] },
        tags: ["missing_required"],
      },
      {
        id: "hashline_edit:reject-prepend-conflicting-anchors",
        label: "prepend with conflicting pos/end anchors is rejected",
        expect: "reject",
        input: {
          filePath: "/tmp/a.ts",
          edits: [{ op: "prepend", pos: "2#VK#ZZ", end: "3#MB#ZZ", lines: ["x"] }],
        },
        tags: ["conflict"],
      },
      {
        id: "hashline_edit:reject-delete-blank-path",
        label: "delete with a blank path is rejected",
        expect: "reject",
        input: { filePath: "", delete: true, edits: [] },
        tags: ["missing_required"],
      },
      {
        id: "hashline_edit:reject-rename-blank-path",
        label: "rename with a blank source path is rejected",
        expect: "reject",
        input: {
          filePath: "",
          rename: "/tmp/b.ts",
          edits: [{ op: "append", lines: ["x"] }],
        },
        tags: ["missing_required"],
      },
    ],
    defaults: [],
    prerequisites: [
      "absolute existing file path and current-file anchor validation",
      "model visibility for the routed edit tool",
    ],
    conditionals: [
      "replace requires pos; replace_range requires pos and end",
      "append/prepend accept one anchor or none; null/[] deletes for replace/replace_range",
      "delete requires an empty edits list and forbids rename",
    ],
    pathKinds: [
      {
        field: "filePath",
        kind: "absolute-file",
        rules: "absolute path; spaces inside the name are preserved",
      },
      {
        field: "rename",
        kind: "absolute-file",
        rules: "non-empty absolute destination path when provided",
      },
    ],
    results: [
      {
        id: "hashline_edit:text-success",
        label: "model-visible success text returned to the host",
        fixture: "Successfully applied 1 edit to /tmp/a.ts",
      },
      {
        id: "hashline_edit:text-error",
        label: "model-visible Error text for a rejected edit",
        fixture: "Error: hash mismatch - anchor 2#VK#ZZ not found in the current file",
      },
      {
        id: "hashline_edit:success-metadata",
        label: "separately published bounded success metadata with filediff",
        fixture: {
          filePath: "/tmp/a.ts",
          path: "/tmp/a.ts",
          file: "/tmp/a.ts",
          noopEdits: 0,
          deduplicatedEdits: 0,
          firstChangedLine: 2,
          editMode: "hashline_edit",
          providerID: "deepseek",
          modelID: "deepseek-v4-flash",
          filediff: {
            file: "/tmp/a.ts",
            path: "/tmp/a.ts",
            filePath: "/tmp/a.ts",
            before: "a\n",
            after: "b\n",
          },
        },
      },
    ],
    errors: [
      { path: "edits[0].typo", expectation: "unknown nested key names the edit index" },
      { path: "edits[0].end", expectation: "conflicting insert anchors name the offending field" },
    ],
    normalization: [
      "literal payloads are applied byte-for-byte; empty content is preserved",
      "current-file and stale-anchor checks remain authoritative after structural validation",
    ],
  },
  {
    toolId: STR_REPLACE_EDITOR_TOOL_ID,
    summary: "View, create, exactly replace, or insert into a file with the dsh command surface.",
    contract: strReplaceEditorContract,
    validate: validateStrReplaceEditorToolInput,
    resultSchema: strReplaceEditorResultSchema,
    vocabularies: [{ field: "command", values: ["view", "create", "str_replace", "insert"] }],
    operations: [
      {
        id: "str_replace_editor:view",
        label: "view with an end-of-file range",
        expect: "accept",
        input: { command: "view", path: "/tmp/a.ts", view_range: [2, -1] },
        covers: { command: "view" },
      },
      {
        id: "str_replace_editor:create",
        label: "create with an explicitly empty file_text",
        expect: "accept",
        input: { command: "create", path: "/tmp/a.ts", file_text: "" },
        covers: { command: "create" },
      },
      {
        id: "str_replace_editor:str-replace-explicit-empty",
        label: "str_replace with an explicit empty new_str (deletion)",
        expect: "accept",
        input: { command: "str_replace", path: "/tmp/a.ts", old_str: "x", new_str: "" },
        covers: { command: "str_replace" },
      },
      {
        id: "str_replace_editor:str-replace-omitted-new-str",
        label: "str_replace with an omitted new_str defaults to deletion",
        expect: "accept",
        input: { command: "str_replace", path: "/tmp/a.ts", old_str: "x" },
      },
      {
        id: "str_replace_editor:insert",
        label: "insert with an integer insert_line and empty new_str",
        expect: "accept",
        input: { command: "insert", path: "/tmp/a.ts", insert_line: 0, new_str: "" },
        covers: { command: "insert" },
      },
      {
        id: "str_replace_editor:reject-unknown-key",
        label: "unknown key is rejected",
        expect: "reject",
        input: { command: "view", path: "/tmp/a.ts", nested: { deep: 1 } },
        tags: ["unknown_key"],
      },
      {
        id: "str_replace_editor:reject-unsupported-command",
        label: "an unsupported command is rejected",
        expect: "reject",
        input: { command: "delete", path: "/tmp/a.ts" },
        tags: ["invalid_value"],
      },
      {
        id: "str_replace_editor:reject-unconsumed-field",
        label: "a field for another command is rejected",
        expect: "reject",
        input: { command: "view", path: "/tmp/a.ts", old_str: "x" },
        tags: ["conflict"],
      },
      {
        id: "str_replace_editor:reject-create-missing-file-text",
        label: "create without file_text is rejected",
        expect: "reject",
        input: { command: "create", path: "/tmp/a.ts" },
        tags: ["missing_required"],
      },
      {
        id: "str_replace_editor:reject-empty-old-str",
        label: "str_replace requires a non-empty old_str",
        expect: "reject",
        input: { command: "str_replace", path: "/tmp/a.ts", old_str: "", new_str: "x" },
        tags: ["invalid_value"],
      },
      {
        id: "str_replace_editor:reject-insert-missing-line",
        label: "insert without insert_line is rejected",
        expect: "reject",
        input: { command: "insert", path: "/tmp/a.ts", new_str: "x" },
        tags: ["missing_required"],
      },
      {
        id: "str_replace_editor:reject-view-range-shape",
        label: "view_range must be exactly two integers",
        expect: "reject",
        input: { command: "view", path: "/tmp/a.ts", view_range: [1] },
        tags: ["invalid_value"],
      },
      {
        id: "str_replace_editor:reject-view-range-order",
        label: "view_range end must be -1 or >= start",
        expect: "reject",
        input: { command: "view", path: "/tmp/a.ts", view_range: [3, 2] },
        tags: ["invalid_value"],
      },
    ],
    defaults: [],
    prerequisites: [
      "path existence and directory checks in the editor",
      "current-file freshness for str_replace and insert",
    ],
    conditionals: [
      "create requires file_text (explicit empty allowed)",
      "str_replace requires a non-empty old_str; omitted new_str deletes",
      "insert requires insert_line >= 0 and new_str; view_range length is exactly 2",
    ],
    pathKinds: [
      {
        field: "path",
        kind: "absolute-file",
        rules: "absolute file or directory path; non-empty",
      },
    ],
    results: [
      {
        id: "str_replace_editor:ok",
        label: "successful ok/output envelope",
        fixture: { ok: true, output: "done" },
      },
      {
        id: "str_replace_editor:error",
        label: "error envelope",
        fixture: { ok: false, error: "nope" },
      },
    ],
    errors: [
      { path: "path", expectation: "blank paths are rejected before any mutation" },
      { path: "view_range", expectation: "a non-two-element range is diagnosed" },
    ],
    normalization: ["model visibility is checked before the tool is used"],
  },
];
// END_BLOCK_EDIT_ENTRIES

// START_BLOCK_WEB_ENTRIES
const webEntries: AgentToolCatalogEntry[] = [
  {
    toolId: WEB_SEARCH_TOOL_ID,
    summary: "Search the configured provider and return ranked Markdown results.",
    contract: webSearchContract,
    validate: validateWebSearchToolInput,
    resultSchema: webSearchResultSchema,
    vocabularies: [{ field: "freshness", values: ["day", "week", "month", "year"] }],
    operations: [
      {
        id: "web_search:default-count",
        label: "query only applies the documented count default",
        expect: "accept",
        input: { query: "vvoc" },
      },
      {
        id: "web_search:freshness-day",
        label: "freshness day",
        expect: "accept",
        input: { query: "vvoc", freshness: "day" },
        covers: { freshness: "day" },
      },
      {
        id: "web_search:freshness-week",
        label: "freshness week",
        expect: "accept",
        input: { query: "vvoc", freshness: "week" },
        covers: { freshness: "week" },
      },
      {
        id: "web_search:freshness-month",
        label: "freshness month",
        expect: "accept",
        input: { query: "vvoc", freshness: "month" },
        covers: { freshness: "month" },
      },
      {
        id: "web_search:freshness-year",
        label: "freshness year",
        expect: "accept",
        input: { query: "vvoc", freshness: "year" },
        covers: { freshness: "year" },
      },
      {
        id: "web_search:max-count",
        label: "explicit integer count at the maximum",
        expect: "accept",
        input: { query: "vvoc", count: 20 },
      },
      {
        id: "web_search:reject-unknown-key",
        label: "unknown key is rejected",
        expect: "reject",
        input: { query: "vvoc", extra: true },
        tags: ["unknown_key"],
      },
      {
        id: "web_search:reject-count-low",
        label: "count below the minimum is rejected",
        expect: "reject",
        input: { query: "vvoc", count: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-count-high",
        label: "count above the maximum is rejected",
        expect: "reject",
        input: { query: "vvoc", count: 21 },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-fractional-count",
        label: "a fractional count is rejected, not coerced",
        expect: "reject",
        input: { query: "vvoc", count: 1.5 },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-string-count",
        label: "a string count is rejected, not coerced",
        expect: "reject",
        input: { query: "vvoc", count: "8" },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-unknown-freshness",
        label: "an unsupported freshness window is rejected",
        expect: "reject",
        input: { query: "vvoc", freshness: "hour" },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-freshness-day-invalid-count",
        label: "freshness day with an out-of-range count is rejected",
        expect: "reject",
        input: { query: "vvoc", freshness: "day", count: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-freshness-week-invalid-count",
        label: "freshness week with an out-of-range count is rejected",
        expect: "reject",
        input: { query: "vvoc", freshness: "week", count: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-freshness-month-invalid-count",
        label: "freshness month with an out-of-range count is rejected",
        expect: "reject",
        input: { query: "vvoc", freshness: "month", count: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-freshness-year-invalid-count",
        label: "freshness year with an out-of-range count is rejected",
        expect: "reject",
        input: { query: "vvoc", freshness: "year", count: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_search:reject-credential",
        label: "credential or provider selection is not a caller argument",
        expect: "reject",
        input: { query: "vvoc", credential: "secret", provider: "brave" },
        tags: ["unknown_key"],
      },
    ],
    defaults: [
      { field: "count", value: WEB_SEARCH_DEFAULT_COUNT, note: "re-applied at execute time" },
    ],
    prerequisites: [
      "configured provider and permission prompt",
      "resolved credential (env or config) for non-native providers",
    ],
    conditionals: ["count is an integer 1..20; freshness is optional"],
    pathKinds: [],
    results: [
      {
        id: "web_search:exa",
        label: "ranked Markdown result from the Exa provider",
        fixture: {
          title: "web_search: vvoc",
          output: "# Results\n\n1. ...",
          metadata: { provider: "exa", resultCount: 2, credentialSource: "env" },
        },
      },
      {
        id: "web_search:brave",
        label: "ranked Markdown result from the Brave provider",
        fixture: {
          title: "web_search: vvoc",
          output: "# Results\n\n1. ...",
          metadata: { provider: "brave", resultCount: 3, credentialSource: "config" },
        },
      },
      {
        id: "web_search:zai",
        label: "ranked Markdown result from the regional Z.AI provider",
        fixture: {
          title: "web_search: vvoc",
          output: "# Results\n\n1. ...",
          metadata: {
            provider: "zai",
            region: "international",
            resultCount: 1,
            credentialSource: "env",
          },
        },
      },
      {
        id: "web_search:deepseek",
        label: "ranked Markdown result from the DeepSeek provider",
        fixture: {
          title: "web_search: vvoc",
          output: "# Results\n\n1. ...",
          metadata: {
            provider: "deepseek",
            resultCount: 4,
            credentialSource: "env",
          },
        },
      },
    ],
    errors: [
      { path: "count", expectation: "an out-of-range count is rejected before dispatch" },
      { path: "credential", expectation: "unknown credential/provider fields are rejected" },
    ],
    normalization: [
      "the query text is preserved verbatim; provider/credential fields are never accepted",
    ],
  },
  {
    toolId: WEB_FETCH_TOOL_ID,
    summary: "Fetch a known HTTP(S) URL and return Markdown, text, HTML, or a media attachment.",
    contract: webFetchContract,
    validate: validateWebFetchToolInput,
    resultSchema: webFetchResultSchema,
    vocabularies: [{ field: "format", values: ["markdown", "text", "html"] }],
    operations: [
      {
        id: "web_fetch:default-format",
        label: "url only applies markdown and the timeout default",
        expect: "accept",
        input: { url: "https://example.test/page" },
        covers: { format: "markdown" },
      },
      {
        id: "web_fetch:format-text",
        label: "text format with a fractional positive timeout",
        expect: "accept",
        input: { url: "https://example.test/page", format: "text", timeout: 0.5 },
        covers: { format: "text" },
      },
      {
        id: "web_fetch:format-html",
        label: "html format at the timeout maximum",
        expect: "accept",
        input: { url: "https://example.test/page", format: "html", timeout: 120 },
        covers: { format: "html" },
      },
      {
        id: "web_fetch:reject-unknown-key",
        label: "unknown key is rejected",
        expect: "reject",
        input: { url: "https://example.test/page", extra: true },
        tags: ["unknown_key"],
      },
      {
        id: "web_fetch:reject-relative-url",
        label: "a relative URL is rejected",
        expect: "reject",
        input: { url: "/page" },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-file-scheme",
        label: "the file scheme is unsupported",
        expect: "reject",
        input: { url: "file:///tmp/secret" },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-data-scheme",
        label: "the data scheme is unsupported",
        expect: "reject",
        input: { url: "data:text/plain,hello" },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-unsupported-format",
        label: "an unsupported format is rejected",
        expect: "reject",
        input: { url: "https://example.test/page", format: "pdf" },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-markdown-invalid-timeout",
        label: "markdown with a non-positive timeout is rejected",
        expect: "reject",
        input: { url: "https://example.test/page", format: "markdown", timeout: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-text-invalid-timeout",
        label: "text with a non-positive timeout is rejected",
        expect: "reject",
        input: { url: "https://example.test/page", format: "text", timeout: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-html-invalid-timeout",
        label: "html with a non-positive timeout is rejected",
        expect: "reject",
        input: { url: "https://example.test/page", format: "html", timeout: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-zero-timeout",
        label: "a non-positive timeout is rejected",
        expect: "reject",
        input: { url: "https://example.test/page", timeout: 0 },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-string-timeout",
        label: "a string timeout is rejected, not coerced",
        expect: "reject",
        input: { url: "https://example.test/page", timeout: "30" },
        tags: ["invalid_value"],
      },
      {
        id: "web_fetch:reject-credential",
        label: "credential or provider selection is not a caller argument",
        expect: "reject",
        input: { url: "https://example.test/page", apiKey: "secret", provider: "spider" },
        tags: ["unknown_key"],
      },
    ],
    defaults: [
      { field: "format", value: "markdown", note: "re-applied at execute time" },
      {
        field: "timeout",
        value: WEB_FETCH_DEFAULT_TIMEOUT_SECONDS,
        note: "re-applied at execute time; positive and at most 120",
      },
    ],
    prerequisites: [
      "configured provider and permission prompt",
      "resolved credential for spider/zai providers",
    ],
    conditionals: ["format defaults to markdown; timeout is positive and at most 120"],
    pathKinds: [
      {
        field: "url",
        kind: "url",
        rules:
          "absolute http(s) URL; the URL is requested unchanged and never echoed in diagnostics",
      },
    ],
    results: [
      {
        id: "web_fetch:text-native",
        label: "native textual result envelope",
        fixture: {
          title: "web_fetch: https://example.test/page",
          output: "body",
          metadata: { provider: "native", format: "markdown", status: 200 },
        },
      },
      {
        id: "web_fetch:text-spider",
        label: "Spider textual result envelope with request timing",
        fixture: {
          title: "web_fetch: https://example.test/page",
          output: "body",
          metadata: {
            provider: "spider",
            format: "html",
            credentialSource: "env",
            status: 200,
            durationMs: 12,
          },
        },
      },
      {
        id: "web_fetch:text-zai",
        label: "regional Z.AI textual result envelope with reader metadata",
        fixture: {
          title: "web_fetch: https://example.test/page",
          output: "body",
          metadata: {
            provider: "zai",
            region: "china",
            format: "text",
            credentialSource: "config",
            status: 200,
            requestId: "req-1",
            model: "reader",
            created: 1,
            title: "Example",
          },
        },
      },
      {
        id: "web_fetch:text-deepseek",
        label: "DeepSeek textual result envelope with page metadata",
        fixture: {
          title: "web_fetch: https://example.test/page",
          output: "body",
          metadata: {
            provider: "deepseek",
            format: "markdown",
            credentialSource: "env",
            status: 200,
            title: "Example",
          },
        },
      },
      {
        id: "web_fetch:media-native",
        label: "native media result envelope with a real attachment",
        fixture: {
          title: "web_fetch: https://example.test/image.png",
          output: "Fetched as an image/png attachment.",
          metadata: { provider: "native", format: "markdown", status: 200 },
          attachments: [{ type: "file", mime: "image/png", url: "data:image/png;base64,AA==" }],
        },
      },
      {
        id: "web_fetch:media-spider",
        label: "Spider media result envelope with request timing",
        fixture: {
          title: "web_fetch: https://example.test/image.png",
          output: "Fetched as an image/png attachment.",
          metadata: {
            provider: "spider",
            format: "markdown",
            credentialSource: "env",
            durationMs: 7,
          },
          attachments: [{ type: "file", mime: "image/png", url: "data:image/png;base64,AA==" }],
        },
      },
      {
        id: "web_fetch:media-zai",
        label: "regional Z.AI media result envelope with a real attachment",
        fixture: {
          title: "web_fetch: https://example.test/image.png",
          output: "Fetched as an image/png attachment.",
          metadata: {
            provider: "zai",
            region: "international",
            format: "markdown",
            credentialSource: "env",
          },
          attachments: [{ type: "file", mime: "image/png", url: "data:image/png;base64,AA==" }],
        },
      },
    ],
    errors: [
      { path: "url", expectation: "a non-http(s) URL is rejected without echoing the raw URL" },
      { path: "timeout", expectation: "an out-of-bounds timeout is rejected before dispatch" },
    ],
    normalization: [
      "document and binary content stay declared opaque; credentials are never accepted",
    ],
  },
];
// END_BLOCK_WEB_ENTRIES

// START_BLOCK_CATALOG
/** Package-relative path of the generated reference document. */
export const CONTRACT_REFERENCE_PACKAGE_PATH =
  "templates/skills/vv-execute/references/tool-contracts.md";

/**
 * Recorded pre-change contract-size baseline with provenance.
 * Measured once from the clean starting commit; future checks compare against the
 * catalog-derived current measurement rather than reading mutable git history.
 */
export const CONTRACT_SIZE_BASELINE = {
  provenance: {
    commit: "f4319f8",
    sdk: "@opencode-ai/plugin@1.18.2",
    method: "source-extraction" as const,
    detail:
      'UTF-8 byte sizes measured at the clean starting commit f4319f8 by extracting each owned tool\'s model-facing description string and projecting its pre-change registered argument map with the pinned SDK (io:"input"). This is a declaration/projection size, not a provider-exact token count and not a model-quality or model-effectiveness claim.',
    procedure:
      'Reproduce the baseline: `git show f4319f8:<tool-source> | extract the model-facing description`, then project each pre-change registered argument map with @opencode-ai/plugin@1.18.2 via tool.schema.toJSONSchema(schema, { io: "input" }) and sum Buffer.byteLength(value, "utf8"). "After" is the catalog-derived `measureCatalogContractSize()` value printed below as "Current model-facing size"; compare it to this baseline. Numbers reported are exact UTF-8 byte counts, never estimated token counts.',
  },
  before: {
    descriptionBytes: 8796,
    inputSchemaBytes: 6815,
  },
} as const;

/** The nine owned tool catalog entries in stable registration order. */
export const agentToolCatalog: readonly AgentToolCatalogEntry[] = [...editEntries, ...webEntries];

/** Sorted tool ids covered by the catalog. */
export const AGENT_TOOL_CATALOG_TOOL_IDS: readonly string[] = agentToolCatalog
  .map((entry) => entry.toolId)
  .sort();

/** Sorted tool ids covered by the catalog. */
export function catalogToolIds(): string[] {
  return [...AGENT_TOOL_CATALOG_TOOL_IDS];
}

/** Current description/input-schema UTF-8 byte measurement derived from the catalog. */
export function measureCatalogContractSize(
  entries: readonly AgentToolCatalogEntry[] = agentToolCatalog,
): {
  descriptionBytes: number;
  inputSchemaBytes: number;
  totalBytes: number;
} {
  let descriptionBytes = 0;
  let inputSchemaBytes = 0;
  for (const entry of entries) {
    descriptionBytes += Buffer.byteLength(entry.contract.description, "utf8");
    inputSchemaBytes += Buffer.byteLength(JSON.stringify(entry.contract.inputJsonSchema), "utf8");
  }
  return { descriptionBytes, inputSchemaBytes, totalBytes: descriptionBytes + inputSchemaBytes };
}
// END_BLOCK_CATALOG

// START_BLOCK_FIXTURE_RUNNER
function firstIssuePath(issues: readonly ContractIssue[] | undefined): string {
  const first = issues?.[0];
  return first ? first.path : "(root)";
}

/**
 * Run every catalog fixture through the actual exporting validator, and every
 * result-family fixture through the actual result schema. This is the shared
 * fixture gate used by both the catalog test and scripts/check-tool-contracts.ts.
 */
export function validateAgentToolCatalog(): { ok: boolean; failures: string[]; checked: number } {
  const failures: string[] = [];
  let checked = 0;
  for (const entry of agentToolCatalog) {
    for (const operation of entry.operations) {
      checked += 1;
      const result = entry.validate(operation.input);
      const expected = operation.expect === "accept";
      if (result.ok !== expected) {
        failures.push(
          `${operation.id}: expected ${operation.expect}, got ${result.ok ? "accept" : "reject"} at ${firstIssuePath(result.issues)}`,
        );
      }
    }
    for (const variant of entry.results) {
      checked += 1;
      const parsed = (
        entry.resultSchema as unknown as { safeParse: (v: unknown) => { success: boolean } }
      ).safeParse(variant.fixture);
      if (!parsed.success) {
        failures.push(
          `${entry.toolId}/${variant.id}: result fixture does not match the result schema`,
        );
      }
    }
  }
  return { ok: failures.length === 0, failures, checked };
}

/** One ancestor union option that a fixture must also satisfy for a nested branch. */
export interface ResultBranchAncestor {
  readonly valuePath: readonly string[];
  readonly schema: unknown;
}

/** One union branch location reachable from a result schema, with its fixture value path. */
export interface ResultBranchLocation {
  readonly path: string;
  readonly valuePath: readonly string[];
  readonly schema: unknown;
  readonly ancestors: readonly ResultBranchAncestor[];
}

/**
 * Enumerate every discriminated-union branch reachable from a result schema,
 * including unions nested inside object properties (provider metadata variants)
 * and their sub-branches. The `valuePath` is the property path into a fixture
 * value that this branch validates, so nested variants are checked materially
 * rather than only at the outer union.
 */
function isSchemaObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { safeParse?: unknown }).safeParse === "function"
  );
}

/** Sentinel path segment meaning "each element of the array at this position". */
const ARRAY_PATH_SEGMENT = "[]";

function zodLiteralValue(schema: unknown): string | number | boolean | undefined {
  if (!isSchemaObject(schema)) return undefined;
  const value = (schema as { value?: unknown }).value;
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? value
    : undefined;
}

function literalToken(value: string | number | boolean): string {
  return `${typeof value}:${String(value)}`;
}

/**
 * A nested union is a material result family only when at least two of its object
 * options are discriminated by distinct literal values on one property (for example
 * the provider metadata variants or a boolean `ok` batch item union).
 * Optional/nullable wrappers, enums, and type unions are not coverage families.
 */
function isDiscriminatedResultUnion(options: readonly unknown[]): boolean {
  const objectOptions = options.filter(isSchemaObject);
  if (objectOptions.length < 2) return false;
  const valuesByKey = new Map<string, Set<string>>();
  for (const option of objectOptions) {
    const shape = option.shape as Record<string, unknown> | undefined;
    if (!shape) continue;
    for (const [key, value] of Object.entries(shape)) {
      const literal = zodLiteralValue(value);
      if (literal === undefined) continue;
      if (!valuesByKey.has(key)) valuesByKey.set(key, new Set());
      valuesByKey.get(key)!.add(literalToken(literal));
    }
  }
  return [...valuesByKey.values()].some((values) => values.size >= 2);
}

export function collectResultBranches(schema: unknown): ResultBranchLocation[] {
  const branches: ResultBranchLocation[] = [];
  const visit = (
    node: unknown,
    nodePath: string,
    valuePath: readonly string[],
    isRootUnion: boolean,
    ancestors: readonly ResultBranchAncestor[],
    pathStack: ReadonlySet<unknown>,
  ): void => {
    if (typeof node !== "object" || node === null) return;
    // Self-referential schema nodes must not loop forever: skip a node already on
    // the current descent path rather than silently re-expanding it.
    if (pathStack.has(node)) return;
    const nextStack = new Set(pathStack).add(node);
    const candidate = node as {
      unwrap?: () => unknown;
      options?: readonly unknown[];
      shape?: Record<string, unknown>;
      element?: unknown;
    };
    // Discriminated unions and enums first, then closed objects, then arrays, then
    // optional/nullable/default wrappers (whose `unwrap` may also expose an inner
    // array/union and must not shadow the array context).
    if (Array.isArray(candidate.options)) {
      const options = candidate.options.filter(isSchemaObject);
      // Enum unions expose primitive options; they are vocabularies, not result branches.
      if (options.length < 2) return;
      if (isRootUnion || isDiscriminatedResultUnion(options)) {
        options.forEach((option, index) => {
          const branchPath = `${nodePath}.union[${index}]`;
          branches.push({ path: branchPath, valuePath, schema: option, ancestors });
          visit(
            option,
            branchPath,
            valuePath,
            false,
            [...ancestors, { valuePath, schema: option }],
            nextStack,
          );
        });
        return;
      }
      // Non-material nested union: keep descending so a deeper provider union is
      // still reachable, without claiming this wrapper as a coverage family.
      options.forEach((option, index) =>
        visit(option, `${nodePath}.option[${index}]`, valuePath, false, ancestors, nextStack),
      );
      return;
    }
    if (candidate.shape) {
      for (const [key, value] of Object.entries(candidate.shape)) {
        visit(value, `${nodePath}.${key}`, [...valuePath, key], false, ancestors, nextStack);
      }
      return;
    }
    // Array elements are descended with an array path segment so unions nested
    // inside list values (batch items, provider lists) are material families too.
    if (candidate.element !== undefined) {
      visit(
        candidate.element,
        `${nodePath}[]`,
        [...valuePath, ARRAY_PATH_SEGMENT],
        false,
        ancestors,
        nextStack,
      );
      return;
    }
    if (typeof candidate.unwrap === "function") {
      visit(candidate.unwrap(), nodePath, valuePath, isRootUnion, ancestors, nextStack);
    }
  };
  visit(schema, "(root)", [], true, [], new Set<unknown>());
  return branches;
}

/** Every value reachable through a path, fanning out across array elements. */
function resolvePathValues(value: unknown, path: readonly string[]): unknown[] {
  if (path.length === 0) return [value];
  const [head, ...rest] = path;
  if (head === ARRAY_PATH_SEGMENT) {
    if (!Array.isArray(value)) return [];
    return value.flatMap((item) => resolvePathValues(item, rest));
  }
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [];
  return resolvePathValues((value as Record<string, unknown>)[head], rest);
}

function matchesAnyAncestor(fixture: unknown, ancestors: readonly ResultBranchAncestor[]): boolean {
  return ancestors.every((ancestor) =>
    resolvePathValues(fixture, ancestor.valuePath).some((target) => {
      if (target === undefined) return false;
      const schema = ancestor.schema as { safeParse?: (v: unknown) => { success: boolean } };
      return typeof schema.safeParse === "function" && schema.safeParse(target).success;
    }),
  );
}

/** Result-schema union branches a single catalog entry's fixtures do not cover. */
export function resultBranchGaps(entry: AgentToolCatalogEntry): string[] {
  const branches = collectResultBranches(entry.resultSchema);
  const covered = new Set<number>();
  for (const variant of entry.results) {
    branches.forEach((branch, index) => {
      if (!matchesAnyAncestor(variant.fixture, branch.ancestors)) return;
      const schema = branch.schema as { safeParse?: (v: unknown) => { success: boolean } };
      const matches = resolvePathValues(variant.fixture, branch.valuePath).some(
        (target) =>
          target !== undefined &&
          typeof schema.safeParse === "function" &&
          schema.safeParse(target).success,
      );
      if (matches) covered.add(index);
    });
  }
  const gaps: string[] = [];
  branches.forEach((branch, index) => {
    if (!covered.has(index)) {
      gaps.push(`${entry.toolId}: uncovered result branch ${branch.path}`);
    }
  });
  return gaps;
}

/** Result-schema union branches not covered by any catalog result fixture. */
export function resultCoverageGaps(
  entries: readonly AgentToolCatalogEntry[] = agentToolCatalog,
): string[] {
  return entries.flatMap((entry) => resultBranchGaps(entry));
}
// END_BLOCK_FIXTURE_RUNNER

// START_BLOCK_OPAQUE_SCAN
const OPAQUE_SCAN_KEYWORDS = [
  "type",
  "enum",
  "const",
  "anyOf",
  "oneOf",
  "allOf",
  "not",
  "if",
  "then",
  "else",
  "properties",
  "additionalProperties",
  "patternProperties",
  "propertyNames",
  "items",
  "prefixItems",
  "contains",
  "$ref",
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isObjectLike(record: Record<string, unknown>): boolean {
  const typeValue = record.type;
  if (typeof typeValue === "string") return typeValue === "object";
  if (Array.isArray(typeValue)) return typeValue.includes("object");
  return record.properties !== undefined || record.additionalProperties !== undefined;
}

function resolveLocalRef(ref: unknown, root: unknown): unknown {
  if (typeof ref !== "string" || !ref.startsWith("#/")) return undefined;
  const segments = ref
    .slice(2)
    .split("/")
    .map((segment) => segment.replace(/~1/g, "/").replace(/~0/g, "~"));
  let current: unknown = root;
  for (const segment of segments) {
    if (!isPlainObject(current)) return undefined;
    current = current[segment];
  }
  return current;
}

/**
 * Find arbitrary (non-closed) object or unconstrained nodes in a published input schema.
 * A node is opaque when it accepts an arbitrary value: an object that does not close
 * `additionalProperties` to false (including a missing `additionalProperties`), an empty
 * or keyword-free schema, a `true` schema, or an unresolvable `$ref`. Known object
 * properties, unions (`anyOf`/`oneOf`/`allOf`), array items, and resolvable local refs
 * are visited. Genuine opaque input regions are not permitted for public inputs; there is
 * no whole-tool exemption.
 */
export function findOpaqueInputObjects(
  schema: unknown,
  basePath = "(root)",
  root: unknown = schema,
  visiting: ReadonlySet<string> = new Set<string>(),
): string[] {
  const found: string[] = [];
  if (schema === true) {
    found.push(`${basePath}: unconstrained schema (true)`);
    return found;
  }
  if (schema === false || !isPlainObject(schema)) return found;

  if (typeof schema.$ref === "string") {
    if (visiting.has(schema.$ref)) return found;
    const resolved = resolveLocalRef(schema.$ref, root);
    if (resolved === undefined) {
      found.push(`${basePath}: unresolvable $ref "${schema.$ref}"`);
      return found;
    }
    const nextVisiting = new Set(visiting);
    nextVisiting.add(schema.$ref);
    found.push(...findOpaqueInputObjects(resolved, basePath, root, nextVisiting));
    return found;
  }

  const hasKeyword = OPAQUE_SCAN_KEYWORDS.some((keyword) => schema[keyword] !== undefined);
  if (!hasKeyword) {
    found.push(`${basePath}: unconstrained schema`);
    return found;
  }

  if (isObjectLike(schema)) {
    if (schema.additionalProperties !== false) {
      found.push(
        `${basePath}: open object (additionalProperties must be false${
          schema.additionalProperties === undefined ? "; none was declared" : ""
        })`,
      );
    }
    const properties = schema.properties;
    if (isPlainObject(properties)) {
      for (const [key, value] of Object.entries(properties)) {
        found.push(...findOpaqueInputObjects(value, `${basePath}.${key}`, root, visiting));
      }
    }
    const patternProperties = schema.patternProperties;
    if (isPlainObject(patternProperties)) {
      for (const [key, value] of Object.entries(patternProperties)) {
        found.push(...findOpaqueInputObjects(value, `${basePath}.pattern(${key})`, root, visiting));
      }
    }
  }

  for (const keyword of ["anyOf", "oneOf", "allOf", "prefixItems"] as const) {
    const branches = schema[keyword];
    if (Array.isArray(branches)) {
      branches.forEach((branch, index) =>
        found.push(
          ...findOpaqueInputObjects(branch, `${basePath}.${keyword}[${index}]`, root, visiting),
        ),
      );
    }
  }
  if (schema.items !== undefined) {
    if (Array.isArray(schema.items)) {
      schema.items.forEach((branch, index) =>
        found.push(
          ...findOpaqueInputObjects(branch, `${basePath}.items[${index}]`, root, visiting),
        ),
      );
    } else {
      found.push(...findOpaqueInputObjects(schema.items, `${basePath}[]`, root, visiting));
    }
  }
  return found;
}
// END_BLOCK_OPAQUE_SCAN

// START_BLOCK_REFERENCE
function schemaTypeLabel(schema: unknown): string {
  if (typeof schema !== "object" || schema === null || Array.isArray(schema)) return "unknown";
  const record = schema as Record<string, unknown>;
  if (Array.isArray(record.enum)) return `enum(${record.enum.join(" | ")})`;
  if (typeof record.type === "string") return record.type;
  if (Array.isArray(record.anyOf)) return "union";
  return "object";
}

/** Escape Markdown table cell content so prose pipes cannot break the table. */
function escapeTableCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");
}

function topLevelFieldRows(entry: AgentToolCatalogEntry): string[] {
  const projection = entry.contract.inputJsonSchema as Record<string, unknown>;
  const properties = (projection.properties ?? {}) as Record<string, Record<string, unknown>>;
  const required = new Set((projection.required as readonly string[] | undefined) ?? []);
  const rows: string[] = [];
  for (const [name, fieldSchema] of Object.entries(properties)) {
    const description =
      typeof fieldSchema.description === "string"
        ? escapeTableCell(fieldSchema.description.replace(/\s+/g, " ").slice(0, 160))
        : "";
    rows.push(
      `| \`${escapeTableCell(name)}\` | ${escapeTableCell(schemaTypeLabel(fieldSchema))} | ${required.has(name) ? "yes" : "no"} | ${description} |`,
    );
  }
  return rows;
}

/** Render one checked example as a real multi-line JSON fenced block under its list item. */
function exampleBlock(operation: CatalogOperation, outcome: "accept" | "reject"): string[] {
  const lines: string[] = [];
  lines.push(`- \`${operation.id}\` (${outcome}):`);
  lines.push("  ```json");
  for (const jsonLine of JSON.stringify(operation.input, null, 2).split("\n")) {
    lines.push(`  ${jsonLine}`);
  }
  lines.push("  ```");
  return lines;
}

/**
 * Render the deterministic, on-demand tool-contracts reference from the catalog.
 * No timestamps, absolute paths, or environment values are embedded, so the
 * output is byte-stable and can be checked for currency by `bun run contracts:check`.
 * Each checked example's outcome is derived from running the actual validator, so
 * mislabeled metadata cannot be published as a passing example. `entries` is
 * injectable so self-tests can validate an isolated catalog without the global one.
 */
export function renderToolContractsReference(
  entries: readonly AgentToolCatalogEntry[] = agentToolCatalog,
): string {
  const size = measureCatalogContractSize(entries);
  const baseline = CONTRACT_SIZE_BASELINE;
  const lines: string[] = [];
  lines.push("# vvoc agent tool contracts");
  lines.push("");
  lines.push(
    "Generated from the pure tool catalog. Do not edit by hand; run `bun run contracts:generate`.",
  );
  lines.push("");
  lines.push(`- Package: \`${PACKAGE_NAME}@${PACKAGE_VERSION}\``);
  lines.push(`- Tool contract revision: \`${AGENT_TOOL_CONTRACT_REVISION}\``);
  lines.push(`- Reference path: \`${CONTRACT_REFERENCE_PACKAGE_PATH}\``);
  lines.push(
    `- Current model-facing size: descriptions ${size.descriptionBytes} bytes, published input schemas ${size.inputSchemaBytes} bytes`,
  );
  lines.push(
    `- Baseline (commit ${baseline.provenance.commit}, SDK ${baseline.provenance.sdk}, ${baseline.provenance.method}): descriptions ${baseline.before.descriptionBytes} bytes, projected input schemas ${baseline.before.inputSchemaBytes} bytes`,
  );
  lines.push("");
  lines.push(
    "> Schema acceptance is structural only. It is not authorization, not proof of evidence,",
  );
  lines.push("> and not reviewer acceptance. A declared");
  lines.push(
    "> `writeScope` is an edit boundary, not a universal sandbox, and no tool here grants a",
  );
  lines.push("> state transition on its own.");
  lines.push("");
  lines.push("## Reading guide");
  lines.push("");
  lines.push(
    "This is an on-demand reference; load only the tool section you need rather than the whole manual. Each tool section lists a closed field table, closed vocabularies, execute-time defaults, state/host prerequisites, conditional requirements, declared path kinds, result families, representative failures, and checked accept/reject examples. Tool sections: " +
      entries.map((entry) => `\`${entry.toolId}\``).join(", ") +
      ".",
  );
  lines.push("");
  lines.push("## Tools");
  lines.push("");
  for (const entry of entries) {
    lines.push(`### \`${entry.toolId}\``);
    lines.push("");
    const firstDescriptionLine = entry.contract.description.split("\n")[0]?.trim() ?? "";
    const descriptionSummary =
      firstDescriptionLine.length > 240
        ? `${firstDescriptionLine.slice(0, 239)}…`
        : firstDescriptionLine;
    lines.push(`- Summary: ${entry.summary}`);
    lines.push(`- Description: ${descriptionSummary}`);
    lines.push("");
    lines.push("| field | type | required | description |");
    lines.push("| --- | --- | --- | --- |");
    for (const row of topLevelFieldRows(entry)) lines.push(row);
    lines.push("");
    if (entry.vocabularies.length > 0) {
      lines.push("Closed vocabularies:");
      for (const vocabulary of entry.vocabularies) {
        lines.push(`- \`${vocabulary.field}\`: ${vocabulary.values.join(" | ")}`);
      }
      lines.push("");
    }
    if (entry.defaults.length > 0) {
      lines.push("Execute-time defaults:");
      for (const entryDefault of entry.defaults) {
        lines.push(
          `- \`${entryDefault.field}\` = \`${JSON.stringify(entryDefault.value)}\` (${entryDefault.note})`,
        );
      }
      lines.push("");
    }
    if (entry.prerequisites.length > 0) {
      lines.push("State/host prerequisites:");
      for (const prerequisite of entry.prerequisites) lines.push(`- ${prerequisite}`);
      lines.push("");
    }
    if (entry.conditionals.length > 0) {
      lines.push("Conditional requirements:");
      for (const conditional of entry.conditionals) lines.push(`- ${conditional}`);
      lines.push("");
    }
    if (entry.pathKinds.length > 0) {
      lines.push("Path kinds:");
      for (const pathKind of entry.pathKinds) {
        lines.push(`- \`${pathKind.field}\` (${pathKind.kind}): ${pathKind.rules}`);
      }
      lines.push("");
    }
    lines.push("Result families:");
    for (const variant of entry.results) lines.push(`- \`${variant.id}\`: ${variant.label}`);
    lines.push("");
    if (entry.errors.length > 0) {
      lines.push("Representative failures:");
      for (const error of entry.errors) lines.push(`- \`${error.path}\`: ${error.expectation}`);
      lines.push("");
    }
    lines.push("Checked examples:");
    for (const operation of entry.operations) {
      const outcome = entry.validate(operation.input).ok ? "accept" : "reject";
      lines.push(...exampleBlock(operation, outcome));
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}
// END_BLOCK_REFERENCE
