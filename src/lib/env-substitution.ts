/** Result of placeholder substitution. Missing names never include env values. */
export type EnvPlaceholderResolution = {
  /** Value with every ${VAR} occurrence replaced; unset or empty variables become empty strings. */
  value: string;
  /** Referenced variable names that are unset or empty, in first-reference order, deduplicated. */
  missing: string[];
};

/**
 * Substitute every ${VAR} occurrence in value from env.
 * Variables that are unset or set to an empty string substitute as empty strings and are
 * reported by name so callers can emit credential-safe diagnostics.
 * Strings without placeholders are returned unchanged.
 */
export function resolveEnvPlaceholders(
  value: string,
  env: NodeJS.ProcessEnv,
): EnvPlaceholderResolution {
  const missing: string[] = [];
  const seen = new Set<string>();
  const substituted = value.replace(/\$\{([^}]+)\}/g, (_, varName: string) => {
    const replacement = env[varName];
    if (replacement === undefined || replacement === "") {
      if (!seen.has(varName)) {
        seen.add(varName);
        missing.push(varName);
      }
      return "";
    }
    return replacement;
  });
  return { value: substituted, missing };
}

/** String-only convenience wrapper around resolveEnvPlaceholders. */
export function substituteEnvVars(value: string, env: NodeJS.ProcessEnv): string {
  return resolveEnvPlaceholders(value, env).value;
}
