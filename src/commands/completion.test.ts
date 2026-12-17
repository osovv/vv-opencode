import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  generateBashCompletion,
  generateFishCompletion,
  generateZshCompletion,
} from "./completion.js";
import { REGISTERED_CLI_TEST_TIMEOUT_MS, runRegisteredCli } from "./registered-cli.test-helpers.js";

function usageCommands(output: string): string[] {
  const rows = Bun.stripANSI(output).split("COMMANDS\n")[1]?.trim().split("\n\n")[0];
  if (!rows) throw new Error(`Missing COMMANDS in help output: ${output}`);
  return rows.split("\n").map((row) => row.trim().split(/\s+/)[0]!);
}

function matchedList(script: string, pattern: RegExp, label: string): string[] {
  const match = script.match(pattern);
  if (!match?.[1]) throw new Error(`Missing ${label}`);
  return match[1].trim().split(/\s+/);
}

function fishFunctionList(script: string, name: string): string[] {
  const match = script.match(new RegExp(`function ${name}\n([\\s\\S]*?)\nend`));
  if (!match?.[1]) throw new Error(`Missing fish function ${name}`);
  return match[1]
    .trim()
    .split("\n")
    .flatMap((line) =>
      line
        .trim()
        .replace(/^echo /, "")
        .split(/\s+/),
    );
}

test("generateBashCompletion registers the vvoc function", () => {
  const output = generateBashCompletion();
  expect(output).toContain("_vvoc()");
  expect(output).toContain("complete -F _vvoc vvoc");
});

test("generateZshCompletion registers the vvoc function", () => {
  const output = generateZshCompletion();
  expect(output).toContain("#compdef vvoc");
  expect(output).toContain("_vvoc()");
  expect(output).toContain("compdef _vvoc vvoc");
});

test("generateFishCompletion registers vvoc", () => {
  const output = generateFishCompletion();
  expect(output).toContain("function __vvoc_commands");
  expect(output).toContain("complete -c vvoc");
});

test("generateBashCompletion - contains config subcommand", () => {
  const output = generateBashCompletion();
  expect(output).toContain("validate");
});

test("generateFishCompletion - handles nested subcommands", () => {
  const output = generateFishCompletion();
  expect(output).toContain("__fish_seen_subcommand_from role");
  expect(output).toContain("__fish_seen_subcommand_from config");
  expect(output).toContain("__fish_seen_subcommand_from patch-provider");
  expect(output).toContain("__fish_seen_subcommand_from preset");
  expect(output).toContain("__fish_seen_subcommand_from plugin");
});

test("generateBashCompletion - contains role command flow", () => {
  const output = generateBashCompletion();
  expect(output).toContain('local commands="set unset list"');
  expect(output).toContain("role:set");
  expect(output).toContain("default smart fast");
  expect(output).toContain("_vvoc_role_ids");
  expect(output).not.toContain("role:unset)");
});

test("generateZshCompletion - contains role id commands", () => {
  const output = generateZshCompletion();
  expect(output).toContain("set)");
  expect(output).toContain("default smart fast");
  expect(output).toContain("unset)");
  expect(output).toContain("<custom-role-id>");
});

test("generateFishCompletion - contains role id completions", () => {
  const output = generateFishCompletion();
  expect(output).toContain("function __vvoc_role_ids");
  expect(output).toContain("echo default smart fast");
  expect(output).toContain("__fish_seen_subcommand_from set");
  expect(output).not.toContain(
    "__fish_seen_subcommand_from role; and __fish_seen_subcommand_from set unset",
  );
});

test("completion scripts - contain patch-provider presets", () => {
  expect(generateBashCompletion()).toContain("_vvoc_patch_provider_presets");
  expect(generateZshCompletion()).toContain("_vvoc_patch_provider_cmds");
  expect(generateFishCompletion()).toContain("__vvoc_patch_provider_cmds");
  expect(generateBashCompletion()).toContain(
    'local commands="stepfun-ai codex deepseek alibaba zai xiaomi all"',
  );
  expect(generateZshCompletion()).toContain("stepfun-ai codex deepseek alibaba zai xiaomi all");
  expect(generateFishCompletion()).toContain(
    "echo stepfun-ai codex deepseek alibaba zai xiaomi all",
  );
});

