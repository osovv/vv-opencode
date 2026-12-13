// FILE: src/commands/inspect.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Inspect the named or current session through a running OpenCode service without loading the TUI or calling a model.
//   SCOPE: Resolve location from the session, combine independently optional host and VVOC evidence, emit bounded human or JSON v1 reports and value-free failures. Never print raw host errors, messages, schemas or settings.
//   INVARIANT: Only --tree --group-by reads existing local analytics. History and tree never fetch the ordinary catalog.
//   DEPENDS: [citty, @opencode/client, ./session.ts, src/lib/context-diff.ts, src/lib/context-inspect.ts, src/lib/diagnostic-identifier.ts, src/lib/context-history.ts, src/lib/session-tree.ts, src/runtime/context-inspection-contract.ts]
//   LINKS: [M-CLI-COMMANDS, DF-CONTEXT-INSPECTION, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   parseInspect - Validate raw options before session discovery, rejecting duplicates.
//   inspectCatalog - Read only location-verified catalog and hook evidence for a known session.
//   inspectSession - Collect only report-safe metadata for one session.
//   default - Parse arguments and print the requested evidence.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-WORKFLOW-EVIDENCE T-002 - Select step-based tree grouping explicitly.]
// END_CHANGE_SUMMARY

import { defineCommand } from "citty";
import type { OpenCodeClient } from "@opencode/client";
import { acquireSessionClient } from "./session.js";
import { readInspectUsage } from "../lib/context-inspect.js";
import { readContextDiff, formatContextDiff } from "../lib/context-diff.js";
import { diagnosticSessionID } from "../lib/diagnostic-identifier.js";
import { readContextHistory, formatContextHistory } from "../lib/context-history.js";
import { readSessionTree, formatSessionTree, type TreeGroup } from "../lib/session-tree.js";
import {
  contextInspectionRpc,
  isContextInspectionResult,
} from "../runtime/context-inspection-contract.js";

// START_BLOCK_COLLECT
const sections = ["context", "system", "tools", "cache", "changes"] as const;
type Section = (typeof sections)[number];

function modelName(ref: { providerID: string; id: string; variant?: string } | undefined) {
  if (!ref || typeof ref.providerID !== "string" || typeof ref.id !== "string") return null;
  const name = `${ref.providerID}/${ref.id}${ref.variant ? `#${ref.variant}` : ""}`;
  return name.length <= 160 && !/[\p{C}\p{Z}]/u.test(name) ? name : null;
}

export async function inspectCatalog(
  client: OpenCodeClient,
  session: Awaited<ReturnType<OpenCodeClient["session"]["get"]>>,
  signal: AbortSignal,
) {
  const { location, projectID, id: sessionID } = session;
  if (!location?.directory || !projectID) return;
  try {
    const result = await client
      .rpc(contextInspectionRpc)
      .inspect({ sessionID, includeCatalog: true }, { signal, location });
    if (
      isContextInspectionResult(result) &&
      result.location.directory === location.directory &&
      result.location.projectID === projectID &&
      result.policy?.status === "available" &&
      result.policy.scope === "family" &&
      result.policy.contextEnabled
    )
      return { request: result.request, catalog: result.catalog };
  } catch {
    // The native usage report works without the VVOC bridge.
  }
  return undefined;
}

export async function inspectSession(client: OpenCodeClient, sessionID: string) {
  const options = { signal: AbortSignal.timeout(15_000) };
  const session = await client.session.get({ sessionID }, options);
  const location = session.location;
  if (session.id !== sessionID || !location?.directory || !session.projectID) return;
  const [usage, rpc] = await Promise.all([
    readInspectUsage(sessionID, () =>
      client.experimental.session.contextUsage(
        { sessionID, topItems: 1, includeText: false },
        options,
      ),
    ),
    inspectCatalog(client, session, options.signal),
  ]);
  const request = rpc?.request;
  const catalog = rpc?.catalog;
  const composition = usage?.composition;
  if (!usage && !request && (!catalog || catalog.status === "unavailable")) return;
  return {
    version: 1,
    sessionID,
    model: modelName(session.model),
    observation: request ? { model: request.model, observedAt: request.observedAt } : null,
    context: usage
      ? {
          windowModel: modelName(usage.model),
          measuredPromptTokens: usage.measured ?? null,
          estimatedTokens: usage.estimated ?? null,
          limit: usage.limit ?? null,
          compactionTrigger: usage.trigger ?? null,
          estimatedBuckets: composition?.buckets ?? null,
        }
      : null,
    system: {
      reconstruction: composition?.source ?? null,
      estimatedSources: composition?.system ?? null,
      omitted: composition?.omitted ?? null,
      observedChars: request?.systemChars ?? null,
      duplicateBlocks: request?.duplicates ?? null,
    },
    tools: {
      catalogStatus: catalog?.status ?? "unavailable",
      registered: catalog && catalog.status !== "unavailable" ? catalog.tools.length : null,
      observed: request?.tools ?? null,
      observedJsonChars: request?.toolChars ?? null,
      estimatedTokens: composition?.toolTokens ?? null,
    },
    cache: composition?.steps.length
      ? composition.steps.map((s, i) => ({
          prompt: s.prompt ?? null,
          read: s.cacheRead ?? null,
          write: s.cacheWrite ?? null,
          delta: i ? (s.delta ?? null) : null,
        }))
      : null,
    changes: request?.changes ?? null,
  };
}
// END_BLOCK_COLLECT

