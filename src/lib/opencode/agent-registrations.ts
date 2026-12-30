import { applyEdits, format, modify } from "jsonc-parser";
import { deliverNativeAssets } from "./native-assets.js";
import {
  commitAgentFile,
  inspectAgentFile,
  isPublishedPrompt,
  preserveAgentSelection,
  referencedAgentPaths,
  retireAgents,
  skipAgent,
  unsafeAgentDirectory,
} from "./agent-retirement.js";
import { lstatSync } from "node:fs";
import { lstat, mkdir, readlink, symlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import {
  AGENT_MARKER,
  legacyPromptBody,
  RAW_PROMPT_MARKER,
  managedNativeBody,
  rawPromptMarkerPath,
  MANAGED_NATIVE_AGENT_NAMES,
  type ManagedAgentPromptName,
  getManagedAgentPromptPath,
  getManagedNativeAgentFrontmatter,
  loadManagedAgentPromptTemplate,
  type ManagedNativeAgentFrontmatter,
} from "../managed-agents.js";
import { linkedSkillPath } from "../managed-skills.js";
import {
  assertNativeOpenCodeDocument,
  ensureTrailingNewline,
  OPENCODE_SCHEMA_URL,
  parseObjectDocument,
  readNativeAgents,
  readOptionalText,
  readSkillsArray,
  renderJson,
  stripMarkdownFrontmatter,
  writeText,
  type JsonObject,
  type NativeValidationContext,
  type WriteResult,
} from "./shared-utils.js";
import { getGlobalOpencodeSkillsDir, getGlobalVvocDir, getVvocSkillsDir } from "../vvoc-paths.js";
import type { ResolvedPaths } from "./paths.js";

const MANAGED_DEFAULT_AGENT = "vv-controller";

const JSON_FORMAT = {
  insertSpaces: true,
  tabSize: 2,
  eol: "\n",
} as const;

export function ensureManagedAgentRegistrationsConfigText(
  text: string | undefined,
  paths: Pick<
    ResolvedPaths,
    "managedSkillsDirPath" | "opencodeConfigPath" | "opencodeBaseDir" | "scope" | "projectRoot"
  >,
): string {
  const managedSkillsPath = getManagedSkillsPathReference(paths);
  const linked = [dirname(paths.managedSkillsDirPath), paths.managedSkillsDirPath].some((dir) =>
    lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink(),
  );

  if (!text?.trim()) {
    return renderJson({
      $schema: OPENCODE_SCHEMA_URL,
      default_agent: MANAGED_DEFAULT_AGENT,
      ...(linked ? {} : { skills: [managedSkillsPath] }),
    });
  }

  const document = parseObjectDocument(text, "OpenCode config");
  assertNativeOpenCodeDocument(document, "OpenCode config", assetValidationContext(paths));
  let nextText = text;

  if (!Object.hasOwn(document, "$schema")) {
    nextText = applyEdits(
      nextText,
      modify(nextText, ["$schema"], OPENCODE_SCHEMA_URL, {
        formattingOptions: JSON_FORMAT,
        getInsertionIndex: () => 0,
      }),
    );
  }

  if (
    document.default_agent !== MANAGED_DEFAULT_AGENT &&
    !preserveAgentSelection(document.default_agent)
  ) {
    nextText = applyEdits(
      nextText,
      modify(nextText, ["default_agent"], MANAGED_DEFAULT_AGENT, {
        formattingOptions: JSON_FORMAT,
      }),
    );
  }

  if (!linked) nextText = ensureManagedSkillsPathConfigText(nextText, paths);

  return ensureTrailingNewline(applyEdits(nextText, format(nextText, undefined, JSON_FORMAT)));
}

export async function syncManagedAgentRegistrations(paths: ResolvedPaths): Promise<{
  path: string;
  changed: boolean;
}> {
  const currentText = await readOptionalText(paths.opencodeConfigPath);
  const nextText = ensureManagedAgentRegistrationsConfigText(currentText, paths);

  if (currentText === nextText) {
    return { path: paths.opencodeConfigPath, changed: false };
  }

  await writeText(paths.opencodeConfigPath, nextText);
  return { path: paths.opencodeConfigPath, changed: true };
}

/** Managed frontmatter keys vvoc generates by default; users may override them. */
const MANAGED_AGENT_FRONTMATTER_KEYS = new Set([
  "description",
  "mode",
  "hidden",
  "steps",
  "permissions",
]);

/**
 * Renders a native discovered agent markdown file. Native frontmatter keys the
 * user defined inline are omitted so the inline registration stays effective,
 * and an existing managed file's frontmatter is preserved verbatim as
 * user-owned while only the verified managed body is refreshed.
 */
function renderNativeAgentMarkdown(
  agentName: ManagedAgentPromptName,
  body: string,
  options: {
    preservedFrontmatter?: string | undefined;
    omitKeys?: ReadonlySet<string> | undefined;
  } = {},
): string {
  const inner =
    options.preservedFrontmatter !== undefined
      ? stripFrontmatterKeys(options.preservedFrontmatter, options.omitKeys)
      : renderNativeAgentFrontmatterInner(
          getManagedNativeAgentFrontmatter(agentName),
          options.omitKeys,
        );
  return `---\n${AGENT_MARKER}\n${inner}\n---\n${body}`;
}

/**
 * Removes only the named top-level frontmatter keys (and their indented
 * continuation lines) so an inline override wins without wiping the user's
 * other preserved keys.
 */
function stripFrontmatterKeys(inner: string, omitKeys?: ReadonlySet<string>): string {
  if (omitKeys === undefined || omitKeys.size === 0) return inner;
  const out: string[] = [];
  let skipping = false;
  for (const line of inner.split("\n")) {
    const topKey = /^([A-Za-z_][A-Za-z0-9_-]*)\s*:/.exec(line);
    if (topKey !== null) {
      skipping = omitKeys.has(topKey[1]);
      if (skipping) continue;
      out.push(line);
      continue;
    }
    if (skipping && (line.startsWith(" ") || line.startsWith("\t") || line.trim() === "")) {
      continue;
    }
    skipping = false;
    out.push(line);
  }
  return out.join("\n").replace(/\n+$/, "");
}

/** Returns the inner frontmatter text of a markdown file, without the `---` fences. */
function extractFrontmatterBlock(text: string): string | undefined {
  const match = text.replaceAll("\r\n", "\n").match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  const inner = match?.[1];
  return inner?.startsWith(`${AGENT_MARKER}\n`) ? inner.slice(AGENT_MARKER.length + 1) : inner;
}

function renderNativeAgentFrontmatterInner(
  frontmatter: ManagedNativeAgentFrontmatter,
  omitKeys?: ReadonlySet<string>,
): string {
  const omit = (key: string) => omitKeys?.has(key) === true;
  const lines: string[] = [];
  if (!omit("description")) lines.push(`description: ${quoteYaml(frontmatter.description)}`);
  if (!omit("mode")) lines.push(`mode: ${frontmatter.mode}`);
  if (frontmatter.hidden !== undefined && !omit("hidden")) {
    lines.push(`hidden: ${frontmatter.hidden ? "true" : "false"}`);
  }
  if (frontmatter.steps !== undefined && !omit("steps")) {
    lines.push(`steps: ${frontmatter.steps}`);
  }
  if (frontmatter.permissions && frontmatter.permissions.length > 0 && !omit("permissions")) {
    lines.push("permissions:");
    for (const rule of frontmatter.permissions) {
      lines.push(`  - action: ${quoteYaml(rule.action)}`);
      lines.push(`    resource: ${quoteYaml(rule.resource)}`);
      lines.push(`    effect: ${quoteYaml(rule.effect)}`);
    }
  }
  return lines.join("\n");
}

// RC.12 stock profiles predate the independent session and API rules. Match
// the whole rendered header, not just the permissions we intend to replace.
function hasPreviousPermissions(
  inner: string,
  name: ManagedAgentPromptName,
  omitKeys?: ReadonlySet<string>,
): boolean {
  if (name === "vv-controller") return false;
  const actions = {
    guardian: ["edit", "shell", "webfetch"],
    "vv-worker": ["subagent"],
    "vv-reviewer": ["edit", "subagent"],
    "vv-reflector": ["edit", "subagent"],
  }[name];
  const previous = {
    ...getManagedNativeAgentFrontmatter(name),
    permissions: actions.map((action) => ({ action, resource: "*", effect: "deny" as const })),
  };
  return (
    inner === renderNativeAgentFrontmatterInner(previous) ||
    (omitKeys !== undefined && inner === renderNativeAgentFrontmatterInner(previous, omitKeys))
  );
}

function isCanonicalManagedFrontmatter(
  text: string,
  agentName: ManagedAgentPromptName,
  omitKeys?: ReadonlySet<string>,
): boolean {
  const inner = extractFrontmatterBlock(text);
  if (inner === undefined) return false;
  const defaults = getManagedNativeAgentFrontmatter(agentName);
  return (
    inner === renderNativeAgentFrontmatterInner(defaults) ||
    (omitKeys !== undefined && inner === renderNativeAgentFrontmatterInner(defaults, omitKeys)) ||
    hasPreviousPermissions(inner, agentName, omitKeys) ||
    // Stock through 3.0.0-rc.5. Never infer ownership of other descriptions.
    (agentName === "vv-controller" &&
      inner ===
        'description: "Default vvoc workflow controller for routing, implementation, review, and verification."\nmode: primary')
  );
}

function quoteYaml(value: string): string {
  return JSON.stringify(value);
}

type InlineAgentOverride = {
  definesSystem: boolean;
  system?: string;
  managedKeys: Set<string>;
};

/** Reads native inline `agents.<id>` overrides that must stay effective over generated markdown. */
function assetValidationContext(
  paths: Pick<ResolvedPaths, "opencodeConfigPath">,
): NativeValidationContext {
  return typeof paths.opencodeConfigPath === "string" && paths.opencodeConfigPath
    ? { configDir: dirname(paths.opencodeConfigPath) }
    : {};
}

/** Fail closed on a malformed existing config before any asset write. */
async function readConfigForAssets(
  paths: Pick<ResolvedPaths, "opencodeConfigPath">,
): Promise<JsonObject> {
  if (typeof paths.opencodeConfigPath !== "string" || !paths.opencodeConfigPath) return {};
  const text = await readOptionalText(paths.opencodeConfigPath);
  if (!text) return {};
  const document = parseObjectDocument(text, paths.opencodeConfigPath);
  assertNativeOpenCodeDocument(document, paths.opencodeConfigPath, assetValidationContext(paths));
  return document;
}

function readInlineManagedAgentOverrides(
  paths: Pick<ResolvedPaths, "opencodeConfigPath">,
  document: JsonObject,
): Map<ManagedAgentPromptName, InlineAgentOverride> {
  const overrides = new Map<ManagedAgentPromptName, InlineAgentOverride>();
  const agents = readNativeAgents(document, paths.opencodeConfigPath);
  for (const agentName of MANAGED_NATIVE_AGENT_NAMES) {
    const entry = agents[agentName];
    if (!entry) continue;
    overrides.set(agentName, {
      definesSystem: Object.hasOwn(entry, "system"),
      ...(typeof entry.system === "string" ? { system: entry.system } : {}),
      managedKeys: new Set(
        Object.keys(entry).filter((key) => MANAGED_AGENT_FRONTMATTER_KEYS.has(key)),
      ),
    });
  }
  return overrides;
}

// A stock body alone is not proof of ownership: removing the marker opts out.
function knownPrompt(name: ManagedAgentPromptName, data: Buffer, next: string): boolean {
  const text = data.toString();
  if (!data.equals(Buffer.from(text))) return false;
  const body = managedNativeBody(text);
  return body !== undefined && stockBody(name, body, next);
}

function stockBody(name: ManagedAgentPromptName, body: string, next: string): boolean {
  return body === next || isPublishedPrompt(name, body);
}

type InlineSystemAction = "skip" | "conflict" | Buffer;

/**
 * Reconciles inline `agents.<id>.system` overrides with generated markdown.
 * Native markdown loads after inline JSON and would shadow the inline system,
 * so a canonical vvoc-managed file is removed (vvoc-owned and regenerable) and
 * a customized file is preserved and reported as a possible conflict.
 */
async function resolveInlineSystemActions(
  paths: Pick<ResolvedPaths, "managedAgentsDirPath">,
  inlineOverrides: Map<ManagedAgentPromptName, InlineAgentOverride>,
  references: ReadonlySet<string>,
): Promise<Map<string, InlineSystemAction>> {
  const actions = new Map<string, InlineSystemAction>();
  for (const [agentName, override] of inlineOverrides) {
    if (!override.definesSystem) continue;
    if (agentName === "vv-reviewer" || agentName === "vv-worker") continue;
    const agentPath = getManagedAgentPromptPath(paths.managedAgentsDirPath, agentName);
    const data = await inspectAgentFile(agentPath);
    if (
      !data ||
      data === "unsafe" ||
      references.has(resolve(agentPath)) ||
      !knownPrompt(agentName, data, await renderManagedPrompt(agentName))
    ) {
      actions.set(agentName, data === undefined ? "skip" : "conflict");
      continue;
    }
    if (isCanonicalManagedFrontmatter(data.toString(), agentName, override.managedKeys)) {
      actions.set(agentName, data);
      continue;
    }
    throw new Error(
      `inline agents.${agentName}.system conflicts with the user-customized managed markdown at ${agentPath}; remove one source before syncing`,
    );
  }
  return actions;
}

async function applyInlineSystemAction(
  agentPath: string,
  action: InlineSystemAction,
  system: string | undefined,
  configDir: string,
): Promise<WriteResult[]> {
  const source = resolveInlineSystemFile(system, configDir) ?? "inline config";
  if (action === "conflict")
    return [
      skipAgent(agentPath, `preserved markdown may shadow inline system; source is ${source}`),
    ];
  const reason = `inline agent registration owns the system prompt; source is ${source}`;
  if (action !== "skip") {
    await commitAgentFile(agentPath, action);
    return [
      {
        action: "deleted",
        path: agentPath,
        reason,
      },
    ];
  }
  return [
    {
      action: "skipped",
      path: agentPath,
      reason,
    },
  ];
}

const INLINE_FILE_TOKEN = /^\s*\{file:([^}]+)\}\s*$/;

