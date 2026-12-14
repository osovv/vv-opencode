import {
  parseSync,
  Visitor,
  type Argument,
  type ArrowFunctionExpression,
  type Function as FunctionNode,
  type Node,
  type ObjectExpression,
  type ObjectProperty,
  type ObjectMethodProperty,
  type Program,
  type Span,
} from "oxc-parser";

export interface SourceFile {
  readonly path: string;
  readonly content: string;
}

export interface RegistrationCensus {
  readonly toolIds: readonly string[];
  readonly byFile: Readonly<Record<string, readonly string[]>>;
  readonly dynamic: readonly string[];
}

/** One syntax tree per input snapshot, never a cache keyed by file name. */
export class ParsedSource implements SourceFile {
  readonly program: Program;

  constructor(
    readonly path: string,
    readonly content: string,
  ) {
    const result = parseSync(path, content, { astType: "ts", preserveParens: false });
    const error = result.errors[0];
    if (error) throw new Error(`${path}: cannot inspect tool source: ${error.message}`);
    this.program = result.program;
  }

  static from(file: SourceFile): ParsedSource {
    return file instanceof ParsedSource ? file : new ParsedSource(file.path, file.content);
  }

  text(node: Span): string {
    return this.content.slice(node.start, node.end);
  }

  *imports() {
    for (const node of this.program.body) {
      if (
        node.type === "ImportDeclaration" ||
        node.type === "ExportNamedDeclaration" ||
        node.type === "ExportAllDeclaration"
      ) {
        if (node.source) yield node.source.value;
      }
    }
  }
}

type Factory = FunctionNode | ArrowFunctionExpression;

function literal(node: Node): string | undefined {
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "TemplateLiteral" && !node.expressions.length)
    return node.quasis[0].value.cooked ?? undefined;
}

function keyOf(property: ObjectProperty | ObjectMethodProperty): string | undefined {
  const { key } = property;
  return !property.computed && key.type === "Identifier" ? key.name : literal(key);
}

function propertyName(node: Node): string | undefined {
  if (node.type === "ChainExpression") return propertyName(node.expression);
  if (node.type === "MemberExpression" && !node.computed && node.property.type === "Identifier")
    return node.property.name;
}

// Helper references can cross files. Never pick an arbitrary conflicting definition.
function register<T>(map: Map<string, T | undefined>, name: string, value: T): void {
  map.set(name, map.has(name) && map.get(name) !== value ? undefined : value);
}

interface Definitions {
  strings: Map<string, string | undefined>;
  functions: Map<string, Factory | undefined>;
  returns: Map<Factory, ObjectExpression[]>;
}

/** Index declarations before resolving calls: helpers can be defined later. */
function indexSource(file: ParsedSource, definitions: Definitions) {
  const calls: (Argument | undefined)[] = [];
  const plugins = new Set<Factory>();
  const local = new Map<string, Factory>();
  let defaultName: string | undefined;
  const stack: Factory[] = [];
  function registerFactory(name: string, fn: Factory, annotation?: Span | null) {
    register(definitions.functions, name, fn);
    if (!local.has(name)) local.set(name, fn);
    if (/plugin$/i.test(name) || (annotation && file.text(annotation).includes("Plugin")))
      plugins.add(fn);
  }
  function returned(fn: Factory, object: ObjectExpression) {
    const objects = definitions.returns.get(fn) ?? [];
    objects.push(object);
    definitions.returns.set(fn, objects);
  }
  function enter(fn: Factory) {
    stack.push(fn);
    if (fn.body?.type === "ObjectExpression") returned(fn, fn.body);
  }
  function leave() {
    stack.pop();
  }
  new Visitor({
    FunctionDeclaration(fn) {
      enter(fn);
      if (fn.id) registerFactory(fn.id.name, fn, fn.returnType);
    },
    FunctionExpression: enter,
    ArrowFunctionExpression: enter,
    "FunctionDeclaration:exit": leave,
    "FunctionExpression:exit": leave,
    "ArrowFunctionExpression:exit": leave,
    ReturnStatement({ argument }) {
      const owner = stack.at(-1);
      if (owner && argument?.type === "ObjectExpression") returned(owner, argument);
    },
    VariableDeclarator({ id, init }) {
      if (id.type !== "Identifier" || !init) return;
      if (init.type === "FunctionExpression" || init.type === "ArrowFunctionExpression")
        registerFactory(id.name, init, id.typeAnnotation);
      const value = literal(init);
      if (value !== undefined) register(definitions.strings, id.name, value);
    },
    ExportDefaultDeclaration({ declaration }) {
      if (declaration.type === "Identifier") defaultName = declaration.name;
      if (
        declaration.type === "ArrowFunctionExpression" ||
        declaration.type === "FunctionExpression" ||
        declaration.type === "FunctionDeclaration"
      )
        plugins.add(declaration);
    },
    CallExpression({ callee, arguments: args }) {
      if (
        callee.type === "MemberExpression" &&
        propertyName(callee) === "add" &&
        callee.object.type === "Identifier" &&
        callee.object.name === "editor"
      )
        calls.push(args[0]);
    },
  }).visit(file.program);
  const alias = defaultName && local.get(defaultName);
  if (alias) plugins.add(alias);
  return { file, calls, plugins };
}

