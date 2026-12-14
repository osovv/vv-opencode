function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function readStrings(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

/** Pure decoder for session lifecycle facts. */
export function decodeSessionEvent(data: unknown): {
  readonly sessionID: string | undefined;
  readonly title: string | undefined;
  readonly parentID: string | undefined;
} {
  const record = asRecord(data) ?? {};
  const nested = asRecord(record.info) ?? record;
  return {
    sessionID: readString(record.sessionID) ?? readString(nested.id),
    title: readString(record.title) ?? readString(nested.title),
    parentID: readString(record.parentID) ?? readString(nested.parentID),
  };
}

/** Pure decoder for step start, end, and failure facts. */
export function decodeStepEvent(data: unknown): {
  readonly sessionID: string | undefined;
  readonly messageID: string | undefined;
} {
  const record = asRecord(data) ?? {};
  return {
    sessionID: readString(record.sessionID),
    messageID:
      readString(record.assistantMessageID) ??
      readString(record.messageID) ??
      readString(record.id),
  };
}

/** Pure decoder for streamed assistant text deltas and completed text parts. */
export function decodeTextStreamEvent(data: unknown): {
  readonly sessionID: string | undefined;
  readonly assistantMessageID: string | undefined;
  readonly ordinal: number;
  readonly delta: string | undefined;
  readonly text: string | undefined;
} {
  const record = asRecord(data) ?? {};
  return {
    sessionID: readString(record.sessionID),
    assistantMessageID: readString(record.assistantMessageID),
    ordinal:
      typeof record.ordinal === "number" &&
      Number.isSafeInteger(record.ordinal) &&
      record.ordinal >= 0
        ? record.ordinal
        : 0,
    delta: typeof record.delta === "string" ? record.delta : undefined,
    text: typeof record.text === "string" ? record.text : undefined,
  };
}

/** Pure decoder for inbox admission: queued user input, its delivery, and its origin. */
export function decodeInboxEvent(data: unknown): {
  readonly inboxID: string | undefined;
  readonly sessionID: string | undefined;
  readonly text: string | undefined;
  readonly source: string | undefined;
} {
  const record = asRecord(data) ?? {};
  const item = asRecord(record.item);
  const payload = asRecord(item?.payload);
  const metadata = asRecord(item?.metadata) ?? asRecord(payload?.metadata);
  return {
    inboxID: readString(record.inboxID),
    sessionID:
      readString(record.sessionID) ?? (item === undefined ? undefined : readString(item.sessionID)),
    text: payload === undefined ? undefined : readString(payload.text),
    source: metadata === undefined ? undefined : readString(metadata.source),
  };
}

/** Pure decoder for tool lifecycle facts: call id, name, raw input, and errors. */
export function decodeToolCallEvent(data: unknown): {
  readonly sessionID: string | undefined;
  readonly callID: string | undefined;
  readonly name: string | undefined;
  readonly input: unknown;
  readonly error: string | undefined;
} {
  const record = asRecord(data) ?? {};
  const errorRecord = asRecord(record.error);
  return {
    sessionID: readString(record.sessionID),
    callID: readString(record.id),
    name: readString(record.name),
    input: record.input,
    error: readString(errorRecord?.message),
  };
}

/** Per-tool display emoji, keyed by the native V2 tool names with common aliases. */
const TOOL_EMOJI: Readonly<Record<string, string>> = {
  bash: "💻",
  shell: "💻",
  read: "📖",
  view: "📖",
  edit: "✏️",
  str_replace_editor: "✏️",
  hashline_edit: "✏️",
  write: "📝",
  grep: "🔍",
  search: "🔍",
  glob: "📂",
  find: "📂",
  webfetch: "🌐",
  fetch: "🌐",
  websearch: "🔎",
  web_search: "🔎",
  subagent: "🤖",
  task: "🤖",
  skill: "📚",
};

/** Input keys whose value makes the best one-line summary, in preference order. */
const TOOL_SUMMARY_KEYS: readonly string[] = [
  "command",
  "filePath",
  "path",
  "file",
  "pattern",
  "query",
  "url",
  "agent",
  "name",
  "description",
];

/** Collapse whitespace, strip backticks, and cap the length of one tool argument. */
export function compactToolArg(text: string, cap = 100): string {
  const collapsed = text.replace(/\s+/g, " ").trim().replace(/`/g, "'");
  return collapsed.length > cap ? `${collapsed.slice(0, cap)}…` : collapsed;
}

/** Pure one-line tool rendering: per-tool emoji, name, and the most telling argument. */
export function formatToolLine(name: string, input: unknown): string {
  const emoji = TOOL_EMOJI[name] ?? "🔧";
  const record = asRecord(input);
  let summary: string | undefined;
  if (record !== undefined) {
    for (const key of TOOL_SUMMARY_KEYS) {
      const value = record[key];
      if (typeof value === "string" && value.trim().length > 0) {
        summary = value;
        break;
      }
    }
  }
  const arg = summary === undefined ? "" : `: \`${compactToolArg(summary)}\``;
  return `${emoji} ${name}${arg}`;
}

/** Tool lifecycle phases the bridge displays. */
export type ToolStatusPhase = "input-started" | "called" | "success" | "failed";

/** Pure editable status-line text for one tool lifecycle phase. */
export function formatToolStatusLine(input: {
  readonly phase: ToolStatusPhase;
  readonly name: string | undefined;
  readonly args: unknown;
  readonly error: string | undefined;
}): string {
  const name = input.name ?? "tool";
  if (input.phase === "success") return `✅ ${formatToolLine(name, input.args)}`;
  if (input.phase === "failed") {
    return `❌ ${formatToolLine(name, input.args)}${input.error === undefined ? "" : ` — ${input.error.slice(0, 120)}`}`;
  }
  if (input.phase === "input-started") return `⏳ ${formatToolLine(name, undefined)}`;
  return formatToolLine(name, input.args);
}

/** Pure decoder for permission lifecycle facts over the native permission.asked shape. */
export function decodePermissionEvent(data: unknown): {
  readonly sessionID: string | undefined;
  readonly requestID: string | undefined;
  readonly phase: "asked" | "replied";
  readonly summary: string | undefined;
} {
  const record = asRecord(data) ?? {};
  const resources = readStrings(record.resources);
  const action = readString(record.action) ?? readString(record.permission);
  return {
    sessionID: readString(record.sessionID),
    requestID: readString(record.id) ?? readString(record.requestID),
    phase: readString(record.reply) === undefined ? "asked" : "replied",
    summary: [action, ...resources].filter((part) => part !== undefined).join(" ") || undefined,
  };
}

/** One decoded form field option. */
export interface DecodedFormFieldOption {
  readonly label: string;
  readonly value: string;
}

/** One decoded form field of the kinds the bridge can answer. */
export interface DecodedFormField {
  readonly key: string;
  readonly kind: "choice" | "boolean" | "free";
  readonly question: string;
  readonly options: readonly DecodedFormFieldOption[];
  readonly custom: boolean;
}

/** Pure decoder for form lifecycle facts over the native form.created shape. */
export function decodeFormEvent(data: unknown): {
  readonly sessionID: string | undefined;
  readonly formID: string | undefined;
  readonly phase: "created" | "settled";
  readonly title: string | undefined;
  readonly fields: readonly DecodedFormField[];
} {
  const record = asRecord(data) ?? {};
  const form = asRecord(record.form) ?? record;
  const rawFields = Array.isArray(form.fields) ? form.fields : [];
  const fields: DecodedFormField[] = [];
  for (const entry of rawFields) {
    const field = asRecord(entry);
    const key = readString(field?.key);
    if (field === undefined || key === undefined) continue;
    const options: DecodedFormFieldOption[] = [];
    for (const rawOption of Array.isArray(field.options) ? field.options : []) {
      const option = asRecord(rawOption);
      const label = readString(option?.label) ?? readString(option?.value);
      if (option === undefined || label === undefined) continue;
      options.push({ label, value: readString(option?.value) ?? label });
    }
    const kind: DecodedFormField["kind"] =
      field.type === "boolean" ? "boolean" : options.length > 0 ? "choice" : "free";
    const question =
      readString(field.title) ?? readString(field.description) ?? readString(form.title) ?? key;
    fields.push({ key, kind, question, options, custom: field.custom === true || kind === "free" });
  }
  return {
    sessionID: readString(form.sessionID) ?? readString(record.sessionID),
    formID: readString(form.id) ?? readString(record.id),
    phase:
      readString(record.answers) !== undefined || record.answers === null ? "settled" : "created",
    title: readString(form.title),
    fields,
  };
}
