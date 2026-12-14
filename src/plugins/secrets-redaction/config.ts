import {
  loadVvocConfig,
  resolveVvocConfigSource,
  type VvocConfigSnapshot,
} from "../../lib/config-layers.js";
import { substituteEnvVars } from "../../lib/env-substitution.js";
import {
  createDefaultSecretsRedactionConfig,
  type SecretsRedactionConfig,
  type VvocConfig,
} from "../../lib/vvoc-config.js";
import { generateFallbackSecret } from "./session.js";

export type { SecretsRedactionConfig };

export const DEFAULT_CONFIG: SecretsRedactionConfig = createDefaultSecretsRedactionConfig();

/**
 * Exact-value keyword rules for configured web apiKey fields with ${VAR} placeholders
 * resolved from env. Canonical environment credentials are excluded because they never
 * appear in config. Values that resolve to an empty string are skipped. The generated
 * rules are case-sensitive: an exact configured credential value must match verbatim.
 */
export function webApiKeyKeywordRules(
  config: VvocConfig,
  env: NodeJS.ProcessEnv = process.env,
): Array<{ value: string; category: "WEB_API_KEY"; caseSensitive: boolean }> {
  const rules: Array<{ value: string; category: "WEB_API_KEY"; caseSensitive: boolean }> = [];
  const seen = new Set<string>();
  for (const rawValue of [config.web?.search?.apiKey, config.web?.fetch?.apiKey]) {
    if (typeof rawValue !== "string" || rawValue.length === 0) {
      continue;
    }
    const value = substituteEnvVars(rawValue, env);
    if (value.length === 0 || seen.has(value)) {
      continue;
    }
    seen.add(value);
    rules.push({ value, category: "WEB_API_KEY", caseSensitive: true });
  }
  return rules;
}

export async function getConfigCandidates(directory: string): Promise<string[]> {
  const source = await resolveVvocConfigSource({
    scope: "effective",
    cwd: directory,
    allowDefault: false,
  });
  return source.path ? [source.path] : [];
}

export function resolveSecretsRedactionRuntimeConfig(
  loaded: Pick<VvocConfigSnapshot, "config" | "source" | "warnings">,
  env: NodeJS.ProcessEnv = process.env,
): {
  config: SecretsRedactionConfig;
  path: string | null;
  warnings: string[];
} {
  const warnings = [...loaded.warnings];
  let finalSecret = substituteEnvVars(loaded.config.secretsRedaction.secret, env);
  const configured = loaded.config.secretsRedaction;
  const keywordValues = new Set(configured.patterns.keywords.map((rule) => rule.value));
  const webKeywords = webApiKeyKeywordRules(loaded.config, env).filter(
    (rule) => !keywordValues.has(rule.value),
  );
  const configWithWebKeys: SecretsRedactionConfig = {
    ...configured,
    patterns: {
      ...configured.patterns,
      keywords: [...configured.patterns.keywords, ...webKeywords],
    },
  };

  if (!finalSecret) {
    finalSecret = generateFallbackSecret();
    warnings.push(
      `No VVOC_SECRET env var set - using random fallback secret. Secrets will not be reversible across restarts.`,
    );
  }

  if (loaded.source.kind !== "default") {
    return {
      config: { ...configWithWebKeys, secret: finalSecret },
      path: loaded.source.path ?? null,
      warnings,
    };
  }

  warnings.push(`No vvoc config found - using secrets-redaction defaults with a random secret.`);

  return {
    config: { ...configWithWebKeys, secret: finalSecret },
    path: null,
    warnings,
  };
}

export async function loadConfig(
  directory: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{
  config: SecretsRedactionConfig;
  path: string | null;
  warnings: string[];
}> {
  return resolveSecretsRedactionRuntimeConfig(await loadVvocConfig({ cwd: directory }), env);
}
