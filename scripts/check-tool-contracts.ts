#!/usr/bin/env bun

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import {
  ParsedSource,
  collectMemberLiterals,
  extractToolRegistrations,
  type RegistrationCensus,
  type SourceFile,
} from "./tool-source.ts";
import {
  agentToolCatalog,
  loadBuiltToolCatalog,
  validateAgentToolCatalog,
  findOpaqueInputObjects,
  resultBranchGaps,
  type AgentToolCatalogEntry,
} from "./agent-tool-catalog.ts";
import {
  AGENT_TOOL_CONTRACT_REVISION,
  PACKAGE_NAME,
  PACKAGE_VERSION,
} from "../src/lib/agent-tool-contract.ts";
import {
  HASHLINE_EDIT_OPS,
  STR_REPLACE_EDITOR_COMMANDS,
  editToolContracts,
} from "../src/plugins/hashline-edit/schemas.ts";
import {
  FETCH_FORMATS,
  SEARCH_FRESHNESS_WINDOWS,
  webToolContracts,
} from "../src/plugins/web-tools/schemas.ts";
import {
  CONTEXT_MANAGEMENT_ACTIONS,
  contextManagementContract,
} from "../src/plugins/context-management/pressure-contract.ts";

/** Declared dispatcher branch source for one discriminated field. */
export interface DispatchBranchProbe {
  readonly vocabularyKey: string;
  readonly file: string;
  readonly member: string;
}

/** Independent reader of actual registered-schema vocabulary values. */
export type VocabularyReader = (vocabularyKey: string) => readonly string[] | undefined;

/** Check outcome with bounded failure rows and a summary. */
export interface ToolContractCheckResult {
  readonly ok: boolean;
  readonly failures: readonly string[];
  readonly summary: {
    readonly tools: number;
    /** Number of checked operation fixtures (not distinct public operations). */
    readonly fixtures: number;
    readonly resultVariants: number;
    readonly vocabularies: number;
    readonly registeredToolIds: number;
    readonly dispatchLiterals: number;
  };
}


/** Dispatcher sources compared against declared vocabularies. */
export const DISPATCH_BRANCH_PROBES: readonly DispatchBranchProbe[] = [
  {
    vocabularyKey: "hashline_edit.edits[].op",
    file: "src/plugins/hashline-edit/normalize-edits.ts",
    member: "op",
  },
  {
    vocabularyKey: "str_replace_editor.command",
    file: "src/plugins/hashline-edit/str-replace-editor.ts",
    member: "command",
  },
];

/** Census/dynamic/catalog agreement failures. */
export function compareRegistrationCensus(
  census: RegistrationCensus,
  catalogToolIds: readonly string[],
): string[] {
  const failures: string[] = [];
  for (const diagnostic of census.dynamic) {
    failures.push(`unclassified dynamic owned registration: ${diagnostic}`);
  }
  const catalog = [...catalogToolIds].sort();
  const actual = [...census.toolIds].sort();
  for (const toolId of actual) {
    if (!catalog.includes(toolId)) {
      failures.push(`registered owned tool "${toolId}" is not present in the catalog`);
    }
  }
  for (const toolId of catalog) {
    if (!actual.includes(toolId)) {
      failures.push(`catalog tool "${toolId}" has no registered plugin tool map`);
    }
  }
  return failures;
}

/** Catalog/descriptor contract agreement failures. */
export function compareDescriptorCoverage(
  catalogToolIds: readonly string[],
  descriptorToolIds: readonly string[],
): string[] {
  const failures: string[] = [];
  const catalog = [...catalogToolIds].sort();
  const descriptor = [...descriptorToolIds].sort();
  for (const toolId of descriptor) {
    if (!catalog.includes(toolId))
      failures.push(`descriptor contract "${toolId}" is absent from the catalog`);
  }
  for (const toolId of catalog) {
    if (!descriptor.includes(toolId))
      failures.push(`catalog tool "${toolId}" has no descriptor contract`);
  }
  return failures;
}

