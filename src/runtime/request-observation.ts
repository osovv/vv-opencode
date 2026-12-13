// FILE: src/runtime/request-observation.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Compare the last two primary context preparations within one runtime and session.
//   SCOPE: Bounded in-memory identifiers, sizes and private keyed fingerprints. Never retain prompts, schemas or message history; do not mutate a request or assert delivery.
//   DEPENDS: [node:crypto, ./context-inspection-contract.ts]
//   LINKS: [M-NATIVE-RUNTIME, V-M-NATIVE-RUNTIME, DF-CONTEXT-INSPECTION]
//   ROLE: RUNTIME
//   MAP_MODE: EXPORTS
// END_MODULE_CONTRACT
// START_MODULE_MAP
//   RequestObservations - Runtime-local observation cache with explicit invalidation.
// END_MODULE_MAP
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-INSPECT T-001 - Compare ordered system text and direct tool definitions without keeping their bodies.]
// END_CHANGE_SUMMARY

import { createHmac, randomBytes } from "node:crypto";
import {
  CONTEXT_INSPECTION_MAX_TOOLS,
  requestObservationSchema,
  type ContextRequestObservation,
} from "./context-inspection-contract.js";

// START_BLOCK_OBSERVATION
interface Draft {
  sessionID: string;
  model: { providerID: string; id: string; variant?: string | undefined };
  system: readonly { text: string; metadata?: unknown }[];
  tools: Record<string, unknown>;
}

// Use keyed boundaries only when they still describe the transformed text.
// In particular, never count a pre-redaction copy as visible.
function blocks(part: Draft["system"][number]): string[] {
  const sources = (part.metadata as { experimental?: { instructions?: unknown } } | undefined)
    ?.experimental?.instructions;
  if (!Array.isArray(sources) || sources.length > 512) return [part.text];
  let offset = 0;
  for (const [index, source] of sources.entries()) {
    if (index) {
      if (!part.text.startsWith("\n\n", offset)) return [part.text];
      offset += 2;
    }
    if (typeof source?.text !== "string" || !part.text.startsWith(source.text, offset))
      return [part.text];
    offset += source.text.length;
  }
  if (offset !== part.text.length) return [part.text];
  return sources.flatMap(({ key, text }: { key: string; text: string }) =>
    key === "core/instructions" || key === "core/cwd-instructions"
      ? text
          .split(/\n\n(?=Instructions from: )/)
          .map((file) => file.replace(/^Instructions from: [^\n]*\n/, ""))
      : [text],
  );
}

export class RequestObservations {
  readonly #key = randomBytes(32);
  readonly #latest = new Map<
    string,
    { system: string; tools: string; report: ContextRequestObservation }
  >();

  get(sessionID: string) {
    return this.#latest.get(sessionID)?.report;
  }

  delete(sessionID: string) {
    this.#latest.delete(sessionID);
  }

  clear() {
    this.#latest.clear();
  }

  observe(draft: Draft) {
    const previous = this.#latest.get(draft.sessionID);
    this.delete(draft.sessionID);
    try {
      const tools = Object.keys(draft.tools);
      if (tools.length > CONTEXT_INSPECTION_MAX_TOOLS || draft.system.length > 512) return;
      const text = draft.system.map((p) => p.text);
      if (text.some((t) => typeof t !== "string")) return;
      const systemChars = text.reduce((sum, t) => sum + t.length, 0);
      if (systemChars > 512_000) return;
      // Cap string input and visited values independently. As with the host's
      // own JSON copy, the engine can enumerate keys of one wide object before
      // visiting its values. This is not a hard CPU or allocation limit.
      let remaining = 512_000;
      let nodes = 32_000;
      const json = JSON.stringify(draft.tools, (key, value: unknown) => {
        remaining -= key.length + (typeof value === "string" ? value.length : 0);
        if (--nodes < 0 || remaining < 0) throw Error("observation budget");
        return value;
      });
      if (json.length > 512_000) return;
      const fingerprint = (input: string) =>
        createHmac("sha256", this.#key).update(input).digest("hex");
      const system = fingerprint(JSON.stringify(text));
      const definitions = fingerprint(json);
      const parts = draft.system.flatMap(blocks).filter(Boolean);
      const ref = draft.model;
      const model = `${ref.providerID}/${ref.id}${ref.variant ? `#${ref.variant}` : ""}`;
      const report = requestObservationSchema.parse({
        observedAt: Date.now(),
        model,
        tools,
        systemChars,
        toolChars: json.length,
        duplicates: parts.length - new Set(parts).size,
        ...(previous && {
          changes: {
            model: model !== previous.report.model,
            system: system !== previous.system,
            tools: definitions !== previous.tools,
            added: tools.filter((name) => !previous.report.tools.includes(name)),
            removed: previous.report.tools.filter((name) => !tools.includes(name)),
          },
        }),
      });
      if (this.#latest.size >= 64) this.delete(this.#latest.keys().next().value!);
      this.#latest.set(draft.sessionID, { system, tools: definitions, report });
    } catch {
      // Unsupported host shapes are missing observations, not dispatch failures.
    }
  }
}
// END_BLOCK_OBSERVATION
