import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  AGENT_TOOL_CATALOG_TOOL_IDS,
  agentToolCatalog,
  loadBuiltToolCatalog,
  validateAgentToolCatalog,
  type AgentToolCatalogEntry,
} from "./agent-tool-catalog.js";
import {
  checkCatalogDefaults,
  checkClosedInputs,
  checkDispatchBranches,
  checkBranchNegatives,
  checkNegativeCoverage,
  checkOperationCoverage,
  checkVocabularyDeclarations,
  compareCatalogVocabularies,
  compareRegistrationCensus,
  loadPluginSources,
  npmPackPaths,
  resolvePluginEntryPoints,
  runToolContractCheck,
  validateCatalogResults,
} from "./check-tool-contracts.ts";
import { collectMemberLiterals, extractToolRegistrations, type SourceFile } from "./tool-source.ts";

const repoRoot = process.cwd();
const realSources = loadPluginSources(repoRoot);

test("npm dry run observes the package files without running prepare", async () => {
  const root = await mkdtemp(join(tmpdir(), "vvoc-pack-check-"));
  try {
    await writeFile(join(root, "package.json"), JSON.stringify({
      name: "vvoc-pack-fixture", version: "1.0.0", files: ["included.js"],
      scripts: { prepare: "touch prepare-ran" },
    }));
    await writeFile(join(root, "included.js"), "");
    await writeFile(join(root, "excluded.js"), "");
    const paths = await npmPackPaths(root);
    expect(paths).toContain("included.js");
    expect(paths).not.toContain("excluded.js");
    expect(existsSync(join(root, "prepare-ran"))).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function entryById(toolId: string): AgentToolCatalogEntry {
  const entry = agentToolCatalog.find((candidate) => candidate.toolId === toolId);
  if (!entry) throw new Error(`missing catalog entry ${toolId}`);
  return entry;
}

function source(path: string, content: string): SourceFile {
  return { path, content };
}

test("artifact checks fail for a missing schema and use the selected validator, not source", async () => {
  const dir = await mkdtemp(join(tmpdir(), "vvoc-catalog-"));
  try {
    await expect(loadBuiltToolCatalog(dir)).rejects.toThrow();
    for (const name of ["hashline-edit/schemas", "web-tools/schemas", "context-management/pressure-contract"]) {
      const original = pathToFileURL(join(repoRoot, "src/plugins", `${name}.ts`));
      const override = name === "web-tools/schemas"
        ? "export function validateWebSearchToolInput() { return { ok: false }; }"
        : "";
      const parent = join(dir, "dist/plugins", name.split("/")[0]);
      await mkdir(parent, { recursive: true });
      await writeFile(join(dir, "dist/plugins", `${name}.js`), `export * from "${original}";\n${override}`);
    }
    const result = validateAgentToolCatalog(await loadBuiltToolCatalog(dir));
    expect(result.ok).toBe(false);
    expect(result.failures[0]).toMatch(/^web_search:.*expected accept, got reject/);
    expect(result.checked).toBe(validateAgentToolCatalog(agentToolCatalog).checked);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("registration census", () => {
  test("resolves native registrations across files without attributing nested returns", () => {
    const calls = source("entry.ts", "editor.add(make()); editor.add(tools.other);");
    const helper = source("helper.ts", `
      function make() {
        function nested() { return { name: "unrelated" }; }
        return { ["name"]: TOOL_ID };
      }
      const TOOL_ID = \`owned\`;
    `);
    const valid = extractToolRegistrations([calls, helper]);
    expect(valid.byFile).toEqual({ "entry.ts": ["owned", "other"] });
    expect(valid.dynamic).toEqual([]);
    const conflict = extractToolRegistrations([
      calls, helper, source("conflict.ts", 'const TOOL_ID = "different";'),
    ]);
    expect(conflict.toolIds).toEqual(["other"]);
    expect(conflict.dynamic).toEqual(["entry.ts: unresolved native editor.add registration target: make()"]);
  });

  test("rejects malformed source rather than reporting an empty tool inventory", () => {
    expect(() => extractToolRegistrations([source("broken.ts", "editor.add({")])).toThrow("broken.ts");
  });

  test("finds tool maps and fails on a fake tool in a new plugin", () => {
    const census = extractToolRegistrations([
      source(
        "src/plugins/new-plugin/index.ts",
        "export const NewPlugin = async () => ({ tool: { new_tool: { description: 'x', args: {}, execute: async () => '' } } });",
      ),
    ]);
    expect(census.toolIds).toEqual(["new_tool"]);
    const failures = compareRegistrationCensus(census, AGENT_TOOL_CATALOG_TOOL_IDS);
    expect(failures.some((failure) => failure.includes("new_tool"))).toBe(true);
  });

  test("fails closed on a dynamic registration in a plugin return object", () => {
    const census = extractToolRegistrations([
      source(
        "src/plugins/new-plugin/index.ts",
        "export const NewPlugin = async () => ({ tool: buildTools() });",
      ),
    ]);
    expect(census.dynamic.length).toBe(1);
    const failures = compareRegistrationCensus(census, AGENT_TOOL_CATALOG_TOOL_IDS);
    expect(failures.some((failure) => failure.includes("unclassified dynamic"))).toBe(true);
  });

  test("covers default-export, lowercase, computed, and aliased factory registrations", () => {
    const cases: Array<{ path: string; content: string; ids: string[] }> = [
      {
        path: "src/plugins/new-default/index.ts",
        content:
          "const registrations = makeTools(); export default async () => ({ tool: registrations });",
        ids: [],
      },
      {
        path: "src/plugins/new-default/index.ts",
        content: 'export default async () => ({ ["tool"]: { uncovered_tool: {} } });',
        ids: ["uncovered_tool"],
      },
      {
        path: "src/plugins/lowercase/index.ts",
        content: "export const plugin = async () => ({ tool: { low_tool: {} } });",
        ids: ["low_tool"],
      },
      {
        path: "src/plugins/alias/index.ts",
        content: "const make = async () => ({ tool: { alias_tool: {} } }); export default make;",
        ids: ["alias_tool"],
      },
      {
        path: "src/plugins/typed/index.ts",
        content:
          "export const TypedPlugin = async () => ({ tool: { typed_tool: {} } });",
        ids: ["typed_tool"],
      },
    ];
    for (const testCase of cases) {
      const census = extractToolRegistrations([source(testCase.path, testCase.content)]);
      expect(census.toolIds, testCase.content).toEqual(testCase.ids);
    }
    const dynamic = extractToolRegistrations([
      source(
        "src/plugins/new-default/index.ts",
        "const registrations = makeTools(); export default async () => ({ tool: registrations });",
      ),
    ]);
    expect(dynamic.dynamic.some((entry) => entry.includes("registrations"))).toBe(true);
    const failures = compareRegistrationCensus(dynamic, AGENT_TOOL_CATALOG_TOOL_IDS);
    expect(failures.some((failure) => failure.includes("unclassified dynamic"))).toBe(true);
  });

  test("ignores unrelated object fields named tool", () => {
    const census = extractToolRegistrations([
      source(
        "src/plugins/guardian/index.ts",
        "export const GuardianPlugin = async () => ({ event: async () => ({ related: { tool: event.tool } }) });",
      ),
    ]);
    expect(census.toolIds).toEqual([]);
    expect(census.dynamic).toEqual([]);
  });

  test("the real plugin sources register exactly the five catalog tools", () => {
    const census = extractToolRegistrations(realSources);
    expect(census.toolIds).toEqual([...AGENT_TOOL_CATALOG_TOOL_IDS]);
    expect(census.dynamic).toEqual([]);
    expect(compareRegistrationCensus(census, AGENT_TOOL_CATALOG_TOOL_IDS)).toEqual([]);
  });
});

describe("schema and dispatcher branch coverage", () => {
  test("a schema-only new freshness window is visible", () => {
    const reader = (key: string): readonly string[] | undefined =>
      key === "web_search.freshness"
        ? [...(entryById("web_search").vocabularies[0]?.values ?? []), "new_window"]
        : undefined;
    const failures = compareCatalogVocabularies(agentToolCatalog, reader);
    expect(failures.some((failure) => failure.includes("new_window"))).toBe(true);
  });

  test("a dispatcher-only new op is visible", () => {
    const fakeNormalizer = source(
      "src/plugins/hashline-edit/normalize-edits.ts",
      'function run(edit: { op: string }) { switch (edit.op) { case "replace": return 1; case "new_op": return 2; } return 0; }',
    );
    const result = checkDispatchBranches(
      agentToolCatalog,
      [fakeNormalizer],
      [
        {
          vocabularyKey: "hashline_edit.edits[].op",
          file: "src/plugins/hashline-edit/normalize-edits.ts",
          member: "op",
        },
      ],
    );
    expect(result.failures.some((failure) => failure.includes("new_op"))).toBe(true);
  });

  test("collectMemberLiterals extracts switch and equality literals for the member", () => {
    const literals = collectMemberLiterals(
      source(
        "x.ts",
        'function f(args) { if (args.decision === "rework") return 1; switch (args.action) { case "start": return 2; case "verify": return 3; } }',
      ),
      "action",
    );
    expect(literals).toEqual(["start", "verify"]);
  });

  test("the real dispatch sources declare only catalog branches", () => {
    const result = checkDispatchBranches(agentToolCatalog, realSources);
    expect(result.failures).toEqual([]);
    expect(result.literals.length).toBeGreaterThan(6);
  });
});

describe("fixture omissions and mutations", () => {
  test("a missing positive fixture fails coverage", () => {
    const entry = entryById("web_search");
    const mutated: AgentToolCatalogEntry = {
      ...entry,
      operations: entry.operations.filter((operation) => operation.covers?.freshness !== "year"),
    };
    const failures = checkOperationCoverage([mutated]);
    expect(failures.some((failure) => failure.includes("freshness=year"))).toBe(true);
  });

  test("a missing field-targeted negative fixture fails coverage", () => {
    const entry = entryById("web_search");
    const mutated: AgentToolCatalogEntry = {
      ...entry,
      operations: entry.operations.filter(
        (operation) => operation.id !== "web_search:reject-unknown-freshness",
      ),
    };
    const failures = checkNegativeCoverage([mutated]);
    expect(failures.some((failure) => failure.includes("freshness"))).toBe(true);

    const editor = entryById("str_replace_editor");
    const withoutCommandNegative: AgentToolCatalogEntry = {
      ...editor,
      operations: editor.operations.filter(
        (operation) => operation.id !== "str_replace_editor:reject-unsupported-command",
      ),
    };
    expect(
      checkNegativeCoverage([withoutCommandNegative]).some((failure) =>
        failure.includes("command"),
      ),
    ).toBe(true);
  });

  test("a falsified covers claim fails operation coverage", () => {
    const entry = entryById("web_search");
    const mutated: AgentToolCatalogEntry = {
      ...entry,
      operations: entry.operations.map((operation) =>
        operation.covers?.freshness === "day"
          ? { ...operation, input: { ...operation.input, freshness: "week" } }
          : operation,
      ),
    };
    const failures = checkOperationCoverage([mutated]);
    expect(failures.some((failure) => failure.includes("freshness=day"))).toBe(true);
  });

  test("a removed vocabulary declaration is detected against the registered reader", () => {
    const entry = entryById("web_fetch");
    const mutated: AgentToolCatalogEntry = {
      ...entry,
      vocabularies: [],
    };
    const failures = checkVocabularyDeclarations([mutated], ["web_fetch.format"]);
    expect(failures.some((failure) => failure.includes("web_fetch.format"))).toBe(true);
  });

  test("a missing nested result variant leaves its provider branch uncovered", () => {
    const entry = entryById("web_fetch");
    const mutated: AgentToolCatalogEntry = {
      ...entry,
      results: entry.results.filter((variant) => variant.id !== "web_fetch:text-zai"),
    };
    const failures = validateCatalogResults([mutated]);
    expect(failures.some((failure) => failure.includes("uncovered result branch"))).toBe(true);
  });

  test("removing a branch's only negatives fails the catalog check", async () => {
    const entries = agentToolCatalog.map((entry) =>
      entry.toolId === "web_search"
        ? {
            ...entry,
            operations: entry.operations.filter(
              (operation) =>
                !(
                  operation.expect === "reject" &&
                  typeof operation.input.freshness === "string" &&
                  operation.input.freshness === "week"
                ),
            ),
          }
        : entry,
    );
    const result = await runToolContractCheck({
      repoRoot,
      entries,
    });
    expect(result.ok).toBe(false);
    expect(result.failures.some((failure) => failure.includes("freshness=string:week"))).toBe(true);
  });

  test("a new format with only a positive fixture fails branch coverage", () => {
    const base = entryById("web_fetch");
    const gopherInput = { url: "https://example.test/page", format: "gopher" };
    const mutated: AgentToolCatalogEntry = {
      ...base,
      vocabularies: [
        { field: "format", values: [...(base.vocabularies[0]?.values ?? []), "gopher"] },
      ],
      operations: [
        ...base.operations,
        {
          id: "web_fetch:gopher",
          label: "gopher (fictional new format)",
          expect: "accept",
          input: gopherInput,
          covers: { format: "gopher" },
        },
      ],
      // Fictional format is accepted by the stub validator so only the missing
      // negative can fail the branch; no real schema is modified.
      validate: (raw) =>
        (raw as { format?: string } | undefined)?.format === "gopher"
          ? { ok: true, data: raw }
          : base.validate(raw),
    };
    const failures = checkBranchNegatives([mutated]);
    expect(failures.some((failure) => failure.includes("format=string:gopher"))).toBe(true);
  });

  test("a falsified negative association is detected", () => {
    const base = entryById("web_fetch");
    const mutated: AgentToolCatalogEntry = {
      ...base,
      operations: base.operations.map((operation) =>
        operation.id === "web_fetch:reject-markdown-invalid-timeout"
          ? { ...operation, input: { ...operation.input, format: "text" } }
          : operation,
      ),
    };
    const failures = checkBranchNegatives([mutated]);
    expect(failures.some((failure) => failure.includes("format=string:markdown"))).toBe(true);
  });

  test("per-branch negatives are complete for the real catalog", () => {
    expect(checkBranchNegatives(agentToolCatalog)).toEqual([]);
  });

  test("a changed default fails the default check", () => {
    const entry = entryById("web_search");
    const mutated: AgentToolCatalogEntry = {
      ...entry,
      defaults: [{ field: "count", value: 9, note: "tampered" }],
    };
    const failures = checkCatalogDefaults([mutated]);
    expect(failures.some((failure) => failure.includes("count"))).toBe(true);
  });

  test("an opaque known object fails the closed-input check", () => {
    const entry = entryById("web_fetch");
    const mutated: AgentToolCatalogEntry = {
      ...entry,
      contract: {
        ...entry.contract,
        inputJsonSchema: {
          type: "object",
          additionalProperties: false,
          properties: { known: { type: "object" } },
        },
      },
    };
    const failures = checkClosedInputs([mutated]);
    expect(failures.some((failure) => failure.includes("web_fetch"))).toBe(true);
  });

  test("an open known object and an empty property schema both fail the closed-input check", () => {
    const entry = entryById("web_fetch");
    const openObject: AgentToolCatalogEntry = {
      ...entry,
      contract: {
        ...entry.contract,
        inputJsonSchema: {
          type: "object",
          additionalProperties: true,
          properties: { known: { type: "string" } },
        },
      },
    };
    expect(checkClosedInputs([openObject]).some((failure) => failure.includes("open object"))).toBe(
      true,
    );
    const emptyPayload: AgentToolCatalogEntry = {
      ...entry,
      contract: {
        ...entry.contract,
        inputJsonSchema: {
          type: "object",
          additionalProperties: false,
          properties: { payload: {} },
        },
      },
    };
    expect(
      checkClosedInputs([emptyPayload]).some((failure) => failure.includes("unconstrained schema")),
    ).toBe(true);
  });


});

describe("full runner", () => {
  test("passes on the real repository inputs", async () => {
    const result = await runToolContractCheck({ repoRoot });
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary.tools).toBe(5);
    expect(result.summary.fixtures).toBeGreaterThan(40);
    expect(result.summary.resultVariants).toBeGreaterThan(15);
  });

  test("fails when a dispatcher branch is injected into a real source map", async () => {
    const files = realSources.map((file) =>
      file.path === "src/plugins/hashline-edit/normalize-edits.ts"
        ? source(
            file.path,
            `${file.content}\nfunction injected(edit: { op: string }) { switch (edit.op) { case "new_op": return 1; } return 0; }`,
          )
        : file,
    );
    const result = await runToolContractCheck({ repoRoot, files });
    expect(result.ok).toBe(false);
    expect(result.failures.some((failure) => failure.includes("new_op"))).toBe(true);
  });

  test("plugin export entry points resolve to existing sources", () => {
    const entries = resolvePluginEntryPoints(repoRoot);
    expect(entries.length).toBeGreaterThan(5);
    for (const entry of entries) {
      expect(existsSync(join(repoRoot, entry.sourcePath))).toBe(true);
    }
  });

  test("a package-exported entry outside src/plugins is discovered through its re-export barrel", async () => {
    const dir = await mkdtemp(join(tmpdir(), "vvoc-census-"));
    try {
      await mkdir(join(dir, "src", "extra"), { recursive: true });
      await writeFile(
        join(dir, "package.json"),
        JSON.stringify({
          exports: { "./plugins/extra": { import: "./dist/extra/index.js" } },
        }),
      );
      await writeFile(
        join(dir, "src", "extra", "index.ts"),
        'export { ExtraPlugin } from "./factory.js";\n',
      );
      await writeFile(
        join(dir, "src", "extra", "factory.ts"),
        "export const ExtraPlugin = async () => ({ tool: { extra_tool: {} } });\n",
      );
      const resolved = resolvePluginEntryPoints(dir);
      expect(resolved).toEqual([
        { subpath: "./plugins/extra", sourcePath: "src/extra/index.ts" },
      ]);
      const census = extractToolRegistrations(loadPluginSources(dir));
      expect(census.toolIds).toContain("extra_tool");
      const failures = compareRegistrationCensus(census, AGENT_TOOL_CATALOG_TOOL_IDS);
      expect(failures.some((failure) => failure.includes("extra_tool"))).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });


});
