// FILE: src/lib/orchestration.test.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify the legacy recorded-profile vocabulary, strict parsing, recorded-profile policy resolution, prompt isolation, and workflow capabilities.
//   SCOPE: Pure deterministic tests for src/lib/orchestration.ts.
//   DEPENDS: [bun:test, src/lib/orchestration.js]
//   LINKS: [M-ORCHESTRATION-PROFILES, V-M-ORCHESTRATION-PROFILES]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   [test scenarios] - Recorded-profile coverage is expressed through module-level tests.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-REMOVE-SESSION-ORCHESTRATION-PROFILES T-002 - The domain covers legacy recorded profiles only: no config construction, no absent-section default, and no policy for an absent profile.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";

import {
  ORCHESTRATION_PROFILE_NAMES,
  parseOrchestrationProfile,
  policyForRecordedProfile,
} from "./orchestration.js";

// START_BLOCK_PROFILE_DOMAIN_TESTS
describe("recorded orchestration profile domain", () => {
  test("uses stable legacy names and resolves none for an absent profile", () => {
    expect(ORCHESTRATION_PROFILE_NAMES).toEqual([
      "single-session",
      "balanced",
      "orchestrated",
      "delegated",
    ]);
    expect(policyForRecordedProfile(undefined)).toBeUndefined();
    for (const profile of ORCHESTRATION_PROFILE_NAMES) {
      const policy = policyForRecordedProfile(profile);
      expect(policy).toBeDefined();
      expect(policy?.profile).toBe(profile);
    }
  });

  test("strictly parses supported values and rejects blank or unknown values", () => {
    expect(parseOrchestrationProfile(" single-session ", "test parse")).toBe("single-session");
    expect(parseOrchestrationProfile(" delegated ", "test parse")).toBe("delegated");

    for (const value of ["", "   ", "unknown", undefined]) {
      expect(() => parseOrchestrationProfile(value, "test parse")).toThrow("test parse");
      expect(() => parseOrchestrationProfile(value, "test parse")).toThrow("single-session");
      expect(() => parseOrchestrationProfile(value, "test parse")).toThrow("balanced");
      expect(() => parseOrchestrationProfile(value, "test parse")).toThrow("orchestrated");
      expect(() => parseOrchestrationProfile(value, "test parse")).toThrow("delegated");
    }
  });
});
// END_BLOCK_PROFILE_DOMAIN_TESTS

// START_BLOCK_CONCRETE_POLICY_TESTS
describe("resolved legacy orchestration policies", () => {
  test("contains only active-profile instructions", () => {
    for (const profile of ORCHESTRATION_PROFILE_NAMES) {
      const policy = policyForRecordedProfile(profile);
      expect(policy).toBeDefined();
      if (policy === undefined) continue;
      expect(Object.isFrozen(policy)).toBe(true);

      for (const otherProfile of ORCHESTRATION_PROFILE_NAMES) {
        if (otherProfile !== profile) {
          expect(policy.controllerSystemContext).not.toContain(otherProfile);
        }
      }
    }
  });

  test("single-session keeps working context direct and preserves the reviewer exception", () => {
    const context = policyForRecordedProfile("single-session")?.controllerSystemContext ?? "";

    for (const activity of [
      "exploration",
      "investigation",
      "planning",
      "implementation",
      "verification",
    ]) {
      expect(context).toContain(activity);
    }
    expect(context).toContain("Do not delegate working context to subagents");
    expect(context).toContain("Independent reviewer subagents remain permitted");
    expect(context).toContain("validate every finding personally");
    expect(context).toMatch(/report findings and do not\s+fix them/);
  });

  test("maps recorded profiles to workflow guidance without model inference", () => {
    expect(policyForRecordedProfile("single-session")?.workflowGuidance).toBe("review-only");
    expect(policyForRecordedProfile("balanced")?.workflowGuidance).toBe("selective");
    expect(policyForRecordedProfile("orchestrated")?.workflowGuidance).toBe("full");
    expect(policyForRecordedProfile("delegated")?.workflowGuidance).toBe("delegated");
  });

  test("delegated keeps architecture, acceptance, and verification in the primary session", () => {
    const context = policyForRecordedProfile("delegated")?.controllerSystemContext ?? "";
    const normalized = context.replace(/\s+/g, " ");

    expect(context).toContain("Keep architecture, important code reading, task contracts");
    expect(context).toContain("Delegate source implementation, tests, runtime configuration");
    expect(normalized).toContain("One active implementation worker is the default");
    expect(normalized).toContain("Read the material changed code and evidence yourself");
    expect(normalized).toContain(
      "spend independent review on materially risky changes or when the user requests it",
    );
    expect(context).toContain("Do not write complete implementation");
    expect(normalized).toContain("do not bypass the delegation policy by rewriting source through");
    expect(normalized).toContain("planning artifacts under their");
    expect(normalized).toContain("execute verification commands");
  });

  test("delegated policy carries no retired tracker machinery", () => {
    const context = policyForRecordedProfile("delegated")?.controllerSystemContext ?? "";
    const normalized = context.replace(/\s+/g, " ");

    expect(normalized).toContain("workers, including small mechanical fixes");
    expect(normalized).toContain(
      "each source keeps its own lifecycle and is never converted into another one",
    );
    expect(normalized).toContain("diagnose the stop yourself");
    expect(normalized).toContain(
      "never an unchanged retry, and never as a substitute for acceptance or review",
    );
    for (const retired of [
      "work_checkpoint",
      "work_item_open",
      "recovery operation",
      "checkpoints",
    ]) {
      expect(normalized).not.toContain(retired);
    }
  });

  test("orchestrated policy keeps the full loop without tracker machinery", () => {
    const context = policyForRecordedProfile("orchestrated")?.controllerSystemContext ?? "";
    const normalized = context.replace(/\s+/g, " ");
    expect(normalized).toContain("Use the full implementation and review workflow");
    expect(normalized).toContain("Dispatch implementers with complete task packets");
    expect(normalized).toContain("treat BLOCKED and NEEDS_CONTEXT as hard stops");
    for (const retired of ["work items", "work_item", "work_checkpoint"]) {
      expect(normalized).not.toContain(retired);
    }
  });
});
// END_BLOCK_CONCRETE_POLICY_TESTS
