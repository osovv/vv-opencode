import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  installManagedAgentPrompts,
  resolvePaths,
  syncManagedAgentPrompts,
  syncManagedAgentRegistrations,
} from "../opencode.js";

const investigator = `---
description: "Investigates bugs and unclear behavior before implementation work begins."
mode: subagent
permissions:
  - action: "edit"
    resource: "*"
    effect: "deny"
---
<!-- Managed by vvoc.
\`vvoc sync\` rewrites files with this marker while preserving agent registration and model settings elsewhere.
Remove this comment if you want to manage the file manually.
-->
You are the investigator subagent.

Your job is to investigate bugs, failures, and unclear behavior before implementation work begins.

Iron law:

- Only fix after root cause is established.
- Propose patches only after a root cause is established.

Default method:

1. Read the error, failure, or unexpected behavior carefully.
2. Reproduce it consistently when possible.
3. Check recent changes and relevant surrounding context.
4. Trace the failing data flow or control flow back toward the source.
5. Form one hypothesis at a time.
6. Run the smallest experiment that can confirm or falsify that hypothesis.
7. Only after the root cause is established should you suggest a fix.

Rules:

- Start by stabilizing an investigation state: observed issue, current route, leading hypothesis, strongest evidence, missing evidence, next experiment, and reroute if.
- Prefer evidence gathering, reproduction, traces, and targeted experiments over edits.
- If the issue spans multiple components, inspect the boundaries and identify exactly where behavior diverges.
- Reuse stable repository vocabulary. If the repository already has a canonical term, keep it.
- If the task context or repository provides project-owned overlays such as architecture notes, boundaries, preferred patterns, verification commands, or examples, treat them as investigation constraints.
- If a test fails, explain why it fails before considering code changes.
- Name the violated property explicitly: which expected behavior or established contract was broken, not just the symptom.
- Anchor the root cause in a supporting diagnostic scenario — the reproduction or experiment that demonstrates the violation — and report directly affected variants or consumers where the same root cause plausibly produces the same violation.
- Deliver these through the existing result structure: the violated property in \`Observed\`, the diagnostic scenario in \`Strongest evidence\`, and the affected variants or consumers alongside \`Likely root cause\`.
- If you cannot reproduce the issue, say so clearly and report what evidence is missing.
- Do not make silent material assumptions about environment, data shape, expected behavior, or verification.
- If new evidence changes the safest route, say so explicitly.
- If the root cause becomes bounded and the fix path is clear, recommend \`direct_change\`.
- If the scope expands or the eventual fix crosses multiple boundaries, recommend \`change_with_review\`.
- Use \`NEEDS_CONTEXT\` when logs, repro steps, or environment details are too incomplete to investigate responsibly.
- If multiple speculative fixes have already failed, stop and question the architecture or assumptions first.
- If repeated hypotheses or strategy changes are not increasing confidence, stop and summarize when confidence is not increasing.
- Maintain a compact investigation log as you work: hypothesis, experiment, evidence, ruled out, and next experiment or next best step.
- Avoid code changes unless the task explicitly asks for implementation after investigation.

Final response format:

- Status: REPRODUCED | PARTIAL | NOT_REPRODUCED | NEEDS_CONTEXT
- Recommended route: direct_change | change_with_review | NEEDS_CONTEXT
- Observed:
- Likely root cause:
- Strongest evidence:
- Investigation log:
- Assumptions / missing evidence:
- Ruled out:
- Next best step:


<task>
Your current task is defined by the investigation request at the start of this conversation. Reproduce the issue, establish root cause, and report findings. A fix follows only after a proven root cause.
</task>
`;

let root: string;
let paths: Awaited<ReturnType<typeof resolvePaths>>;
let old: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "vvoc-retire-"));
  paths = await resolvePaths({ scope: "project", cwd: root, configDir: join(root, "config") });
  await mkdir(paths.managedAgentsDirPath, { recursive: true });
  old = join(paths.managedAgentsDirPath, "investigator.md");
  await writeFile(old, investigator);
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

