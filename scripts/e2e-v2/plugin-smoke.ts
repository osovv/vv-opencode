import { once } from "node:events";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import {
  buildHostEnv,
  createNativeApi,
  createOwnedScratch,
  OwnedProcesses,
  PINNED_HOST_SHA256,
  removeOwnedScratch,
  sha256File,
  waitForRegisteredService,
  type NativeHttpApi,
} from "./host.js";

export async function pluginSmoke(binary: string) {
  const executable = await realpath(binary);
  if ((await sha256File(executable)) !== PINNED_HOST_SHA256)
    throw Error("refusing unpinned smoke host");
  const scratch = await createOwnedScratch(process.env.VVOC_E2E_SCRATCH ?? "/tmp/opencode");
  const root = scratch.dir;
  const processes = new OwnedProcesses();
  let provider: Bun.Server<undefined> | undefined;
  return {
    root,
    listen(fetch: (request: Request) => Promise<Response>) {
      if (provider) throw Error("provider already running");
      provider = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch });
      return `http://127.0.0.1:${provider.port}`;
    },
    async start(directory: string, cwd = root) {
      const env = buildHostEnv(
        {},
        {
          PATH: process.env.PATH ?? "/usr/bin:/bin",
          HOME: join(root, "home"),
          XDG_CONFIG_HOME: join(root, "cfg"),
          XDG_DATA_HOME: join(root, "data"),
          XDG_STATE_HOME: join(root, "state"),
          XDG_CACHE_HOME: join(root, "cache"),
          LOOPBACK_API_KEY: "smoke-key",
          OPENCODE_DISABLE_MODELS_FETCH: "1",
        },
      );
      for (const dir of ["home", "cfg", "data", "state", "cache"]) {
        await mkdir(join(root, dir), { recursive: true });
      }
      const probe = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response("") });
      const port = probe.port;
      await probe.stop(true);
      if (!port) throw Error("missing loopback port");
      const child = processes.spawn(
        executable,
        [
          "serve",
          "--service",
          "--hostname",
          "127.0.0.1",
          "--port",
          String(port),
          "--log-level",
          "error",
        ],
        { cwd, env },
      );
      await once(child, "spawn");
      child.stdout?.resume();
      child.stderr?.resume();
      const password = await waitForRegisteredService({
        servicePath: join(root, "state", "opencode", "service.json"),
      });
      const apiFor = (location: string) =>
        createNativeApi({
          baseUrl: `http://127.0.0.1:${port}`,
          password,
          directory: location,
        });
      const api = apiFor(directory);
      const deadline = Date.now() + 45_000;
      // Service registration precedes model and agent discovery.
      for (const [path, id] of [
        ["/api/model", "seam-smart"],
        ["/api/agent", "build"],
      ]) {
        for (;;) {
          const result = await api(path).catch(() => undefined);
          if (result?.status === 200 && result.text.includes(id)) break;
          if (Date.now() >= deadline) throw Error(`smoke host not ready: ${path}`);
          await Bun.sleep(250);
        }
      }
      return apiFor;
    },
    async [Symbol.asyncDispose]() {
      try {
        await processes.stopAll();
      } finally {
        try {
          await provider?.stop(true);
        } finally {
          await removeOwnedScratch(scratch);
        }
      }
    },
  };
}

export async function smokeTurn(
  api: NativeHttpApi,
  directory: string,
  text: string,
  options: {
    agent?: string;
    permissions?: readonly { action: string; resource: string; effect: string }[];
  } = {},
) {
  const created = await api("/api/session", {
    method: "POST",
    body: JSON.stringify({ location: { directory }, ...options }),
  });
  const sessionID = (created.body as { data?: { id?: unknown } })?.data?.id;
  if (created.status !== 200 || typeof sessionID !== "string" || !sessionID) {
    throw Error(`session create failed: HTTP ${created.status}`);
  }
  const sent = Date.now();
  const prompt = await api(`/api/session/${sessionID}/prompt`, {
    method: "POST",
    body: JSON.stringify({ text }),
  });
  if (prompt.status >= 400) throw Error(`prompt failed: HTTP ${prompt.status}`);
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const result = await api(`/api/session/${sessionID}/context`);
    const entries = (
      result.body as {
        data?: Array<{
          type: string;
          time?: { created?: number };
          outcome?: string;
          error?: { message?: string };
          content?: unknown;
        }>;
      }
    )?.data;
    if (result.status === 200 && Array.isArray(entries)) {
      const idle = entries.find(
        (e) => e.type === "idle" && typeof e.time?.created === "number" && e.time.created >= sent,
      );
      if (idle) return { sessionID, entries, idle };
    }
    await Bun.sleep(400);
  }
  throw Error("no fresh terminal event for smoke turn");
}
