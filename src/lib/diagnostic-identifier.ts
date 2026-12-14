const credential =
  /(?:^|[_.+-])(?:sk-|gh[pousr]_|github_pat_|glpat-|npm_|AKIA|ASIA|xox[baprs]-|eyJ|AIza|hf_|pypi-)/i;

export function diagnosticSessionID(value: unknown): value is string {
  return (
    typeof value === "string" && /^ses_[A-Za-z0-9_-]{1,156}$/.test(value) && !credential.test(value)
  );
}

export function diagnosticIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_][a-zA-Z0-9_.+-]{0,95}$/.test(value) &&
    !credential.test(value)
  );
}

export function diagnosticModelID(value: unknown): value is string {
  return (
    typeof value === "string" && value.length <= 160 && value.split("/").every(diagnosticIdentifier)
  );
}