/** Resolve a single `{file:...}` token against the declaring config directory. */
function resolveInlineSystemFile(
  system: string | undefined,
  configDir: string,
): string | undefined {
  if (system === undefined) return undefined;
  const match = INLINE_FILE_TOKEN.exec(system);
  if (match === null) return undefined;
  const raw = match[1].trim();
  if (!raw) return undefined;
  const expanded = raw.startsWith("~/") ? join(homedir(), raw.slice(2)) : raw;
  return isAbsolute(expanded) ? expanded : resolve(configDir, expanded);
}

/**
 * Reconciles a legacy inline `agents.<id>.system = {file:...}` reference with
 * the current managed prompt template. Pre-V2 releases registered managed
 * prompts this way under the vvoc config root; the native migration changed
 * the registration shape but not the referenced file, so sync must refresh the
 * managed file or the host keeps serving stale instructions.
 */
async function syncLegacyInlineManagedPrompt(
  paths: Pick<ResolvedPaths, "opencodeConfigPath" | "managedAgentsDirPath">,
  agentName: ManagedAgentPromptName,
  override: InlineAgentOverride | undefined,
): Promise<WriteResult | undefined> {
  const targetPath = resolveInlineSystemFile(override?.system, dirname(paths.opencodeConfigPath));
  if (targetPath === undefined) return undefined;
  const generatedPath = getManagedAgentPromptPath(paths.managedAgentsDirPath, agentName);
  if (resolve(targetPath) === resolve(generatedPath)) return undefined;
  const expectedPath = getManagedAgentPromptPath(dirname(targetPath), agentName);
  if (resolve(expectedPath) !== resolve(targetPath)) return undefined;

  return syncRawPrompt(targetPath, agentName, true);
}

