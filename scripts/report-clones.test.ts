import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("clone report groups renamed TSX methods but distinguishes properties and operators", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "vvoc-clones-"));
  const report = () =>
    Bun.spawnSync([process.execPath, join(import.meta.dir, "report-clones.ts")], { cwd });
  try {
    await mkdir(join(cwd, "src"));
    const file = (name: string, value: string, prop = "size", op = "+") =>
      `class View {\n  ${name}(${value}: Item) {\n` +
      `    if (${value}.${prop} ${op} 1 > 0) console.log(${value});\n`.repeat(6) +
      `    return <span>{${value}.${prop}}</span>;\n  }\n}`;
    for (const [path, content] of [
      ["z.tsx", file("other", "item")],
      ["a.tsx", file("first", "x")],
      ["different.tsx", file("different", "x", "width")],
      ["subtract.tsx", file("subtract", "x", "size", "-")],
      ["ignore.test.tsx", file("ignored", "x")],
    ])
      await writeFile(join(cwd, "src", path), content);
    const result = report();
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toBe("src/a.tsx:2 first\nsrc/z.tsx:2 other\n\n");
    await writeFile(join(cwd, "src/broken.ts"), "function broken( {");
    const broken = report();
    expect(broken.exitCode).not.toBe(0);
    expect(broken.stderr.toString()).toContain("Cannot parse src/broken.ts");
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
});
