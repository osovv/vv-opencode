import { describe, expect, test } from "bun:test";
import type { VvocConfigSnapshot } from "../lib/config-layers.js";
import { createDefaultVvocConfig } from "../lib/vvoc-config.js";
import {
  canonicalModelVariant,
  decodeSessionCreatedEvent,
  effectiveRuntimeConfig,
  isConfigUpdateEvent,
  parseRoleSelections,
} from "./snapshot-config.js";

function makeSnapshot(roles = {}): VvocConfigSnapshot {
  const config = createDefaultVvocConfig();
  return {
    config: { ...config, roles: { ...config.roles, ...roles } },
    source: { kind: "project", path: "/p/.vvoc/vvoc.json" },
    warnings: [],
    loadedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("effectiveRuntimeConfig", () => {
  test("captures effective roles, built-in agent bindings, and the full vvoc document", () => {
    const effective = effectiveRuntimeConfig(makeSnapshot({ default: "prov/m1" }));
    expect(effective.roles.default).toBe("prov/m1");
    expect(effective.agentRoles.build).toBe("default");
    expect(effective.agentRoles.guardian).toBe("fast");
    expect(effective.agentRoles["vv-controller"]).toBe("smart");
    expect(effective.vvoc?.plugins).toBeDefined();
    expect(effective.sourcePath).toBe("/p/.vvoc/vvoc.json");
  });

  test("uses the snapshot's worker role without seeding a second default", () => {
    const fallback = effectiveRuntimeConfig(makeSnapshot({ default: "prov/A#high" }));
    expect(fallback.roles).not.toHaveProperty("implementer");
    expect(fallback.agentRoles["vv-implementer"]).toBe("default");
    const custom = effectiveRuntimeConfig(makeSnapshot({ implementer: "prov/B" }));
    expect(custom.agentRoles["vv-implementer"]).toBe("implementer");
    expect(custom.agentRoles["vv-reviewer"]).toBe("reviewer");
    expect(custom.agentRoles.general).toBe("default");
  });

  test("parses role selections and fails loudly on an invalid binding", () => {
    expect(parseRoleSelections({ smart: "prov/m2#xhigh" })).toEqual({
      smart: { providerID: "prov", modelID: "m2", variant: "xhigh" },
    });
    expect(() => parseRoleSelections({ smart: "nope" })).toThrow(/invalid model binding/);
  });
});

describe("canonical selection normalization", () => {
  test("the native absent/`default` variant is not a distinct selection", () => {
    expect(canonicalModelVariant(undefined)).toBeUndefined();
    expect(canonicalModelVariant("default")).toBeUndefined();
    expect(canonicalModelVariant("thinking")).toBe("thinking");
  });
});

describe("event decoding", () => {
  test("session.created decodes the session location from the envelope or data", () => {
    expect(
      decodeSessionCreatedEvent({
        type: "session.created",
        location: { directory: "/workspace/envelope" },
        data: { sessionID: "ses_1", location: { directory: "/workspace/data" } },
      }),
    ).toEqual({ sessionID: "ses_1", locationDirectory: "/workspace/envelope" });
    expect(
      decodeSessionCreatedEvent({
        type: "session.created",
        data: { sessionID: "ses_1", location: { directory: "/workspace/data" } },
      }),
    ).toEqual({ sessionID: "ses_1", locationDirectory: "/workspace/data" });
    expect(decodeSessionCreatedEvent({ type: "session.deleted" })).toBeUndefined();
    expect(
      decodeSessionCreatedEvent({ type: "session.created", data: { sessionID: "ses_1" } }),
    ).toEqual({ sessionID: "ses_1" });
    expect(
      decodeSessionCreatedEvent({ type: "session.created", data: { sessionID: 42 } }),
    ).toBeUndefined();
  });

  test("only config.updated invalidates the cached effective config", () => {
    expect(isConfigUpdateEvent({ type: "config.updated" })).toBe(true);
    expect(isConfigUpdateEvent({ type: "model.updated" })).toBe(false);
    expect(isConfigUpdateEvent({ type: "agent.updated" })).toBe(false);
  });
});
