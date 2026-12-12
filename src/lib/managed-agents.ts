// FILE: src/lib/managed-agents.ts
// VERSION: 0.4.0
// START_MODULE_CONTRACT
//   PURPOSE: Describe vvoc-managed OpenCode agent prompts and load them from bundled templates or scoped vvoc config roots.
//   SCOPE: Built-in primary/subagent metadata, managed prompt names, prompt file path resolution, bundled template loading (including the complete canonical controller prompt with its stable work-policy-default section also projected by system-context-injection), and project/global prompt lookup.
//   DEPENDS: [node:fs/promises, node:path, node:crypto, src/lib/vvoc-paths.ts, src/lib/managed-skills.ts]
//   LINKS: M-CLI-MANAGED-AGENTS, M-CLI-CONFIG, M-PLUGIN-GUARDIAN
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   ManagedSubagentName - Canonical vvoc-managed subagent names.
//   ManagedPrimaryAgentName - Canonical vvoc-managed primary agent names.
//   ManagedOpenCodeAgentName - Canonical vvoc-managed OpenCode agent registration names.
//   ManagedAgentPromptName - Canonical vvoc-managed agent prompt names including Guardian.
//   ManagedAgentPermissionRule - Native OpenCode permission rule shape for managed agents.
//   ManagedSubagentDefinition - Metadata used to register a managed subagent in OpenCode config.
//   ManagedPrimaryAgentDefinition - Metadata used to register a managed primary agent in OpenCode config.
//   MANAGED_NATIVE_AGENT_NAMES - Managed agent names written as native discovered markdown.
//   ManagedNativeAgentFrontmatter - Native frontmatter metadata for a discovered managed agent.
//   getManagedNativeAgentFrontmatter - Returns native frontmatter metadata for a managed agent.
//   MANAGED_SUBAGENT_NAMES - Ordered managed subagent names.
//   MANAGED_PRIMARY_AGENT_NAMES - Ordered managed primary agent names.
//   MANAGED_OPENCODE_AGENT_NAMES - Ordered managed OpenCode agent registration names.
//   MANAGED_AGENT_PROMPT_NAMES - Ordered managed agent prompt names.
//   MANAGED_SUBAGENTS - Built-in managed subagent definitions.
//   MANAGED_PRIMARY_AGENTS - Built-in managed primary agent definitions.
//   MANAGED_OPENCODE_AGENTS - Built-in managed OpenCode agent definitions.
//   isManagedSubagentName - Checks whether a string is one of the managed subagent names.
//   isManagedOpenCodeAgentName - Checks whether a string is one of the managed OpenCode agent names.
//   getManagedSubagentDefinition - Returns metadata for a managed subagent.
//   getManagedOpenCodeAgentDefinition - Returns metadata for a managed OpenCode agent.
//   getManagedAgentPromptPath - Resolves the prompt file path inside a vvoc agents directory.
//   loadManagedAgentPromptTemplate - Load the bundled prompt and bind reflector verification to the shipped reader.
//   loadManagedAgentPromptText - Loads a managed prompt from project or global vvoc config and errors if neither exists.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [DIRECT-FIX - The bundled controller template owns the approved consolidated wording; shared primary guidance is projected from it without changing managed prompt lookup or installation.]
// END_CHANGE_SUMMARY

import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { loadManagedSkillScript } from "./managed-skills.js";
import { join } from "node:path";
import { getGlobalVvocDir, getProjectVvocDir, getVvocAgentsDir } from "./vvoc-paths.js";

export const MANAGED_SUBAGENT_NAMES = [
  "vv-implementer",
  "vv-spec-reviewer",
  "vv-code-reviewer",
  "investigator",
  "vv-reflector",
] as const;

export type ManagedSubagentName = (typeof MANAGED_SUBAGENT_NAMES)[number];
export const MANAGED_PRIMARY_AGENT_NAMES = ["vv-controller", "enhancer"] as const;

export type ManagedPrimaryAgentName = (typeof MANAGED_PRIMARY_AGENT_NAMES)[number];
export const MANAGED_OPENCODE_AGENT_NAMES = [
  ...MANAGED_PRIMARY_AGENT_NAMES,
  ...MANAGED_SUBAGENT_NAMES,
] as const;

export type ManagedOpenCodeAgentName = (typeof MANAGED_OPENCODE_AGENT_NAMES)[number];
export const MANAGED_AGENT_PROMPT_NAMES = ["guardian", ...MANAGED_OPENCODE_AGENT_NAMES] as const;

