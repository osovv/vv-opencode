// FILE: scripts/check-docs-sync.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify registry drift, broken guide links and anchors, and historical and illustrative exclusions in disposable repositories.
//   SCOPE: mkdtemp fixture roots with consistent package.json/hosts.json/cli.ts/index.ts/core.ts/README.md/AGENTS.md content, then per-case drift injections: a README plugin-count claim saying "eleven", a stale pinned host claim, a missing CLI-table row, a shrunk ROOT_PLUGIN_EXPORTS registry, and a missing installed-surface count literal; plus a live consistency assertion over the real repository.
//   DEPENDS: [bun:test, node:fs, node:os, node:path, scripts/check-docs-sync]
//   LINKS: [M-RELEASE-AUTOMATION]
//   ROLE: SCRIPT
//   INVARIANT: Only matching editor paths may share a server registration.
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   CONSISTENT_FIXTURE_FILES - Baseline registries and documents for drift tests.
//   writeConsistentFixture - Materialize a self-consistent minimal repository under one temp root.
//   fixtureIssueCodes - Run the gate over a fixture and return only the issue codes.
//   checkDocsSyncAfterMutation - Exercise the gate exit status on a modified fixture.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-003 - Exercise registry drift across the editor alias.]
// END_CHANGE_SUMMARY

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "bun:test";
import {
  checkDocsSync,
  collectDocsSyncIssues,
  type DocsSyncIssueCode,
} from "./check-docs-sync.ts";

// START_BLOCK_FIXTURE
const CONSISTENT_FIXTURE_FILES: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify(
    {
      name: "@osovv/vv-opencode",
      version: "1.0.0",
      exports: {
        ".": { import: "./dist/index.js" },
        "./plugins/guardian": { import: "./dist/plugins/guardian/index.js" },
        "./plugins/workflow": { import: "./dist/plugins/workflow/index.js" },
      },
      dependencies: {
        "@opencode/plugin": "2.2.5",
        "@opencode/client": "2.2.5",
      },
    },
    null,
    2,
  ),
  "src/hosts.json": JSON.stringify({ verified: ["2.2.5", "2.1.9"] }, null, 2),
  "src/cli.ts": `const main = defineCommand({
  meta: {
    description: "Portable toolkit — 2 plugins.",
  },
  subCommands: {
    init,
    analytics,
    "patch-provider": patchProvider,
  },
});
`,
  "src/index.ts": `export const VVOC_SERVER_PLUGINS: readonly Plugin.Plugin[] = [
  WorkflowPlugin,
  GuardianPlugin,
];
`,
  "scripts/e2e-v2/core.ts": `/** The named exports the packed root aggregate must publish. */
export const ROOT_PLUGIN_EXPORTS = [
  "GuardianPlugin",
  "WorkflowPlugin",
] as const;

const standalone = subpaths.length === 2 && subpathFailures.length === 0;
`,
  "README.md": `# Fixture package

The server plugins are **GuardianPlugin** and **WorkflowPlugin**; the TUI runs **ContextTuiPlugin**.

It verifies the pinned native OpenCode 2.2.5 binary, reads verified hosts from \`src/hosts.json\`, currently \`2.2.5\`, and installs \`@opencode/cli@2.2.5\`.

## CLI at a glance

| Command | Purpose |
|---|---|
| \`vvoc init\` | Bootstrap |
| \`vvoc analytics\` | Telemetry |
| \`vvoc patch-provider\` | Patch providers |
`,
  "AGENTS.md": `# Fixture agents

- Public plugins: two native server plugins (Guardian, Workflow) plus the native TUI plugin.
- Entry points: Two native server plugin entry points live in \`src/plugins/\`.
- Native dependency pins: \`@opencode/{plugin,client}\` \`2.2.5\`.
- The live-host contract gate targets the pinned 2.2.5 host.
- The supported window \`>=2.0.18 <3.0.0\` stays intact.
`,
};

function writeConsistentFixture(): string {
  const root = mkdtempSync(join(tmpdir(), "vvoc-docs-sync-fixture-"));
  for (const [path, content] of Object.entries(CONSISTENT_FIXTURE_FILES)) {
    const absolute = join(root, path);
    mkdirSync(join(absolute, ".."), { recursive: true });
    writeFileSync(absolute, content);
  }
  return root;
}

