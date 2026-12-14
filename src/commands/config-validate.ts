import { defineCommand } from "citty";
import { readFileSync } from "node:fs";
import { resolveVvocConfigSource, type ConfigReadScope } from "../lib/config-layers.js";
import { parseVvocConfigText } from "../lib/vvoc-config.js";

type ConfigValidateResult = {
  path: string;
  valid: boolean;
  errors: string[];
};

export type { ConfigValidateResult };

export default defineCommand({
  meta: {
    name: "validate",
    description: "Validate the canonical vvoc.json configuration file.",
  },
  args: {
    scope: {
      type: "enum",
      options: ["global", "project", "effective"],
      default: "effective",
      description: "Validate global, project-local, or effective layered config.",
    },
    "config-dir": {
      type: "string",
      description: "Override the global config home used for vvoc/.",
    },
  },
  async run({ args }) {
    const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
    const result = await validateVvocConfig(process.cwd(), configDir, resolveReadScope(args.scope));

    printResult(result);
    process.exitCode = result.valid ? 0 : 1;
  },
});

export async function validateVvocConfig(
  cwd: string,
  configDir?: string,
  scope: ConfigReadScope = "effective",
): Promise<ConfigValidateResult> {
  const source = await resolveVvocConfigSource({
    scope,
    cwd,
    configDir,
    allowDefault: false,
  });
  if (source.kind === "missing" || !source.path) {
    const label = source.path ?? `${scope} vvoc config`;
    return {
      path: label,
      valid: false,
      errors: [`${label} - ${source.reason ?? "vvoc config missing"}`],
    };
  }
  return validateVvocConfigFile(source.path);
}

export function validateVvocConfigContent(content: string, filePath: string): ConfigValidateResult {
  try {
    parseVvocConfigText(content, filePath);
    return { path: filePath, valid: true, errors: [] };
  } catch (error) {
    return {
      path: filePath,
      valid: false,
      errors: [error instanceof Error ? error.message : String(error)],
    };
  }
}

export function validateVvocConfigFile(filePath: string): ConfigValidateResult {
  return validateVvocConfigContent(readFileOrEmpty(filePath), filePath);
}

function printResult(result: ConfigValidateResult): void {
  if (result.valid) {
    console.log(`OK ${result.path}`);
    return;
  }

  console.error(`INVALID ${result.path}`);
  for (const error of result.errors) {
    console.error(`- ${error}`);
  }
}

function readFileOrEmpty(filePath: string): string {
  try {
    return readFileSync(filePath, "utf8");
  } catch {
    return "";
  }
}

function resolveReadScope(value: unknown): ConfigReadScope {
  return value === "global" || value === "project" ? value : "effective";
}
