// FILE: src/commands/explain.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Explain session facts separately from family role candidates, canonical recorded toggles and last observed direct tools.
//   SCOPE: Read the selected session once, optional lineage settings and location-verified catalog evidence only. No history, local config, policy evaluation, provider calls, writes or raw host output.
//   DEPENDS: [citty, @opencode/client, ./session.ts, ./inspect.ts, src/lib/diagnostic-identifier.ts, src/lib/model-roles.ts, src/lib/plugin-toggle-config.ts, src/runtime/snapshot-config.ts]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   explain - Validate arguments and return one bounded text or JSON v1 report or value-free failure.
//   default - Run vvoc explain against a running service.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-EDIT-ROUTING T-002 - Present the recorded editor toggle under its public name.]
// END_CHANGE_SUMMARY

import type { OpenCodeClient } from "@opencode/client";
import { defineCommand } from "citty";
import {
  diagnosticIdentifier as identifier,
  diagnosticModelID,
  diagnosticSessionID as validID,
} from "../lib/diagnostic-identifier.js";
import { getBuiltInRoleBindings, parseModelSelectionWithVariant } from "../lib/model-roles.js";
import { familyPluginName, PLUGIN_TOGGLE_NAMES } from "../lib/plugin-toggle-config.js";
import { canonicalModelVariant } from "../runtime/snapshot-config.js";
import { inspectCatalog } from "./inspect.js";
import { acquireSessionClient, readFamilySettingsViaClient } from "./session.js";

// START_BLOCK_EVIDENCE
const topics = ["model", "agent", "config", "tools", "permissions"] as const;
type Topic = (typeof topics)[number];
type Session = Awaited<ReturnType<OpenCodeClient["session"]["get"]>>;

function modelName(provider: unknown, model: unknown, variant: unknown) {
  if (
    !identifier(provider) ||
    !diagnosticModelID(model) ||
    (variant !== undefined && !identifier(variant))
  )
    return null;
  return `${provider}/${model}${canonicalModelVariant(variant) ? `#${variant}` : ""}`;
}

function recordedModel(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 290 || /\s/.test(raw)) return null;
  try {
    const { provider, model, variant } = parseModelSelectionWithVariant(raw);
    return modelName(provider, model, variant);
  } catch {
    return null;
  }
}

function staticEffects(rules: Session["permissions"]) {
  if (!Array.isArray(rules)) return null;
  const counts = { allow: 0, ask: 0, deny: 0 };
  for (const rule of rules) {
    if (
      typeof rule?.action !== "string" ||
      typeof rule.resource !== "string" ||
      !["allow", "ask", "deny"].includes(rule.effect)
    )
      return null;
    counts[rule.effect]++;
  }
  return counts;
}

async function collect(client: OpenCodeClient, sessionID: string, topic?: Topic) {
  const options = { signal: AbortSignal.timeout(15_000) };
  const session = await client.session.get({ sessionID }, options);
  if (session.id !== sessionID) return;
  const show = (name: Topic) => !topic || topic === name;
  const family =
    show("model") || show("agent") || show("config")
      ? await readFamilySettingsViaClient({
          sessionID,
          client: {
            session: {
              async get({ sessionID: id }) {
                if (!validID(id)) return;
                const row =
                  id === sessionID ? session : await client.session.get({ sessionID: id }, options);
                if (
                  row.id !== id ||
                  (row.parentID !== undefined && !validID(row.parentID)) ||
                  (row.fork !== undefined && !validID(row.fork?.sessionID))
                )
                  return;
                // Only forward native lineage fields, never an embedded response envelope.
                return { id, parentID: row.parentID, fork: row.fork, metadata: row.metadata };
              },
              async update() {
                throw new Error("read only");
              },
            },
          },
        }).catch(() => undefined)
      : undefined;
  const inspection =
    show("tools") || show("model")
      ? await inspectCatalog(client, session, options.signal)
      : undefined;
  const agent = identifier(session.agent) ? session.agent : null;
  const bindings = getBuiltInRoleBindings(family?.roles);
  const roles: Record<string, string> = { ...bindings.managedAgents, ...bindings.opencodeAgents };
  const role = family && agent && Object.hasOwn(roles, agent) ? roles[agent] : null;
  const ref = session.model;
  const selected = modelName(ref?.providerID, ref?.id, ref?.variant);
  const candidate = role ? recordedModel(family?.roles[role]) : null;
  const plugins = family
    ? Object.fromEntries(
        PLUGIN_TOGGLE_NAMES.filter((name) =>
          Object.hasOwn(family.plugins, familyPluginName(name)),
        ).map((name) => [name, family.plugins[familyPluginName(name)]]),
      )
    : null;
  const observation = inspection?.request;
  const lastHook = observation
    ? {
        model: recordedModel(observation.model),
        observedAt: observation.observedAt,
      }
    : null;
  const direct = observation?.tools;
  const catalog = inspection?.catalog;
  return {
    version: 1,
    sessionID,
    model: show("model")
      ? {
          selected,
          agent,
          builtInRole: role,
          recordedCandidate: candidate,
          recordedOverrideEnabled: plugins?.["model-roles"] ?? null,
          matchesCandidate: selected && candidate ? selected === candidate : null,
          selectionCause: null,
          lastHook,
        }
      : undefined,
    agent: show("agent") ? { selected: agent, builtInRole: role, selectionCause: null } : undefined,
    config: show("config") ? { recordedFamilyPlugins: plugins, liveConfig: null } : undefined,
    tools: show("tools")
      ? {
          catalogStatus: catalog?.status ?? "unavailable",
          registered: catalog && catalog.status !== "unavailable" ? catalog.tools.length : null,
          lastHook,
          direct: direct?.every(identifier) ? direct : null,
        }
      : undefined,
    permissions: show("permissions")
      ? { sessionRuleCounts: staticEffects(session.permissions), effectiveDecision: null }
      : undefined,
  };
}
// END_BLOCK_EVIDENCE

