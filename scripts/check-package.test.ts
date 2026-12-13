// FILE: scripts/check-package.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Prove the manifest-driven package gate accepts the real native surface and fails on independent mutations: a non-native entry, a missing plugin export (including ToolHistoryCompaction), a removed V1 dependency check, a missing declared dependency, an omitted packed forwarder, a tarball missing a required dist target, and a src asset missing from the mirrored dist tree.
//   SCOPE: Pure assertions over in-memory manifests and injected import/pack/list/asset dependencies; no repository file is written. Reject retired exports, unexpected templates and missing native assets. Reject unexpected documentation assets and missing native readers.
//   DEPENDS: [bun:test, scripts/check-package]
//   LINKS: [M-AGENT-TOOL-CONTRACT, V-M-AGENT-TOOL-CONTRACT]
//   ROLE: TEST
//   INVARIANT: Reject retired agent templates and missing current profiles. Both public editor paths publish the original runtime and declaration targets.
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   repoRoot - Repository root used for the real manifest surface check.
//   realManifest - The real package.json manifest.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-003 - Pin both editor targets.]
//   PREVIOUS: [C-OPENCODE-V2-NATIVE T-009 - Initial coverage for the manifest-driven export/entry/tarball package gate.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  distMirrorPath,
  expectedTarballEntries,
  manifestIssues,
  nativeEntryIssue,
  packageExportRequirements,
  pluginExportName,
  runPackageCheck,
  verifyAssetMirror,
  verifyPackageExports,
  verifyTarballEntries,
  type PackageManifest,
} from "./check-package.ts";

const repoRoot = process.cwd();
const realManifest = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
) as PackageManifest;

describe("native entry shape", () => {
  test("accepts setup and effect entries and rejects non-native shapes", () => {
    expect(nativeEntryIssue("x", { id: "a", setup: () => undefined })).toBeUndefined();
    expect(nativeEntryIssue("x", { id: "a", effect: () => undefined })).toBeUndefined();
    expect(nativeEntryIssue("x", { id: "a" })).toContain("neither a setup nor an effect");
    expect(nativeEntryIssue("x", { setup: () => undefined })).toContain("no string id");
    expect(nativeEntryIssue("x", undefined)).toContain("not a native entry object");
  });
});

describe("export requirements", () => {
  test("derives every plugin export name including tool-history-compaction", () => {
    expect(pluginExportName("./plugins/tool-history-compaction")).toBe(
      "ToolHistoryCompactionPlugin",
    );
    expect(pluginExportName("./plugins/model-roles")).toBe("ModelRolesPlugin");
  });

  test("the real manifest requires the aggregate, TUI, and all plugin subpaths", () => {
    const requirements = packageExportRequirements(realManifest);
    const subpaths = requirements.map((requirement) => requirement.subpath);
    expect(subpaths).toContain(".");
    expect(subpaths).toContain("./server");
    expect(subpaths).toContain("./tui");
    const plugins = subpaths.filter((subpath) => subpath.startsWith("./plugins/"));
    expect(plugins).toHaveLength(12);
    for (const path of ["./plugins/edit-routing", "./plugins/hashline-edit"]) {
      expect(plugins).toContain(path);
      expect(realManifest.exports?.[path]).toEqual({
        types: "./dist/plugins/hashline-edit/index.d.ts",
        import: "./dist/plugins/hashline-edit/index.js",
      });
    }
    expect(plugins).toContain("./plugins/context-management");
    expect(plugins).not.toContain("./plugins/spec-guard");
    expect(plugins).toContain("./plugins/tool-history-compaction");
    expect(plugins).toContain("./plugins/telegram");
  });
});

describe("export verification", () => {
  test("fails when a plugin subpath exports a non-native value", async () => {
    const manifest: PackageManifest = {
      name: "fixture",
      version: "0.0.1",
      exports: { "./plugins/extra": { import: "./dist/extra/index.js" } },
    };
    const failures = await verifyPackageExports(manifest, {
      importModule: async () => ({ ExtraPlugin: {} }),
      distUrl: (target) => target,
    });
    expect(failures.some((failure) => failure.includes("ExtraPlugin"))).toBe(true);
  });

  test("fails when the aggregate default is not a native entry", async () => {
    const manifest: PackageManifest = {
      name: "fixture",
      version: "0.0.1",
      exports: { ".": { import: "./dist/index.js" } },
    };
    const failures = await verifyPackageExports(manifest, {
      importModule: async () => ({ default: { id: "x" } }),
      distUrl: (target) => target,
    });
    expect(failures.some((failure) => failure.includes(". default"))).toBe(true);
  });

  test("passes for a well-formed aggregate, TUI, and plugin surface", async () => {
    const manifest: PackageManifest = {
      name: "fixture",
      version: "0.0.1",
      exports: {
        ".": { import: "./dist/index.js" },
        "./tui": { import: "./dist/tui.js" },
        "./plugins/extra": { import: "./dist/extra/index.js" },
      },
    };
    const failures = await verifyPackageExports(manifest, {
      importModule: async (specifier) => {
        if (specifier.endsWith("tui.js")) return { default: { id: "tui", setup: () => undefined } };
        if (specifier.endsWith("extra/index.js"))
          return { ExtraPlugin: { id: "extra", setup: () => undefined } };
        return {
          default: { id: "vvoc", setup: () => undefined },
          ExtraPlugin: { id: "extra", setup: () => undefined },
        };
      },
      distUrl: (target) => target,
    });
    expect(failures).toEqual([]);
  });
});

