import { basename, dirname } from "node:path";
import type { ConfigSource, VvocConfigSnapshot } from "../../lib/config-layers.js";
import { resolveEnvPlaceholders } from "../../lib/env-substitution.js";
import { DEFAULT_FETCH_PROVIDER, DEFAULT_SEARCH_PROVIDER } from "../../lib/plugin-defaults.js";
import type { VvocWebConfig, VvocWebRegion } from "../../lib/vvoc-config.js";

/** A resolved credential. The value must never be logged or printed. */
export type WebProviderCredential = {
  value: string;
  source: "env" | "config";
};

export type ResolvedWebSearchConfig =
  | {
      provider: "exa" | "brave" | "deepseek";
      envVar: "EXA_API_KEY" | "BRAVE_API_KEY" | "DEEPSEEK_API_KEY";
      configField: "web.search.apiKey";
      credential?: WebProviderCredential;
    }
  | {
      provider: "zai";
      region: VvocWebRegion;
      envVar: "ZAI_API_KEY";
      configField: "web.search.apiKey";
      credential?: WebProviderCredential;
    };

export type ResolvedWebFetchConfig = {
  provider: "native" | "spider" | "zai" | "deepseek";
  region?: VvocWebRegion;
  envVar?: "SPIDER_API_KEY" | "ZAI_API_KEY" | "DEEPSEEK_API_KEY";
  configField?: "web.fetch.apiKey";
  credential?: WebProviderCredential;
};

export type ResolvedWebConfig = {
  search: ResolvedWebSearchConfig;
  fetch: ResolvedWebFetchConfig;
  /** Non-fatal diagnostics safe to display; never contain key values. */
  warnings: string[];
};

/** Injectable command runner for testability. Returns the process exit status. */
export type CommandRunner = (cmd: string[], cwd: string) => { status: number };

const SEARCH_ENV_VARS = {
  exa: "EXA_API_KEY",
  brave: "BRAVE_API_KEY",
  zai: "ZAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
} as const;

const FETCH_ENV_VARS = {
  spider: "SPIDER_API_KEY",
  zai: "ZAI_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
} as const;

/**
 * Resolve one credential with canonical-env-over-config precedence.
 * Config values support ${VAR} placeholders resolved from env; placeholders referencing
 * unset or empty variables produce a value-free warning naming the config field and the
 * missing variable names. A config value that substitutes to an empty string yields no
 * credential. The warning never contains credential values.
 */
function resolveCredential(
  envValue: string | undefined,
  configValue: string | undefined,
  env: NodeJS.ProcessEnv,
  configField: string,
): { credential?: WebProviderCredential; warning?: string } {
  if (typeof envValue === "string" && envValue.length > 0) {
    return { credential: { value: envValue, source: "env" } };
  }
  if (typeof configValue !== "string" || configValue.length === 0) {
    return {};
  }
  const resolved = resolveEnvPlaceholders(configValue, env);
  if (resolved.missing.length > 0) {
    return {
      credential:
        resolved.value.length > 0 ? { value: resolved.value, source: "config" } : undefined,
      warning:
        `${configField} references unset or empty environment variable(s): ` +
        `${resolved.missing.join(", ")}; set them in the OpenCode process environment ` +
        "or provide a literal apiKey",
    };
  }
  if (resolved.value.length === 0) {
    return {};
  }
  return { credential: { value: resolved.value, source: "config" } };
}

function requireZaiRegion(value: unknown, field: string): VvocWebRegion {
  if (value === "international" || value === "china") {
    return value;
  }
  throw new Error(`${field} is required when provider is zai`);
}

export function resolveWebRuntimeConfig(
  loaded: Pick<VvocConfigSnapshot, "config" | "source" | "warnings">,
  env: NodeJS.ProcessEnv = process.env,
): ResolvedWebConfig {
  const web: VvocWebConfig | undefined = loaded.config.web;
  const searchProvider = web?.search?.provider ?? DEFAULT_SEARCH_PROVIDER;
  const fetchProvider = web?.fetch?.provider ?? DEFAULT_FETCH_PROVIDER;
  const warnings: string[] = [...loaded.warnings];

  const searchCredential = resolveCredential(
    env[SEARCH_ENV_VARS[searchProvider]],
    web?.search?.apiKey,
    env,
    "web.search.apiKey",
  );
  if (searchCredential.warning) {
    warnings.push(searchCredential.warning);
  }

  const search: ResolvedWebSearchConfig =
    searchProvider === "zai"
      ? {
          provider: "zai",
          region: requireZaiRegion(web?.search?.region, "web.search.region"),
          envVar: "ZAI_API_KEY",
          configField: "web.search.apiKey",
          credential: searchCredential.credential,
        }
      : {
          provider: searchProvider,
          envVar: SEARCH_ENV_VARS[searchProvider],
          configField: "web.search.apiKey",
          credential: searchCredential.credential,
        };

  const fetchCredential =
    fetchProvider === "native"
      ? {}
      : resolveCredential(
          env[FETCH_ENV_VARS[fetchProvider]],
          web?.fetch?.apiKey,
          env,
          "web.fetch.apiKey",
        );
  if (fetchCredential.warning) {
    warnings.push(fetchCredential.warning);
  }

  const fetch: ResolvedWebFetchConfig =
    fetchProvider === "zai"
      ? {
          provider: "zai",
          region: requireZaiRegion(web?.fetch?.region, "web.fetch.region"),
          envVar: "ZAI_API_KEY",
          configField: "web.fetch.apiKey",
          credential: fetchCredential.credential,
        }
      : fetchProvider === "spider"
        ? {
            provider: "spider",
            envVar: "SPIDER_API_KEY",
            configField: "web.fetch.apiKey",
            credential: fetchCredential.credential,
          }
        : fetchProvider === "deepseek"
          ? {
              provider: "deepseek",
              envVar: "DEEPSEEK_API_KEY",
              configField: "web.fetch.apiKey",
              credential: fetchCredential.credential,
            }
          : { provider: "native" };

  return { search, fetch, warnings };
}

function defaultCommandRunner(cmd: string[], cwd: string): { status: number } {
  try {
    const proc = Bun.spawnSync(cmd, { cwd, stdout: "ignore", stderr: "ignore" });
    return { status: proc.exitCode };
  } catch {
    return { status: 1 };
  }
}

/**
 * Best-effort warning when a project-layer vvoc config file that stores an apiKey is tracked by git.
 * Returns a warning that names the file, or undefined when there is nothing to warn about.
 * Never includes the key value. Git failures are swallowed and produce no warning.
 */
export function warnIfSecretBearingProjectConfigTracked(
  input: Pick<VvocConfigSnapshot, "config" | "source">,
  run: CommandRunner = defaultCommandRunner,
): string | undefined {
  const source: ConfigSource = input.source;
  if (source.kind !== "project") {
    return undefined;
  }
  const hasApiKey = Boolean(input.config.web?.search?.apiKey || input.config.web?.fetch?.apiKey);
  if (!hasApiKey) {
    return undefined;
  }
  const configPath = source.path;
  if (!configPath) {
    return undefined;
  }

  let status = 1;
  try {
    status = run(
      ["git", "ls-files", "--error-unmatch", basename(configPath)],
      dirname(configPath),
    ).status;
  } catch {
    return undefined;
  }
  if (status !== 0) {
    return undefined;
  }

  return (
    `vvoc config ${configPath} stores a web apiKey and is tracked by git; ` +
    "consider moving the key to the global layer or an environment variable."
  );
}
