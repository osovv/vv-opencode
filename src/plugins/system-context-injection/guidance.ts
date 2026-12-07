// FILE: src/plugins/system-context-injection/guidance.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Assemble controller guidance for sessions with or without a legacy recorded profile.
//   SCOPE: LF/CRLF-tolerant section extraction and default policy placement; no parsing of individual rules.
//   DEPENDS: [templates/agents/vv-controller.md]
//   LINKS: [M-PLUGIN-SYSTEM-CONTEXT-INJECTION, M-CLI-MANAGED-AGENTS, V-M-PLUGIN-SYSTEM-CONTEXT-INJECTION]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   createControllerSystemContexts - Derives the default and legacy controller prefixes from one template.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [DIRECT-FIX - Assemble controller sections only, without selecting individual paragraphs for other agents.]
// END_CHANGE_SUMMARY

// START_BLOCK_CANONICAL_PROJECTION
/** Derive guidance from the shipped template, never from a user's installed override. */
export function createControllerSystemContexts(template: string): {
  default: readonly string[];
  legacy: readonly string[];
} {
  const normalized = template.replace(/\r\n/g, "\n");
  const section = (name: string): string => {
    const matches = [
      ...normalized.matchAll(new RegExp(`^<${name}>\\n[\\s\\S]*?^</${name}>$`, "gm")),
    ];
    if (matches.length !== 1) {
      throw new Error(`controller guidance requires exactly one ${name} section`);
    }
    return matches[0]![0];
  };
  const task = section("task_and_scope");
  const rest = [
    "project_context",
    "repository_memory",
    "evidence_discipline",
    "working_cycle",
    "delegation_and_workflow",
    "communication",
  ].map(section);
  return {
    default: [task, section("work_policy_default"), ...rest],
    legacy: [task, ...rest],
  };
}
// END_BLOCK_CANONICAL_PROJECTION
