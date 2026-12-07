// FILE: src/plugins/system-context-injection/guidance.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Project controller and shared-primary instruction sets from the canonical bundled controller template.
//   SCOPE: LF/CRLF-tolerant extraction of controller sections, shared sections, and explicitly delimited authority/delivery fragments; no English text matching or controller-only dispatch/recovery rules in the shared projection.
//   DEPENDS: [templates/agents/vv-controller.md]
//   LINKS: [M-PLUGIN-SYSTEM-CONTEXT-INJECTION, M-CLI-MANAGED-AGENTS, V-M-PLUGIN-SYSTEM-CONTEXT-INJECTION]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   PrimarySystemContexts - Controller sections, the work-policy default, and shared-primary projection.
//   createPrimarySystemContexts - Derives all sets from one supplied canonical template.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [Select shared rules by stable identity so a wording change cannot drop them or prevent startup.]
// END_CHANGE_SUMMARY

export interface PrimarySystemContexts {
  controller: readonly string[];
  universal: readonly string[];
  workPolicyDefault: string;
}

// START_BLOCK_CANONICAL_PROJECTION
/** Derive guidance from the shipped template, never from a user's installed override. */
export function createPrimarySystemContexts(template: string): PrimarySystemContexts {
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
  const project = section("project_context");
  const memory = section("repository_memory");
  const evidence = section("evidence_discipline");
  const cycle = section("working_cycle");
  const delegation = section("delegation_and_workflow");
  const communication = section("communication");
  const workPolicyDefault = section("work_policy_default");
  const fragment = (parent: string, id: string): string => {
    const lines = parent.split("\n");
    const open = `<shared:${id}>`;
    const close = `</shared:${id}>`;
    const start = lines.indexOf(open);
    const end = lines.indexOf(close);
    const content = lines
      .slice(start + 1, end)
      .join("\n")
      .trim();
    if (
      start < 0 ||
      end <= start ||
      lines.lastIndexOf(open) !== start ||
      lines.lastIndexOf(close) !== end ||
      !content ||
      /^<\/?shared:/m.test(content)
    ) {
      throw new Error(`controller guidance requires one complete shared fragment: ${id}`);
    }
    return content;
  };
  const sharedAuthority = ["source", "reviews", "autonomy", "reporting"].map((id) =>
    fragment(delegation, id),
  );
  const delivery = fragment(communication, "delivery");

  return {
    controller: [
      section("task_and_scope"),
      project,
      memory,
      evidence,
      cycle,
      delegation,
      communication,
    ],
    workPolicyDefault,
    universal: [
      project,
      memory,
      evidence,
      cycle,
      [
        "<execution_source_and_authority>",
        ...sharedAuthority,
        "</execution_source_and_authority>",
      ].join("\n\n"),
      ["<delivery_discipline>", delivery, "</delivery_discipline>"].join("\n"),
    ],
  };
}
// END_BLOCK_CANONICAL_PROJECTION
