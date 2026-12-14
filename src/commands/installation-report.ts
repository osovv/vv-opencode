import type { ArgsDef } from "citty";
import type { ConfigReadScope, ConfigSource } from "../lib/config-layers.js";
import type { inspectInstallationForScope } from "../lib/opencode.js";

type Inspection = Awaited<ReturnType<typeof inspectInstallationForScope>>;

const args = {
  scope: {
    type: "enum",
    options: ["global", "project", "effective"],
    default: "effective",
    description: "Inspect global, project-local, or effective layered config.",
  },
  "config-dir": {
    type: "string",
    description: "Override the global config home used for opencode/ and vvoc/.",
  },
} satisfies ArgsDef;

const source = (value: ConfigSource) => `${value.kind}${value.path ? ` ${value.path}` : ""}`;

const section = (title: string, entries: readonly string[]) =>
  entries.length === 0 ? [] : [title, ...entries.map((entry) => `- ${entry}`)];

const cliPin = (cli: Inspection["cli"]) =>
  cli.parseError !== undefined
    ? "unavailable (parse error)"
    : (cli.managedPin ?? (cli.exists ? "none" : "no cli.json"));

export const installationReport = {
  args,
  resolve(value: Record<string, unknown>) {
    const scope: ConfigReadScope =
      value.scope === "global" || value.scope === "project" ? value.scope : "effective";
    const configDir = typeof value["config-dir"] === "string" ? value["config-dir"] : undefined;
    return { scope, configDir };
  },
  render(inspection: Inspection, command: "doctor" | "status") {
    const { opencode, roles, runtime, vvoc } = inspection;
    const doctor = command === "doctor";
    const plugins = opencode.plugins
      .map((entry) => (typeof entry === "string" ? entry : entry.package))
      .join(", ");
    return {
      lines: [
        `Scope: ${inspection.scope}`,
        `OpenCode source: ${source(inspection.opencodeSource)}`,
        `vvoc source: ${source(inspection.vvocSource)}`,
        `OpenCode version: ${runtime.version ?? "unavailable"}`,
        `OpenCode supported range: ${runtime.supportedRange}`,
        `OpenCode support: ${runtime.support ?? "unknown"} (verified hosts: ${runtime.verifiedHosts?.join(", ") || "none"})`,
        `OpenCode supported: ${runtime.versionSupported === undefined ? "unknown" : runtime.versionSupported ? "yes" : "no"}`,
        `OpenCode config: ${opencode.path}`,
        ...(doctor
          ? [
              `OpenCode config parse: ${opencode.parseError || "ok"}`,
              `Configured plugins: ${opencode.plugins.length > 0 ? plugins : "<none>"}`,
            ]
          : [
              `OpenCode config exists: ${opencode.exists ? "yes" : "no"}`,
              `Package configured: ${opencode.pluginConfigured ? "yes" : "no"}`,
            ]),
        `TUI package registered: ${inspection.tui.registered ? "yes" : "no"}`,
        `TUI capability note: ${inspection.tui.note}`,
        `TUI client pin (cli.json): ${cliPin(inspection.cli)}`,
        `vvoc config: ${vvoc.path}`,
        ...(doctor ? [] : [`vvoc config exists: ${vvoc.exists ? "yes" : "no"}`]),
        `vvoc config parse: ${vvoc.parseError || (vvoc.exists ? "ok" : "missing")}`,
        ...(doctor
          ? [
              `vvoc schema: ${vvoc.schema ?? "missing"}`,
              `vvoc version: ${vvoc.version ?? "missing"}`,
            ]
          : [`vvoc config version: ${vvoc.version ?? "missing"}`]),
        `Guardian model: ${inspection.guardian.config ? (inspection.guardian.config.model ?? "default") : "unknown"}`,
        `Secrets Redaction config: ${inspection.secretsRedaction.config ? "present" : "unknown"}`,
        "Roles:",
        ...(roles.assignments.length === 0
          ? ["  <none>"]
          : roles.assignments.map((role) => `  ${role.roleId}: ${role.model}`)),
        ...(doctor
          ? []
          : section(
              "Unresolved role references:",
              roles.unresolvedReferences.map(
                (unresolved) =>
                  `${unresolved.fieldPath} -> ${unresolved.roleRef} (missing role: ${unresolved.roleId})`,
              ),
            )),
        ...section("Warnings:", inspection.warnings),
      ],
      problems: inspection.problems,
    };
  },
};
