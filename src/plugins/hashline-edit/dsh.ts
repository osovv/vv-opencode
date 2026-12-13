// FILE: src/plugins/hashline-edit/dsh.ts
// VERSION: 0.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Adapt direct native file tools to DSH argument names without changing tool identity.
//   SCOPE: Accept only simple native scalar fields without references or nested schemas across projection and execution. Translate only unambiguous top-level DSH input.
//   DEPENDS: [none]
//   LINKS: [M-PLUGIN-HASHLINE-EDIT]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   compatibleDshSchema - Check native fields and supported root schema keywords.
//   projectDshTools - Replace compatible definitions only in the current request inventory.
//   nativeDshInput - Restore native argument names without rewriting values or selecting an executor.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [v0.1.0 - Initial direct file argument adapter.]
// END_CHANGE_SUMMARY

// START_BLOCK_FIELDS
const profiles: Record<string, { required: string[]; optional: string[] }> = {
  read: { required: ["path"], optional: ["offset", "limit"] },
  write: { required: ["path", "content"], optional: [] },
  edit: { required: ["path", "oldString", "newString"], optional: ["replaceAll"] },
};

const aliases = new Map([
  ["path", "file_path"],
  ["oldString", "old_string"],
  ["newString", "new_string"],
  ["replaceAll", "replace_all"],
]);

function dshName(name: string): string {
  return aliases.get(name) ?? name;
}

function fieldType(name: string): string {
  if (name === "offset" || name === "limit") return "integer";
  return name === "replaceAll" ? "boolean" : "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function described(record: Record<string, unknown>) {
  if (typeof record.description !== "string") return { ...record };
  return {
    ...record,
    description: record.description.replace(/\b(path|oldString|newString|replaceAll)\b/g, dshName),
  };
}

// END_BLOCK_FIELDS

// START_BLOCK_PROJECTION
// Other root keywords can reference native names outside properties/required.
const supportedRootKeys = new Set([
  "$schema",
  "title",
  "description",
  "type",
  "properties",
  "required",
  "additionalProperties",
]);
const supportedFieldKeys = new Set(["type", "description", "minimum"]);

export function compatibleDshSchema(
  tool: string,
  schema: unknown,
): schema is { properties: Record<string, Record<string, unknown>>; required: string[] } {
  if (!Object.hasOwn(profiles, tool) || !isRecord(schema)) return false;
  if (Object.keys(schema).some((key) => !supportedRootKeys.has(key))) return false;
  if ("additionalProperties" in schema && typeof schema.additionalProperties !== "boolean") {
    return false;
  }
  const { properties, required: keys } = schema;
  if (schema.type !== "object" || !isRecord(properties) || !Array.isArray(keys)) return false;
  const { required, optional } = profiles[tool];
  if (keys.length !== required.length || !required.every((key) => keys.includes(key))) return false;
  const fields = [...required, ...optional];
  return (
    Object.keys(properties).length === fields.length &&
    fields.every((name) => {
      const field = properties[name];
      return (
        Object.hasOwn(properties, name) &&
        isRecord(field) &&
        field.type === fieldType(name) &&
        Object.keys(field).every((key) => supportedFieldKeys.has(key))
      );
    })
  );
}

export function projectDshTools(tools: Record<string, unknown>): void {
  for (const tool of Object.keys(profiles)) {
    if (!Object.hasOwn(tools, tool)) continue;
    const definition = tools[tool];
    if (!isRecord(definition) || !compatibleDshSchema(tool, definition.input)) continue;
    const schema = definition.input;
    const projected: Record<string, unknown> = {};
    for (const [name, field] of Object.entries(schema.properties)) {
      projected[dshName(name)] = described(field);
    }

    tools[tool] = {
      ...described(definition),
      input: {
        ...described(schema),
        properties: projected,
        required: schema.required.map(dshName),
      },
    };
  }
}
// END_BLOCK_PROJECTION

// START_BLOCK_TRANSLATION
export function nativeDshInput(tool: string, input: unknown): unknown {
  if (!Object.hasOwn(profiles, tool) || !isRecord(input)) return input;
  if (![...aliases.values()].some((key) => Object.hasOwn(input, key))) return input;

  const { required, optional } = profiles[tool];
  const native: Record<string, unknown> = {};
  for (const name of [...required, ...optional]) {
    const key = dshName(name);
    if (!Object.hasOwn(input, key) && optional.includes(name)) continue;
    const value = input[key];
    const type = fieldType(name);
    if (
      !Object.hasOwn(input, key) ||
      (type === "integer" ? !Number.isInteger(value) : typeof value !== type)
    ) {
      throw new Error(`Invalid DSH ${tool} field: ${key}`);
    }
    native[name] = value;
  }
  if (Object.keys(input).length !== Object.keys(native).length) {
    throw new Error(`Mixed or unknown DSH ${tool} fields`);
  }
  return native;
}
// END_BLOCK_TRANSLATION