export type ManagedAgentPromptName = (typeof MANAGED_AGENT_PROMPT_NAMES)[number];

/** Native OpenCode 2.0.18 permission rule shape. */
export type ManagedAgentPermissionRule = {
  action: string;
  resource: string;
  effect: "allow" | "deny" | "ask";
};

export type ManagedSubagentDefinition = {
  name: ManagedSubagentName;
  description: string;
  promptFileName: `${ManagedSubagentName}.md`;
  mode: "subagent";
  permissions?: readonly ManagedAgentPermissionRule[];
};

export type ManagedPrimaryAgentDefinition = {
  name: ManagedPrimaryAgentName;
  description: string;
  promptFileName: `${ManagedPrimaryAgentName}.md`;
  mode: "primary";
  permissions?: readonly ManagedAgentPermissionRule[];
};

const DENY_ALL = (action: string): ManagedAgentPermissionRule => ({
  action,
  resource: "*",
  effect: "deny",
});

export const MANAGED_SUBAGENTS: readonly ManagedSubagentDefinition[] = [
  {
    name: "vv-implementer",
    description: "Implements approved changes with focused verification and a minimal diff.",
    promptFileName: "vv-implementer.md",
    mode: "subagent",
  },
  {
    name: "vv-spec-reviewer",
    description:
      "Checks an implementation against the requested spec and flags missing or extra behavior.",
    promptFileName: "vv-spec-reviewer.md",
    mode: "subagent",
    permissions: [DENY_ALL("edit")],
  },
  {
    name: "vv-code-reviewer",
    description: "Reviews changes for bugs, regressions, maintainability risks, and missing tests.",
    promptFileName: "vv-code-reviewer.md",
    mode: "subagent",
    permissions: [DENY_ALL("edit")],
  },
  {
    name: "investigator",
    description: "Investigates bugs and unclear behavior before implementation work begins.",
    promptFileName: "investigator.md",
    mode: "subagent",
    permissions: [DENY_ALL("edit")],
  },
  {
    name: "vv-reflector",
    description:
      "Reflects on a session and its subagent tree to propose environment improvements, lessons, and runbooks.",
    promptFileName: "vv-reflector.md",
    mode: "subagent",
    permissions: [DENY_ALL("edit"), DENY_ALL("subagent")],
  },
];

export const MANAGED_PRIMARY_AGENTS: readonly ManagedPrimaryAgentDefinition[] = [
  {
    name: "vv-controller",
    description:
      "Default vvoc workflow controller for routing, implementation, review, and verification.",
    promptFileName: "vv-controller.md",
    mode: "primary",
  },
  {
    name: "enhancer",
    description: "Turns raw user intent into a structured XML prompt for a follow-up agent.",
    promptFileName: "enhancer.md",
    mode: "primary",
    permissions: [DENY_ALL("edit"), DENY_ALL("shell"), DENY_ALL("subagent")],
  },
];

/**
 * Native agent markdown is discovered for every managed prompt name, including
 * guardian, which is both a native subagent and the Guardian plugin's system
 * prompt source.
 */
export const MANAGED_NATIVE_AGENT_NAMES = MANAGED_AGENT_PROMPT_NAMES;

/** Native frontmatter metadata for a managed discovered agent markdown file. */
export type ManagedNativeAgentFrontmatter = {
  description: string;
  mode: "primary" | "subagent";
  hidden?: boolean;
  steps?: number;
  permissions?: readonly ManagedAgentPermissionRule[];
};

export const MANAGED_OPENCODE_AGENTS = [...MANAGED_PRIMARY_AGENTS, ...MANAGED_SUBAGENTS] as const;

const MANAGED_SUBAGENT_MAP = new Map(
  MANAGED_SUBAGENTS.map((definition) => [definition.name, definition]),
);
const MANAGED_OPENCODE_AGENT_MAP = new Map(
  MANAGED_OPENCODE_AGENTS.map((definition) => [definition.name, definition]),
);
const MANAGED_AGENT_PROMPT_FILE_NAMES = new Map<
  ManagedAgentPromptName,
  `${ManagedAgentPromptName}.md`
>([
  ["guardian", "guardian.md"],
  ["vv-controller", "vv-controller.md"],
  ["enhancer", "enhancer.md"],
  ["vv-implementer", "vv-implementer.md"],
  ["vv-spec-reviewer", "vv-spec-reviewer.md"],
  ["vv-code-reviewer", "vv-code-reviewer.md"],
  ["investigator", "investigator.md"],
  ["vv-reflector", "vv-reflector.md"],
]);

