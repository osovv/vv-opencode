import { describe, expect, test } from "bun:test";
import { SessionFileCache, SessionModelCache } from "./session-state.js";

describe("session model cache", () => {
  test("stores and returns model info per session", () => {
    const cache = new SessionModelCache();
    cache.set("ses_1", { providerID: "deepseek", modelID: "deepseek-v4-flash" });
    cache.set("ses_2", { providerID: "kimi-for-coding", modelID: "k3" });

    expect(cache.get("ses_1")).toEqual({ providerID: "deepseek", modelID: "deepseek-v4-flash" });
    expect(cache.get("ses_2")).toEqual({ providerID: "kimi-for-coding", modelID: "k3" });
    expect(cache.get("ses_missing")).toBeUndefined();
  });

  test("overwrites on re-set and removes on delete", () => {
    const cache = new SessionModelCache();
    cache.set("ses_1", { providerID: "deepseek", modelID: "deepseek-v4-flash" });
    cache.set("ses_1", { providerID: "openai", modelID: "gpt-5.4" });
    expect(cache.get("ses_1")).toEqual({ providerID: "openai", modelID: "gpt-5.4" });

    cache.delete("ses_1");
    expect(cache.get("ses_1")).toBeUndefined();
  });
});

describe("session file cache", () => {
  test("session deletion leaves another session's read proof intact", () => {
    const cache = new SessionFileCache();
    const snap = { mtimeMs: 5, size: 2 };
    for (const id of ["one", "two"]) cache.record(id, "file", snap);
    cache.delete("one");
    expect(cache.check("one", "file", snap)).toBe("unread");
    expect(cache.check("two", "file", snap)).toBe("fresh");
  });
  test("reports unread for files never recorded in the session", () => {
    const cache = new SessionFileCache();
    expect(cache.check("ses_1", "/tmp/a.ts", { mtimeMs: 1, size: 2 })).toBe("unread");
  });

  test("reports fresh when mtime and size match the recorded snapshot", () => {
    const cache = new SessionFileCache();
    cache.record("ses_1", "/tmp/a.ts", { mtimeMs: 100, size: 42 });
    expect(cache.check("ses_1", "/tmp/a.ts", { mtimeMs: 100, size: 42 })).toBe("fresh");
  });

  test("reports drifted when mtime or size changed or the file vanished", () => {
    const cache = new SessionFileCache();
    cache.record("ses_1", "/tmp/a.ts", { mtimeMs: 100, size: 42 });
    expect(cache.check("ses_1", "/tmp/a.ts", { mtimeMs: 101, size: 42 })).toBe("drifted");
    expect(cache.check("ses_1", "/tmp/a.ts", { mtimeMs: 100, size: 43 })).toBe("drifted");
    expect(cache.check("ses_1", "/tmp/a.ts", undefined)).toBe("drifted");
  });

  test("isolates sessions and paths from each other", () => {
    const cache = new SessionFileCache();
    cache.record("ses_1", "/tmp/a.ts", { mtimeMs: 100, size: 42 });
    expect(cache.check("ses_2", "/tmp/a.ts", { mtimeMs: 100, size: 42 })).toBe("unread");
    expect(cache.check("ses_1", "/tmp/b.ts", { mtimeMs: 100, size: 42 })).toBe("unread");

    cache.forget("ses_1", "/tmp/a.ts");
    expect(cache.check("ses_1", "/tmp/a.ts", { mtimeMs: 100, size: 42 })).toBe("unread");
  });
});