test("completion scripts - contain preset commands and default preset names", () => {
  expect(generateBashCompletion()).toContain("_vvoc_preset_commands");
  expect(generateBashCompletion()).toContain("_vvoc_preset_names");
  expect(generateZshCompletion()).toContain("_vvoc_preset_cmds");
  expect(generateFishCompletion()).toContain("__vvoc_preset_cmds");
  expect(generateFishCompletion()).toContain("__vvoc_preset_names");
  expect(generateBashCompletion()).toContain(
    "list show vv-codex vv-zai vv-deepseek vv-alibaba vv-osovv-ds vv-osovv-mimo vv-osovv-zai vv-osovv-qwen vv-astra-solo vv-astra-workers",
  );
  expect(generateZshCompletion()).toContain(
    "vv-codex vv-zai vv-deepseek vv-alibaba vv-osovv-ds vv-osovv-mimo vv-osovv-zai vv-osovv-qwen vv-astra-solo vv-astra-workers",
  );
  expect(generateFishCompletion()).toContain(
    "echo vv-codex vv-zai vv-deepseek vv-alibaba vv-osovv-ds vv-osovv-mimo vv-osovv-zai vv-osovv-qwen vv-astra-solo vv-astra-workers",
  );
});

test("completion scripts - omit every retired osovv preset", () => {
  for (const output of [
    generateBashCompletion(),
    generateZshCompletion(),
    generateFishCompletion(),
  ]) {
    expect(output).not.toContain("vv-osovv-sol");
    expect(output).not.toContain("vv-osovv-flash");
    expect(output).not.toContain("vv-osovv-kimi");
  }
});

test("completion scripts - never expose orchestration commands or profile values", () => {
  for (const output of [
    generateBashCompletion(),
    generateZshCompletion(),
    generateFishCompletion(),
  ]) {
    expect(output).not.toContain("orchestration");
    expect(output).not.toContain("single-session");
    expect(output).not.toContain("orchestrated");
  }
});

test("no shell advertises retired validation", () => {
  for (const generate of [generateBashCompletion, generateFishCompletion, generateZshCompletion]) {
    expect(generate()).not.toMatch(/\blint\b|spec-guard/);
  }
});

test(
  "completion scripts match the public command inventory from CLI help",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-completion-inventory-"));
    const env = { HOME: join(root, "home"), XDG_CONFIG_HOME: join(root, "config") };
    try {
      const topHelp = await runRegisteredCli(["--help"], { cwd: root, env });
      expect(topHelp.exitCode).toBe(0);
      const topCommands = usageCommands(topHelp.stdout);
      const bash = generateBashCompletion();
      const zsh = generateZshCompletion();
      const fish = generateFishCompletion();
      expect(
        matchedList(
          bash,
          /_vvoc_commands\(\) \{\n  local commands="([^"]+)"/,
          "bash top-level commands",
        ),
      ).toEqual(topCommands);
      expect(matchedList(zsh, /_arguments -C "1: :\(([^)]+)\)"/, "zsh top-level commands")).toEqual(
        topCommands,
      );
      expect(fishFunctionList(fish, "__vvoc_commands")).toEqual(topCommands);

      const pluginHelp = await runRegisteredCli(["plugin", "--help"], { cwd: root, env });
      expect(pluginHelp.exitCode).toBe(0);
      const pluginCommands = usageCommands(pluginHelp.stdout);
      expect(pluginCommands).toEqual(["list", "enable", "disable"]);
      expect(
        matchedList(
          bash,
          /_vvoc_plugin_commands\(\) \{\n  local commands="([^"]+)"/,
          "bash plugin commands",
        ),
      ).toEqual(pluginCommands);
      expect(matchedList(zsh, /plugin_commands=\(([^)]+)\)/, "zsh plugin commands")).toEqual(
        pluginCommands,
      );
      expect(fishFunctionList(fish, "__vvoc_plugin_cmds")).toEqual(pluginCommands);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  REGISTERED_CLI_TEST_TIMEOUT_MS,
);

test(
  "completion installs bash and fish completions under XDG_CONFIG_HOME",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "vvoc-completion-install-"));
    const home = join(root, "home");
    const configHome = join(root, "config");
    const env = { HOME: home, XDG_CONFIG_HOME: configHome };
    try {
      await mkdir(home, { recursive: true });
      const bashFile = join(configHome, "vvoc", "completions.bash");
      const fishFile = join(configHome, "fish", "completions", "vvoc.fish");
      const result = await runRegisteredCli(["completion"], {
        cwd: root,
        env: { ...env, SHELL: "/bin/bash" },
      });
      expect(result.exitCode).toBe(0);
      expect(await readFile(bashFile, "utf8")).toContain("complete -F _vvoc vvoc");
      expect(await readFile(join(home, ".bashrc"), "utf8")).toContain(bashFile);

      const fishResult = await runRegisteredCli(["completion"], {
        cwd: root,
        env: { ...env, SHELL: "/usr/bin/fish" },
      });
      expect(fishResult.exitCode).toBe(0);
      expect(await readFile(fishFile, "utf8")).toContain("complete -c vvoc");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
  REGISTERED_CLI_TEST_TIMEOUT_MS,
);
