import { parseSync, visitorKeys, type Node } from "oxc-parser";

// OXC's visitor keys enumerate only child nodes, optional nodes and lists.
function children(node: Node, visit: (child: Node) => void) {
  for (const key of visitorKeys[node.type]) {
    const value = (node as unknown as Record<string, Node | (Node | null)[] | null>)[key];
    if (Array.isArray(value)) {
      for (const child of value) if (child) visit(child);
    } else if (value) visit(value);
  }
}

// Compare bodies, not signatures. Ignore local names and literal values.
function bodyShape(body: Node) {
  const shape: string[] = [];
  function record(node: Node) {
    shape.push(node.type);
    if (node.type === "MemberExpression" && !node.computed) shape.push(node.property.name);
    if ("operator" in node) shape.push(node.operator);
    if (node.type === "Literal") shape.push(typeof node.value);
    children(node, record);
  }
  record(body);
  return shape;
}

const groups = new Map<string, string[]>();
for (const path of [...new Bun.Glob("src/**/*.{ts,tsx}").scanSync(".")].sort()) {
  if (/\.(test|test-helpers|d)\.tsx?$/.test(path)) continue;
  const text = await Bun.file(path).text();
  const { program, errors } = parseSync(path, text, { astType: "ts" });
  if (errors.length) throw new Error(`Cannot parse ${path}: ${errors[0].message}`);

  // Preorder visits functions in source order. Count each newline only once.
  let offset = 0;
  let line = 1;
  function visit(node: Node, parent?: Node): void {
    if (
      (node.type === "FunctionDeclaration" ||
        node.type === "FunctionExpression" ||
        node.type === "ArrowFunctionExpression") &&
      node.body?.type === "BlockStatement"
    ) {
      const shape = bodyShape(node.body);
      if (shape.length >= 60) {
        const method =
          parent?.type === "MethodDefinition" || (parent?.type === "Property" && parent.method);
        const start = method ? parent.start : node.start;
        const name =
          node.id?.name ?? (method ? text.slice(parent.key.start, parent.key.end) : "(anonymous)");
        line += text.slice(offset, start).match(/\r\n|[\n\r\u2028\u2029]/g)?.length ?? 0;
        offset = start;
        const key = JSON.stringify(shape);
        const matches = groups.get(key) ?? [];
        matches.push(`${path}:${line} ${name}`);
        groups.set(key, matches);
      }
    }
    children(node, (child) => visit(child, node));
  }
  visit(program);
}
for (const matches of groups.values()) {
  if (matches.length > 1) console.log(matches.join("\n") + "\n");
}