// START_BLOCK_OUTPUT
type Report = NonNullable<Awaited<ReturnType<typeof inspectSession>>>;
function render(report: Report, section: Section | undefined) {
  const { context, system, tools, cache, changes, observation } = report;
  const lines = [
    `Session  ${report.sessionID}`,
    `Selected model  ${report.model ?? "unknown"}`,
    `Last VVOC hook  ${observation ? `${observation.model} at ${new Date(observation.observedAt).toUTCString()} (not proof of dispatch)` : "unavailable"}`,
  ];
  const show = (name: Section) => !section || section === name;
  const rows = (
    items: readonly { label: string; tokens: number | undefined }[] | null | undefined,
  ) => items?.map((row) => `  ${row.label}  ${row.tokens ?? "unknown"}`) ?? [];
  if (show("context"))
    lines.push(
      "",
      `CONTEXT · host tokens · ${context?.windowModel ?? "model unknown"}`,
      `  Measured prompt  ${context?.measuredPromptTokens ?? "unknown"}`,
      `  Estimated total  ${context?.estimatedTokens ?? "unknown"}`,
      `  Window  ${context?.limit ?? "unknown"} · compaction trigger  ${context?.compactionTrigger ?? "unknown"}`,
      "  Estimated buckets (overlap source estimates)",
      ...rows(context?.estimatedBuckets),
    );
  if (show("system"))
    lines.push(
      "",
      `SYSTEM · ${system.reconstruction ?? "unavailable"} reconstruction · estimated tokens`,
      ...rows(system.estimatedSources),
      ...(system.omitted ? [`  ${system.omitted} more sources`] : []),
      `  Observed chars  ${system.observedChars ?? "unknown"} · exact repeats  ${system.duplicateBlocks ?? "unknown"}`,
    );
  if (show("tools"))
    lines.push(
      "",
      "TOOLS",
      `  Registered  ${tools.registered ?? "unknown"} (${tools.catalogStatus})`,
      `  Definitions  ${tools.estimatedTokens ?? "unknown"} estimated tokens · ${tools.observedJsonChars ?? "unknown"} observed JSON chars`,
      `  Direct at hook  ${tools.observed ? `${tools.observed.length}: ${tools.observed.join(", ")}` : "unavailable"}`,
    );
  if (show("cache"))
    lines.push(
      "",
      "CACHE · reported tokens",
      ...(cache?.map(
        (row, i) =>
          `  ${i === cache.length - 1 ? "Latest" : "Previous"}  prompt ${row.prompt ?? "unknown"} · read ${row.read ?? "unknown"} · write ${row.write ?? "unknown"}${row.delta === null ? "" : ` · prompt delta ${row.delta}`}`,
      ) ?? ["  unavailable"]),
    );
  if (show("changes"))
    lines.push(
      "",
      "CHANGES · previous hook comparison, not cache attribution",
      ...(changes
        ? [
            ...(["model", "system", "tools"] as const).map(
              (key) => `  ${key}  ${changes[key] ? "changed" : "unchanged"}`,
            ),
            ...(changes.added.length ? [`  Added  ${changes.added.join(", ")}`] : []),
            ...(changes.removed.length ? [`  Removed  ${changes.removed.join(", ")}`] : []),
          ]
        : ["  unavailable"]),
    );
  return lines.join("\n");
}