describe("manifest and tarball gates", () => {
  test("flags a lingering V1 dependency and a missing direct dependency", () => {
    const manifest: PackageManifest = {
      name: "fixture",
      version: "0.0.1",
      dependencies: { "@opencode-ai/plugin": "1.18.2" },
    };
    const failures = manifestIssues(manifest);
    expect(failures.some((failure) => failure.includes("@opencode-ai/plugin"))).toBe(true);
    expect(failures.some((failure) => failure.includes("@opencode/plugin"))).toBe(true);
    expect(manifestIssues(realManifest)).toEqual([]);
  });

  test("requires the packed forwarders and every declared dist target", () => {
    const required = expectedTarballEntries(realManifest);
    expect(required).toContain("package/server.js");
    expect(required).toContain("package/tui.js");
    expect(required).toContain("package/dist/plugins/tool-history-compaction/index.js");
    const missing = verifyTarballEntries(["package/package.json"], realManifest);
    expect(missing).toContain("package/dist/tui.js");
    expect(missing).toContain("package/tui.js");
    expect(verifyTarballEntries(required, realManifest)).toEqual([]);
  });

  test("requires exactly the current native agent templates", () => {
    const required = expectedTarballEntries(realManifest);
    const agents = ["guardian", "vv-controller", "vv-implementer", "vv-reflector", "vv-reviewer"]
      .map((name) => `package/templates/agents/${name}.md`);
    expect(required.filter((entry) => entry.startsWith("package/templates/agents/"))).toEqual(agents);
    for (const agent of agents) {
      expect(verifyTarballEntries(required.filter((entry) => entry !== agent), realManifest)).toEqual([agent]);
    }
  });

  test("rejects extra templates, retired runtime and absent native readers", () => {
    const required = expectedTarballEntries(realManifest);
    for (const entry of [
      "templates/skills/vv-spec/SKILL.md",
      "templates/agents/enhancer.md",
      "templates/agents/investigator.md",
      "templates/agents/vv-spec-reviewer.md",
      "templates/agents/vv-code-reviewer.md",
      "templates/.hidden/file",
      "templates/references/tool-contracts.md",
      "dist/plugins/spec-guard/index.js",
      "dist/lib/spec-lint-cache.js",
      "dist/commands/lint.js",
    ]) {
      expect(verifyTarballEntries([...required, `package/${entry}`], realManifest)).toHaveLength(1);
    }
    for (const name of [
      "session-graph.py",
      "context_history.py",
      "project_history.py",
      "opencode-db-queries.md",
    ]) {
      expect(
        verifyTarballEntries(
          required.filter((path) => !path.endsWith(name)),
          realManifest,
        ),
      ).toHaveLength(1);
    }
  });

  test("runPackageCheck fails closed on a tarball missing a required entry", async () => {
    const lines: string[] = [];
    const status = await runPackageCheck(
      repoRoot,
      {
        importModule: async () => ({ default: { id: "vvoc", setup: () => undefined } }),
        packTarball: async () => "/tmp/does-not-exist-vvoc.tgz",
        listTarballEntries: async () => ["package/package.json"],
      },
      (line) => lines.push(line),
    );
    expect(status).toBe(1);
    expect(lines.join("\n")).toContain("package/dist/index.js");
  });
});

describe("asset mirror gate", () => {
  test("maps src assets to mirrored dist paths", () => {
    expect(distMirrorPath("src/hosts.json")).toBe("dist/hosts.json");
  });

  test("reports a src asset missing from dist and passes a fully mirrored tree", () => {
    const sourceAssets = ["src/hosts.json"];
    const mirrored = ["dist/hosts.json"];
    expect(verifyAssetMirror(sourceAssets, mirrored)).toEqual([]);
    expect(verifyAssetMirror(sourceAssets, [])).toEqual([
      "src asset src/hosts.json is not mirrored to dist at dist/hosts.json",
    ]);
  });

  test("runPackageCheck fails closed naming a src asset that dist does not mirror", async () => {
    const lines: string[] = [];
    const status = await runPackageCheck(
      repoRoot,
      {
        importModule: async () => ({ default: { id: "vvoc", setup: () => undefined } }),
        packTarball: async () => "/tmp/does-not-exist-vvoc.tgz",
        listTarballEntries: async () => ["package/package.json"],
        listSourceAssets: async () => ["src/hosts.json"],
        listDistAssets: async () => ["dist/index.js"],
      },
      (line) => lines.push(line),
    );
    expect(status).toBe(1);
    expect(lines.join("\n")).toContain(
      "src asset src/hosts.json is not mirrored to dist at dist/hosts.json",
    );
  });
});