function vocabularyValues(
  entries: readonly AgentToolCatalogEntry[],
  vocabularyKey: string,
): readonly string[] | undefined {
  const separator = vocabularyKey.indexOf(".");
  if (separator < 0) return undefined;
  const toolId = vocabularyKey.slice(0, separator);
  const field = vocabularyKey.slice(separator + 1);
  const entry = entries.find((candidate) => candidate.toolId === toolId);
  return entry?.vocabularies.find((vocabulary) => vocabulary.field === field)?.values;
}

/** Declared vs actual vocabulary agreement failures. */
export function compareCatalogVocabularies(
  entries: readonly AgentToolCatalogEntry[],
  reader: VocabularyReader,
): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    for (const vocabulary of entry.vocabularies) {
      const key = `${entry.toolId}.${vocabulary.field}`;
      const actual = reader(key);
      if (actual === undefined) {
        failures.push(`${key}: no independent registered-schema vocabulary reader`);
        continue;
      }
      const declared = [...vocabulary.values].sort();
      const registered = [...actual].sort();
      if (JSON.stringify(declared) !== JSON.stringify(registered)) {
        failures.push(
          `${key}: catalog [${declared.join(", ")}] != registered [${registered.join(", ")}]`,
        );
      }
    }
  }
  return failures;
}

/** Undeclared dispatch-branch failures. */
export function checkDispatchBranches(
  entries: readonly AgentToolCatalogEntry[],
  files: readonly SourceFile[],
  probes: readonly DispatchBranchProbe[] = DISPATCH_BRANCH_PROBES,
): { failures: string[]; literals: string[] } {
  const failures: string[] = [];
  const literals: string[] = [];
  for (const probe of probes) {
    const declared = vocabularyValues(entries, probe.vocabularyKey);
    if (declared === undefined) {
      failures.push(`${probe.vocabularyKey}: dispatcher probe has no declared catalog vocabulary`);
      continue;
    }
    const file = files.find((candidate) => candidate.path === probe.file);
    if (!file) {
      failures.push(`${probe.vocabularyKey}: dispatcher source ${probe.file} was not found`);
      continue;
    }
    for (const literal of collectMemberLiterals(file, probe.member)) {
      literals.push(`${probe.vocabularyKey}:${literal}`);
      if (!declared.includes(literal)) {
        failures.push(
          `${probe.vocabularyKey}: undeclared dispatcher branch "${literal}" in ${probe.file}`,
        );
      }
    }
  }
  return { failures, literals };
}

/** Positive/negative fixture agreement failures against the actual validators. */
export function validateCatalogOperations(entries: readonly AgentToolCatalogEntry[]): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    for (const operation of entry.operations) {
      const result = entry.validate(operation.input);
      const expected = operation.expect === "accept";
      if (result.ok !== expected) {
        const path = result.issues?.[0]?.path ?? "(root)";
        failures.push(
          `${operation.id}: expected ${operation.expect}, got ${result.ok ? "accept" : "reject"} at ${path}`,
        );
      }
    }
  }
  return failures;
}

/** Extract the string value(s) a fixture actually carries at a vocabulary path. */
function collectParsedValues(data: unknown, fieldPath: string): string[] {
  const segments = fieldPath.split(".");
  let current: unknown[] = [data];
  for (const segment of segments) {
    const isArray = segment.endsWith("[]");
    const name = isArray ? segment.slice(0, -2) : segment;
    const next: unknown[] = [];
    for (const item of current) {
      if (item === null || typeof item !== "object") continue;
      const value = (item as Record<string, unknown>)[name];
      if (value === undefined) continue;
      if (isArray) {
        if (Array.isArray(value)) next.push(...value);
      } else {
        next.push(value);
      }
    }
    current = next;
  }
  return current.filter((value): value is string => typeof value === "string");
}

/** Normalize a bracketed issue/vocabulary path so `edits[0].op` matches `edits[].op`. */
function normalizeCoveragePath(path: string): string {
  return path.replace(/\[\d+\]/g, "").replace(/\[\]/g, "");
}