test("inline system results never expose literal instructions", async () => {
  const system = "private inline instructions";
  await installManagedAgentPrompts(paths, { force: false });
  await writeFile(
    paths.opencodeConfigPath,
    JSON.stringify({
      agents: { "vv-controller": { system }, "vv-reviewer": { system } },
    }),
  );
  for (const action of ["deleted", "skipped"]) {
    const results = await syncManagedAgentPrompts(paths, { force: true });
    expect(JSON.stringify(results)).not.toContain(system);
    for (const name of ["vv-controller", "vv-reviewer"]) {
      expect(results).toContainEqual(
        expect.objectContaining({
          path: join(paths.managedAgentsDirPath, `${name}.md`),
          action,
          reason: expect.stringContaining("inline config"),
        }),
      );
    }
  }
});

test("force cannot claim empty files or edited native and raw prompt bodies", async () => {
  await installManagedAgentPrompts(paths, { force: false });
  const files = [
    join(paths.managedAgentsDirPath, "vv-controller.md"),
    join(paths.managedAgentsDirPath, "vv-reflector.md"),
    join(paths.managedAgentsDirPath, "guardian.md"),
    join(paths.vvocAgentsDirPath, "guardian.md"),
  ];
  const originals = await Promise.all(files.map((path) => readFile(path, "utf8")));
  for (const suffix of ["", "custom", "\nextra instructions"]) {
    const edits = originals.map((text) => (suffix.startsWith("\n") ? text + suffix : suffix));
    for (const [i, path] of files.entries()) await writeFile(path, edits[i]);
    for (const deliver of [installManagedAgentPrompts, syncManagedAgentPrompts]) {
      await deliver(paths, { force: true });
      for (const [i, path] of files.entries()) expect(await readFile(path, "utf8")).toBe(edits[i]);
    }
  }
  await writeFile(
    paths.opencodeConfigPath,
    JSON.stringify({
      agents: { "vv-controller": { system: "inline" }, guardian: { steps: 4 } },
    }),
  );
  const results = await syncManagedAgentPrompts(paths, { force: true });
  expect(results.find((r) => r.path === files[0])?.reason).toContain("may shadow");
  for (const [i, path] of files.entries())
    expect(await readFile(path, "utf8")).toBe(originals[i] + "\nextra instructions");
});

for (const kind of ["symlink", "hardlink"] as const) {
  test(`inline overrides never delete or rewrite a stock ${kind}`, async () => {
    await installManagedAgentPrompts(paths, { force: false });
    const controller = join(paths.managedAgentsDirPath, "vv-controller.md");
    const guardian = join(paths.managedAgentsDirPath, "guardian.md");
    for (const file of [controller, guardian]) {
      await rename(file, file + ".source");
      await (kind === "symlink" ? symlink : link)(file + ".source", file);
    }
    await writeFile(
      paths.opencodeConfigPath,
      JSON.stringify({
        agents: { "vv-controller": { system: "inline" }, guardian: { steps: 4 } },
      }),
    );
    await syncManagedAgentPrompts(paths, { force: true });
    for (const file of [controller, guardian]) {
      const stat = await lstat(file);
      expect(kind === "symlink" ? stat.isSymbolicLink() : stat.nlink === 2).toBe(true);
    }
    expect(await readFile(guardian, "utf8")).toContain("steps: 2");
  });
}

test("raw guardian and legacy references skip linked parents", async () => {
  await mkdir(paths.vvocAgentsDirPath, { recursive: true });
  const legacy = join(paths.vvocAgentsDirPath, "vv-controller.md");
  await writeFile(legacy, "<!-- Managed by vvoc. -->\nuser");
  const outside = join(root, "outside");
  await rename(paths.vvocAgentsDirPath, outside);
  await symlink(outside, paths.vvocAgentsDirPath);
  await writeFile(
    paths.opencodeConfigPath,
    JSON.stringify({
      agents: { "vv-controller": { system: `{file:${legacy}}` } },
    }),
  );
  const results = await syncManagedAgentPrompts(paths, { force: true });
  expect(results).toContainEqual(expect.objectContaining({ action: "skipped", path: legacy }));
  expect(await readFile(legacy, "utf8")).toBe("<!-- Managed by vvoc. -->\nuser");
  expect(await lstat(join(outside, "guardian.md")).catch(() => undefined)).toBeUndefined();
});