const GUARDIAN_NATIVE_FRONTMATTER: ManagedNativeAgentFrontmatter = {
  description: "Risk assessment agent used by the Guardian plugin for permission reviews.",
  mode: "subagent",
  hidden: true,
  steps: 2,
  permissions: [DENY_ALL("edit"), DENY_ALL("shell"), DENY_ALL("webfetch")],
};

const MANAGED_NATIVE_AGENT_FRONTMATTER: Record<
  ManagedAgentPromptName,
  ManagedNativeAgentFrontmatter
> = {
  guardian: GUARDIAN_NATIVE_FRONTMATTER,
  ...Object.fromEntries(
    MANAGED_OPENCODE_AGENTS.map((definition) => [
      definition.name,
      {
        description: definition.description,
        mode: definition.mode,
        ...(definition.permissions === undefined ? {} : { permissions: definition.permissions }),
      } satisfies ManagedNativeAgentFrontmatter,
    ]),
  ),
} as Record<ManagedAgentPromptName, ManagedNativeAgentFrontmatter>;

/** Native frontmatter for a managed discovered agent markdown file. */
export function getManagedNativeAgentFrontmatter(
  name: ManagedAgentPromptName,
): ManagedNativeAgentFrontmatter {
  const frontmatter = MANAGED_NATIVE_AGENT_FRONTMATTER[name];
  if (!frontmatter) {
    throw new Error(`unknown managed native agent: ${name}`);
  }
  return frontmatter;
}

export function isManagedSubagentName(value: string): value is ManagedSubagentName {
  return MANAGED_SUBAGENT_MAP.has(value as ManagedSubagentName);
}

export function isManagedOpenCodeAgentName(value: string): value is ManagedOpenCodeAgentName {
  return MANAGED_OPENCODE_AGENT_MAP.has(value as ManagedOpenCodeAgentName);
}

export function getManagedSubagentDefinition(name: ManagedSubagentName): ManagedSubagentDefinition {
  const definition = MANAGED_SUBAGENT_MAP.get(name);
  if (!definition) {
    throw new Error(`unknown managed subagent: ${name}`);
  }
  return definition;
}

export function getManagedOpenCodeAgentDefinition(
  name: ManagedOpenCodeAgentName,
): ManagedPrimaryAgentDefinition | ManagedSubagentDefinition {
  const definition = MANAGED_OPENCODE_AGENT_MAP.get(name);
  if (!definition) {
    throw new Error(`unknown managed OpenCode agent: ${name}`);
  }
  return definition;
}

export function getManagedAgentPromptPath(
  agentsDirPath: string,
  name: ManagedAgentPromptName,
): string {
  return join(agentsDirPath, getManagedAgentPromptFileName(name));
}

export async function loadManagedAgentPromptTemplate(
  name: ManagedAgentPromptName,
): Promise<string> {
  const assetUrl = new URL(
    `../../templates/agents/${getManagedAgentPromptFileName(name)}`,
    import.meta.url,
  );
  const prompt = await readFile(assetUrl, "utf8");
  if (name !== "vv-reflector") return prompt;
  const marker = "{{READER_SHA256}}";
  if (prompt.split(marker).length !== 2)
    throw new Error("Expected exactly one reader digest marker in the bundled reflector prompt.");
  const reader = await loadManagedSkillScript("vvoc-project-session-history", "session-graph.py");
  return prompt.replace(marker, createHash("sha256").update(reader).digest("hex"));
}

export async function loadManagedAgentPromptText(
  directory: string,
  name: ManagedAgentPromptName,
): Promise<string> {
  const candidatePaths = [
    getManagedAgentPromptPath(getVvocAgentsDir(getProjectVvocDir(directory)), name),
    getManagedAgentPromptPath(getVvocAgentsDir(getGlobalVvocDir()), name),
  ];

  for (const candidatePath of candidatePaths) {
    try {
      return await readFile(candidatePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        continue;
      }
      throw error;
    }
  }

  throw new Error(
    `vvoc managed prompt not found for ${name}. Run \`vvoc install\` or \`vvoc sync\`. Checked: ${candidatePaths.join(", ")}`,
  );
}

function getManagedAgentPromptFileName(
  name: ManagedAgentPromptName,
): `${ManagedAgentPromptName}.md` {
  const promptFileName = MANAGED_AGENT_PROMPT_FILE_NAMES.get(name);
  if (!promptFileName) {
    throw new Error(`unknown managed agent prompt: ${name}`);
  }
  return promptFileName;
}
