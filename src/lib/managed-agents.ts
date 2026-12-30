import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { loadManagedSkillScript } from "./managed-skills.js";
import { join } from "node:path";
import { getGlobalVvocDir, getProjectVvocDir, getVvocAgentsDir } from "./vvoc-paths.js";

export const LEGACY_PROMPT_HEADER = [
  "<!-- Managed by vvoc.",
  "`vvoc sync` rewrites files with this marker while preserving agent registration and model settings elsewhere.",
  "Remove this comment if you want to manage the file manually.",
  "-->",
  "",
].join("\n");

// OpenCode sends the Markdown body to the model, but not YAML comments.
export const AGENT_MARKER = "# Managed by vvoc. Remove this line to manage this file manually.";
export const RAW_PROMPT_MARKER =
  "Managed by vvoc. Delete this file to manage the adjacent prompt manually.\n";
export const rawPromptMarkerPath = (path: string) => `${path}.vvoc-managed`;

export function legacyPromptBody(text: string): string | undefined {
  return text.startsWith(LEGACY_PROMPT_HEADER)
    ? text.slice(LEGACY_PROMPT_HEADER.length)
    : undefined;
}

export function managedNativeBody(text: string): string | undefined {
  const body = text.replace(/^---\n[\s\S]*?\n---\n/, "");
  return text.startsWith(`---\n${AGENT_MARKER}\n`) ? body : legacyPromptBody(body);
}

export const MANAGED_SUBAGENT_NAMES = ["vv-worker", "vv-reviewer", "vv-reflector"] as const;

export type ManagedSubagentName = (typeof MANAGED_SUBAGENT_NAMES)[number];
export const MANAGED_PRIMARY_AGENT_NAMES = ["vv-controller"] as const;

export type ManagedPrimaryAgentName = (typeof MANAGED_PRIMARY_AGENT_NAMES)[number];
export const MANAGED_OPENCODE_AGENT_NAMES = [
  ...MANAGED_PRIMARY_AGENT_NAMES,
  ...MANAGED_SUBAGENT_NAMES,
] as const;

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

// Independent sessions and opencode:// writes are not covered by "subagent".
const NO_DELEGATION = [
  DENY_ALL("subagent"),
  DENY_ALL("opencode_session_create"),
  DENY_ALL("opencode_session_prompt"),
  DENY_ALL("opencode_session_interrupt"),
];
const NO_API_WRITES = ["POST", "PUT", "PATCH", "DELETE"].map((method) => ({
  ...DENY_ALL("opencode_api"),
  resource: `${method} *`,
}));

export const MANAGED_SUBAGENTS: readonly ManagedSubagentDefinition[] = [
  {
    name: "vv-worker",
    description:
      "Carries out and verifies a bounded engineering task, including when the solution is open.",
    promptFileName: "vv-worker.md",
    mode: "subagent",
    permissions: [...NO_DELEGATION, ...NO_API_WRITES],
  },
  {
    name: "vv-reviewer",
    description:
      "Independently reviews changes or rechecks fixes for defects, unmet requirements and evidence gaps.",
    promptFileName: "vv-reviewer.md",
    mode: "subagent",
    permissions: [DENY_ALL("edit"), ...NO_DELEGATION, ...NO_API_WRITES],
  },
  {
    name: "vv-reflector",
    description:
      "Reflects on a session and its subagent tree to propose environment improvements, lessons, and runbooks.",
    promptFileName: "vv-reflector.md",
    mode: "subagent",
    permissions: [DENY_ALL("edit"), ...NO_DELEGATION, ...NO_API_WRITES],
  },
];

export const MANAGED_PRIMARY_AGENTS: readonly ManagedPrimaryAgentDefinition[] = [
  {
    name: "vv-controller",
    description: "Owns design, coordination, verification and acceptance in the main conversation.",
    promptFileName: "vv-controller.md",
    mode: "primary",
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
const MANAGED_AGENT_PROMPT_FILE_NAMES = new Map<
  ManagedAgentPromptName,
  `${ManagedAgentPromptName}.md`
>([
  ["guardian", "guardian.md"],
  ["vv-controller", "vv-controller.md"],
  ["vv-worker", "vv-worker.md"],
  ["vv-reviewer", "vv-reviewer.md"],
  ["vv-reflector", "vv-reflector.md"],
]);

const GUARDIAN_NATIVE_FRONTMATTER: ManagedNativeAgentFrontmatter = {
  description: "Risk assessment agent used by the Guardian plugin for permission reviews.",
  mode: "subagent",
  hidden: true,
  steps: 2,
  permissions: [
    DENY_ALL("edit"),
    DENY_ALL("shell"),
    DENY_ALL("webfetch"),
    ...NO_DELEGATION,
    DENY_ALL("opencode_api"),
  ],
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

export function getManagedSubagentDefinition(name: ManagedSubagentName): ManagedSubagentDefinition {
  const definition = MANAGED_SUBAGENT_MAP.get(name);
  if (!definition) {
    throw new Error(`unknown managed subagent: ${name}`);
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
      const text = await readFile(candidatePath, "utf8");
      return legacyPromptBody(text) ?? text;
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
