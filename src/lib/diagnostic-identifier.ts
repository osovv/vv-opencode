// FILE: src/lib/diagnostic-identifier.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Share conservative identifier validation for session diagnostics.
//   SCOPE: Reject control characters, path traversal, free text and common credential shapes. Not a classifier for arbitrary text.
//   DEPENDS: [none]
//   LINKS: [M-CLI-COMMANDS, V-M-CLI-COMMANDS]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   diagnosticSessionID - Check caller-selected session IDs before traversal or disclosure.
//   diagnosticIdentifier - Accept one display-safe native identifier component.
//   diagnosticModelID - Permit bounded provider model names with safe slash-separated components.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-SESSION-DIAGNOSTICS T-004 - Apply one display policy to tree and explanation.]
// END_CHANGE_SUMMARY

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
