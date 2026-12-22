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
  test("derives every plugin export name including the telegram bridge alias", () => {
    expect(pluginExportName("./plugins/edit-routing")).toBe("EditRoutingPlugin");
    expect(pluginExportName("./plugins/model-roles")).toBe("ModelRolesPlugin");
    expect(pluginExportName("./plugins/telegram")).toBe("TelegramBridgePlugin");
  });

  test("the real manifest requires the aggregate, TUI, and eight canonical plugin subpaths", () => {
    const requirements = packageExportRequirements(realManifest);
    const subpaths = requirements.map((requirement) => requirement.subpath);
    expect(subpaths).toContain(".");
    expect(subpaths).toContain("./server");
    expect(subpaths).toContain("./tui");
    const plugins = subpaths.filter((subpath) => subpath.startsWith("./plugins/"));
    expect(plugins).toHaveLength(8);
    expect(plugins).toContain("./plugins/edit-routing");
    expect(realManifest.exports?.["./plugins/edit-routing"]).toEqual({
      types: "./dist/plugins/hashline-edit/index.d.ts",
      import: "./dist/plugins/hashline-edit/index.js",
    });
    for (const subpath of [
      "./plugins/secrets-redaction",
      "./plugins/hashline-edit",
      "./plugins/system-context-injection",
      "./plugins/tool-history-compaction",
      "./plugins/spec-guard",
    ]) {
      expect(plugins).not.toContain(subpath);
    }
    expect(plugins).toContain("./plugins/context-management");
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

  test("fails when the aggregate still publishes a retired plugin alias", async () => {
    const manifest: PackageManifest = {
      name: "fixture",
      version: "0.0.1",
      exports: { ".": { import: "./dist/index.js" } },
    };
    const failures = await verifyPackageExports(manifest, {
      importModule: async () => ({
        default: { id: "vvoc", setup: () => undefined },
        HashlineEditPlugin: { id: "vvoc.edit-routing", setup: () => undefined },
      }),
      distUrl: (target) => target,
    });
    expect(failures).toEqual(["obsolete HashlineEditPlugin export"]);
  });

  test("fails when a plugin subpath still publishes its retired alias", async () => {
    const manifest: PackageManifest = {
      name: "fixture",
      version: "0.0.1",
      exports: {
        ".": { import: "./dist/index.js" },
        "./plugins/edit-routing": { import: "./dist/plugins/hashline-edit/index.js" },
      },
    };
    const failures = await verifyPackageExports(manifest, {
      importModule: async (specifier) =>
        specifier.endsWith("dist/index.js")
          ? { default: { id: "vvoc", setup: () => undefined } }
          : {
              default: { id: "vvoc.edit-routing", setup: () => undefined },
              EditRoutingPlugin: { id: "vvoc.edit-routing", setup: () => undefined },
              HashlineEditPlugin: { id: "vvoc.edit-routing", setup: () => undefined },
            },
      distUrl: (target) => target,
    });
    expect(failures).toEqual([
      "obsolete HashlineEditPlugin export from ./plugins/edit-routing",
    ]);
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

  test("rejects retired plugin subpaths and legacy aliases in the manifest", () => {
    for (const subpath of [
      "./plugins/secrets-redaction",
      "./plugins/hashline-edit",
      "./plugins/system-context-injection",
      "./plugins/tool-history-compaction",
      "./plugins/spec-guard",
    ]) {
      const failures = manifestIssues({
        ...realManifest,
        exports: { ...realManifest.exports, [subpath]: { import: "./dist/legacy.js" } },
      });
      expect(failures).toContain(`obsolete plugin subpath ${subpath}`);
    }
  });

  test("requires the packed forwarders and every declared dist target", () => {
    const required = expectedTarballEntries(realManifest);
    expect(required).toContain("package/server.js");
    expect(required).toContain("package/tui.js");
    expect(required).toContain("package/dist/plugins/context-management/index.js");
    expect(required).toContain("package/schemas/vvoc/v4.json");
    const missing = verifyTarballEntries(["package/package.json"], realManifest);
    expect(missing).toContain("package/dist/tui.js");
    expect(missing).toContain("package/tui.js");
    expect(verifyTarballEntries(required, realManifest)).toEqual([]);
  });

  test("requires exactly the current native agent templates", () => {
    const required = expectedTarballEntries(realManifest);
    const agents = ["guardian", "vv-controller", "vv-reflector", "vv-reviewer", "vv-worker"]
      .map((name) => `package/templates/agents/${name}.md`);
    expect(required.filter((entry) => entry.startsWith("package/templates/agents/"))).toEqual(agents);
    for (const agent of agents) {
      expect(verifyTarballEntries(required.filter((entry) => entry !== agent), realManifest)).toEqual([agent]);
    }
  });

  test("rejects extra templates, retired runtime, retired schema and absent native readers", () => {
    const required = expectedTarballEntries(realManifest);
    for (const entry of [
      "templates/skills/vv-spec/SKILL.md",
      "templates/agents/enhancer.md",
      "templates/agents/investigator.md",
      "templates/agents/vv-spec-reviewer.md",
      "templates/agents/vv-code-reviewer.md",
      "templates/agents/vv-implementer.md",
      "templates/.hidden/file",
      "templates/references/tool-contracts.md",
      "dist/plugins/spec-guard/index.js",
      "dist/plugins/system-context-injection/index.js",
      "dist/plugins/tool-history-compaction/index.js",
      "dist/lib/orchestration.js",
      "dist/lib/opencode/vvoc-orchestration-migration.js",
      "dist/lib/spec-lint-cache.js",
      "dist/commands/lint.js",
      "schemas/vvoc/v3.json",
    ]) {
      expect(verifyTarballEntries([...required, `package/${entry}`], realManifest)).toHaveLength(1);
    }
    expect(
      verifyTarballEntries(
        required.filter((entry) => !entry.endsWith("schemas/vvoc/v4.json")),
        realManifest,
      ),
    ).toEqual(["package/schemas/vvoc/v4.json"]);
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
