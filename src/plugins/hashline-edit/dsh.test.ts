// FILE: src/plugins/hashline-edit/dsh.test.ts
// VERSION: 0.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify DSH projection isolation and argument translation.
//   SCOPE: Native inventory and root constraint compatibility, copy-on-write, literal arguments and invalid calls.
//   DEPENDS: [bun:test, src/plugins/hashline-edit/dsh.ts]
//   LINKS: [M-PLUGIN-HASHLINE-EDIT, V-M-PLUGIN-HASHLINE-EDIT]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   path - Shared string field.
//   read - Native read schema fixture.
//   edit - Native edit definition with required and optional fields.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [v0.1.0 - Initial DSH projection and translation coverage.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import { nativeDshInput, projectDshTools } from "./dsh.js";

const path = { type: "string" };
const read = {
  input: {
    type: "object",
    properties: { path, offset: { type: "integer" }, limit: { type: "integer", minimum: 0 } },
    required: ["path"],
  },
};
const edit = {
  description: "Use path, oldString, newString and replaceAll",
  input: {
    type: "object",
    properties: {
      path,
      oldString: { type: "string" },
      newString: { type: "string", description: "Replace oldString" },
      replaceAll: { type: "boolean" },
    },
    required: ["path", "oldString", "newString"],
    additionalProperties: false,
  },
};

test("projects request copies once without altering shared native definitions", () => {
  const tools = { read, edit };
  const snapshot = structuredClone(tools);
  projectDshTools(tools);
  expect<unknown>(tools.edit).toEqual({
    description: "Use file_path, old_string, new_string and replace_all",
    input: {
      type: "object",
      properties: {
        file_path: path,
        old_string: { type: "string" },
        new_string: { type: "string", description: "Replace old_string" },
        replace_all: { type: "boolean" },
      },
      required: ["file_path", "old_string", "new_string"],
      additionalProperties: false,
    },
  });
  expect<unknown>(tools.read.input.properties).toEqual({
    file_path: path,
    offset: { type: "integer" },
    limit: { type: "integer", minimum: 0 },
  });
  const projected = tools.edit;
  projectDshTools(tools);
  expect(tools.edit).toBe(projected);
  expect({ read, edit }).toEqual(snapshot);
  expect(Object.keys(tools)).toEqual(["read", "edit"]);
});

test("projects only offered tools, preserving denial, metadata and unrelated entries", () => {
  const execute = () => {};
  const write = {
    execute,
    input: {
      type: "object",
      properties: { path, content: { type: "string" } },
      required: ["path", "content"],
    },
  };
  const tools = { write, edit: undefined, custom: read };
  projectDshTools(tools);
  expect(tools.write.input.required).toEqual(["file_path", "content"]);
  expect(tools.write.execute).toBe(execute);
  expect(tools.custom).toBe(read);
  expect(tools.edit).toBeUndefined();
  expect(tools).not.toHaveProperty("read");
  const denied = {};
  projectDshTools(denied);
  expect(denied).toEqual({});
});

test("skips collisions, unknown fields, wrong types and incompatible required lists", () => {
  for (const input of [
    null,
    { ...read.input, allOf: [{ required: ["path"] }] },
    { ...read.input, dependentRequired: { path: ["limit"] } },
    { ...read.input, properties: { ...read.input.properties, file_path: path } },
    { ...read.input, properties: { ...read.input.properties, custom: path } },
    { ...read.input, properties: { ...read.input.properties, offset: path } },
    { ...read.input, required: ["path", "limit"] },
    { ...read.input, properties: { path } },
  ]) {
    const definition = { input };
    const tools = { read: definition };
    projectDshTools(tools);
    expect(tools.read).toBe(definition);
  }
});

test("translates only top-level argument names without changing text or falsy values", () => {
  const text = "  old_string\r\nfile_path: new_string\n";
  const input = Object.freeze({
    file_path: "a",
    old_string: text,
    new_string: "",
    replace_all: false,
  });
  expect(nativeDshInput("edit", input)).toEqual({
    path: "a",
    oldString: text,
    newString: "",
    replaceAll: false,
  });
  expect(nativeDshInput("write", { file_path: "a", content: text })).toEqual({
    path: "a",
    content: text,
  });
  expect(nativeDshInput("read", { file_path: "a", offset: 1, limit: 0 })).toEqual({
    path: "a",
    offset: 1,
    limit: 0,
  });
  expect(nativeDshInput("read", { file_path: "a" })).toEqual({ path: "a" });
  expect(nativeDshInput("str_replace_editor", input)).toBe(input);
  const native = { path: "a", oldString: text, newString: "" };
  expect(nativeDshInput("edit", native)).toBe(native);
});

test("rejects ambiguous, partial, mistyped and cross-tool input without disclosing values", () => {
  const valid = { file_path: "secret", old_string: "secret", new_string: "" };
  for (const input of [
    { ...valid, path: "secret" },
    { ...valid, oldString: "secret" },
    { ...valid, secret: "secret" },
    { ...valid, replace_all: "false" },
    { ...valid, new_string: null },
    { ...valid, file_path: 123 },
    { old_string: "secret" },
    { file_path: "secret", content: "secret" },
  ]) {
    expect(() => nativeDshInput("edit", input)).toThrow(/^(?!.*secret).*DSH edit/);
  }
  expect(() => nativeDshInput("write", { file_path: "a" })).toThrow();
  expect(() => nativeDshInput("read", valid)).toThrow();
  expect(() => nativeDshInput("read", { file_path: "a", offset: "1" })).toThrow();
});
