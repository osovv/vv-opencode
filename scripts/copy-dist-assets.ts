#!/usr/bin/env bun

import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

/** Decide whether one repo-root-relative src path is a copied non-TS asset. */
export function isSourceAssetPath(path: string): boolean {
  return !path.endsWith(".ts") && !path.endsWith(".tsx");
}

/** Walk one directory under the repo root and list repo-root-relative files. */
export function listDirectoryFilePaths(repoRoot: string, directory: string): string[] {
  const rootDir = resolve(repoRoot, directory);
  if (!existsSync(rootDir)) return [];
  const files: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const absolute = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(absolute);
        continue;
      }
      if (entry.isFile()) files.push(relative(repoRoot, absolute).split(sep).join("/"));
    }
  };
  visit(rootDir);
  return files.sort();
}

/** List the non-TS src assets that must mirror into dist. */
export function listSourceAssetPaths(repoRoot: string): string[] {
  return listDirectoryFilePaths(repoRoot, "src").filter(isSourceAssetPath);
}

/** Copy every src asset to its mirrored dist path and report the written targets. */
export function copySourceAssets(repoRoot: string): string[] {
  const targets: string[] = [];
  for (const asset of listSourceAssetPaths(repoRoot)) {
    const target = asset.replace(/^src\//, "dist/");
    const targetPath = resolve(repoRoot, target);
    mkdirSync(dirname(targetPath), { recursive: true });
    copyFileSync(resolve(repoRoot, asset), targetPath);
    targets.push(target);
  }
  return targets;
}

if (import.meta.main) {
  const targets = copySourceAssets(process.cwd());
  console.log(
    targets.length === 0
      ? "✓ no non-TS src assets to mirror into dist."
      : `✓ mirrored ${targets.length} non-TS src asset(s) into dist:\n${targets
          .map((target) => `  ${target}`)
          .join("\n")}`,
  );
}
