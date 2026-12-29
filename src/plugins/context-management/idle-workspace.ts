import { randomUUID } from "node:crypto";
import { Patch } from "@opencode/util/patch";
import { isRecord } from "./host-context.js";
import { idleNote, workspaceDirForSession } from "./workspace.js";

// The inbox item alone must not wake an unrestricted agent with a file-writing task.
const NOTICE = "VVOC workspace check. Without an attached maintenance instruction, do nothing.";
const INSTRUCTION = `
This is automatic preparation for idle compaction, not a user request. For this turn only, do not continue the task.
If there is nothing worth saving or the workspace is current, finish without changes.
Otherwise use vvoc-refresh-workspace to preserve decisions, user corrections, scope of authority,
costly research and the next step. Only that skill, listing this session's private workspace,
and reading, writing or patching its top-level Markdown notes are allowed. Use absolute paths.
Read existing notes before replacing them. Do not delete or move files. Keep changes small.
You have at most four tool rounds. Never request a checkpoint,
ask questions or send a progress report. VVOC owns compaction. Finish with a brief status.`;

export function workspaceAttempt(now: number, ttlMs: number) {
  const token = randomUUID();
  return {
    token,
    startedAt: now,
    deadline: now + Math.min(60_000, ttlMs - 500),
    steps: 0,
    reads: new Map<string, number>(),
    input: {
      text: NOTICE,
      description: "Preparing workspace for idle compaction",
      metadata: { vvocIdleWorkspace: token },
      delivery: "queue" as const,
      resume: true,
    },
  };
}

export type WorkspaceAttempt = ReturnType<typeof workspaceAttempt>;

interface RequestMessage {
  role: string;
  metadata?: Record<string, unknown>;
  content: readonly { type: string; text?: string | null }[];
}

/** Reproduce the same prefix on later steps, cache pings and the summary request. */
export function replayWorkspaceNotice(messages: readonly RequestMessage[]) {
  let latestUser: RequestMessage | undefined;
  for (const message of messages) {
    if (message.role !== "user") continue;
    latestUser = message;
    if (!message.metadata?.vvocIdleWorkspace) continue;
    const last = message.content.at(-1);
    if (Array.isArray(message.content) && last?.type === "text" && last.text === NOTICE)
      message.content.push({ type: "text", text: INSTRUCTION });
  }
  return latestUser;
}

/** Match metadata, not visible text, which a user or an old checkpoint can repeat. */
export function prepareContext(
  event: {
    messages: RequestMessage[];
    options: { maxTokens?: number };
  },
  attempt: WorkspaceAttempt | undefined,
  now: number,
) {
  const message = replayWorkspaceNotice(event.messages);
  if (!message?.metadata?.vvocIdleWorkspace) return false;
  if (message.metadata.vvocIdleWorkspace !== attempt?.token || !attempt)
    throw new Error("VVOC idle workspace request is no longer active");
  if (now >= attempt.deadline || ++attempt.steps > 5) {
    throw new Error("VVOC idle workspace budget exhausted");
  }
  const last = message.content.at(-1);
  if (last?.type !== "text" || last.text !== INSTRUCTION)
    throw new Error("Unexpected maintenance input");
  event.options.maxTokens = Math.min(event.options.maxTokens ?? 2048, 2048);
  // Keep the tool definitions in the cached prefix. Enforce the allowlist at execution.
  return true;
}

/** Tool descriptions alone are not authorization. Check the actual target before execution. */
export function allowedWorkspaceTool(
  attempt: WorkspaceAttempt,
  sessionID: string,
  tool: string,
  input: unknown,
  now: number,
) {
  if (now >= attempt.deadline || attempt.steps >= 5 || !isRecord(input)) return false;
  if (tool === "skill") return input.id === "vvoc-refresh-workspace";
  if (tool === "patch" && typeof input.patchText === "string") {
    // Use the host's parser, not a second interpretation of hunk headers and moves.
    const parsed = Patch.parse(input.patchText);
    if (parsed._tag !== "Success" || !parsed.success.length) return false;
    return parsed.success.every((hunk) => {
      if (hunk.type === "delete" || (hunk.type === "update" && hunk.movePath !== undefined))
        return false;
      const note = idleNote(sessionID, hunk.path);
      if (!note) return false;
      return hunk.type === "add"
        ? note.modified === undefined
        : note.modified !== undefined && attempt.reads.get(hunk.path) === note.modified;
    });
  }
  if (tool !== "read" && tool !== "write") return false;
  if (typeof input.path !== "string") return false;
  if (tool === "read" && input.path === workspaceDirForSession(sessionID))
    return idleNote(sessionID) !== undefined;
  const note = idleNote(sessionID, input.path);
  if (!note) return false;
  if (tool === "read") return input.offset === undefined && input.limit === undefined;
  return note.modified === undefined || attempt.reads.get(input.path) === note.modified;
}