function definitionId(object: ObjectExpression, definitions: Definitions) {
  for (const prop of object.properties) {
    if (prop.type !== "Property" || prop.method || prop.kind !== "init" || prop.shorthand) continue;
    const key = keyOf(prop);
    if (key !== "name" && key !== "id") continue;
    return prop.value.type === "Identifier"
      ? definitions.strings.get(prop.value.name)
      : literal(prop.value);
  }
}

function registrationIds(target: Argument, definitions: Definitions): string[] {
  const key = propertyName(target);
  if (key !== undefined) return [key];
  if (target.type === "ObjectExpression") {
    const id = definitionId(target, definitions);
    return id === undefined ? [] : [id];
  }
  const ref = target.type === "CallExpression" ? target.callee : target;
  if (ref.type !== "Identifier") return [];
  const factory = definitions.functions.get(ref.name);
  if (factory) {
    const ids = (definitions.returns.get(factory) ?? [])
      .map((object) => definitionId(object, definitions))
      .filter((id) => id !== undefined);
    if (ids.length) return ids;
  }
  const value = target.type === "Identifier" ? definitions.strings.get(ref.name) : undefined;
  return value === undefined ? [] : [value];
}

/** Only plugin factory returns count as legacy tool maps, not arbitrary DTOs. */
function collectToolMap(
  file: ParsedSource,
  object: ObjectExpression,
  ids: Set<string>,
  dynamic: string[],
) {
  for (const prop of object.properties) {
    if (
      prop.type !== "Property" ||
      prop.method ||
      prop.kind !== "init" ||
      prop.shorthand ||
      keyOf(prop) !== "tool"
    )
      continue;
    if (prop.value.type !== "ObjectExpression") {
      dynamic.push(
        `${file.path}: dynamic tool registration in a factory return object: ${file.text(prop.value)}`,
      );
      continue;
    }
    for (const entry of prop.value.properties) {
      if (entry.type === "SpreadElement")
        dynamic.push(`${file.path}: spread registration entry in the tool map`);
      else if (entry.method || entry.kind !== "init")
        dynamic.push(`${file.path}: unsupported entry in the tool registration map`);
      else {
        const name = keyOf(entry);
        if (name === undefined)
          dynamic.push(`${file.path}: computed dynamic tool registration key`);
        else ids.add(name);
      }
    }
  }
}

export function extractToolRegistrations(files: readonly SourceFile[]): RegistrationCensus {
  const definitions: Definitions = { strings: new Map(), functions: new Map(), returns: new Map() };
  const sources = files.map((file) => indexSource(ParsedSource.from(file), definitions));
  const byFile: Record<string, string[]> = {};
  const dynamic: string[] = [];
  const all = new Set<string>();
  for (const { file, calls, plugins } of sources) {
    const ids = new Set<string>();
    for (const target of calls) {
      if (!target) {
        dynamic.push(`${file.path}: native editor.add without a definition argument`);
        continue;
      }
      const resolved = registrationIds(target, definitions);
      if (!resolved.length)
        dynamic.push(
          `${file.path}: unresolved native editor.add registration target: ${file.text(target).replace(/\s+/g, " ").slice(0, 80)}`,
        );
      for (const id of resolved) ids.add(id);
    }
    for (const plugin of plugins) {
      for (const object of definitions.returns.get(plugin) ?? []) {
        collectToolMap(file, object, ids, dynamic);
      }
    }
    if (ids.size) byFile[file.path] = [...ids];
    for (const id of ids) all.add(id);
  }
  return { toolIds: [...all].sort(), byFile, dynamic };
}

export function collectMemberLiterals(source: SourceFile, member: string): string[] {
  const found = new Set<string>();
  const matches = (node: Node) =>
    (node.type === "Identifier" ? node.name : propertyName(node)) === member;
  function collect(node: Node | null) {
    if (node?.type === "Literal" && typeof node.value === "string") found.add(node.value);
  }
  new Visitor({
    SwitchStatement(node) {
      if (matches(node.discriminant)) for (const clause of node.cases) collect(clause.test);
    },
    BinaryExpression({ operator, left, right }) {
      if (operator !== "===" && operator !== "!==") return;
      if (matches(left)) collect(right);
      if (matches(right)) collect(left);
    },
  }).visit(ParsedSource.from(source).program);
  return [...found].sort();
}