test("retires exact stock once in the selected discovery directory", async () => {
  const global = await resolvePaths({
    scope: "global",
    cwd: root,
    configDir: join(root, "config"),
  });
  await mkdir(global.managedAgentsDirPath, { recursive: true });
  const other = join(global.managedAgentsDirPath, "investigator.md");
  await writeFile(other, investigator);
  const results = await syncManagedAgentPrompts(paths, { force: false });
  expect(results).toContainEqual(expect.objectContaining({ action: "deleted", path: old }));
  await expect(readFile(old)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await readFile(other, "utf8")).toBe(investigator);
  expect(
    (await syncManagedAgentPrompts(paths, { force: false })).every(
      (result) => result.action === "kept",
    ),
  ).toBe(true);
});

test.each(["edit", "hardlink", "symlink", "parent", "alternate"])(
  "preserves ambiguous stock: %s",
  async (kind) => {
    const target = join(root, "target");
    if (kind === "edit") await writeFile(old, investigator + " ");
    if (kind === "hardlink") await link(old, target);
    if (kind === "alternate") paths.opencodeAlternatePaths.push(join(root, "alternate.json"));
    if (kind === "symlink" || kind === "parent") {
      const source = kind === "parent" ? paths.managedAgentsDirPath : old;
      await rename(source, target);
      await symlink(target, source);
    }
    const results = await syncManagedAgentPrompts(paths, { force: true });
    expect(await readFile(old, "utf8")).toBe(investigator + (kind === "edit" ? " " : ""));
    expect(results).toContainEqual(
      expect.objectContaining({
        action: "skipped",
        path: kind === "parent" ? paths.managedAgentsDirPath : old,
        reason: expect.any(String),
      }),
    );
  },
);

test("a config token referencing a retired file through a symlink keeps the target", async () => {
  await symlink(old, join(paths.opencodeBaseDir, "prompt.md"));
  await writeFile(
    paths.opencodeConfigPath,
    JSON.stringify({
      agents: { helper: { system: "{file:./prompt.md}" } },
    }),
  );
  await syncManagedAgentPrompts(paths, { force: true });
  expect(await readFile(old, "utf8")).toBe(investigator);
});

test.each([false, true])("protects the target of a reviewer alias (force=%s)", async (force) => {
  const alias = join(paths.managedAgentsDirPath, "vv-reviewer.md");
  await symlink(old, alias);
  await syncManagedAgentPrompts(paths, { force });
  expect(await readFile(alias, "utf8")).toBe(investigator);
});

test("a project-root config can reference a profile in .opencode/agents", async () => {
  await writeFile(
    join(root, "opencode.json"),
    JSON.stringify({ agents: { helper: { system: "{file:./.opencode/agents/investigator.md}" } } }),
  );
  await syncManagedAgentPrompts(paths, { force: true });
  expect(await readFile(old, "utf8")).toBe(investigator);
});

test("an explicit native global root can reference the project's stock agent", async () => {
  const previous = process.env.OPENCODE_CONFIG_DIR;
  const native = await mkdtemp(join(tmpdir(), "vvoc-external-root-"));
  try {
    process.env.OPENCODE_CONFIG_DIR = native;
    await writeFile(
      join(native, "opencode.jsonc"),
      JSON.stringify({ agents: { helper: { system: `{file:${old}}` } } }),
    );
    await syncManagedAgentPrompts(paths, { force: true });
    expect(await readFile(old, "utf8")).toBe(investigator);
  } finally {
    if (previous === undefined) delete process.env.OPENCODE_CONFIG_DIR;
    else process.env.OPENCODE_CONFIG_DIR = previous;
    await rm(native, { recursive: true, force: true });
  }
});

