// FILE: src/plugins/system-context-injection/guidance.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Prevent canonical prompt edits from silently dropping shared-primary instructions.
//   SCOPE: Missing, duplicated, empty or nested shared fragments reject projection; harmless rewording is delivered to the same audiences without including controller-only neighbors.
//   DEPENDS: [bun:test, src/lib/managed-agents.ts, ./guidance.ts]
//   LINKS: [M-PLUGIN-SYSTEM-CONTEXT-INJECTION, V-M-PLUGIN-SYSTEM-CONTEXT-INJECTION]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   [test scenarios] - Canonical template projection rejects instruction-loss mutations.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [Exercise fragment identity and audience isolation, not English prefixes.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import { loadManagedAgentPromptTemplate } from "../../lib/managed-agents.js";
import { createPrimarySystemContexts } from "./guidance.js";

test("rejects missing or duplicated repository-memory instructions", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  const memory = template.match(/<repository_memory>[\s\S]*?<\/repository_memory>/)![0];
  for (const broken of [template.replace(memory, ""), `${template}\n${memory}`]) {
    expect(() => createPrimarySystemContexts(broken)).toThrow("exactly one repository_memory");
  }
});

test("projects paraphrased rules by identity, not English wording", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  const changed = template
    .replace("Keep requirement source,", "Distinguish requirement source,")
    .replace("Keep scratch reasoning", "Keep intermediate reasoning");
  const { universal, controller } = createPrimarySystemContexts(changed);
  for (const audience of [universal, controller]) {
    expect(audience.join("\n")).toContain("Distinguish requirement source,");
    expect(audience.join("\n")).toContain("Keep intermediate reasoning");
  }
  expect(universal.join("\n")).not.toContain("Own the correctness of delegated work");
});

test("rejects missing, duplicate, empty, unclosed or nested fragments", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  for (const id of ["source", "reviews", "autonomy", "reporting", "delivery"]) {
    const tag = `<shared:${id}>`;
    const close = `</shared:${id}>`;
    const fragment = template.slice(template.indexOf(tag), template.indexOf(close) + close.length);
    for (const replacement of [
      "",
      `${fragment}\n${fragment}`,
      `${tag}\n \n${close}`,
      tag,
      `${tag}\n${fragment}\n${close}`,
    ]) {
      expect(() => createPrimarySystemContexts(template.replace(fragment, replacement))).toThrow();
    }
  }
});

test("shared sections use the canonical wording rather than a separately maintained copy", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  const changed = template.replace(
    "Treat lessons and runbooks as advisory memory.",
    "Treat lessons and runbooks as advisory\nmemory.",
  );
  const contexts = createPrimarySystemContexts(changed);
  expect(contexts.controller.join("\n\n")).toContain("as advisory\nmemory.");
  expect(contexts.universal.join("\n\n")).toContain("as advisory\nmemory.");
});

test("CRLF checkout preserves the canonical guidance", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  expect(createPrimarySystemContexts(template.replace(/\n/g, "\r\n"))).toEqual(
    createPrimarySystemContexts(template),
  );
});