/** Missing required negative-scenario failures, keyed to each declared vocabulary. */
export function checkNegativeCoverage(entries: readonly AgentToolCatalogEntry[]): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    const positives = entry.operations.filter((operation) => operation.expect === "accept");
    const negatives = entry.operations.filter((operation) => operation.expect === "reject");
    if (positives.length === 0) failures.push(`${entry.toolId}: no positive fixture`);
    if (negatives.length === 0) failures.push(`${entry.toolId}: no negative fixture`);
    for (const vocabulary of entry.vocabularies) {
      const field = normalizeCoveragePath(vocabulary.field);
      const targeted = negatives.some((operation) =>
        (entry.validate(operation.input).issues ?? []).some((issue) => {
          const issuePath = normalizeCoveragePath(issue.path);
          return issuePath === field || issuePath.startsWith(`${field}.`);
        }),
      );
      if (!targeted) {
        failures.push(
          `${entry.toolId}: no negative fixture rejects an invalid value for ${vocabulary.field}`,
        );
      }
    }
  }
  return failures;
}

/** Registered-schema vocabularies that are missing from the catalog declarations. */
export function checkVocabularyDeclarations(
  entries: readonly AgentToolCatalogEntry[],
  registeredKeys: readonly string[] = registeredVocabularyKeys(),
): string[] {
  const declared = new Set(
    entries.flatMap((entry) => entry.vocabularies.map((vocab) => `${entry.toolId}.${vocab.field}`)),
  );
  return registeredKeys
    .filter((key) => !declared.has(key))
    .map((key) => `${key}: registered-schema vocabulary is not declared in the catalog`);
}

/**
 * Non-vocabulary discriminator paths whose presence/value defines an operation
 * family: edit delete/rename modes and the list includeClosed variant.
 */
export const STRUCTURAL_DISCRIMINATOR_PATHS: Record<string, readonly string[]> = {
  hashline_edit: ["delete", "rename"],
};

function resolveJsonPath(value: unknown, path: readonly string[]): unknown[] {
  if (path.length === 0) return [value];
  const [head, ...rest] = path;
  const isArray = head.endsWith("[]");
  const key = isArray ? head.slice(0, -2) : head;
  if (value === null || typeof value !== "object" || Array.isArray(value)) return [undefined];
  const next = (value as Record<string, unknown>)[key];
  if (isArray) {
    if (!Array.isArray(next)) return [undefined];
    return next.flatMap((item) => resolveJsonPath(item, rest));
  }
  return resolveJsonPath(next, rest);
}

function discriminatorToken(value: unknown, structural: boolean): string {
  if (value === undefined) return "absent";
  if (structural) return typeof value === "boolean" ? `boolean:${value}` : "present";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return `${typeof value}:${String(value)}`;
  }
  return "present";
}

function discriminatorTokens(data: unknown, path: string, structural: boolean): string[] {
  const tokens = resolveJsonPath(data, path.split(".")).map((value) =>
    discriminatorToken(value, structural),
  );
  return tokens.length > 0 ? [...new Set(tokens)].sort() : ["absent"];
}

function branchKeyFor(entry: AgentToolCatalogEntry, data: unknown): string {
  const structural = STRUCTURAL_DISCRIMINATOR_PATHS[entry.toolId] ?? [];
  const parts = [
    ...entry.vocabularies.map(
      (vocab) => `${vocab.field}=${discriminatorTokens(data, vocab.field, false).join(",")}`,
    ),
    ...structural.map((path) => `${path}=${discriminatorTokens(data, path, true).join(",")}`),
  ];
  return parts.join("|");
}

/**
 * Every supported operation/branch/source variant must carry at least one reject
 * fixture that retains that branch's actual discriminator values and fails a
 * different owned condition. Branch association is derived from real validated
 * positive fixtures (parsed values) and matched against raw rejected inputs, so a
 * copied label or an unsupported-value negative cannot fund another branch.
 */
