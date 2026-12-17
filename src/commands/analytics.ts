import { defineCommand } from "citty";
import { sessions, path, decisionsCommand, compactions } from "./history.js";
import { readAnalyticsRecords } from "../lib/analytics/store.js";
import {
  computeGroupedMetrics,
  filterUsageRecords,
  formatHitRate,
  formatTokenCount,
  parseSinceUntil,
} from "../lib/analytics/metrics.js";
import type { AnalyticsGroupKey, GroupedMetrics, UsageRecord } from "../lib/analytics/types.js";

export const GROUP_BY_VALUES: AnalyticsGroupKey[] = [
  "session",
  "day",
  "week",
  "month",
  "model",
  "provider",
  "project",
  "vvoc",
  "opencode",
];

export const ORDER_VALUES = ["date", "steps", "hit-rate"] as const;

export type CacheHitRateRow = {
  group: string;
  steps: number;
  eligibleSteps: number;
  coverage: number;
  hitRate: number | null;
  cacheRead: number;
  cacheWrite: number;
  input: number;
  output: number;
  reasoning: number;
};

/** Orders groups: date desc (default), steps desc, or hit-rate desc with null lowest. */
export function orderGroups(groups: GroupedMetrics[], order: string): GroupedMetrics[] {
  const sorted = [...groups];
  if (order === "steps") {
    sorted.sort((a, b) => b.steps - a.steps);
  } else if (order === "hit-rate") {
    sorted.sort((a, b) => (b.hitRate ?? -1) - (a.hitRate ?? -1));
  } else {
    sorted.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
  }
  return sorted;
}

/** Projects grouped metrics into JSON/table rows, labeling session groups with known titles. */
export function buildCacheHitRateRows(
  groups: GroupedMetrics[],
  groupBy: AnalyticsGroupKey,
  sessionTitles: Map<string, string>,
): CacheHitRateRow[] {
  return groups.map((group) => ({
    group: groupBy === "session" ? sessionDisplayLabel(group.key, sessionTitles) : group.key,
    steps: group.steps,
    eligibleSteps: group.eligibleSteps,
    coverage: group.coverage,
    hitRate: group.hitRate,
    cacheRead: group.cacheRead,
    cacheWrite: group.cacheWrite,
    input: group.input,
    output: group.output,
    reasoning: group.reasoning,
  }));
}

/** Session display label: latest known title plus a short session id. */
export function sessionDisplayLabel(sessionID: string, titles: Map<string, string>): string {
  const title = titles.get(sessionID);
  const short = sessionID.slice(0, 8);
  return title ? `${title} ${short}` : short;
}

/** Renders cache hit rate rows as a padded ASCII table. */
export function renderCacheHitRateTable(rows: CacheHitRateRow[]): string {
  const header = [
    "GROUP",
    "STEPS",
    "COVERAGE",
    "HIT-RATE",
    "CACHE-READ",
    "CACHE-WRITE",
    "FRESH-IN",
  ];
  const lines = rows.map((row) => [
    row.group,
    String(row.steps),
    row.coverage.toFixed(2),
    formatHitRate(row.hitRate),
    formatTokenCount(row.cacheRead),
    formatTokenCount(row.cacheWrite),
    formatTokenCount(row.input),
  ]);
  const widths = header.map((_, index) =>
    Math.max(header[index].length, ...lines.map((line) => line[index].length)),
  );
  const render = (cells: string[]) =>
    cells
      .map((cell, index) => cell.padEnd(widths[index]))
      .join("  ")
      .trimEnd();

  return [render(header), ...lines.map(render)].join("\n");
}

