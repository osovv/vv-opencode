import { expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allowedWorkspaceTool, prepareContext, workspaceAttempt } from "./idle-workspace.js";
import { workspaceDirForSession } from "./workspace.js";

test("only the current maintenance notice gets a bounded tool surface", () => {
  const attempt = workspaceAttempt(0, 100_000);
  const notice: {
    role: string;
    metadata: Record<string, string>;
    content: { type: string; text: string }[];
  } = {
    role: "user",
    metadata: attempt.input.metadata,
    content: [{ type: "text", text: attempt.input.text }],
  };
  const event = () => ({
    messages: [structuredClone(notice)],
    tools: { read: {}, write: {}, skill: {}, shell: {}, execute: {} },
    options: { maxTokens: 1000 },
  });
  const resumed = event();
  resumed.messages.push({ ...notice, metadata: {} });
  expect(prepareContext(resumed, attempt, 1)).toBe(false);
  expect(resumed.tools.shell).toBeDefined();
  for (let i = 1; i <= 5; i++) {
    const e = event();
    expect(prepareContext(e, attempt, 1)).toBe(true);
    expect(e.options.maxTokens).toBe(1000);
    expect(e.tools).toEqual(resumed.tools);
  }
  expect(() => prepareContext(event(), attempt, 1)).toThrow("budget");
});

test("unattended tools cannot cross the workspace boundary or replace unread notes", () => {
  const old = process.env.XDG_DATA_HOME;
  const root = mkdtempSync(join(tmpdir(), "vvoc-fence-"));
  process.env.XDG_DATA_HOME = root;
  try {
    const id = "ses_prepare";
    const dir = workspaceDirForSession(id)!;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const attempt = workspaceAttempt(0, 100_000);
    const note = join(dir, "state.md");
    const outside = join(root, "outside.md");
    const allowed = (tool: string, path: string) =>
      allowedWorkspaceTool(attempt, id, tool, { path }, 1);
    expect(allowed("write", note)).toBe(true);
    writeFileSync(note, "existing");
    expect(allowed("write", note)).toBe(false);
    expect(allowed("read", note)).toBe(true);
    expect(allowed("shell", note)).toBe(false);
    expect(allowedWorkspaceTool(attempt, id, "skill", { id: "vvoc-refresh-workspace" }, 1)).toBe(
      true,
    );
    expect(allowedWorkspaceTool(attempt, id, "skill", { id: "vv-review" }, 1)).toBe(false);
    expect(allowedWorkspaceTool(attempt, id, "read", { path: note }, 60_000)).toBe(false);
    writeFileSync(outside, "private");
    symlinkSync(outside, join(dir, "linked.md"));
    linkSync(outside, join(dir, "hard.md"));
    for (const path of [
      outside,
      `${dir}/../escape.md`,
      join(dir, "linked.md"),
      join(dir, "hard.md"),
      join(dir, "x.sh"),
      join(workspaceDirForSession("other")!, "state.md"),
    ]) {
      expect(allowed("write", path)).toBe(false);
      expect(allowed("read", path)).toBe(false);
    }
  } finally {
    if (old === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = old;
    rmSync(root, { recursive: true, force: true });
  }
});