export function checkBranchNegatives(entries: readonly AgentToolCatalogEntry[]): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    const positives = entry.operations.filter((operation) => operation.expect === "accept");
    const negatives = entry.operations.filter((operation) => operation.expect === "reject");
    const branchPositives = new Map<string, string[]>();
    for (const operation of positives) {
      const result = entry.validate(operation.input);
      if (!result.ok) continue;
      const key = branchKeyFor(entry, result.data);
      if (!branchPositives.has(key)) branchPositives.set(key, []);
      branchPositives.get(key)!.push(operation.id);
    }
    const structural = STRUCTURAL_DISCRIMINATOR_PATHS[entry.toolId] ?? [];
    const discriminatorFields = [
      ...entry.vocabularies.map((vocab) => vocab.field),
      ...structural,
    ].map((path) => normalizeCoveragePath(path));
    const keyedNegatives = negatives.map((operation) => ({
      operation,
      key: branchKeyFor(entry, operation.input),
    }));
    for (const [key, positiveIds] of branchPositives) {
      const candidates = keyedNegatives.filter((candidate) => candidate.key === key);
      const hasValidNegative = candidates.some(({ operation }) => {
        const result = entry.validate(operation.input);
        if (result.ok) return false;
        return (result.issues ?? []).some(
          (issue) => !discriminatorFields.includes(normalizeCoveragePath(issue.path)),
        );
      });
      if (!hasValidNegative) {
        failures.push(
          `${entry.toolId}: branch [${key}] (positives: ${positiveIds.join(", ")}) has no negative fixture that retains its discriminator and fails another condition`,
        );
      }
    }
  }
  return failures;
}

/** Result fixture schema agreement, including nested provider/action branch coverage. */
export function validateCatalogResults(entries: readonly AgentToolCatalogEntry[]): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    if (entry.results.length === 0) {
      failures.push(`${entry.toolId}: no result fixtures`);
      continue;
    }
    const schema = entry.resultSchema as unknown as {
      safeParse: (v: unknown) => { success: boolean };
    };
    for (const variant of entry.results) {
      if (!schema.safeParse(variant.fixture).success) {
        failures.push(`${entry.toolId}/${variant.id}: fixture does not match the result schema`);
      }
    }
    failures.push(...resultBranchGaps(entry));
  }
  return failures;
}

/** Declared-default application failures against the actual validators. */
export function checkCatalogDefaults(entries: readonly AgentToolCatalogEntry[]): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    if (entry.defaults.length === 0) continue;
    const positive = entry.operations.find((operation) => operation.expect === "accept");
    if (!positive) {
      failures.push(`${entry.toolId}: no positive fixture to exercise declared defaults`);
      continue;
    }
    const result = entry.validate(positive.input);
    if (!result.ok) {
      failures.push(
        `${entry.toolId}: default probe fixture was rejected at ${result.issues?.[0]?.path ?? "(root)"}`,
      );
      continue;
    }
    const data = (result.data ?? {}) as Record<string, unknown>;
    for (const entryDefault of entry.defaults) {
      if (data[entryDefault.field] !== entryDefault.value) {
        failures.push(
          `${entry.toolId}.${entryDefault.field}: declared default ${JSON.stringify(entryDefault.value)} != applied ${JSON.stringify(data[entryDefault.field])}`,
        );
      }
    }
  }
  return failures;
}

/** Open known-object failures in published input schemas. */
export function checkClosedInputs(entries: readonly AgentToolCatalogEntry[]): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    for (const path of findOpaqueInputObjects(entry.contract.inputJsonSchema)) {
      failures.push(`${entry.toolId}: ${path}`);
    }
  }
  return failures;
}

/**
 * Every declared vocabulary value covered by a positive operation fixture, with the
 * `covers` claim validated against the value the real validator actually parses from
 * that fixture. A relabeled or drifted example fails even if the `covers` key survives.
 */
export function checkOperationCoverage(entries: readonly AgentToolCatalogEntry[]): string[] {
  const failures: string[] = [];
  for (const entry of entries) {
    for (const vocabulary of entry.vocabularies) {
      for (const value of vocabulary.values) {
        const claim = entry.operations.find(
          (operation) =>
            operation.expect === "accept" && operation.covers?.[vocabulary.field] === value,
        );
        if (!claim) {
          failures.push(`${entry.toolId}: ${vocabulary.field}=${value} has no positive fixture`);
          continue;
        }
        const result = entry.validate(claim.input);
        if (!result.ok) {
          failures.push(
            `${entry.toolId}: ${claim.id} claims ${vocabulary.field}=${value} but the fixture is rejected`,
          );
          continue;
        }
        if (!collectParsedValues(result.data, vocabulary.field).includes(value)) {
          failures.push(
            `${entry.toolId}: ${claim.id} claims ${vocabulary.field}=${value} but the parsed fixture carries ${JSON.stringify(collectParsedValues(result.data, vocabulary.field))}`,
          );
        }
      }
    }
  }
  return failures;
}