export function parseInspect(rawArgs: string[], environmentID?: string) {
  const usage = {
    error: `usage: vvoc inspect [sessionID] [--json] [--section ${sections.join("|")} | --section history [--top 1..50] | --tree [--group-by agent|model|provider]] or vvoc inspect diff [sessionID] [--json]`,
  };
  let explicit: string | undefined;
  let section: Section | "history" | undefined;
  let top: number | undefined;
  let tree = false;
  let groupBy: TreeGroup | undefined;
  let json = false;
  let diff = false;
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (arg === "--json" && !json) json = true;
    else if (arg === "diff" && !diff && explicit === undefined) diff = true;
    else if (arg === "--tree" && !tree) tree = true;
    else if ((arg === "--group-by" || arg.startsWith("--group-by=")) && !groupBy) {
      const value = arg === "--group-by" ? rawArgs[++i] : arg.slice("--group-by=".length);
      if (value !== "agent" && value !== "provider" && value !== "model") return usage;
      groupBy = value;
    } else if ((arg === "--top" || arg.startsWith("--top=")) && top === undefined) {
      const value = arg === "--top" ? rawArgs[++i] : arg.slice(6);
      if (!value || !/^(?:[1-9]|[1-4]\d|50)$/.test(value)) return usage;
      top = Number(value);
    } else if ((arg === "--section" || arg.startsWith("--section=")) && section === undefined) {
      const value = arg === "--section" ? rawArgs[++i] : arg.slice(10);
      section = value === "history" ? "history" : sections.find((s) => s === value);
      if (!section) return usage;
    } else if (!arg.startsWith("-") && explicit === undefined) explicit = arg;
    else return usage;
  }
  if (
    (diff && (tree || section)) ||
    (tree && section) ||
    (groupBy && !tree) ||
    (top !== undefined && section !== "history")
  )
    return usage;
  const sessionID = explicit ?? environmentID;
  if (!diagnosticSessionID(sessionID))
    return { error: "pass a session ID or set OPENCODE_SESSION_ID." };
  return { sessionID, section, top: top ?? 10, tree, json, diff, groupBy };
}

export default defineCommand({
  meta: {
    name: "inspect",
    description: "Inspect a running session or compare steps with inspect diff [sessionID].",
  },
  args: {
    sessionID: {
      type: "positional",
      required: false,
      description: "Defaults to OPENCODE_SESSION_ID.",
    },
    json: { type: "boolean", description: "Print one JSON v1 report." },
    section: { type: "string", description: `Only show ${sections.join(", ")}, history.` },
    top: { type: "string", description: "History ranking limit (1–50, default 10)." },
    tree: {
      type: "boolean",
      description: "Show reported usage of the selected session and its descendants.",
    },
    "group-by": {
      type: "string",
      description: "With --tree, group local analytics steps by agent, model or provider.",
    },
  },
  async run({ rawArgs }) {
    const fail = (message: string) => {
      console.error(`vvoc inspect: ${message}`);
      process.exitCode = 1;
    };
    const args = parseInspect(rawArgs, process.env.OPENCODE_SESSION_ID);
    if ("error" in args) return fail(args.error);
    const { sessionID, section } = args;
    const client = await acquireSessionClient().catch(() => undefined);
    if (!client) return fail("no supported running OpenCode service found.");
    if (args.diff) {
      const session = await client.session
        .get({ sessionID }, { signal: AbortSignal.timeout(15000) })
        .catch(() => undefined);
      if (session?.id !== sessionID) return fail("session unavailable.");
      const hook = await inspectCatalog(client, session, AbortSignal.timeout(15000));
      const diff = await readContextDiff(client, sessionID, hook?.request?.changes).catch(
        () => undefined,
      );
      if (!diff) return fail("context comparison unavailable.");
      console.log(
        args.json
          ? JSON.stringify({ version: 1, sessionID, diff })
          : `Session  ${sessionID}\n${formatContextDiff(diff)}`,
      );
      return;
    }
    if (section === "history") {
      const history = await readContextHistory(client, sessionID, args.top).catch(() => undefined);
      if (!history) return fail("active tool history unavailable.");
      console.log(
        args.json
          ? JSON.stringify({ version: 1, sessionID, history })
          : `Session  ${sessionID}\n${formatContextHistory(history)}`,
      );
      return;
    }
    if (args.tree) {
      const tree = await readSessionTree(client, sessionID, args.groupBy).catch(() => undefined);
      if (!tree) return fail("session tree unavailable.");
      console.log(
        args.json
          ? JSON.stringify({ version: 1, sessionID, tree })
          : `Session  ${sessionID}\n${formatSessionTree(tree)}`,
      );
      return;
    }
    const report = await inspectSession(client, sessionID).catch(() => undefined);
    if (!report) return fail("session or context unavailable. Check the ID and running service.");
    const { version, model, observation } = report;
    console.log(
      args.json
        ? JSON.stringify(
            section
              ? { version, sessionID, model, observation, [section]: report[section] }
              : report,
          )
        : render(report, section),
    );
  },
});
// END_BLOCK_OUTPUT