export async function installManagedAgentPrompts(
  paths: ResolvedPaths,
  _options: { force: boolean },
): Promise<WriteResult[]> {
  return deliverAgentPrompts(paths);
}

export async function syncManagedAgentPrompts(
  paths: ResolvedPaths,
  _options: { force: boolean },
): Promise<WriteResult[]> {
  return deliverAgentPrompts(paths);
}

async function deliverAgentPrompts(paths: ResolvedPaths): Promise<WriteResult[]> {
  const document = await readConfigForAssets(paths);
  const inlineOverrides = readInlineManagedAgentOverrides(paths, document);
  const unsafe = await unsafeAgentDirectory(paths.managedAgentsDirPath);
  if (unsafe) return [skipAgent(unsafe, "linked or inaccessible agent directory")];
  const references = await referencedAgentPaths(document, dirname(paths.opencodeConfigPath));
  const inlineSystem = await resolveInlineSystemActions(paths, inlineOverrides, references);
  const results = await retireAgents(paths, document, references);

  for (const agentName of MANAGED_NATIVE_AGENT_NAMES) {
    const agentPath = getManagedAgentPromptPath(paths.managedAgentsDirPath, agentName);
    const override = inlineOverrides.get(agentName);
    const legacyResult = await syncLegacyInlineManagedPrompt(paths, agentName, override);
    if (legacyResult) results.push(legacyResult);
    if (agentName === "vv-reviewer" || agentName === "vv-worker") {
      if (references.has(resolve(agentPath))) {
        results.push(skipAgent(agentPath, "referenced by native config"));
      } else {
        results.push(...(await upgradeWorkingProfile(paths, agentName, override)));
      }
      continue;
    }
    const systemAction = inlineSystem.get(agentName);
    if (systemAction !== undefined) {
      results.push(
        ...(await applyInlineSystemAction(
          agentPath,
          systemAction,
          override?.system,
          dirname(paths.opencodeConfigPath),
        )),
      );
      continue;
    }
    results.push(
      references.has(resolve(agentPath))
        ? skipAgent(agentPath, "referenced by native config")
        : await syncManagedPrompt(paths, agentName, override),
    );
  }

  const guardian = getManagedAgentPromptPath(paths.vvocAgentsDirPath, "guardian");
  if (!results.some((result) => result.path === guardian)) {
    const raw = await syncRawPrompt(guardian, "guardian", false);
    if (raw) results.push(raw);
  }

  return results;
}