/**
 * Independent readers of the actual registered-schema vocabulary values.
 * Values come from the canonical enum owners and the registered argument maps,
 * never from the catalog.
 */
const RUNTIME_VOCABULARY_READERS: Record<string, () => readonly string[]> = {
  "hashline_edit.edits[].op": () => HASHLINE_EDIT_OPS,
  "str_replace_editor.command": () => STR_REPLACE_EDITOR_COMMANDS,
  "web_search.freshness": () => SEARCH_FRESHNESS_WINDOWS,
  "web_fetch.format": () => FETCH_FORMATS,
  "context_management.action": () => CONTEXT_MANAGEMENT_ACTIONS,
};

/** Search freshness/format vocabularies plus every other registered enum key. */
export function registeredVocabularyKeys(): string[] {
  return Object.keys(RUNTIME_VOCABULARY_READERS).sort();
}

/** Independent reader of the actual registered-schema vocabulary values. */
export function buildRuntimeVocabularyReader(): VocabularyReader {
  return (key) => RUNTIME_VOCABULARY_READERS[key]?.();
}

/** Actual descriptor contract tool ids (independent of the catalog). */
export function descriptorToolIds(): string[] {
  return [
    ...editToolContracts.map((contract) => contract.toolId),
    ...webToolContracts.map((contract) => contract.toolId),
    contextManagementContract.toolId,
  ]
    .filter((toolId, index, all) => all.indexOf(toolId) === index)
    .sort();
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

/** Pick the import/default/types target string from a package export value. */
function exportTarget(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    for (const key of ["import", "default", "require", "types"]) {
      if (typeof record[key] === "string") return record[key] as string;
    }
    for (const nested of Object.values(record)) {
      const target = exportTarget(nested);
      if (target) return target;
    }
  }
  return undefined;
}

/** Map a built dist target path to its TypeScript source path. */
function distTargetToSource(target: string): string {
  let normalized = target.replace(/^\.\//, "");
  normalized = normalized.replace(/\.d\.ts$/, ".ts").replace(/\.(mjs|cjs|js)$/, ".ts");
  if (normalized.startsWith("dist/")) return `src/${normalized.slice("dist/".length)}`;
  return normalized;
}

/** Map package export subpaths to their actual source entry files. */
export function resolvePluginEntryPoints(
  repoRoot: string,
): { subpath: string; sourcePath: string }[] {
  const packageJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
    exports?: Record<string, unknown>;
  };
  const entries: { subpath: string; sourcePath: string }[] = [];
  for (const [subpath, value] of Object.entries(packageJson.exports ?? {})) {
    if (!subpath.startsWith("./plugins/")) continue;
    const target = exportTarget(value);
    if (!target) continue;
    entries.push({ subpath, sourcePath: distTargetToSource(target) });
  }
  return entries.sort((left, right) => left.subpath.localeCompare(right.subpath));
}

/**
 * Discover non-test plugin sources: the recursive `src/plugins` tree, the root
 * barrel, every package-exported plugin entry resolved to its actual source, and
 * that entry's local relative re-export/import graph. This means a plugin entry
 * outside `src/plugins` (or behind a re-export barrel) cannot escape the census.
 */