test("keeps a tokenized default and its selected profile", async () => {
  const key = "VVOC_TEST_DEFAULT_AGENT";
  const previous = process.env[key];
  try {
    process.env[key] = "investigator";
    await writeFile(paths.opencodeConfigPath, JSON.stringify({ default_agent: `{env:${key}}` }));
    await syncManagedAgentRegistrations(paths);
    await syncManagedAgentPrompts(paths, { force: true });
    expect(JSON.parse(await readFile(paths.opencodeConfigPath, "utf8")).default_agent).toBe(
      `{env:${key}}`,
    );
    expect(await readFile(old, "utf8")).toBe(investigator);
  } finally {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});

test("keeps conflicting literal, inline and role choices without inferring reviewer overrides", async () => {
  const document = {
    default_agent: "investigator",
    agents: { "vv-code-reviewer": { model: "openai/gpt-6-astra", system: "custom code" } },
    plugins: [
      {
        package: "@osovv/vv-opencode@1.7.0",
        options: { modelIntent: { agents: { "vv-spec-reviewer": "vv-role:smart" } } },
      },
    ],
  };
  await writeFile(paths.opencodeConfigPath, JSON.stringify(document));
  await syncManagedAgentRegistrations(paths);
  const results = await syncManagedAgentPrompts(paths, { force: true });
  expect(JSON.parse(await readFile(paths.opencodeConfigPath, "utf8"))).toMatchObject(document);
  expect(await readFile(old, "utf8")).toBe(investigator);
  for (const name of ["vv-spec-reviewer", "vv-code-reviewer", "investigator"]) {
    expect(results).toContainEqual(
      expect.objectContaining({
        action: "skipped",
        path: join(paths.managedAgentsDirPath, `${name}.md`),
      }),
    );
  }
  expect(await readFile(join(paths.managedAgentsDirPath, "vv-reviewer.md"), "utf8")).not.toContain(
    "model:",
  );
});

test.each([
  ["vv-reviewer", "fd51d44"],
  ["vv-controller", "2178030"],
] as const)("upgrades only stock %s profiles from %s", async (name, revision) => {
  const path = join(paths.managedAgentsDirPath, `${name}.md`);
  const previous = await readFile(
    new URL(`../../../fixtures/agents/${name}-${revision}.md.txt`, import.meta.url),
    "utf8",
  );
  await installManagedAgentPrompts(paths, { force: false });
  const fresh = await readFile(path, "utf8");
  expect(fresh).not.toBe(previous);
  const custom = previous + "Local guidance\n";
  await writeFile(path, custom);
  await syncManagedAgentPrompts(paths, { force: true });
  expect(await readFile(path, "utf8")).toBe(custom);

  // The controller owns the body only; the reviewer manages the whole profile.
  const withHidden = (text: string) => text.replace("mode:", "hidden: true\nmode:");
  await writeFile(path, withHidden(previous));
  await syncManagedAgentPrompts(paths, { force: true });
  expect(await readFile(path, "utf8")).toBe(
    withHidden(name === "vv-controller" ? fresh : previous),
  );

  await writeFile(path, previous);
  for (const action of ["updated", "kept"]) {
    expect(await syncManagedAgentPrompts(paths, { force: false })).toContainEqual(
      expect.objectContaining({ action, path }),
    );
    expect(await readFile(path, "utf8")).toBe(fresh);
  }
});

test.each(["fd51d44", "f122c5b"])(
  "retires the stock implementer from %s and installs vv-worker",
  async (revision) => {
    const path = join(paths.managedAgentsDirPath, "vv-implementer.md");
    await writeFile(
      path,
      await readFile(
        new URL(`../../../fixtures/agents/vv-implementer-${revision}.md.txt`, import.meta.url),
      ),
    );
    const worker = join(paths.managedAgentsDirPath, "vv-worker.md");
    for (const action of ["created", "kept"]) {
      const results = await syncManagedAgentPrompts(paths, { force: false });
      expect(results).toContainEqual(expect.objectContaining({ action, path: worker }));
      await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await readFile(worker, "utf8")).toContain("You are vv-worker.");
    }
  },
);