async function upgradeWorkingProfile(
  paths: ResolvedPaths,
  name: "vv-reviewer" | "vv-worker",
  override: InlineAgentOverride | undefined,
): Promise<WriteResult[]> {
  const path = getManagedAgentPromptPath(paths.managedAgentsDirPath, name);
  const current = await inspectAgentFile(path);
  if (current === "unsafe") return [skipAgent(path, "linked or unsafe agent")];
  const body = await renderManagedPrompt(name);
  const next = renderNativeAgentMarkdown(name, body, { omitKeys: override?.managedKeys });
  const unchanged = current?.equals(Buffer.from(next));
  if (
    current &&
    !unchanged &&
    (!knownPrompt(name, current, body) ||
      !isCanonicalManagedFrontmatter(current.toString(), name, override?.managedKeys))
  ) {
    return [skipAgent(path, "customized agent")];
  }
  if (override?.definesSystem) {
    return applyInlineSystemAction(
      path,
      current ?? "skip",
      override.system,
      dirname(paths.opencodeConfigPath),
    );
  }
  if (unchanged) return [{ action: "kept", path }];
  await commitAgentFile(path, current, next);
  return [{ action: current ? "updated" : "created", path }];
}

async function syncManagedPrompt(
  paths: ResolvedPaths,
  agentName: ManagedAgentPromptName,
  inlineOverride?: InlineAgentOverride | undefined,
): Promise<WriteResult> {
  const agentPath = getManagedAgentPromptPath(paths.managedAgentsDirPath, agentName);
  const current = await inspectAgentFile(agentPath);
  const body = await renderManagedPrompt(agentName);
  if (current === "unsafe" || (current && !knownPrompt(agentName, current, body))) {
    return skipAgent(agentPath, "linked or customized agent");
  }
  const currentText = current?.toString();
  const header = currentText && extractFrontmatterBlock(currentText);
  const nextText = renderNativeAgentMarkdown(agentName, body, {
    preservedFrontmatter:
      header && hasPreviousPermissions(header, agentName, inlineOverride?.managedKeys)
        ? undefined
        : header,
    omitKeys: inlineOverride?.managedKeys,
  });
  if (currentText === nextText) {
    return { action: "kept", path: agentPath };
  }

  await commitAgentFile(agentPath, current, nextText);
  return { action: current ? "updated" : "created", path: agentPath };
}

