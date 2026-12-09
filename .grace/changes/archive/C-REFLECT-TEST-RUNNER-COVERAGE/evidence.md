# C-REFLECT-TEST-RUNNER-COVERAGE evidence

Date: 2026-12-09
Baseline: `bed4c52` (`@osovv/vv-opencode` 2.13.0)

## Regression matrix

The shipped `TEST_COMMAND_RE` was imported from
`templates/skills/vv-reflect/references/session-graph.py` and applied to the
command strings appended to the fixture root by the new test.

Counted (20):

- `make verify ARGS=all`
- `make test`
- `make check`
- `make -C backend test`
- `make -j8 test`
- `dotnet test`
- `dotnet format --verify-no-changes`
- `mvn -q verify`
- `mvn clean verify`
- `mvn clean test`
- `mvn integration-test`
- `./mvnw test`
- `./gradlew --quiet test`
- `./gradlew clean test`
- `./gradlew :app:test`
- `./gradlew testDebugUnitTest`
- `gradle check`
- `python -m unittest discover -s scripts/tests`
- `python3 -m unittest discover -s scripts/tests`
- `python3.12 -m unittest discover -s scripts/tests`

Not counted (19):

- `make build`
- `make verify-something`
- `make doctor`
- `make build TEST=1`
- `dotnet build`
- `mvn package`
- `mvn -q package -DskipTests`
- `mvn test-compile`
- `mvn -Dtest=Foo package`
- `gradle build`
- `gradle checkstyleMain`
- `./gradlew build --tests com.example.Foo`
- `cat Makefile | grep test`
- `cat tsconfig.json`
- `grep linter README.md`
- `npm run linting`
- `grep -r typechecking src`
- `bun testcase`
- `go testdata`

The fixture root reports `tool_calls=25` and `test_runs=23` after the counted
batch, and `tool_calls=44` with `test_runs` unchanged at 23 after the
not-counted batch: the original 5 tool calls and 3 `bun test` runs, plus 20
counted gate commands and 19 commands that must not count, asserted in two
separate extractor runs. The whole classifier closes on a word boundary, so
suffixed runner names and file names (`npm run linting`, `cat tsconfig.json`,
`grep linter README.md`, `bun testcase`, `go testdata`) stay out, and the make
branch rejects variable assignments (`make build TEST=1`); the classifier was
also compared alternative-by-alternative against the pre-change pattern on a
30-command JavaScript, Go, Cargo, pytest and linter battery with zero behavior
differences.

## Fresh checks

- `bun test src/lib/session-graph.test.ts`: 14 pass, 0 fail.
- `bun test src/lib/managed-skills.test.ts src/lib/opencode.test.ts`: 106 pass, 0 fail.
- `bun run check`: exit 0, 2028 pass, 5 skip, 0 fail.
- `bun run pack:check`: exit 0.
- `grace lint --path .`: 0 errors, 0 warnings.

All four commands above were executed fresh by the final assertion gate on the
final content (log directory `2026-12-09T21-06-50_C-REFLECT-TEST-RUNNER-COVERAGE`).

Note: `python3 -m py_compile` writes `__pycache__/` beside the shipped reference
and the managed-skill grammar gate rejects nested reference directories. Use
`ast.parse` (or `PYTHONPYCACHEPREFIX` outside the repository) for a syntax check.

## GRACE gates

- `grace lint --path . --assertions current` (active-baseline preflight) and the selected
  baseline gate: 0 errors, 0 warnings, run before the observed writes.
- `grace lint --path . --change C-REFLECT-TEST-RUNNER-COVERAGE --assertions target --run-commands`:
  4/4 commands passed (total 29s), 0 errors, 0 warnings; log
  `/home/al/.cache/grace/run-commands/vv-opencode-75e87e80/runs/2026-12-09T21-06-16_C-REFLECT-TEST-RUNNER-COVERAGE`.
- `grace lint --path . --change C-REFLECT-TEST-RUNNER-COVERAGE --assertions final --run-commands`:
  4/4 commands passed (total 28s), full project lint 0 errors, 0 warnings; log
  `/home/al/.cache/grace/run-commands/vv-opencode-75e87e80/runs/2026-12-09T21-06-50_C-REFLECT-TEST-RUNNER-COVERAGE`.
  The final-content gates cover the complete classifier revision: the trailing word boundary,
  the integration-test phase, the make variable-assignment exclusion, and the two-phase
  regression test.
- One earlier target attempt at 18:16 timed out after 600s inside `bun scripts/check-package.ts`
  (after `copy-dist-assets` output, before any pack output) and was terminated; the hang did not
  reproduce in direct runs, login-shell runs, or `setsid` + ignored-stdin emulation of the
  grace spawn, and every later run completed in 5-6s, so it is treated as a one-off runner
  stall, not a change defect. Stale `vvoc-pack-check-*` scratch directories from the killed run
  were removed.