export function loadPluginSources(repoRoot: string): SourceFile[] {
  const files = new Map<string, ParsedSource>();
  const addFile = (absolute: string): ParsedSource | undefined => {
    if (!existsSync(absolute)) return undefined;
    const path = toPosix(relative(repoRoot, absolute));
    const existing = files.get(path);
    if (existing) return existing;
    const file = new ParsedSource(path, readFileSync(absolute, "utf8"));
    files.set(path, file);
    return file;
  };

  const visitDirectory = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const absolute = join(directory, entry.name);
      if (entry.isDirectory()) {
        visitDirectory(absolute);
        continue;
      }
      if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
        addFile(absolute);
      }
    }
  };
  const pluginsRoot = join(repoRoot, "src", "plugins");
  if (existsSync(pluginsRoot)) visitDirectory(pluginsRoot);
  addFile(join(repoRoot, "src", "index.ts"));

  // Follow the local import graph of each package-exported plugin entry so a new
  // owned entry outside src/plugins is still inspected.
  const resolveLocal = (fromAbsolute: string, specifier: string): string | undefined => {
    if (!specifier.startsWith(".")) return undefined;
    const base = resolve(join(fromAbsolute, ".."), specifier);
    const candidates = [
      base.replace(/\.(mjs|cjs|js)$/, ".ts"),
      `${base}.ts`,
      join(base, "index.ts"),
    ];
    return candidates.find((candidate) => existsSync(candidate) && candidate.endsWith(".ts"));
  };
  const seen = new Set<string>();
  const follow = (absolute: string): void => {
    const file = addFile(absolute);
    if (!file || seen.has(file.path)) return;
    seen.add(file.path);
    for (const specifier of file.imports()) {
      const target = resolveLocal(absolute, specifier);
      if (target) follow(target);
    }
  };
  for (const entry of resolvePluginEntryPoints(repoRoot)) {
    const absolute = join(repoRoot, entry.sourcePath);
    if (existsSync(absolute) && absolute.endsWith(".ts")) follow(absolute);
  }

  return [...files.values()].sort((left, right) => left.path.localeCompare(right.path));
}

/** Full read-only check over injectable inputs. */
export async function runToolContractCheck(input?: {
  readonly entries?: readonly AgentToolCatalogEntry[];
  readonly files?: readonly SourceFile[];
  readonly vocabularyReader?: VocabularyReader;
  readonly branchProbes?: readonly DispatchBranchProbe[];
  readonly repoRoot?: string;
}): Promise<ToolContractCheckResult> {
  const repoRoot = input?.repoRoot ?? resolve(new URL("..", import.meta.url).pathname);
  const entries = input?.entries ?? agentToolCatalog;
  const files = input?.files?.map(ParsedSource.from) ?? loadPluginSources(repoRoot);
  const reader = input?.vocabularyReader ?? buildRuntimeVocabularyReader();
  const probes = input?.branchProbes ?? DISPATCH_BRANCH_PROBES;
  const dispatch = checkDispatchBranches(entries, files, probes);
  const census = extractToolRegistrations(files);
  const failures = [
    ...compareRegistrationCensus(
      census,
      entries.map((entry) => entry.toolId),
    ),
    ...compareDescriptorCoverage(
      entries.map((entry) => entry.toolId),
      descriptorToolIds(),
    ),
    ...compareCatalogVocabularies(entries, reader),
    ...checkVocabularyDeclarations(entries),
    ...dispatch.failures,
    ...validateCatalogOperations(entries),
    ...checkOperationCoverage(entries),
    ...checkNegativeCoverage(entries),
    ...checkBranchNegatives(entries),
    ...validateCatalogResults(entries),
    ...checkCatalogDefaults(entries),
    ...checkClosedInputs(entries),
  ];

  return {
    ok: failures.length === 0,
    failures,
    summary: {
      tools: entries.length,
      fixtures: entries.reduce((total, entry) => total + entry.operations.length, 0),
      resultVariants: entries.reduce((total, entry) => total + entry.results.length, 0),
      vocabularies: entries.reduce((total, entry) => total + entry.vocabularies.length, 0),
      registeredToolIds: census.toolIds.length,
      dispatchLiterals: dispatch.literals.length,
    },
  };
}