/**
 * The Guardian plugin loads `.vvoc/agents/guardian.md` as raw prompt text, so
 * the prompt body is materialized there separately from the native discovered
 * agent markdown.
 */
async function syncRawPrompt(
  path: string,
  name: ManagedAgentPromptName,
  legacy: boolean,
): Promise<WriteResult | undefined> {
  if (await unsafeAgentDirectory(dirname(path))) return skipAgent(path, "unsafe prompt directory");
  const current = await inspectAgentFile(path);
  if (legacy && current === undefined) return undefined;
  const next = await renderManagedPrompt(name);
  if (current === "unsafe") return skipAgent(path, "linked or customized prompt");
  // Raw prompts have no frontmatter. Keep ownership outside the file, and
  // never claim an unmarked copy just because it matches an old template.
  const marker = rawPromptMarkerPath(path);
  const flag = await inspectAgentFile(marker);
  if (flag === "unsafe" || (flag && !flag.equals(Buffer.from(RAW_PROMPT_MARKER)))) {
    return skipAgent(path, "unsafe or customized prompt marker");
  }
  if (current) {
    if (current.equals(Buffer.from(next))) return { action: "kept", path };
    const text = current.toString();
    const body = legacyPromptBody(text) ?? (flag ? text : undefined);
    if (!current.equals(Buffer.from(text)) || body === undefined || !stockBody(name, body, next)) {
      return skipAgent(path, "linked or customized prompt");
    }
  }
  if (!flag) await commitAgentFile(marker, undefined, RAW_PROMPT_MARKER);
  await commitAgentFile(path, current, next);
  return { action: current ? "updated" : "created", path };
}

