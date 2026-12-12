// FILE: src/plugins/web-tools/http.test.ts
// VERSION: 1.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Verify bounded HTTP transport, guarded GET redirects, shared deadline, caller abort, size cap, HTTP and network errors, and fetch injection.
//   SCOPE: Deterministic tests using injected fetch implementations; no real network I/O.
//   DEPENDS: [bun:test, src/plugins/web-tools/http.ts]
//   LINKS: [M-WEB-HTTP, V-M-WEB-HTTP]
//   ROLE: TEST
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   URL - Stable request URL used by transport tests.
//   signalAwareFetch - Hanging fetch fixture that rejects when aborted.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-NATIVE-REDIRECTS T-001 - Verify cancellation, denial and bounded redirect destinations.]
// END_CHANGE_SUMMARY

import { describe, expect, test } from "bun:test";
import { requestBounded, WebHttpError, type FetchLike } from "./http.js";

const URL = "https://example.test/resource";

/** A fetch that respects the abort signal and otherwise never resolves. */
const signalAwareFetch: FetchLike = (_url, init) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    if (signal?.aborted) {
      reject(new Error("aborted"));
      return;
    }
    signal?.addEventListener("abort", () => reject(new Error("aborted")));
  });

describe("requestBounded", () => {
  test("all direct redirects share one signal and stop before an eleventh follow", async () => {
    const destinations: string[] = [];
    const signals = new Set<AbortSignal>();
    let requests = 0;
    await expect(
      requestBounded(
        {
          url: URL,
          timeoutMs: 1000,
          maxBytes: 100,
          authorizeRedirect: async (target, signal) => {
            destinations.push(target);
            signals.add(signal);
          },
        },
        async (url, init) => {
          expect(init?.redirect).toBe("manual");
          signals.add(init!.signal!);
          if (requests) expect(url).toBe(destinations.at(-1)!);
          const status = [301, 302, 303, 307, 308][requests++ % 5]!;
          return new Response(null, { status, headers: { location: `/next/${requests}#ignored` } });
        },
      ),
    ).rejects.toMatchObject({ code: "HTTP_ERROR" });
    expect(requests).toBe(11);
    expect(destinations).toHaveLength(10);
    expect(destinations.at(-1)).toBe("https://example.test/next/10");
    expect(signals.size).toBe(1);
  });

  test("unsupported redirects do not disclose the destination or request approval", async () => {
    for (const location of [
      "https://private@example.test",
      "ftp://private.test",
      "http://[private",
      "",
    ]) {
      let asked = false;
      const error = await requestBounded(
        {
          url: URL,
          timeoutMs: 1000,
          maxBytes: 100,
          authorizeRedirect: async () => {
            asked = true;
          },
        },
        async () => new Response(null, { status: 302, headers: { location } }),
      ).catch((reason) => reason);
      expect(error).toMatchObject({ code: "HTTP_ERROR", status: 302 });
      expect(String(error)).not.toContain("private");
      expect(asked).toBe(false);
    }
  });

  test("late or unresponsive approval cannot outlive the shared redirect budget", async () => {
    for (const authorizeRedirect of [
      async () => {
        Bun.sleepSync(40);
      },
      () => new Promise<void>(() => {}),
    ]) {
      let requests = 0;
      await expect(
        requestBounded({ url: URL, timeoutMs: 15, maxBytes: 100, authorizeRedirect }, async () =>
          ++requests === 1
            ? new Response(null, { status: 302, headers: { location: "/next" } })
            : new Response("too late"),
        ),
      ).rejects.toMatchObject({ code: "TIMEOUT" });
      expect(requests).toBe(1);
    }
  });

  test("cancellation during redirect approval cannot dispatch the next hop", async () => {
    for (const code of ["TIMEOUT", "ABORTED"]) {
      const caller = new AbortController();
      let requests = 0;
      await expect(
        requestBounded(
          {
            url: URL,
            timeoutMs: 30,
            maxBytes: 100,
            abort: caller.signal,
            authorizeRedirect: async (_, signal) => {
              if (code === "ABORTED") caller.abort();
              else
                await new Promise<void>((resolve) =>
                  signal.addEventListener("abort", () => resolve(), { once: true }),
                );
            },
          },
          async () => {
            requests++;
            return new Response(null, { status: 307, headers: { location: "/later" } });
          },
        ),
      ).rejects.toMatchObject({ code });
      expect(requests).toBe(1);
    }
  });

  test("resolves a 200 response within limits with status, bytes, and finalUrl", async () => {
    const okFetch: FetchLike = async () => new Response("hello", { status: 200 });
    const response = await requestBounded({ url: URL, timeoutMs: 1000, maxBytes: 100 }, okFetch);
    expect(response.status).toBe(200);
    expect(new TextDecoder().decode(response.bytes)).toBe("hello");
    expect(response.finalUrl).toBe(URL);
  });

  test("rejects with TIMEOUT when the request exceeds timeoutMs", async () => {
    await expect(
      requestBounded({ url: URL, timeoutMs: 20, maxBytes: 100 }, signalAwareFetch),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  test("rejects with ABORTED when the caller abort signal fires", async () => {
    const controller = new AbortController();
    const promise = requestBounded(
      { url: URL, timeoutMs: 5000, maxBytes: 100, abort: controller.signal },
      signalAwareFetch,
    );
    setTimeout(() => controller.abort(), 10);
    await expect(promise).rejects.toMatchObject({ code: "ABORTED" });
  });

  test("rejects with ABORTED when the caller signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      requestBounded(
        { url: URL, timeoutMs: 5000, maxBytes: 100, abort: controller.signal },
        signalAwareFetch,
      ),
    ).rejects.toMatchObject({ code: "ABORTED" });
  });

  test("rejects with OVERSIZED when the body exceeds maxBytes", async () => {
    const bigFetch: FetchLike = async () => new Response("hello world", { status: 200 });
    await expect(
      requestBounded({ url: URL, timeoutMs: 1000, maxBytes: 5 }, bigFetch),
    ).rejects.toMatchObject({ code: "OVERSIZED" });
  });

  test("rejects with HTTP_ERROR carrying the status for non-2xx responses", async () => {
    const notFoundFetch: FetchLike = async () => new Response("nope", { status: 404 });
    const error = await requestBounded(
      { url: URL, timeoutMs: 1000, maxBytes: 100 },
      notFoundFetch,
    ).catch((caught) => caught);
    expect(error).toBeInstanceOf(WebHttpError);
    expect(error.code).toBe("HTTP_ERROR");
    expect(error.status).toBe(404);
  });

  test("rejects with NETWORK_ERROR on a connection failure", async () => {
    const failingFetch: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };
    await expect(
      requestBounded({ url: URL, timeoutMs: 1000, maxBytes: 100 }, failingFetch),
    ).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  test("uses the injected fetchImpl as the only network path", async () => {
    let called = 0;
    const countingFetch: FetchLike = async () => {
      called += 1;
      return new Response("ok", { status: 200 });
    };
    await requestBounded({ url: URL, timeoutMs: 1000, maxBytes: 100 }, countingFetch);
    expect(called).toBe(1);
  });
});
