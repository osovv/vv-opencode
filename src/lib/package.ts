import { readFileSync } from "node:fs";

export const PACKAGE_NAME = "@osovv/vv-opencode";
export const PACKAGE_VERSION = loadPackageVersionSync();

export function getPackageVersionSync(): string {
  return PACKAGE_VERSION;
}

export async function getPackageVersion(): Promise<string> {
  return PACKAGE_VERSION;
}

export async function getPinnedPackageSpecifier(): Promise<string> {
  return `${PACKAGE_NAME}@${await getPackageVersion()}`;
}

function loadPackageVersionSync(): string {
  const packageJsonUrl = new URL("../../package.json", import.meta.url);
  const packageJsonText = readFileSync(packageJsonUrl, "utf8");
  const packageJson = JSON.parse(packageJsonText) as { version?: unknown };

  if (typeof packageJson.version !== "string" || !packageJson.version.trim()) {
    throw new Error("package.json is missing a valid version");
  }

  return packageJson.version.trim();
}
