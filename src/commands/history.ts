import { defineCommand } from "citty";
import { parseArgs } from "node:util";
import { readCompactions, type Scope } from "../lib/analytics/compactions.js";
import { decisions } from "../lib/analytics/decisions.js";
import type { VvocConfigSnapshot } from "../lib/config-layers.js";
import { resolveSecretsRedactionRuntimeConfig } from "../plugins/secrets-redaction/config.js";
import { redactText } from "../plugins/secrets-redaction/engine.js";
import { buildPatternSet } from "../plugins/secrets-redaction/patterns.js";
import { PlaceholderSession } from "../plugins/secrets-redaction/session.js";
import { acquireSessionClient } from "./session.js";
import { readHistory } from "../lib/analytics/history.js";
import { analyticsPath, checkoutRoot } from "../lib/analytics/project.js";

const common = {
  json: { type: "boolean", description: "Print JSON (already the default)." },
  since: { type: "string", description: "First UTC date, YYYY-MM-DD (default: last 7 days)." },
  "before-ms": {
    type: "string",
    description: "Exclusive cutoff in epoch milliseconds. Reuse since and beforeMs across pages.",
  },
} as const;

function integer(
  value: string | undefined,
  fallback: number,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
) {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(n) || n < min || n > max) throw new Error();
  return n;
}

function interval(args: { since?: string; "before-ms"?: string }) {
  const beforeMs = integer(args["before-ms"], Date.now(), 1, 253402300799999);
  const since =
    args.since ?? new Date(Math.max(0, beforeMs - 6 * 86400000)).toISOString().slice(0, 10);
  if (
    !/^\d{4}-\d\d-\d\d$/.test(since) ||
    new Date(since).toISOString().slice(0, 10) !== since ||
    Date.parse(since) >= beforeMs
  )
    throw new Error();
  return { since, beforeMs };
}

function history(args: { since?: string; "before-ms"?: string }) {
  const window = interval(args);
  return readHistory(checkoutRoot(), {
    ...window,
    uncertainCaller: args["before-ms"] ? undefined : process.env.OPENCODE_SESSION_ID,
  });
}

function pagination(args: { offset?: string; "page-size"?: string }) {
  return {
    offset: integer(args.offset, 0),
    size: integer(args["page-size"], 100, 1, 500),
  };
}

const compactionArgs = {
  ...common,
  session: { type: "string", description: "Only this local session, even if moved or forked." },
  "all-projects": {
    type: "boolean",
    description: "All local projects instead of the current checkout.",
  },
  offset: { type: "string", description: "Skip this many attempts (default 0)." },
  "page-size": { type: "string", description: "1–500 attempts (default 100)." },
} as const;

export const compactions = defineCommand({
  meta: {
    name: "compactions",
    description:
      "Compare recorded inputs around checkpoints. Local JSON, last seven UTC dates by default.",
  },
  args: compactionArgs,
  run({ rawArgs }) {
    try {
      // Citty accepts unknown flags; never turn a misspelled selector into a wider query.
      const { values: args, tokens } = parseArgs({
        args: rawArgs,
        options: compactionArgs,
        strict: true,
        tokens: true,
      });
      const names = tokens.flatMap((t) => (t.kind === "option" ? [t.name] : []));
      if (new Set(names).size !== names.length) throw new Error();
      if (args.session !== undefined && (!args.session.trim() || args["all-projects"]))
        throw new Error();
      const window = interval(args);
      const { offset, size } = pagination(args);
      const scope: Scope = args.session
        ? { kind: "session", sessionID: args.session }
        : args["all-projects"]
          ? { kind: "all-projects" }
          : { kind: "checkout", checkout: checkoutRoot() };
      const report = readCompactions(scope, window, offset, size);
      console.log(JSON.stringify(report));
      if (report.reason) process.exitCode = 1;
    } catch {
      console.error(
        "Expected a checkout or one scope selector, valid UTC interval and pagination. See vvoc analytics compactions --help.",
      );
      process.exitCode = 1;
    }
  },
});

function invalid() {
  console.error("Expected a Git checkout, valid UTC interval and valid pagination.");
  process.exitCode = 1;
}

export const sessions = defineCommand({
  meta: {
    name: "sessions",
    description: "List local activity and candidate counts for this checkout. No model calls.",
  },
  args: {
    ...common,
    offset: {
      type: "string",
      description: "Skip this many episodes. Use nextOffset for the next page.",
    },
    "page-size": { type: "string", description: "1–500 episodes (default 100)." },
  },
  run({ args }) {
    try {
      const { offset, size } = pagination(args);
      const { report, items } = history(args);
      const stop = offset + size;
      console.log(
        JSON.stringify({
          ...report,
          total: items.length,
          offset,
          nextOffset: stop < items.length ? stop : null,
          items: items.slice(offset, stop),
        }),
      );
      if (report.reason) process.exitCode = 1;
    } catch {
      invalid();
    }
  },
});

export function protection(loaded: VvocConfigSnapshot) {
  const { config } = resolveSecretsRedactionRuntimeConfig(loaded);
  const patterns = buildPatternSet(config.patterns);
  const { builtin, regex, keywords } = config.patterns;
  if (
    !patterns.rules.length ||
    patterns.rules.length !== builtin.length + regex.length + keywords.length
  )
    throw new Error();
  const session = new PlaceholderSession({ ...config, prefix: "__VVOC_SECRET_" });
  return (text: string) => redactText(text, patterns, session).text;
}

export function decisionsCommand(acquire = acquireSessionClient) {
  return defineCommand({
    meta: {
      name: "decisions",
      description:
        "Rank possible requests for your input. May send masked history to another provider and incur charges.",
    },
    args: common,
    async run({ args }) {
      try {
        const result = await decisions(history(args), { acquire, protection });
        console.log(JSON.stringify(result));
        if (result.status === "unavailable" || result.reason === "invalid-config")
          process.exitCode = 1;
      } catch {
        invalid();
      }
    },
  });
}

export const path = defineCommand({
  meta: { name: "path", description: "Print the project research directory without creating it." },
  run() {
    try {
      console.log(analyticsPath(checkoutRoot()));
    } catch {
      invalid();
    }
  },
});