export const cacheHitRateCommand = defineCommand({
  meta: {
    name: "cache-hit-rate",
    description: "Aggregate cache hit rate from local OpenCode assistant and compaction messages.",
  },
  args: {
    since: {
      type: "string",
      description: "Include records from this date: Nd/Nw/Nm relative or absolute YYYY-MM-DD.",
    },
    until: {
      type: "string",
      description: "Include records up to this inclusive date (YYYY-MM-DD).",
    },
    "group-by": {
      type: "string",
      default: "day",
      description: `Grouping key: ${GROUP_BY_VALUES.join(", ")}. vvoc uses the prompt admission marker or unknown; opencode uses the session version, not a per-step runtime version.`,
    },
    project: {
      type: "string",
      description: "Case-insensitive project directory substring filter.",
    },
    limit: {
      type: "string",
      description: "Maximum number of rendered groups (default 30).",
    },
    order: {
      type: "string",
      default: "date",
      description: `Row ordering: ${ORDER_VALUES.join(", ")}.`,
    },
    json: {
      type: "boolean",
      default: false,
      description: "Print machine-readable JSON instead of a table.",
    },
  },
  async run({ args }) {
    const groupBy = String(args["group-by"] ?? "day");
    if (!GROUP_BY_VALUES.includes(groupBy as AnalyticsGroupKey)) {
      console.error(
        `Invalid --group-by value: ${groupBy} (expected one of ${GROUP_BY_VALUES.join(", ")})`,
      );
      process.exitCode = 1;
      return;
    }
    const order = String(args.order ?? "date");
    if (!(ORDER_VALUES as readonly string[]).includes(order)) {
      console.error(`Invalid --order value: ${order} (expected one of ${ORDER_VALUES.join(", ")})`);
      process.exitCode = 1;
      return;
    }
    const now = new Date();
    const since = parseSinceUntil(args.since === undefined ? undefined : String(args.since), now);
    if (since === null) {
      console.error(
        `Invalid --since value: ${String(args.since)} (expected Nd/Nw/Nm or YYYY-MM-DD)`,
      );
      process.exitCode = 1;
      return;
    }
    const until = parseSinceUntil(args.until === undefined ? undefined : String(args.until), now);
    if (until === null) {
      console.error(
        `Invalid --until value: ${String(args.until)} (expected YYYY-MM-DD or a relative form)`,
      );
      process.exitCode = 1;
      return;
    }

    const dataHomeOverride = resolveAnalyticsDataHomeOverride();
    let records;
    try {
      records = await readAnalyticsRecords({
        dataHomeOverride,
        since,
        until,
        includeTitles: groupBy === "session",
        includeVersion: groupBy === "vvoc",
      });
    } catch {
      console.error(
        "Cannot read the local OpenCode 2.x usage database. Check the selected data home, permissions and schema.",
      );
      process.exitCode = 1;
      return;
    }
    const usage: UsageRecord[] = [];
    const sessionTitles = new Map<string, string>();
    for (const record of records) {
      if (record.kind === "usage") usage.push(record);
      else if (groupBy === "session") sessionTitles.set(record.sessionID, record.title);
    }
    const filtered = filterUsageRecords(usage, {
      since,
      until,
      project: args.project === undefined ? undefined : String(args.project),
    });
    const parsedLimit = Number.parseInt(String(args.limit ?? "30"), 10);
    const limit = Math.max(1, Number.isFinite(parsedLimit) ? parsedLimit : 30);
    const ordered = orderGroups(
      computeGroupedMetrics(filtered, groupBy as AnalyticsGroupKey),
      order,
    ).slice(0, limit);
    const rows = buildCacheHitRateRows(ordered, groupBy as AnalyticsGroupKey, sessionTitles);

    if (args.json === true) {
      console.log(JSON.stringify(rows, null, 2));
      return;
    }
    if (rows.length === 0) {
      console.log("No analytics records matched the given filters.");
      return;
    }
    console.log(renderCacheHitRateTable(rows));
  },
});

export default defineCommand({
  meta: {
    name: "analytics",
    description: "Inspect OpenCode history and usage. Only decisions requests inference.",
  },
  subCommands: {
    decisions: decisionsCommand(),
    sessions,
    compactions,
    path,
    "cache-hit-rate": cacheHitRateCommand,
  },
});

/** Resolves the VVOC_ANALYTICS_DATA_HOME data-home override for tests and sandboxes. */
function resolveAnalyticsDataHomeOverride(): string | undefined {
  const value = process.env.VVOC_ANALYTICS_DATA_HOME;
  return value && value.trim() ? value.trim() : undefined;
}