// START_BLOCK_OUTPUT
function render(report: NonNullable<Awaited<ReturnType<typeof collect>>>) {
  const { model, agent, config, tools, permissions } = report;
  const lines = [`Session  ${report.sessionID}`];
  const missing = "unavailable";
  if (agent || model)
    lines.push(
      `Selected agent  ${agent?.selected ?? model?.agent ?? missing} (selection cause unavailable)`,
      `Built-in role candidate  ${agent?.builtInRole ?? model?.builtInRole ?? missing}`,
      ...(agent?.selected === "vv-implementer" || model?.agent === "vv-implementer"
        ? [
            (agent?.builtInRole ?? model?.builtInRole) === "default"
              ? "No implementer role recorded; built-in binding falls back to default."
              : `Implementer binding  ${agent?.builtInRole ?? model?.builtInRole ?? missing}`,
          ]
        : []),
    );
  if (model)
    lines.push(
      `Selected model  ${model.selected ?? missing}`,
      `Recorded family candidate  ${model.recordedCandidate ?? missing} · model-roles toggle ${model.recordedOverrideEnabled ?? missing}`,
      "Selection cause unavailable: a match cannot prove role application or exclude manual switches.",
    );
  if (config)
    lines.push(
      `Recorded family toggles  ${
        config.recordedFamilyPlugins
          ? Object.entries(config.recordedFamilyPlugins)
              .map(([name, value]) => `${name}=${value}`)
              .join(", ") || "none recorded"
          : missing
      }`,
      "Live configuration unavailable.",
    );
  const hook = model?.lastHook ?? tools?.lastHook;
  if (model || tools)
    lines.push(
      `Last VVOC hook (not proof of dispatch)  ${hook ? `${hook.model ?? missing} at ${hook.observedAt}` : missing}`,
    );
  if (tools)
    lines.push(
      `Registered catalog  ${tools.registered ?? missing} (${tools.catalogStatus})`,
      `Direct tools at last hook  ${tools.direct ? tools.direct.join(", ") || "none" : missing}`,
    );
  if (permissions) {
    const counts = permissions.sessionRuleCounts;
    lines.push(
      `Static session rules  ${counts ? `allow ${counts.allow}, ask ${counts.ask}, deny ${counts.deny}` : missing} · effective decision unavailable`,
    );
  }
  return lines.join("\n");
}

export async function explain(
  rawArgs: string[],
  environmentID: string | undefined,
  acquire: () => Promise<OpenCodeClient> = acquireSessionClient,
): Promise<{ output: string } | { error: string }> {
  const usage = { error: `usage: vvoc explain [${topics.join("|")}] [--session <id>] [--json]` };
  let topic: Topic | undefined;
  let explicit: string | undefined;
  let json = false;
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === "--json" && !json) json = true;
    else if ((arg === "--session" || arg.startsWith("--session=")) && explicit === undefined) {
      explicit = arg === "--session" ? rawArgs[++i] : arg.slice("--session=".length);
      if (!validID(explicit)) return usage;
    } else {
      const name = topics.find((name) => name === arg);
      if (!name || topic) return usage;
      topic = name;
    }
  }
  const sessionID = explicit ?? environmentID;
  if (!validID(sessionID)) return { error: "pass a session ID or set OPENCODE_SESSION_ID." };
  try {
    const report = await collect(await acquire(), sessionID, topic);
    if (report) return { output: json ? JSON.stringify(report) : render(report) };
  } catch {
    // Discovery and host exceptions can carry sensitive data.
  }
  return { error: "session unavailable. Check the ID and running service." };
}

export default defineCommand({
  meta: { name: "explain", description: "Explain recorded and observed session settings." },
  args: {
    topic: { type: "positional", required: false, description: `Only show ${topics.join(", ")}.` },
    session: { type: "string", description: "Defaults to OPENCODE_SESSION_ID." },
    json: { type: "boolean", description: "Print one JSON v1 report." },
  },
  async run({ rawArgs }) {
    const result = await explain(rawArgs, process.env.OPENCODE_SESSION_ID);
    if ("output" in result) console.log(result.output);
    else {
      console.error(`vvoc explain: ${result.error}`);
      process.exitCode = 1;
    }
  },
});
// END_BLOCK_OUTPUT
