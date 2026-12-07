// FILE: src/plugins/system-context-injection/guidance.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify extraction of controller sections from the shipped template.
//   SCOPE: Required section cardinality, unchanged section wording, and equivalent LF/CRLF assembly.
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
//   LAST_CHANGE: [DIRECT-FIX - Test controller assembly without requiring named shared fragments.]
// END_CHANGE_SUMMARY

import { expect, test } from "bun:test";
import { loadManagedAgentPromptTemplate } from "../../lib/managed-agents.js";
import { createControllerSystemContexts } from "./guidance.js";

test("rejects missing or duplicated repository-memory instructions", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  const memory = template.match(/<repository_memory>[\s\S]*?<\/repository_memory>/)![0];
  for (const broken of [template.replace(memory, ""), `${template}\n${memory}`]) {
    expect(() => createControllerSystemContexts(broken)).toThrow("exactly one repository_memory");
  }
});

test("both controller variants preserve the template's paragraph wording", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  const reworded = "<communication>\nFirst paragraph.\n\nSecond paragraph.\n</communication>";
  const changed = template.replace(/<communication>[\s\S]*?<\/communication>/, reworded);
  for (const sections of Object.values(createControllerSystemContexts(changed))) {
    expect(sections).toContain(reworded);
  }
});

test("CRLF checkout preserves the canonical guidance", async () => {
  const template = await loadManagedAgentPromptTemplate("vv-controller");
  expect(createControllerSystemContexts(template.replace(/\n/g, "\r\n"))).toEqual(
    createControllerSystemContexts(template),
  );
});
