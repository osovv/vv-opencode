import ts from "typescript";

// Compare function bodies, not signatures. Keep property accesses distinct but
// ignore local names and literal values. Matches are review leads, not failures.
const groups = new Map<string, string[]>();
const files = new Bun.Glob("src/**/*.{ts,tsx}").scanSync(".");
for (const path of [...files].sort()) {
  if (/\.(test|test-helpers|d)\.tsx?$/.test(path)) continue;
  const file = ts.createSourceFile(path, await Bun.file(path).text(), ts.ScriptTarget.Latest);
  function visit(node: ts.Node): void {
    if (ts.isFunctionLike(node) && "body" in node && node.body && ts.isBlock(node.body)) {
      const shape: (number | string)[] = [];
      function record(child: ts.Node): void {
        shape.push(child.kind);
        if (ts.isPropertyAccessExpression(child)) shape.push(child.name.text);
        ts.forEachChild(child, record);
      }
      record(node.body);
      if (shape.length >= 60) {
        const key = JSON.stringify(shape);
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        const matches = groups.get(key) ?? [];
        matches.push(`${path}:${line} ${node.name?.getText(file) ?? "(anonymous)"}`);
        groups.set(key, matches);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}
for (const matches of groups.values()) {
  if (matches.length > 1) console.log(matches.join("\n") + "\n");
}
