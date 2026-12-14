import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PACKAGE_NAME } from "../package.js";
import { assertManagedPinWriteAllowed, findManagedPinConflict, resolvePaths } from "./paths.js";

const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function createProjectDir(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(root);
  return root;
}

async function writeConfig(root: string, name: string, document: unknown): Promise<string> {
  const path = join(root, ".opencode", name);
  await mkdir(join(root, ".opencode"), { recursive: true });
  await writeFile(path, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  return path;
}

async function projectPaths(root: string) {
  return resolvePaths({ scope: "project", cwd: root, configDir: join(root, "config") });
}

describe("OpenCode config file selection", () => {
  test("both siblings select existing JSONC and keep JSON as the alternate", async () => {
    const root = await createProjectDir("vvoc-paths-both-");
    const jsonPath = await writeConfig(root, "opencode.json", {});
    const jsoncPath = await writeConfig(root, "opencode.jsonc", {});

    const paths = await projectPaths(root);

    expect(paths.opencodeConfigPath).toBe(jsoncPath);
    expect(paths.opencodeAlternatePaths).toEqual([jsonPath]);
  });

  test("a lone JSONC sibling is written as-is", async () => {
    const root = await createProjectDir("vvoc-paths-jsonc-");
    const jsoncPath = await writeConfig(root, "opencode.jsonc", {});

    const paths = await projectPaths(root);

    expect(paths.opencodeConfigPath).toBe(jsoncPath);
    expect(paths.opencodeAlternatePaths).toEqual([]);
  });

  test("a missing layer starts as opencode.json", async () => {
    const root = await createProjectDir("vvoc-paths-missing-");

    const paths = await projectPaths(root);

    expect(paths.opencodeConfigPath).toBe(join(root, ".opencode", "opencode.json"));
    expect(paths.opencodeAlternatePaths).toEqual([]);
  });
});

describe("managed pin conflicts across sibling config files", () => {
  test("declines a pin write when the alternate file already declares one", async () => {
    const root = await createProjectDir("vvoc-paths-pin-alternate-");
    const jsonPath = await writeConfig(root, "opencode.json", {
      plugins: [{ package: `${PACKAGE_NAME}@3.0.0` }],
    });
    const jsoncPath = await writeConfig(root, "opencode.jsonc", { plugins: ["other-plugin"] });
    const paths = await projectPaths(root);

    expect(paths.opencodeConfigPath).toBe(jsoncPath);
    const conflict = await findManagedPinConflict(paths);

    expect(conflict?.targetPath).toBe(jsoncPath);
    expect(conflict?.conflictPaths).toEqual([jsonPath]);
    expect(conflict?.guidance).toContain(PACKAGE_NAME);
    expect(conflict?.guidance).toContain(jsonPath);
    expect(conflict?.guidance).toContain(jsoncPath);
    await expect(assertManagedPinWriteAllowed(paths)).rejects.toThrow(
      /Keep exactly one managed pin/,
    );
  });

  test("declines when both siblings declare the pin", async () => {
    const root = await createProjectDir("vvoc-paths-pin-both-");
    const jsonPath = await writeConfig(root, "opencode.json", {
      plugins: [`${PACKAGE_NAME}/tui`],
    });
    const jsoncPath = await writeConfig(root, "opencode.jsonc", {
      plugins: [{ package: `${PACKAGE_NAME}@3.0.0`, options: { modelIntent: {} } }],
    });
    const paths = await projectPaths(root);

    const conflict = await findManagedPinConflict(paths);

    expect(paths.opencodeConfigPath).toBe(jsoncPath);
    expect(conflict?.conflictPaths).toEqual([jsonPath]);
  });

  test("allows a pin write when only the selected file declares it", async () => {
    const root = await createProjectDir("vvoc-paths-pin-selected-");
    await writeConfig(root, "opencode.jsonc", {
      plugins: [{ package: `${PACKAGE_NAME}@3.0.0`, options: { modelIntent: {} } }],
    });
    await writeConfig(root, "opencode.json", { plugins: ["third-party"] });
    const paths = await projectPaths(root);

    await expect(findManagedPinConflict(paths)).resolves.toBeUndefined();
    await expect(assertManagedPinWriteAllowed(paths)).resolves.toBeUndefined();
  });

  test("ignores unrelated packages and removal directives", async () => {
    const root = await createProjectDir("vvoc-paths-pin-unrelated-");
    await writeConfig(root, "opencode.json", {
      plugins: ["other-plugin", `-${PACKAGE_NAME}@2.0.0`, `${PACKAGE_NAME}-extra`],
    });
    const jsoncPath = join(root, ".opencode", "opencode.jsonc");
    await writeFile(jsoncPath, "{ not json\n", "utf8");
    const paths = await projectPaths(root);

    expect(paths.opencodeConfigPath).toBe(jsoncPath);
    await expect(findManagedPinConflict(paths)).resolves.toBeUndefined();
  });
});