/** npm 10 still invokes prepare with --ignore-scripts. A dry run must not reinstall Git hooks. */
export async function npmPackPaths(repoRoot: string): Promise<string[]> {
  const { execFileSync } = await import("node:child_process");
  const output = execFileSync(
    "npm",
    ["pack", "--dry-run", "--json", "--ignore-scripts", "--script-shell=/bin/true"],
    { cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  // Some npm versions print lifecycle headings before the JSON.
  const lines = output.split("\n");
  const start = lines.findIndex((line) => line.trim() === "[");
  const manifest = JSON.parse(start >= 0 ? lines.slice(start).join("\n") : output) as Array<{
    files?: Array<{ path?: string }>;
  }>;
  return (manifest[0]?.files ?? [])
    .map((file) => file.path)
    .filter((path): path is string => typeof path === "string");
}

/** Verify built package assets: fixture validation and loaded identity. */
export async function runPackedChecks(repoRoot: string): Promise<number> {
  const { pathToFileURL } = await import("node:url");
  const failures: string[] = [];
  try {
    const distCatalog = await loadBuiltToolCatalog(repoRoot);
    const distContract = (await import(
      pathToFileURL(join(repoRoot, "dist/lib/agent-tool-contract.js")).href
    )) as {
      PACKAGE_NAME: string;
      PACKAGE_VERSION: string;
      AGENT_TOOL_CONTRACT_REVISION: string;
    };

    if (distContract.PACKAGE_NAME !== PACKAGE_NAME) {
      failures.push(`built PACKAGE_NAME ${distContract.PACKAGE_NAME} != ${PACKAGE_NAME}`);
    }
    if (distContract.PACKAGE_VERSION !== PACKAGE_VERSION) {
      failures.push(`built PACKAGE_VERSION ${distContract.PACKAGE_VERSION} != ${PACKAGE_VERSION}`);
    }
    if (distContract.AGENT_TOOL_CONTRACT_REVISION !== AGENT_TOOL_CONTRACT_REVISION) {
      failures.push(
        `built contract revision ${distContract.AGENT_TOOL_CONTRACT_REVISION} != ${AGENT_TOOL_CONTRACT_REVISION}`,
      );
    }

    const fixtureOutcome = validateAgentToolCatalog(distCatalog);
    if (!fixtureOutcome.ok) {
      failures.push(...fixtureOutcome.failures.map((failure) => `built fixture: ${failure}`));
    }

    const packageJson = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8")) as {
      files?: readonly string[];
    };
    if (!(packageJson.files ?? []).includes("templates")) {
      failures.push("package.json files does not include the templates asset directory");
    }
    for (const entry of resolvePluginEntryPoints(repoRoot)) {
      if (!existsSync(join(repoRoot, entry.sourcePath))) {
        failures.push(`package export ${entry.subpath} has no source entry ${entry.sourcePath}`);
      }
    }

    // Observed pack assertion: the actual npm dry-run manifest must bundle the
    // native skills and the built entry points, not merely declare them.
    const packedPaths = await npmPackPaths(repoRoot);
    if (packedPaths.some((path) => /(^|\/)agent-tool-catalog\./.test(path))) {
      failures.push("npm pack includes verification-only tool catalog files");
    }
    const requiredAssets = [
      "dist/plugins/hashline-edit/schemas.js",
      "dist/plugins/web-tools/schemas.js",
      "dist/plugins/context-management/pressure-contract.js",
      "dist/index.js",
      "dist/cli.js",
      "templates/skills/vvoc-usage-analytics/SKILL.md",
      "templates/skills/vvoc-refresh-workspace/SKILL.md",
      "templates/skills/vvoc-project-session-history/SKILL.md",
    ];
    for (const asset of requiredAssets) {
      if (!packedPaths.some((packed) => packed === asset || packed.endsWith(`/${asset}`))) {
        failures.push(`npm pack dry-run manifest is missing bundled asset ${asset}`);
      }
    }
  } catch (error) {
    failures.push(
      `built package check failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  for (const failure of failures) console.error(`  FAIL ${failure}`);
  return failures.length === 0 ? 0 : 1;
}

function printResult(result: ToolContractCheckResult): void {
  const { summary } = result;
  console.log(
    `tool-contracts: tools=${summary.tools} fixtures=${summary.fixtures} results=${summary.resultVariants} vocabularies=${summary.vocabularies} registered=${summary.registeredToolIds} dispatchLiterals=${summary.dispatchLiterals}`,
  );
  if (result.ok) {
    console.log("✓ tool-contract catalog matches registered tools.");
    return;
  }
  console.error(`✗ tool-contract check failed with ${result.failures.length} issue(s):`);
  for (const failure of result.failures) console.error(`  ${failure}`);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const repoRoot = resolve(new URL("..", import.meta.url).pathname);
  if (args.length === 1 && args[0] === "--packed") {
    process.exitCode = await runPackedChecks(repoRoot);
  } else if (args.length) {
    console.error("Usage: bun scripts/check-tool-contracts.ts [--packed]");
    process.exitCode = 1;
  } else {
    const result = await runToolContractCheck({ repoRoot });
    printResult(result);
    process.exitCode = result.ok ? 0 : 1;
  }
}
