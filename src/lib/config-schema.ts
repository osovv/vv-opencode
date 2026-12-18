// $comment is a standard JSON Schema annotation. It never fills in user data.
export const noDefault = {
  required: "Required input",
  credential: "User-supplied credential",
  inherited: "Inherited from the environment or parent setting",
  computed: "Determined at runtime",
  optional: "Absent unless configured",
  section: "Container with per-field defaults",
} as const;

type DefaultPolicy<T> =
  | { default: T; $comment?: never }
  | { default?: never; $comment: (typeof noDefault)[keyof typeof noDefault] };

// Web provider variants share one properties table, including keys that
// exist in only one branch. Optional TypeScript fields still need a schema.
type Keys<T> = T extends unknown ? keyof T : never;
type Value<T, K> = T extends unknown
  ? K extends keyof T
    ? Exclude<T[K], undefined>
    : never
  : never;
type Fields<T> = { [K in Keys<T>]-?: Setting<Value<T, K>> };

type ObjectSchema<T> = {
  type: "object";
  additionalProperties: false;
  properties: Fields<T>;
  required?: readonly Keys<T>[];
};

type ScalarSchema<T> = [T] extends [boolean]
  ? { type: "boolean" }
  : [T] extends [number]
    ? { type: "number" | "integer" }
    : [T] extends [string]
      ? { type: "string" }
      : [T] extends [string | false]
        ? { anyOf: readonly unknown[] }
        : never;

// Check the config shape here. Ajv checks ranges, patterns and conditions.
// A plugin accepts either a boolean or a closed object of named settings.
export type SchemaFor<T> = Record<string, unknown> &
  ([T] extends [readonly (infer E)[]]
    ? { type: "array"; items: SchemaFor<E> }
    : string extends keyof T
      ? { type: "object"; additionalProperties: SchemaFor<T[string & keyof T]> }
      : [T] extends [object]
        ? ObjectSchema<T>
        : [T] extends [string | number | boolean]
          ? ScalarSchema<T>
          : [T] extends [boolean | object]
            ? { anyOf: readonly [{ type: "boolean" }, SchemaFor<Exclude<T, boolean>>] }
            : never);

export type Setting<T> = SchemaFor<T> & { description: string } & DefaultPolicy<T>;
