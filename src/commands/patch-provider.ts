import { defineCommand } from "citty";
import { describeWriteResult, writeOpenCodeProviderObject } from "../lib/opencode.js";
import { resolveProfileWritePaths, type ProfileWriteOptions } from "../lib/opencode/paths.js";

type PatchPreset = {
  kind: "provider-object";
  providerID: string;
  value: Record<string, unknown>;
  summary: string;
};

/** Codex/model reasoning overlay settings shared by generated effort variants. */
function codexVariantSettings(effort: string): Record<string, unknown> {
  return {
    reasoningEffort: effort,
    reasoningSummary: "auto",
    include: ["reasoning.encrypted_content"],
  };
}

const STEPFUN_PATCH = {
  settings: {
    baseURL: "https://api.stepfun.ai/v1",
  },
  models: {
    "step-3.7-flash": {
      name: "Step 3.7 Flash",
      limit: {
        context: 256000,
        input: 256000,
        output: 256000,
      },
      capabilities: {
        tools: true,
        input: ["text", "image", "video"],
        output: ["text"],
      },
    },
  },
} satisfies Record<string, unknown>;

const OPENAI_PATCH = {
  models: {
    "gpt-5.5": {
      name: "GPT-5.5",
      limit: { context: 400000, input: 272000, output: 128000 },
      capabilities: { tools: true, input: ["text", "image", "pdf"], output: ["text"] },
      variants: [{ id: "xhigh", settings: codexVariantSettings("xhigh") }],
    },
    "gpt-5.6-terra": {
      name: "GPT-5.6 Terra",
      limit: { context: 400000, input: 272000, output: 128000 },
      capabilities: { tools: true, input: ["text", "image", "pdf"], output: ["text"] },
      variants: [{ id: "high", settings: codexVariantSettings("high") }],
    },
    "gpt-5.6-sol": {
      name: "GPT-5.6 Sol",
      limit: { context: 400000, input: 272000, output: 128000 },
      capabilities: { tools: true, input: ["text", "image", "pdf"], output: ["text"] },
      variants: [{ id: "xhigh", settings: codexVariantSettings("xhigh") }],
    },
    // GPT-6 Luna/Astra keep the official GPT-6 contract (1.05M/922K/128K);
    // only the GPT-5.6 family was capped to 272K input by Codex PR#33972.
    "gpt-6-luna": {
      name: "GPT-6 Luna",
      limit: { context: 1050000, input: 922000, output: 128000 },
      capabilities: { tools: true, input: ["text", "image", "pdf"], output: ["text"] },
      variants: [{ id: "low", settings: codexVariantSettings("low") }],
    },
    "gpt-6-astra": {
      name: "GPT-6 Astra",
      limit: { context: 1050000, input: 922000, output: 128000 },
      capabilities: { tools: true, input: ["text", "image", "pdf"], output: ["text"] },
      variants: [{ id: "max", settings: codexVariantSettings("max") }],
    },
    "gpt-5.3-codex-spark": {
      name: "GPT-5.3 Codex Spark",
      limit: { context: 128000, input: 100000, output: 32000 },
      capabilities: { tools: true, input: ["text"], output: ["text"] },
      variants: [{ id: "medium", settings: codexVariantSettings("medium") }],
    },
  },
} satisfies Record<string, unknown>;

const ALIBABA_PATCH = {
  models: {
    "qwen3.8-max": {
      name: "Qwen3.8-Max",
      limit: { context: 1000000, output: 131072 },
      capabilities: {
        tools: true,
        input: ["text", "image", "video", "pdf"],
        output: ["text"],
      },
      variants: [{ id: "xhigh", settings: { reasoningEffort: "xhigh" } }],
    },
  },
} satisfies Record<string, unknown>;

const DEEPSEEK_PATCH = {
  models: {
    "deepseek-v4-flash": {
      name: "DeepSeek V4 Flash",
      limit: { context: 1000000, output: 384000 },
      capabilities: { tools: true, input: ["text"], output: ["text"] },
      variants: [{ id: "max", settings: { reasoningEffort: "max" } }],
    },
    "deepseek-flash": {
      name: "DeepSeek Flash",
      limit: { context: 1000000, output: 384000 },
      capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
      variants: [
        { id: "max", settings: { reasoningEffort: "max" } },
        { id: "high", settings: { reasoningEffort: "high" } },
      ],
    },
  },
} satisfies Record<string, unknown>;

const ZAI_PATCH = {
  models: {
    "glm-5.3": {
      name: "GLM-5.3",
      limit: { context: 1000000, output: 131072 },
      capabilities: { tools: true, input: ["text"], output: ["text"] },
      variants: [
        { id: "high", settings: { reasoningEffort: "high" } },
        { id: "max", settings: { reasoningEffort: "max" } },
      ],
    },
    "glm-5.3-flash": {
      name: "GLM-5.3 Flash",
      limit: { context: 1000000, output: 131072 },
      capabilities: { tools: true, input: ["text", "image", "video", "pdf"], output: ["text"] },
      variants: [{ id: "max", settings: { reasoningEffort: "max" } }],
    },
  },
} satisfies Record<string, unknown>;