function fixtureIssueCodes(mutate?: (root: string) => void): DocsSyncIssueCode[] {
  const root = writeConsistentFixture();
  try {
    mutate?.(root);
    return collectDocsSyncIssues(root).map((issue) => issue.code);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
// END_BLOCK_FIXTURE

// START_BLOCK_TESTS
test("editor aliases add two paths but only one canonical server plugin", () => {
  const check = (mutation?: "runtime" | "types" | "duplicate" | "count" | "missing") =>
    fixtureIssueCodes((root) => {
      const fixture = (path: string) => CONSISTENT_FIXTURE_FILES[path]!;
      const manifest = JSON.parse(fixture("package.json"));
      const target = {
        import: "./dist/plugins/hashline-edit/index.js",
        types: "./dist/plugins/hashline-edit/index.d.ts",
      };
      manifest.exports["./plugins/edit-routing"] = target;
      if (mutation !== "missing") {
        manifest.exports["./plugins/hashline-edit"] = {
          import: mutation === "runtime" ? "./other.js" : target.import,
          types: mutation === "types" ? "./other.d.ts" : target.types,
        };
      }
      delete manifest.exports["./plugins/workflow"];
      writeFileSync(join(root, "package.json"), JSON.stringify(manifest));
      writeFileSync(join(root, "README.md"), fixture("README.md").replace("WorkflowPlugin", "HashlineEditPlugin"));
      writeFileSync(join(root, "AGENTS.md"), fixture("AGENTS.md").replace("Workflow", "Edit Routing"));
      writeFileSync(join(root, "src/index.ts"), fixture("src/index.ts").replace(
        "WorkflowPlugin,",
        mutation === "duplicate" ? "EditRoutingPlugin,\n  HashlineEditPlugin," : "EditRoutingPlugin,",
      ));
      const core = "scripts/e2e-v2/core.ts";
      writeFileSync(join(root, core), fixture(core)
        .replace('"WorkflowPlugin",', '"EditRoutingPlugin",\n  "HashlineEditPlugin",')
        .replace("subpaths.length === 2", `subpaths.length === ${mutation === "count" ? 2 : 3}`));
    });
  expect(check()).toEqual([]);
  for (const mutation of ["runtime", "types", "duplicate", "count", "missing"] as const) {
    expect(check(mutation)).toContain("REGISTRY_MISMATCH");
  }
});

test("guide claims and local anchors are checked, unlike illustrative and historical claims", () => {
  const check = (body: string) => fixtureIssueCodes((root) => {
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "docs", "guide.md"), body);
  });
  expect(check("[ok](../README.md#cli-at-a-glance)\n## Historical notes\n**GonePlugin**\n## Example\npinned 1.0.0 host")).toEqual([]);
  expect(check("[bad](missing.md)")).toContain("DOCS_LINK");
  expect(check("[bad](../README.md#absent)")).toContain("DOCS_LINK");
  expect(check("pinned 1.0.0 host")).toContain("DOCS_HOST_CLAIM");
  expect(check("**GonePlugin**")).toContain("DOCS_COUNT_CLAIM");
  expect(check("eleven native server plugins")).toContain("DOCS_COUNT_CLAIM");
  expect(check("`@opencode/{plugin,client}` `1.2.3`")).toContain("DOCS_PIN_CLAIM");
});

test("a self-consistent fixture repository passes the gate", () => {
  const root = writeConsistentFixture();
  try {
    expect(collectDocsSyncIssues(root)).toEqual([]);
    expect(checkDocsSync(root)).toBe(0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a README count claim saying eleven drifts against the registry and fails", () => {
  const codes = fixtureIssueCodes((root) => {
    writeFileSync(
      join(root, "README.md"),
      "# Fixture\n\n- Public plugins: eleven native server plugins (Guardian, Workflow).\n\n## CLI at a glance\n\n| Command | Purpose |\n|---|---|\n| `vvoc init` | Bootstrap |\n| `vvoc analytics` | Telemetry |\n| `vvoc patch-provider` | Patch providers |\n",
    );
  });
  expect(codes).toContain("DOCS_COUNT_CLAIM");
  expect(checkDocsSyncAfterMutation("README.md", "# Fixture\n\n- Public plugins: eleven native server plugins (Guardian, Workflow).\n\n## CLI at a glance\n\n| Command | Purpose |\n|---|---|\n| `vvoc init` | Bootstrap |\n| `vvoc analytics` | Telemetry |\n| `vvoc patch-provider` | Patch providers |\n")).toBe(1);
});

test("a stale pinned host claim fails against the verified-host registry", () => {
  const codes = fixtureIssueCodes((root) => {
    writeFileSync(
      join(root, "AGENTS.md"),
      `${CONSISTENT_FIXTURE_FILES["AGENTS.md"]!}\n- E2e verifies the pinned native OpenCode 2.0.18 binary.\n`,
    );
  });
  expect(codes).toContain("DOCS_HOST_CLAIM");
});

test("a CLI table missing a registered command fails", () => {
  const codes = fixtureIssueCodes((root) => {
    writeFileSync(
      join(root, "README.md"),
      CONSISTENT_FIXTURE_FILES["README.md"]!.replace("| `vvoc analytics` | Telemetry |\n", ""),
    );
  });
  expect(codes).toContain("DOCS_CLI_TABLE");
});

test("a shrunk ROOT_PLUGIN_EXPORTS registry disagrees with package.json exports", () => {
  const codes = fixtureIssueCodes((root) => {
    writeFileSync(
      join(root, "scripts/e2e-v2/core.ts"),
      `/** The named exports the packed root aggregate must publish. */\nexport const ROOT_PLUGIN_EXPORTS = [\n  "GuardianPlugin",\n] as const;\n\nconst standalone = subpaths.length === 2 && subpathFailures.length === 0;\n`,
    );
  });
  expect(codes).toContain("REGISTRY_MISMATCH");
});

test("a missing installed-surface count literal fails closed as a missing anchor", () => {
  const codes = fixtureIssueCodes((root) => {
    writeFileSync(
      join(root, "scripts/e2e-v2/core.ts"),
      `export const ROOT_PLUGIN_EXPORTS = [\n  "GuardianPlugin",\n  "WorkflowPlugin",\n] as const;\n`,
    );
  });
  expect(codes).toContain("REGISTRY_ANCHOR_MISSING");
});

test("the real repository stays consistent with its derived registries", () => {
  expect(collectDocsSyncIssues(process.cwd())).toEqual([]);
});
// END_BLOCK_TESTS

function checkDocsSyncAfterMutation(path: string, content: string): number {
  const root = writeConsistentFixture();
  try {
    const absolute = join(root, path);
    mkdirSync(join(absolute, ".."), { recursive: true });
    writeFileSync(absolute, content);
    return checkDocsSync(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
