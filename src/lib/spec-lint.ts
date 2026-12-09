// FILE: src/lib/spec-lint.ts
// VERSION: 1.3.0
// START_MODULE_CONTRACT
//   PURPOSE: Public re-export barrel for the strict .vvoc spec-package XML linter.
//   SCOPE: Re-export the complete public API over the zone modules in src/lib/spec-lint/ (parser, spec-rules, plan-rules, cross-file-rules, lint) plus the declared-scope-path vocabulary re-export, so every ../lib/spec-lint.js and ./spec-lint.js import keeps resolving unchanged under moduleResolution NodeNext. Retired tracked-execution plans are reported by the plan-boundary diagnostic, not by a delegated extraction API.
//   DEPENDS: [src/lib/spec-lint/parser.ts, src/lib/spec-lint/spec-rules.ts, src/lib/spec-lint/plan-rules.ts, src/lib/spec-lint/cross-file-rules.ts, src/lib/spec-lint/lint.ts]
//   LINKS: [M-SPEC-LINT, M-PLUGIN-SPEC-GUARD, M-CLI-COMMANDS]
//   ROLE: BARREL
//   MAP_MODE: SUMMARY
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   LINT_VERSION, SpecLintArtifactKind, SpecLintSeverity, SpecLintFinding, SpecLintVerdict, SpecLintArtifactInput, SpecLintOptions, parseSpecXml, isSpecArchivePath, detectSpecArtifactKind, lintSpecArtifacts - Public linter API owned by the zone modules.
//   DeclaredScopePathResult, normalizeDeclaredScopePath - Declared scope-path vocabulary re-export for existing consumers.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-REMOVE-WORKFLOW-PLUGIN - Removed the delegated-extraction re-export and the workflow-contract delegated vocabulary; the declared-scope-path normalizer now lives in the parser zone and LINT_VERSION advanced with the rule changes.]
//   PREVIOUS: [C-SPEC-LINT-RULES-SPLIT-R1 - Replaced the 1766-line monolith body with a re-export-only barrel over zone modules; the public API and every consumer import are unchanged and LINT_VERSION stays 2.]
// END_CHANGE_SUMMARY

export { normalizeDeclaredScopePath, type DeclaredScopePathResult } from "./spec-lint/parser.js";

export {
  LINT_VERSION,
  parseSpecXml,
  isSpecArchivePath,
  detectSpecArtifactKind,
} from "./spec-lint/parser.js";
export type {
  SpecLintArtifactKind,
  SpecLintSeverity,
  SpecLintFinding,
  SpecLintVerdict,
  SpecLintArtifactInput,
  SpecLintOptions,
} from "./spec-lint/parser.js";

export { lintSpecArtifacts } from "./spec-lint/lint.js";