async function renderManagedPrompt(agentName: ManagedAgentPromptName): Promise<string> {
  const template = await loadManagedAgentPromptTemplate(agentName);
  return `${stripMarkdownFrontmatter(template).trim()}\n`;
}

export async function installManagedSkillFiles(
  paths: ResolvedPaths,
  _options: { force: boolean },
): Promise<WriteResult[]> {
  await readConfigForAssets(paths);
  return deliverNativeAssets(paths.managedSkillsDirPath);
}

export async function syncManagedSkillFiles(
  paths: ResolvedPaths,
  _options: { force: boolean },
): Promise<WriteResult[]> {
  // Sync refreshes shipped files. Neither sync nor force can take ownership of unknown content.
  return installManagedSkillFiles(paths, { force: true });
}

export async function ensureManagedSkillSymlink(configDir?: string): Promise<WriteResult> {
  const globalSkillsDir = resolve(getVvocSkillsDir(getGlobalVvocDir(configDir)));
  const opencodeSkillsDir = getGlobalOpencodeSkillsDir(configDir);
  const symlinkPath = join(opencodeSkillsDir, "vvoc");

  const linked = await linkedSkillPath(globalSkillsDir);
  if (linked) return { action: "skipped", path: linked, reason: "symbolic link; inspect manually" };
  if (await linkedSkillPath(opencodeSkillsDir))
    return { action: "skipped", path: opencodeSkillsDir };
  // Create the OpenCode skills parent directory
  await mkdir(opencodeSkillsDir, { recursive: true });

  // Never infer ownership of an existing directory, stale link, or foreign target.
  try {
    const stats = await lstat(symlinkPath);
    if (
      stats.isSymbolicLink() &&
      resolve(opencodeSkillsDir, await readlink(symlinkPath)) === resolve(globalSkillsDir)
    ) {
      return { action: "kept", path: symlinkPath };
    }
    return {
      action: "skipped",
      path: symlinkPath,
      reason: "existing discovery path; inspect manually",
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  // Create symlink: opencode/skills/vvoc -> vvoc/skills
  await symlink(globalSkillsDir, symlinkPath);
  return { action: "created", path: symlinkPath };
}

function getManagedSkillsPathReference(
  paths: Pick<
    ResolvedPaths,
    "managedSkillsDirPath" | "opencodeConfigPath" | "scope" | "projectRoot"
  >,
): string {
  // Native resolves relative `skills` entries against the location directory
  // (the project root), not the config file's directory. A global skills
  // directory lives outside the location, so it must be registered absolutely;
  // a project one is registered relative to the project root without leaking
  // the global layer.
  const baseDir =
    paths.scope === "project"
      ? (paths.projectRoot ?? dirname(paths.opencodeConfigPath))
      : undefined;
  if (baseDir === undefined) {
    return resolve(paths.managedSkillsDirPath);
  }
  const skillsRef = relative(resolve(baseDir), paths.managedSkillsDirPath).replaceAll("\\", "/");
  return skillsRef.startsWith(".") ? skillsRef : `./${skillsRef}`;
}

function canonicalSkillsPath(entry: string, baseDir: string): string {
  if (entry.includes("://")) return entry;
  const expanded = entry.startsWith("~/") ? join(homedir(), entry.slice(2)) : entry;
  // An external symlink may point at our root today and somewhere else tomorrow.
  return resolve(baseDir, expanded);
}

function ensureManagedSkillsPathConfigText(
  text: string,
  paths: Pick<
    ResolvedPaths,
    "managedSkillsDirPath" | "opencodeConfigPath" | "scope" | "projectRoot"
  >,
): string {
  const document = parseObjectDocument(text, "OpenCode config");
  const currentPaths = readSkillsArray(document, "OpenCode config");
  const managedSkillsPath = getManagedSkillsPathReference(paths);
  const baseDir =
    paths.scope === "project"
      ? (paths.projectRoot ?? dirname(paths.opencodeConfigPath))
      : dirname(paths.opencodeConfigPath);
  const canonicalManaged = canonicalSkillsPath(managedSkillsPath, baseDir);
  const nextPaths: string[] = [];
  let managedPresent = false;

  for (const entry of currentPaths) {
    const canonical = canonicalSkillsPath(entry, baseDir);
    if (canonical === canonicalManaged) {
      if (managedPresent) continue;
      managedPresent = true;
      nextPaths.push(entry);
      continue;
    }
    nextPaths.push(entry);
  }
  if (!managedPresent) nextPaths.push(managedSkillsPath);

  const unchanged =
    nextPaths.length === currentPaths.length &&
    nextPaths.every((entry, index) => entry === currentPaths[index]);
  if (unchanged) return text;

  const nextText = applyEdits(
    text,
    modify(text, ["skills"], nextPaths, {
      formattingOptions: JSON_FORMAT,
    }),
  );

  return ensureTrailingNewline(applyEdits(nextText, format(nextText, undefined, JSON_FORMAT)));
}