const XIAOMI_PATCH = {
  models: {
    // Real Xiaomi API model id; thinking is a native variant that enables the
    // documented thinking toggle. No PDF declaration, no reasoningEffort, no alias.
    "mimo-v2.6-flash": {
      name: "MiMo V2.6 Flash",
      limit: { context: 1048576, output: 131072 },
      capabilities: {
        tools: true,
        input: ["text", "image", "audio", "video"],
        output: ["text"],
      },
      variants: [{ id: "thinking", body: { thinking: { type: "enabled" } } }],
    },
  },
} satisfies Record<string, unknown>;

const PATCH_PROVIDER_PRESETS = {
  "stepfun-ai": {
    kind: "provider-object",
    providerID: "stepfun",
    value: STEPFUN_PATCH,
    summary: "providers.stepfun.models.step-3.7-flash + settings.baseURL patched",
  },
  codex: {
    kind: "provider-object",
    providerID: "openai",
    value: OPENAI_PATCH,
    summary: "providers.openai.models real gpt-5.5/5.6/6 models + effort variants patched",
  },
  deepseek: {
    kind: "provider-object",
    providerID: "deepseek",
    value: DEEPSEEK_PATCH,
    summary: "providers.deepseek.models deepseek-flash/deepseek-v4-flash + effort variants patched",
  },
  alibaba: {
    kind: "provider-object",
    providerID: "alibaba-token-plan",
    value: ALIBABA_PATCH,
    summary: "providers.alibaba-token-plan.models.qwen3.8-max#xhigh patched",
  },
  zai: {
    kind: "provider-object",
    providerID: "zai-coding-plan",
    value: ZAI_PATCH,
    summary: "providers.zai-coding-plan.models glm-5.3/glm-5.3-flash + effort variants patched",
  },
  xiaomi: {
    kind: "provider-object",
    providerID: "xiaomi",
    value: XIAOMI_PATCH,
    summary: "providers.xiaomi.models.mimo-v2.6-flash#thinking patched",
  },
} as const satisfies Record<string, PatchPreset>;

export type PatchProviderPresetName = keyof typeof PATCH_PROVIDER_PRESETS;

const PATCH_PROVIDER_PRESET_ALIASES = {
  openai: "codex",
} as const satisfies Record<string, PatchProviderPresetName>;

const presetArg = {
  type: "positional" as const,
  required: true,
  description: [
    `Choose ${Object.keys(PATCH_PROVIDER_PRESETS).join(", ")} or all.`,
    ...Object.entries(PATCH_PROVIDER_PRESET_ALIASES).map(
      ([alias, preset]) => `Alias: ${alias} for ${preset}.`,
    ),
  ].join(" "),
};

const configDirArg = {
  type: "string" as const,
  description: "Override the global config home used for opencode/.",
};

const writeScopeArg = {
  type: "enum" as const,
  options: ["global", "project"],
  default: "global",
  description: "Write global config or project-local config.",
};

export function resolvePatchProviderPreset(name: string): PatchPreset {
  const requestedName = name.trim();
  const presetName =
    requestedName in PATCH_PROVIDER_PRESET_ALIASES
      ? PATCH_PROVIDER_PRESET_ALIASES[requestedName as keyof typeof PATCH_PROVIDER_PRESET_ALIASES]
      : (requestedName as PatchProviderPresetName);
  if (presetName in PATCH_PROVIDER_PRESETS) {
    return PATCH_PROVIDER_PRESETS[presetName];
  }

  const supported = Object.keys(PATCH_PROVIDER_PRESETS).join(", ");
  const aliases = Object.keys(PATCH_PROVIDER_PRESET_ALIASES).join(", ");
  throw new Error(
    `Unsupported OpenCode patch preset: ${name}. Supported presets: ${supported}. Compatibility aliases: ${aliases}`,
  );
}

export async function applyPatchProviderPreset(
  presetName: string,
  options: ProfileWriteOptions = {},
) {
  const preset = resolvePatchProviderPreset(presetName);
  const paths = await resolveProfileWritePaths(options);

  const result = await writeOpenCodeProviderObject(paths, preset.providerID, preset.value);

  return { preset, result };
}

export default defineCommand({
  meta: {
    name: "patch-provider",
    description: "Update provider settings in global or project OpenCode config.",
  },
  args: {
    preset: presetArg,
    scope: writeScopeArg,
    "config-dir": configDirArg,
  },
  async run({ args }) {
    const presetName = typeof args.preset === "string" ? args.preset : "";
    const configDir = typeof args["config-dir"] === "string" ? args["config-dir"] : undefined;
    const scope = args.scope === "project" ? "project" : "global";

    const apply = async (name: string) => {
      const { preset, result } = await applyPatchProviderPreset(name, { configDir, scope });
      console.log(`${describeWriteResult(result)} (${preset.summary})`);
    };
    if (presetName === "all") {
      let failed = false;
      for (const preset of Object.keys(PATCH_PROVIDER_PRESETS)) {
        try {
          await apply(preset);
        } catch (error) {
          failed = true;
          console.error(`${preset}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
      if (failed) process.exitCode = 1;
      return;
    }

    await apply(presetName);
  },
});