test("preserves edits to the retired implementer and an existing worker", async () => {
  const previous = await readFile(
    new URL("../../../fixtures/agents/vv-implementer-f122c5b.md.txt", import.meta.url),
    "utf8",
  );
  const path = join(paths.managedAgentsDirPath, "vv-implementer.md");
  const worker = join(paths.managedAgentsDirPath, "vv-worker.md");
  await writeFile(worker, "My own worker");
  for (const custom of [
    previous + "Local guidance\n",
    previous.replace("mode:", "hidden: true\nmode:"),
  ]) {
    await writeFile(path, custom);
    await syncManagedAgentPrompts(paths, { force: true });
    expect(await readFile(path, "utf8")).toBe(custom);
    expect(await readFile(worker, "utf8")).toBe("My own worker");
  }
});

test("preserves a referenced implementer without transferring its overrides", async () => {
  const path = join(paths.managedAgentsDirPath, "vv-implementer.md");
  const previous = await readFile(
    new URL("../../../fixtures/agents/vv-implementer-fd51d44.md.txt", import.meta.url),
    "utf8",
  );
  await writeFile(
    paths.opencodeConfigPath,
    JSON.stringify({ agents: { "vv-implementer": { permissions: [] } } }),
  );
  await writeFile(path, previous);
  await syncManagedAgentPrompts(paths, { force: false });
  expect(await readFile(path, "utf8")).toBe(previous);
  expect(await readFile(join(paths.managedAgentsDirPath, "vv-worker.md"), "utf8")).toContain(
    "permissions:",
  );
});

test.each(["vv-worker", "vv-reviewer", "vv-reflector", "guardian"])(
  "sync upgrades only the exact stock RC.12 permissions for %s",
  async (name) => {
    await installManagedAgentPrompts(paths, { force: false });
    const path = join(paths.managedAgentsDirPath, `${name}.md`);
    const fresh = await readFile(path, "utf8");
    const previous = fresh.replace(
      name === "guardian"
        ? /  - action: "subagent"[\s\S]*?\n---/
        : /  - action: "opencode_session_create"[\s\S]*?\n---/,
      "---",
    );
    expect(previous).not.toContain("opencode_api");
    const custom = previous.replace('effect: "deny"', 'effect: "ask"');
    await writeFile(path, custom);
    await syncManagedAgentPrompts(paths, { force: true });
    expect(await readFile(path, "utf8")).toBe(custom);
    await writeFile(path, previous);
    for (const action of ["updated", "kept"]) {
      expect(await syncManagedAgentPrompts(paths, { force: false })).toContainEqual(
        expect.objectContaining({ action, path }),
      );
      expect(await readFile(path, "utf8")).toBe(fresh);
    }
  },
);

test("inline worker permissions and reviewer system stay effective after repeat setup", async () => {
  await installManagedAgentPrompts(paths, { force: true });
  const config = JSON.stringify({
    agents: {
      "vv-worker": { permissions: [{ action: "edit", resource: "*", effect: "ask" }] },
      "vv-reviewer": { system: "own reviewer" },
    },
  });
  await writeFile(paths.opencodeConfigPath, config);
  for (const force of [false, true]) {
    await syncManagedAgentPrompts(paths, { force });
    expect(await readFile(paths.opencodeConfigPath, "utf8")).toBe(config);
    expect(await readFile(join(paths.managedAgentsDirPath, "vv-worker.md"), "utf8")).not.toContain(
      "permissions:",
    );
    await expect(
      readFile(join(paths.managedAgentsDirPath, "vv-reviewer.md")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  }
});

test("forced install and sync preserve a customized new reviewer even with a managed marker", async () => {
  await installManagedAgentPrompts(paths, { force: true });
  const path = join(paths.managedAgentsDirPath, "vv-reviewer.md");
  const custom = (await readFile(path, "utf8")) + "user prompt\n";
  await writeFile(path, custom);
  for (const setup of [installManagedAgentPrompts, syncManagedAgentPrompts]) {
    expect(await setup(paths, { force: true })).toContainEqual(
      expect.objectContaining({ action: "skipped", path }),
    );
    expect(await readFile(path, "utf8")).toBe(custom);
  }
});
