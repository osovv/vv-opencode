#!/usr/bin/env bun
// FILE: scripts/e2e-v2/core.ts
// VERSION: 2.0.0
// START_MODULE_CONTRACT
//   PURPOSE: Run isolated packed-host cases including source and worktree control discovery, native versus compact skill delivery, automatic cache scheduling and bounded evidence for the installed aggregate and subagent cancellation.
//   SCOPE: Keep catalog fixtures outside dist. Check the validators and result schemas of the selected artifact. Ownership-marked scratch creation/removal, in-process loopback provider, packed fixture plugin materialization, exact-PID host startup/restart/teardown, bounded control-plane and native API driver, native controller delivery and custom system isolation on primary requests, case execution, and evidence writing. Default evidence paths resolve under the harness scratch base and never inside the workspace. It never signs services, never kills by name, and never dispatches to a non-loopback origin. Prove actual packed prompt installation, native resources and independent discovery without artifact enforcement; read MiMo variants from the installed provider patch. Check the installed catalog, fixtures and package identity directly.
//   DEPENDS: [scripts/agent-tool-catalog.ts, node:fs/promises, node:net, node:path, node:url, scripts/e2e-v2/cases.ts, scripts/e2e-v2/host.ts, scripts/e2e-v2/provider.ts, scripts/e2e-v2/context-management.ts]
//   LINKS: [M-E2E-V2-HARNESS, V-M-E2E-V2-HARNESS]
//   ROLE: SCRIPT
//   INVARIANT: Admit real work before checking new family settings. Require native usage projections without a local telemetry log. Twelve installed paths expose eleven plugins, with one editor shared by both paths, root exports and aggregate. Only the quiet CLI fixture excludes background summaries and warming. Status and doctor identify the actual pinned host, not just its support range. Fresh discovery excludes retired profiles and exposes native worker restrictions; background delivery uses vv-reviewer. Cancellation requires a cancelled notification for the exact active implementer job's child.
//   MAP_MODE: LOCALS
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   CoreRunOptions - Inputs controlling one core real-host run.
//   CoreRunSummary - Machine-readable summary of one core real-host run.
//   defaultEvidencePath - Default evidence location under the harness scratch base, kept outside the workspace.
//   getFreePort - Reserve and release a loopback TCP port.
//   delay - Promise-based millisecond delay used by host lifecycle polling.
//   waitForPidExit - True once an owned PID no longer exists; polls without signalling anything else.
//   writeVvocRolesFile - Render and write the isolated project's canonical vvoc role configuration.
//   fixturePluginSource - Generate the isolated fixture plugin entry that wraps the packed actual plugin.
//   opencodeConfig - Render the isolated project's native OpenCode configuration.
//   controlFetch - Bounded JSON fetch against the fixture control plane.
//   createDriver - Build the driver that talks to the owned host and its control plane.
//   runCore - Execute the packed core real-host run and return its summary.
//   requireHostBinary - Resolve the pinned host binary or throw a bounded diagnostics error.
//   AggregateCheck - One aggregate real-host parity observation.
//   aggregateOpencodeConfig - Broad-allow native config that loads the installed package directory as the root aggregate.
//   bootAggregateHost - Start an installed aggregate host; discovery runs use the real prompt installer, not fixture agents.
//   aggregatePrompt - Send one prompt through the native API and return the created session id.
//   primarySystem - Read the system message of a specific primary loopback request.
//   checkNativeUsage - Check native prompt version, installed CLI counters, provider isolation and no JSONL.
//   runAggregateParity - Drive installed-aggregate real-host parity: analytics usage and peak-hours PRIMARY dispatch gating.
//   createFetchOracle - Loopback HTTP target that counts inbound fetches (web_fetch side-effect oracle).
//   controlDelay - Promise-based millisecond delay used by control-plane permission polling.
//   waitForPendingPermission - Poll the native session permission list for the first pending request id.
//   replyPermission - Reply to one native permission request.
//   controlPrompt - Open a session with readiness retries, then prompt once.
//   hasNativeAgentInventory - Check fresh host profiles and native permission rules.
//   runIndependentDiscovery - Compare native and external discovery on two isolated installed hosts and observe real tool results.
//   runToolControlPlaneParity - Drive permission-gated tool cases through the loopback provider and native permission decisions, plus the explicit subagent model preservation check.
//   AnyRecord - Loose record shape for validating native payloads.
//   isAnyRecord - True when a value is a non-array object.
//   collectTypedParts - Collect every nested object that carries a type string (native part shapes).
//   pollFor - Poll an async producer until it satisfies a predicate or the deadline passes.
//   childCancellationOutcome - Read the exact active child's synthetic subagent outcome, excluding successful finding delivery.
//   RETIRED_WORKFLOW_TOOLS - Tool ids retired with the workflow plugin; never visible to a model.
//   NATIVE_FINDING_MARKER - Marker proving a plain reviewer finding reached the parent session.
//   readWorkflowSentinelFiles - List workflow-state sentinel files under an isolated vvoc data home.
//   runNativeDeliveryParity - Drive native subagent delivery parity: plain background review finding, retired-tool absence, untouched sentinel state, and distinct cancellation.
//   ROOT_PLUGIN_EXPORTS - Native server plugin named exports the packed root aggregate must publish.
//   OWNED_TOOL_IDS - The five vvoc-owned tool ids; the host subagent tool is never an owned registration.
//   InstalledSurfaceCheck - One installed-artifact surface check.
//   InstalledSurfaceResult - Outcome of the installed-artifact surface checks.
//   nativeEntryIssue - Assert a module value is a native { id, setup | effect } entry.
//   runInstalledSurface - Verify the installed package surface, presets, managed assets, and installed CLI lifecycle.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-TOOL-FIXTURES T-001 - Bind verification fixtures to source or actual artifact schemas.]
//   PREVIOUS: [C-NATIVE-USAGE T-004 - Verify installed native usage without JSONL.]
//   PREVIOUS: [C-REMOVE-WORKFLOW-PLUGIN - Replaced the workflow parity tier with native delivery parity: background reviewer plain-finding delivery, retired-tool absence on fresh and resumed turns, untouched sentinel state, and a distinct cancellation case; registry constants narrowed to eleven plugins and four owned tools; the review child is detected by its plain review-request packet, the editor pair is asserted routed, cancellation interrupts the parent session that owns the in-flight call (observed 2.2.5 semantics), and the aggregate fixture materializes the managed subagent markdown a real install writes.]
// END_CHANGE_SUMMARY

import { createServer } from "node:net";
import { loadBuiltToolCatalog, validateAgentToolCatalog } from "../agent-tool-catalog.js";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, readdir, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  coreCases,
  Checks,
  ORDERING_DELAY_MARKER,
  type CaseResult,
  type CoreDriver,
} from "./cases.js";
import {
  OwnedProcesses,
  buildHostEnv,
  createNativeApi,
  createOwnedScratch,
  discoverHostBinary,
  installPackedPackageWithDependencies,
  installedArtifactPathIssues,
  packWorkspace,
  redactEnv,
  removeOwnedScratch,
  runCommand,
  sha256File,
  verifyPackedArtifact,
  waitForRegisteredService,
  type OwnedScratch,
  PINNED_HOST_SHA256,
  PINNED_HOST_VERSION,
  PINNED_SOURCE_COMMIT,
} from "./host.js";
import {
  createLoopbackProvider,
  readProviderTrace,
  type ProviderRequestRecord,
} from "./provider.js";

/** Inputs controlling one core real-host run. */
export interface CoreRunOptions {
  readonly workspaceRoot: string;
  readonly hostBinary: string;
  readonly scratchBase: string;
  readonly evidencePath?: string;
  readonly build?: boolean;
  readonly keepScratch?: boolean;
  readonly caseTimeoutMs?: number;
}

/** Machine-readable summary of one core real-host run. */
export interface CoreRunSummary {
  readonly ok: boolean;
  readonly cases: readonly CaseResult[];
  readonly evidencePath?: string;
  readonly tarballSha256?: string;
  readonly installed?: {
    readonly packageDir: string;
    readonly packageVersion: string;
    readonly resolvedDependencies: Readonly<Record<string, string>>;
    readonly loadedPaths: Readonly<Record<string, string>>;
  };
  readonly installedSurface?: InstalledSurfaceResult;
  readonly aggregateChecks?: readonly AggregateCheck[];
  readonly error?: string;
}

/**
 * Default evidence location under the harness scratch base. Evidence never
 * lands inside the workspace, so a run leaves no files in the GRACE change
 * tree and `grace lint` stays green right after a run.
 */
export function defaultEvidencePath(scratchBase: string, fileName: string): string {
  return join(scratchBase, "vvoc-e2e-evidence", fileName);
}

// START_BLOCK_PORT
/** Reserve and release a loopback TCP port. */
export async function getFreePort(): Promise<number> {
  return new Promise((resolvePromise, rejectPromise) => {
    const server = createServer();
    server.once("error", rejectPromise);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      server.close(() => resolvePromise(port));
    });
  });
}
// END_BLOCK_PORT

const delay = (ms: number) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

/** True once an owned PID no longer exists; polls without signalling anything else. */
async function waitForPidExit(pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    if (Date.now() > deadline) return false;
    await delay(200);
  }
}

// START_BLOCK_VVOC_CONFIG
/** Render and write the isolated project's canonical vvoc role configuration. */
async function writeVvocRolesFile(input: {
  readonly workspaceRoot: string;
  readonly projectDir: string;
  readonly allPlain: boolean;
}): Promise<void> {
  const modulePath = pathToFileURL(join(input.workspaceRoot, "dist", "lib", "vvoc-config.js")).href;
  const mod = (await import(modulePath)) as {
    createDefaultVvocConfig(): Record<string, unknown>;
    renderVvocConfig(config: Record<string, unknown>): string;
  };
  const config = mod.createDefaultVvocConfig() as { roles: Record<string, string> };
  config.roles = {
    default: input.allPlain ? "loopback/seam-smart#plain" : "loopback/seam-smart#override",
    smart: input.allPlain ? "loopback/seam-smart#plain" : "loopback/seam-smart#override",
    fast: "loopback/seam-smart#plain",
    reviewer: "loopback/seam-smart#plain",
  };
  await writeFile(join(input.projectDir, ".vvoc", "vvoc.json"), mod.renderVvocConfig(config));
}
// END_BLOCK_VVOC_CONFIG

// START_BLOCK_FIXTURE_FILES
/** Generate the isolated fixture plugin entry that wraps the packed actual plugin. */
function fixturePluginSource(input: {
  readonly fixtureFactoryPath: string;
  readonly packedPackageDir: string;
}): string {
  return [
    `import { createHarnessPlugin } from ${JSON.stringify(input.fixtureFactoryPath)};`,
    `import { ModelRolesPlugin } from "@osovv/vv-opencode/plugins/model-roles";`,
    `import { acquireNativeSnapshotRuntime } from ${JSON.stringify(
      join(input.packedPackageDir, "dist", "runtime", "context.js"),
    )};`,
    `export default createHarnessPlugin({`,
    `  modelRolesPlugin: ModelRolesPlugin,`,
    `  acquireRuntime: (ctx) => acquireNativeSnapshotRuntime(ctx),`,
    `  controlFilePath: process.env.VVOC_E2E_CONTROL_FILE,`,
    `  providerOrigin: process.env.VVOC_E2E_PROVIDER_ORIGIN,`,
    `  allowedProviders: (process.env.VVOC_E2E_ALLOWED_PROVIDERS ?? "loopback").split(","),`,
    `  tracePath: process.env.VVOC_E2E_TRACE,`,
    `  delayMarker: process.env.VVOC_E2E_DELAY_MARKER,`,
    `  delayMs: Number(process.env.VVOC_E2E_DELAY_MS ?? "0"),`,
    `});`,
    ``,
  ].join("\n");
}

/** Render the isolated project's native OpenCode configuration. */
function opencodeConfig(input: {
  readonly providerPort: number;
  readonly pluginDir: string;
}): unknown {
  return {
    model: "loopback/seam-smart",
    permissions: [
      { action: "e2e.probe.allow", resource: "e2e://resource", effect: "ask" },
      { action: "e2e.probe.deny", resource: "e2e://resource", effect: "ask" },
      { action: "e2e.guard.allow", resource: "e2e://resource", effect: "ask" },
      { action: "e2e.guard.deny", resource: "e2e://resource", effect: "ask" },
    ],
    providers: {
      loopback: {
        name: "E2E Loopback",
        package: "@opencode/ai/providers/openai-compatible",
        env: ["LOOPBACK_API_KEY"],
        settings: {
          baseURL: `http://127.0.0.1:${input.providerPort}/v1`,
          provider: "loopback",
        },
        models: {
          "seam-smart": {
            name: "Seam Smart",
            settings: { reasoningEffort: "low" },
            variants: [
              {
                id: "override",
                settings: { reasoningEffort: "high" },
                body: { smoke_variant: "override" },
              },
              {
                id: "plain",
                settings: { reasoningEffort: "minimal" },
                body: { smoke_variant: "plain" },
              },
            ],
          },
          "seam-fast": { name: "Seam Fast" },
        },
      },
    },
    agents: {
      "vv-controller": {
        description: "Core controller agent for explicit-agent creation controls",
        mode: "primary",
        model: "loopback/seam-smart#override",
      },
    },
    plugins: [{ package: input.pluginDir }],
  };
}
// END_BLOCK_FIXTURE_FILES

/** Bounded JSON fetch against the fixture control plane. */
async function controlFetch(
  origin: string,
  nonce: string,
  path: string,
  init?: { readonly method?: string; readonly body?: unknown },
  timeoutMs = 30_000,
): Promise<{ status: number; body: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${origin}${path}`, {
      method: init?.method ?? "GET",
      headers: {
        "x-e2e-nonce": nonce,
        ...(init?.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      signal: controller.signal,
    });
    const text = (await response.text()).slice(0, 512 * 1024);
    let body: any;
    try {
      body = text.length > 0 ? JSON.parse(text) : undefined;
    } catch {
      body = text;
    }
    return { status: response.status, body };
  } finally {
    clearTimeout(timer);
  }
}

// START_BLOCK_DRIVER
/** Build the driver that talks to the owned host and its control plane. */
function createDriver(input: {
  readonly workspaceRoot: string;
  readonly scratchDir: string;
  readonly projectDir: string;
  readonly providerPort: number;
  readonly packedSha256: string;
  readonly packageDir: string;
  readonly packedVersion: string;
  readonly hostSha256: string;
  readonly api: ReturnType<typeof createNativeApi>;
  readonly control: CoreDriver["control"];
  readonly latestControl: CoreDriver["latestControl"];
}): CoreDriver {
  const readTrace = async (): Promise<ProviderRequestRecord[]> =>
    readProviderTrace(join(input.scratchDir, "trace", "provider.jsonl"));
  return {
    workspaceRoot: input.workspaceRoot,
    scratchDir: input.scratchDir,
    projectDir: input.projectDir,
    providerPort: input.providerPort,
    packedSha256: input.packedSha256,
    packageDir: input.packageDir,
    packedVersion: input.packedVersion,
    hostSha256: input.hostSha256,
    sourceCommit: PINNED_SOURCE_COMMIT,
    missingAttachmentUri: pathToFileURL(join(input.scratchDir, "definitely-missing-attachment.txt"))
      .href,
    api: input.api,
    control: input.control,
    latestControl: input.latestControl,
    async createSession(body = {}) {
      const response = await input.api("/api/session", {
        method: "POST",
        body: JSON.stringify({ location: { directory: input.projectDir }, ...body }),
      });
      const id = (response.body as { data?: { id?: string } } | undefined)?.data?.id;
      if (typeof id !== "string" || id.length === 0) {
        throw new Error(`session create failed (${response.status}): ${response.text}`);
      }
      return id;
    },
    async deleteSession(id) {
      await input.api(`/api/session/${id}`, { method: "DELETE" }).catch(() => undefined);
    },
    async sessionInfo(id) {
      const response = await input.api(`/api/session/${id}`);
      return (response.body as { data?: any } | undefined)?.data;
    },
    async listSessions() {
      const response = await input.api(
        `/api/session?location[directory]=${encodeURIComponent(input.projectDir)}`,
      );
      return (response.body as { data?: any[] } | undefined)?.data ?? [];
    },
    async prompt(id, text, extra = {}) {
      const response = await input.api(`/api/session/${id}/prompt`, {
        method: "POST",
        body: JSON.stringify({ text, ...extra }),
      });
      return { status: response.status };
    },
    async generate(id, prompt) {
      const response = await input.api(`/api/session/${id}/generate`, {
        method: "POST",
        body: JSON.stringify({ prompt }),
      });
      return { status: response.status, text: (response.body as any)?.data?.text };
    },
    async synthetic(id, text, extra = {}) {
      const response = await input.api(`/api/session/${id}/synthetic`, {
        method: "POST",
        body: JSON.stringify({ text, ...extra }),
      });
      return { status: response.status };
    },
    async switchModel(id, model) {
      const response = await input.api(`/api/session/${id}/model`, {
        method: "POST",
        body: JSON.stringify({ model }),
      });
      return { status: response.status };
    },
    async fork(id) {
      const response = await input.api(`/api/session/${id}/fork`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      const forkID = (response.body as { data?: { id?: string } } | undefined)?.data?.id;
      return { status: response.status, id: forkID };
    },
    async move(id, directory) {
      const response = await input.api(`/api/session/${id}/move`, {
        method: "POST",
        body: JSON.stringify({ directory }),
      });
      return { status: response.status };
    },
    async worktreeCreate(body) {
      const response = await input.api("/api/worktree", {
        method: "POST",
        body: JSON.stringify(body),
      });
      const responseBody = response.body as any;
      return {
        status: response.status,
        directory: responseBody?.directory ?? responseBody?.data?.directory,
        error: response.status >= 400 ? response.text : undefined,
      };
    },
    async worktreeRefresh(projectID) {
      await input
        .api("/api/worktree/refresh", {
          method: "POST",
          body: JSON.stringify({ projectID }),
        })
        .catch(() => undefined);
    },
    async worktreeRemove(directory) {
      await input
        .api("/api/worktree", {
          method: "DELETE",
          body: JSON.stringify({ directory }),
        })
        .catch(() => undefined);
    },
    async modelList() {
      const response = await input.api("/api/model");
      return (response.body as { data?: unknown } | undefined)?.data;
    },
    async providerCount() {
      return (await readTrace()).filter((record) => record.event === "provider.request").length;
    },
    async providerRequestsSince(index) {
      const records = (await readTrace()).filter((record) => record.event === "provider.request");
      return records.slice(index);
    },
    async waitIdleChange(id, previousIdle, timeoutMs = 30_000) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const info = await this.sessionInfo(id);
        const idle = info?.time?.idle;
        if (idle !== undefined && idle !== previousIdle) return info;
        if (Date.now() > deadline) {
          throw new Error(
            `session ${id} did not reach a new idle terminal state within ${timeoutMs}ms`,
          );
        }
        await delay(300);
      }
    },
    async writeVvocRoles({ allPlain }) {
      await writeVvocRolesFile({
        workspaceRoot: input.workspaceRoot,
        projectDir: input.projectDir,
        allPlain,
      });
    },
  };
}
// END_BLOCK_DRIVER

// START_BLOCK_RUN
/** Execute the packed core real-host run and return its summary. */
export async function runCore(options: CoreRunOptions): Promise<CoreRunSummary> {
  const owned = new OwnedProcesses();
  const results: CaseResult[] = [];
  let scratch: OwnedScratch | undefined;
  let provider: Awaited<ReturnType<typeof createLoopbackProvider>> | undefined;
  let hostPid: number | undefined;
  try {
    scratch = await createOwnedScratch(options.scratchBase);
    const scratchDir = scratch.dir;
    const projectDir = join(scratchDir, "project");
    const packed = join(scratchDir, "pack");
    const pluginDir = join(projectDir, ".e2e-plugin");
    const traceDir = join(scratchDir, "trace");
    const controlFilePath = join(traceDir, "control.json");
    const servicePath = join(scratchDir, "state", "opencode", "service.json");
    const configServicePath = join(scratchDir, "cfg", "opencode", "service.json");

    await mkdir(join(projectDir, ".vvoc"), { recursive: true });
    await mkdir(traceDir, { recursive: true });
    for (const dir of ["home", "cfg", "data", "state", "cache"]) {
      await mkdir(join(scratchDir, dir), { recursive: true });
    }
    await mkdir(pluginDir, { recursive: true });

    if (options.build !== false) {
      const build = await runCommand("bun", ["run", "build"], { cwd: options.workspaceRoot });
      if (build.status !== 0) {
        throw new Error(`bun run build failed with ${build.status}: ${build.stderr}`);
      }
    }

    const hostSha256 = await sha256File(options.hostBinary);
    if (hostSha256 !== PINNED_HOST_SHA256) {
      throw new Error(
        `refusing host ${options.hostBinary}: sha256 ${hostSha256} does not match the pinned host`,
      );
    }

    const packedTarball = await packWorkspace({
      workspaceRoot: options.workspaceRoot,
      filename: join(packed, "vv-opencode-e2e.tgz"),
    });
    const installed = await installPackedPackageWithDependencies({
      workspaceRoot: options.workspaceRoot,
      tarballPath: packedTarball.tarballPath,
      projectDir,
    });
    const installIssues = installedArtifactPathIssues(installed, options.workspaceRoot);
    if (installIssues.length > 0) throw new Error(installIssues.join("; "));
    const packageDir = installed.packageDir;
    const packedManifest = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8")) as {
      name?: string;
      version?: string;
    };
    const packedArtifact = await verifyPackedArtifact({
      tarballPath: packedTarball.tarballPath,
      name: packedManifest.name ?? "@osovv/vv-opencode",
      version: packedManifest.version ?? "0.0.0",
    });

    const providerPort = await getFreePort();
    provider = await createLoopbackProvider({
      port: providerPort,
      tracePath: join(traceDir, "provider.jsonl"),
      catalog: JSON.parse(
        await readFile(
          join(options.workspaceRoot, "scripts", "e2e-v2", "fixtures", "model-catalog.json"),
          "utf8",
        ),
      ),
    });
    const providerOrigin = provider.baseUrl;

    const fixtureFactoryPath = join(
      options.workspaceRoot,
      "scripts",
      "e2e-v2",
      "fixtures",
      "plugin.ts",
    );
    await writeFile(
      join(pluginDir, "package.json"),
      JSON.stringify({ name: "vvoc-e2e-fixture", private: true, version: "0.0.0" }),
    );
    await writeFile(
      join(pluginDir, "index.ts"),
      fixturePluginSource({ fixtureFactoryPath, packedPackageDir: packageDir }),
    );
    await writeFile(
      join(projectDir, "opencode.json"),
      JSON.stringify(opencodeConfig({ providerPort, pluginDir }), null, 2),
    );
    await writeVvocRolesFile({ workspaceRoot: options.workspaceRoot, projectDir, allPlain: false });
    // Owned git fixture so native worktree creation has a repository strategy.
    await writeFile(join(projectDir, ".gitignore"), "node_modules\n.e2e-plugin\n");
    await runCommand("git", ["init", "-q", projectDir], { cwd: projectDir });
    await runCommand("git", ["-C", projectDir, "add", "opencode.json", ".vvoc", ".gitignore"], {
      cwd: projectDir,
    });
    const commit = await runCommand(
      "git",
      [
        "-C",
        projectDir,
        "-c",
        "user.email=e2e@vvoc.local",
        "-c",
        "user.name=e2e",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--no-verify",
        "-q",
        "-m",
        "fixture",
      ],
      { cwd: projectDir },
    );
    if (commit.status !== 0) {
      throw new Error(`fixture git commit failed (${commit.status}): ${commit.stderr}`);
    }

    const env = buildHostEnv(process.env, {
      HOME: join(scratchDir, "home"),
      XDG_CONFIG_HOME: join(scratchDir, "cfg"),
      XDG_DATA_HOME: join(scratchDir, "data"),
      XDG_STATE_HOME: join(scratchDir, "state"),
      XDG_CACHE_HOME: join(scratchDir, "cache"),
      LOOPBACK_API_KEY: "e2e-loopback-key",
      OPENCODE_DISABLE_MODELS_FETCH: "1",
      VVOC_E2E_CONTROL_FILE: controlFilePath,
      VVOC_E2E_PROVIDER_ORIGIN: providerOrigin,
      VVOC_E2E_ALLOWED_PROVIDERS: "loopback",
      VVOC_E2E_TRACE: join(traceDir, "observer.jsonl"),
      VVOC_E2E_DELAY_MARKER: ORDERING_DELAY_MARKER,
      VVOC_E2E_DELAY_MS: "5000",
    });
    let hostOutput = "";
    const startHost = async (): Promise<{
      readonly api: ReturnType<typeof createNativeApi>;
      readonly hostPort: number;
    }> => {
      const hostPort = await getFreePort();
      const host = owned.spawn(
        options.hostBinary,
        [
          "serve",
          "--service",
          "--hostname",
          "127.0.0.1",
          "--port",
          String(hostPort),
          "--log-level",
          "error",
        ],
        { cwd: projectDir, env },
      );
      hostPid = host.pid;
      const attach = (chunk: Buffer): void => {
        if (hostOutput.length < 64 * 1024)
          hostOutput = (hostOutput + chunk.toString()).slice(0, 64 * 1024);
      };
      host.stdout?.on("data", attach);
      host.stderr?.on("data", attach);
      const password = await waitForRegisteredService({ servicePath, timeoutMs: 30_000 });
      return {
        api: createNativeApi({
          baseUrl: `http://127.0.0.1:${hostPort}`,
          password,
          directory: projectDir,
        }),
        hostPort,
      };
    };

    let { api } = await startHost();

    // Plugins activate during the first model request, so a warmup prompt both
    // opens the project location and publishes the fixture control plane. The
    // warmup family is a separate session and never substitutes for a case.
    // Service registration is not registry readiness: retry until the location
    // registry accepts a session.
    const warmupDeadline = Date.now() + 60_000;
    let warmupID = "";
    for (;;) {
      const opened = await api("/api/session", {
        method: "POST",
        body: JSON.stringify({ location: { directory: projectDir } }),
      }).catch(() => undefined);
      const id = (opened?.body as { data?: { id?: string } } | undefined)?.data?.id;
      if (typeof id === "string") {
        warmupID = id;
        break;
      }
      if (Date.now() > warmupDeadline) {
        throw new Error(`project location did not open: ${opened?.text ?? "no response"}`);
      }
      await delay(500);
    }
    await api(`/api/session/${warmupID}/prompt`, {
      method: "POST",
      body: JSON.stringify({ text: "harness activation warmup" }),
    }).catch(() => undefined);

    const waitForControl = async (): Promise<{ port: number; nonce: string }> => {
      const controlDeadline = Date.now() + 45_000;
      for (;;) {
        try {
          const parsed = JSON.parse(await readFile(controlFilePath, "utf8")) as {
            port?: number;
            nonce?: string;
            stage?: string;
          };
          if (
            typeof parsed.port === "number" &&
            parsed.port > 0 &&
            typeof parsed.nonce === "string" &&
            parsed.nonce.length > 0
          ) {
            return { port: parsed.port, nonce: parsed.nonce };
          }
          if (parsed.stage === "setup-error") {
            throw new Error(`fixture setup failed: ${JSON.stringify(parsed)}`);
          }
        } catch (error) {
          if (error instanceof Error && error.message.startsWith("fixture setup failed"))
            throw error;
          // not published yet
        }
        if (Date.now() > controlDeadline) {
          throw new Error(
            `fixture control plane did not start; host output: ${hostOutput.slice(-4000)}`,
          );
        }
        await delay(250);
      }
    };
    const makeControl =
      (info: { port: number; nonce: string }): CoreDriver["control"] =>
      (path, init) =>
        controlFetch(`http://127.0.0.1:${info.port}`, info.nonce, path, init);
    const control = makeControl(await waitForControl());
    const latestControl = async (path: string) => makeControl(await waitForControl())(path);

    const driver = createDriver({
      workspaceRoot: options.workspaceRoot,
      scratchDir,
      projectDir,
      providerPort,
      packedSha256: packedTarball.sha256,
      packageDir,
      packedVersion: packedManifest.version ?? "unknown",
      hostSha256,
      api,
      control,
      latestControl,
    });

    const caseTimeoutMs = options.caseTimeoutMs ?? 90_000;
    for (const coreCase of coreCases) {
      const check = new Checks();
      let status: CaseResult["status"] = "pass";
      let detail = "";
      let observed: unknown;
      const startedAt = Date.now();
      try {
        const outcome = await Promise.race([
          coreCase.run(driver, check),
          new Promise<never>((_, rejectPromise) =>
            setTimeout(
              () => rejectPromise(new Error(`case timeout after ${caseTimeoutMs}ms`)),
              caseTimeoutMs,
            ),
          ),
        ]);
        detail = outcome.detail;
        observed = outcome.observed;
      } catch (error) {
        status = "fail";
        detail = error instanceof Error ? error.message : String(error);
      }
      if (status === "pass" && check.failed.length > 0) status = "fail";
      results.push({
        id: coreCase.id,
        title: coreCase.title,
        phase: coreCase.phase,
        parity: coreCase.parity,
        status,
        detail,
        assertions: check.passed,
        failures: check.failed,
        durationMs: Date.now() - startedAt,
        ...(observed === undefined ? {} : { observed }),
      });
    }

    // START_BLOCK_REPLAY_RESTART
    // Durable replay after a real service restart: the runner owns the host
    // lifecycle, so this case re-reads the same persisted root and auxiliary
    // sessions after a fresh host instance and checks that the family settings
    // metadata (and the resolution it drives) survived unchanged.
    {
      const check = new Checks();
      const startedAt = Date.now();
      let status: CaseResult["status"] = "pass";
      let detail = "";
      let observed: unknown;
      try {
        await writeVvocRolesFile({
          workspaceRoot: options.workspaceRoot,
          projectDir,
          allPlain: false,
        });
        await delay(1500);

        const root = await api("/api/session", {
          method: "POST",
          body: JSON.stringify({ location: { directory: projectDir } }),
        });
        const rootID = (root.body as { data?: { id?: string } } | undefined)?.data?.id;
        if (typeof rootID !== "string") throw new Error("restart root session not created");
        await delay(1000);
        const beforeRoot = (await driver.sessionInfo(rootID))?.time?.idle;
        await api(`/api/session/${rootID}/prompt`, {
          method: "POST",
          body: JSON.stringify({ text: "pre-restart replay" }),
        });
        await driver.waitIdleChange(rootID, beforeRoot);
        const rootSettingsBefore = await driver.control(`/settings?sessionID=${rootID}`);
        const rootVariant = (await driver.sessionInfo(rootID))?.model?.variant as
          | string
          | undefined;
        const aux = (await driver.listSessions()).find((entry) => entry.parentID === rootID);
        check.truthy(aux !== undefined, "pre-restart auxiliary family exists");
        const auxID = aux?.id as string | undefined;
        let auxSettingsBefore: any;
        let auxVariant: string | undefined;
        if (auxID !== undefined) {
          auxSettingsBefore = await driver.control(`/settings?sessionID=${auxID}`);
          auxVariant = (await driver.sessionInfo(auxID))?.model?.variant;
          check.equal(
            auxSettingsBefore.body?.settingsId,
            rootSettingsBefore.body?.settingsId,
            "pre-restart auxiliary resolves the root family settings record",
          );
        }

        // Restart the owned host instance. Only the exact owned live handle is signalled.
        await unlink(servicePath).catch(() => undefined);
        await unlink(configServicePath).catch(() => undefined);
        await rm(controlFilePath, { force: true });
        const oldPid = hostPid as number;
        owned.signal(oldPid, "SIGTERM");
        check.truthy(
          await waitForPidExit(oldPid, 20_000),
          "first host instance exited before restart",
        );

        const restarted = await startHost();
        api = restarted.api;
        // Retry activation until the restarted fixture publishes its control plane.
        let controlAfterRestart: CoreDriver["control"] | undefined;
        const restartControlDeadline = Date.now() + 60_000;
        for (;;) {
          try {
            const warm = await api("/api/session", {
              method: "POST",
              body: JSON.stringify({ location: { directory: projectDir } }),
            });
            const warmID = (warm.body as { data?: { id?: string } } | undefined)?.data?.id;
            if (typeof warmID === "string") {
              await api(`/api/session/${warmID}/prompt`, {
                method: "POST",
                body: JSON.stringify({ text: "restart warmup" }),
              }).catch(() => undefined);
            }
          } catch {
            // retry
          }
          try {
            const parsed = JSON.parse(await readFile(controlFilePath, "utf8")) as {
              port?: number;
              nonce?: string;
            };
            if (
              typeof parsed.port === "number" &&
              parsed.port > 0 &&
              typeof parsed.nonce === "string" &&
              parsed.nonce.length > 0
            ) {
              controlAfterRestart = makeControl({ port: parsed.port, nonce: parsed.nonce });
              break;
            }
          } catch {
            // retry
          }
          if (Date.now() > restartControlDeadline) {
            throw new Error(
              `restarted fixture control plane did not start; host output: ${hostOutput.slice(-3000)}`,
            );
          }
          await delay(1000);
        }
        if (controlAfterRestart === undefined) {
          throw new Error("restarted fixture control plane unavailable");
        }
        const restartStatus = await controlAfterRestart("/status");
        check.truthy(
          restartStatus.body?.ok === true,
          "packed fixture control plane re-registered on the new host instance",
        );
        const driverAfterRestart = createDriver({
          workspaceRoot: options.workspaceRoot,
          scratchDir,
          projectDir,
          providerPort,
          packedSha256: packedTarball.sha256,
          packageDir,
          packedVersion: packedManifest.version ?? "unknown",
          hostSha256,
          api,
          control: controlAfterRestart,
          latestControl,
        });

        // Root replay: same persisted settings record and same native model.
        const rootSettingsAfter = await controlAfterRestart(`/settings?sessionID=${rootID}`);
        check.equal(
          rootSettingsAfter.body?.settingsId,
          rootSettingsBefore.body?.settingsId,
          "persisted root family settings replayed after a real service restart",
        );
        check.equal(
          JSON.stringify(rootSettingsAfter.body?.settings ?? null),
          JSON.stringify(rootSettingsBefore.body?.settings ?? null),
          "the root settings record is byte-identical after restart",
        );
        check.equal(
          (await driverAfterRestart.sessionInfo(rootID))?.model?.variant,
          rootVariant,
          "the root session kept its native model across the restart",
        );
        // Auxiliary replay: its resolution still projects the root record.
        if (auxID !== undefined) {
          const auxSettingsAfter = await controlAfterRestart(`/settings?sessionID=${auxID}`);
          check.equal(
            auxSettingsAfter.body?.settingsId,
            rootSettingsBefore.body?.settingsId,
            "persisted auxiliary resolution replays the root family settings after restart",
          );
          check.equal(
            (await driverAfterRestart.sessionInfo(auxID))?.model?.variant,
            auxVariant,
            "auxiliary child kept its role-resolved model after restart",
          );
        }
        // A fresh family born after the restart resolves the same effective config.
        const fresh = await driverAfterRestart.createSession();
        await delay(1200);
        const freshIdle = (await driverAfterRestart.sessionInfo(fresh))?.time?.idle;
        await driverAfterRestart.prompt(fresh,"restart settings admission");
        await driverAfterRestart.waitIdleChange(fresh,freshIdle);
        const freshSettings = await controlAfterRestart(`/settings?sessionID=${fresh}`);
        check.equal(
          freshSettings.body?.settings?.roles?.smart,
          rootSettingsBefore.body?.settings?.roles?.smart,
          "a post-restart family births the same effective role settings",
        );
        detail = "persisted root and auxiliary family settings survived a real host restart";
        observed = {
          rootID,
          rootVariant,
          auxID,
          auxVariant,
          settingsIdBefore: rootSettingsBefore.body?.settingsId,
          settingsIdAfter: rootSettingsAfter.body?.settingsId,
          restarted: true,
        };
      } catch (error) {
        status = "fail";
        detail = error instanceof Error ? error.message : String(error);
      }
      if (status === "pass" && check.failed.length > 0) status = "fail";
      results.push({
        id: "replay-restart",
        title: "Durable root and auxiliary settings replay after a real service restart",
        phase: "T-003",
        parity: ["runtime.settings-persist", "runtime.lineage"],
        status,
        detail,
        assertions: check.passed,
        failures: check.failed,
        durationMs: Date.now() - startedAt,
        ...(observed === undefined ? {} : { observed }),
      });
    }
    // END_BLOCK_REPLAY_RESTART

    const providerPayloads = (await readProviderTrace(join(traceDir, "provider.jsonl")))
      .filter((record) => record.event === "provider.request")
      .map((record) => {
        const body = (record.body ?? {}) as { smoke_variant?: unknown; reasoning_effort?: unknown };
        return {
          model: record.model,
          smoke_variant: body.smoke_variant,
          reasoning_effort: body.reasoning_effort,
        };
      });
    const distinctPayloads = [
      ...new Map(providerPayloads.map((entry) => [JSON.stringify(entry), entry])).values(),
    ];

    const aggregateChecks = [
      ...(await runAggregateParity({
        workspaceRoot: options.workspaceRoot,
        hostBinary: options.hostBinary,
        scratchDir,
        packageDir,
        owned,
        timeoutMs: options.caseTimeoutMs,
      })),
      ...(await runToolControlPlaneParity({
        workspaceRoot: options.workspaceRoot,
        hostBinary: options.hostBinary,
        scratchDir,
        packageDir,
        owned,
        timeoutMs: options.caseTimeoutMs,
      })),
      ...(await runNativeDeliveryParity({
        workspaceRoot: options.workspaceRoot,
        hostBinary: options.hostBinary,
        scratchDir,
        packageDir,
        owned,
        timeoutMs: options.caseTimeoutMs,
      })),
    ];
    const installedSurface = await runInstalledSurface({
      installedDir: packageDir,
      projectDir,
      hostBinary: options.hostBinary,
    });
    const evidence = {
      change: "C-OPENCODE-V2-NATIVE T-003 core real-host harness",
      mode: "core",
      generatedAt: new Date().toISOString(),
      host: {
        binary: options.hostBinary,
        sha256: hostSha256,
        version: PINNED_HOST_VERSION,
        sourceCommit: PINNED_SOURCE_COMMIT,
      },
      package: {
        tarballPath: packedTarball.tarballPath,
        tarballSha256: packedTarball.sha256,
        version: packedManifest.version ?? "unknown",
        installedDir: packageDir,
        installStrategy:
          "declared dependency graph installed into the isolated project via bun install --ignore-scripts (no workspace node_modules symlinks)",
        resolvedDependencies: installed.resolvedDependencies,
        loadedPaths: installed.loadedPaths,
        packTool: "bun pm pack --ignore-scripts",
        packEquivalence:
          "verified npm-format tarball entrypoints present and package.json name/version match; successfully installed and loaded on the pinned host",
        packedEntryCount: packedArtifact.entries,
      },
      isolation: {
        scratch: { dir: scratchDir, base: scratch.base, marker: "owned" },
        envKeys: Object.keys(env).sort(),
        env: redactEnv(env),
        networking:
          "owned 127.0.0.1 provider origin only; fixture guards enforce http.request URL, model.request baseURL/provider, and WS handshake destination before dispatch",
      },
      provider: {
        origin: providerOrigin,
        catalog: provider.catalog,
        requestCount: providerPayloads.length,
        distinctPayloads,
      },
      teardown: {
        strategy:
          "exact live ChildProcess handles, SIGTERM then joined SIGKILL; ownership-marked scratch removed only through guarded cleanup",
        ownedPids: owned.pids,
      },
      cases: results,
      installedSurface: installedSurface.checks,
      aggregateChecks,
      coverageLimits: [
        "Same-model switch emits no native event and is not a criterion.",
        "Equal-time cross-session acceptance ordering is covered by engine/integration tests; the host case delays preparation after the real prompt hook without implementing admission.",
        "Secrets/SSE placeholder restoration product parity belongs to T-005/T-009; this run only probes hook availability.",
        "Full-product parity (all plugins, CLI/config/setup, presets, native delivery, full TUI) is not claimed; see parity.json.",
      ],
    };
    if (options.evidencePath !== undefined) {
      await mkdir(dirname(options.evidencePath), { recursive: true }).catch(() => undefined);
      await writeFile(options.evidencePath, `${JSON.stringify(evidence, null, 2)}\n`, "utf8");
    }
    return {
      ok: results.every((entry) => entry.status !== "fail"),
      cases: results,
      ...(options.evidencePath === undefined ? {} : { evidencePath: options.evidencePath }),
      tarballSha256: packedTarball.sha256,
      installed: {
        packageDir,
        packageVersion: installed.packageVersion,
        resolvedDependencies: installed.resolvedDependencies,
        loadedPaths: installed.loadedPaths,
      },
      installedSurface,
      aggregateChecks,
    };
  } catch (error) {
    return {
      ok: false,
      cases: results,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    await owned.stopAll();
    provider?.stop();
    if (scratch !== undefined && options.keepScratch !== true) {
      await removeOwnedScratch(scratch).catch(() => undefined);
    }
  }
}
// END_BLOCK_RUN

/** Resolve the pinned host binary or throw a bounded diagnostics error. */
export function requireHostBinary(env: NodeJS.ProcessEnv = process.env): string {
  const binary = discoverHostBinary(env);
  if (binary === undefined) {
    throw new Error(
      `no OpenCode ${PINNED_HOST_VERSION} host binary; set VVOC_E2E_V2_HOST or install to /tmp/opencode/vvoc-seam-host-${PINNED_HOST_VERSION}/opencode`,
    );
  }
  return binary;
}
// START_BLOCK_AGGREGATE_PARITY
/** One aggregate real-host parity observation. */
export interface AggregateCheck {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** Broad-allow native config that loads the INSTALLED package directory as the root aggregate. */
function aggregateOpencodeConfig(input: {
  readonly controllerSystem?: string;
  readonly cacheProbe?: "automatic" | "disabled" | "quiet";
  readonly checkpointFixture?: { valid: boolean };
  readonly providerPort: number;
  readonly packageDir: string;
  readonly discovery?: "native" | "external";
  readonly transport?: "http" | "websocket";
  readonly permissions?: readonly unknown[];
}): unknown {
  return {
    model: "loopback/seam-smart",
    default_agent: "vv-controller",
    ...(input.checkpointFixture ? {
      warming: input.cacheProbe ? (input.cacheProbe === "automatic" ? undefined : false) : { interval: "1 second", duration: "3 seconds", prompt: "WARM_CONTEXT_TEST" },
      compaction: { keep: { tokens: 0 }, ...(input.cacheProbe === "quiet" ? { background: false } : {}) },
    } : {}),
    permissions: input.permissions ?? [{ action: "*", resource: "*", effect: "allow" }],
    providers: {
      loopback: {
        name: "Aggregate Loopback",
        package: "@opencode/ai/providers/openai-compatible",
        env: ["LOOPBACK_API_KEY"],
        settings: {
          baseURL: `http://127.0.0.1:${input.providerPort}/v1`,
          provider: "loopback",
          ...(input.transport === undefined ? {} : { transport: input.transport }),
        },
        models: {
          "seam-smart": input.checkpointFixture ? {
            name: "Seam Smart", settings: input.cacheProbe ? {} : {cache:{ttl:"8s"}},
            limit: {context:272000,output:32000},
            cost: {input:16,output:80,cache:{read:0.8,write:0}},
          } : { name: "Seam Smart" },
          "seam-fast": { name: "Seam Fast" },
        },
      },
    },
    agents: input.discovery ? {} : {
      "vv-controller": {
        description: "Aggregate controller",
        mode: "primary",
        model: "loopback/seam-smart",
        ...(input.controllerSystem ? { system: input.controllerSystem } : {}),
      },
      "vv-implementer": {
        description: "Aggregate delegated implementer",
        mode: "subagent",
        model: "loopback/seam-smart",
      },
    },
    plugins: [{ package: input.packageDir }],
  };
}

/**
 * Boot one isolated host whose only plugin is the INSTALLED package directory
 * (the native host resolves package/server → dist/index.js default aggregate).
 * Returns the authenticated API plus the provider trace path and a stop handle.
 */
export async function bootAggregateHost(input: {
  readonly controllerSystem?: string;
  readonly cacheProbe?: "automatic" | "disabled" | "quiet";
  readonly checkpointFixture?: { valid: boolean };
  readonly workspaceRoot: string;
  readonly hostBinary: string;
  readonly scratchDir: string;
  readonly packageDir: string;
  readonly owned: OwnedProcesses;
  readonly transport?: "http" | "websocket";
  readonly label?: string;
  readonly discovery?: "native" | "external";
  readonly permissions?: readonly unknown[];
  readonly toolPlan?: readonly ProviderToolStep[];
  readonly toolPlanActivationText?: string;
  readonly childReportText?: string;
  readonly childHoldMs?: number;
  readonly vvocOverrides?: (config: {
    roles: Record<string, string>;
    plugins: Record<string, unknown>;
  }) => void;
}): Promise<{
  readonly api: ReturnType<typeof createNativeApi>;
  readonly projectDir: string;
  readonly tracePath: string;
  readonly hostOutput: () => string;
  readonly stop: () => void;
}> {
  const label = input.label ?? "aggregate";
  const projectDir = join(input.scratchDir, `${label}-project`);
  const dirs = {
    home: join(input.scratchDir, `${label}-home`),
    cfg: join(input.scratchDir, `${label}-cfg`),
    data: join(input.scratchDir, `${label}-data`),
    state: join(input.scratchDir, `${label}-state`),
    cache: join(input.scratchDir, `${label}-cache`),
  };
  for (const directory of [projectDir, ...Object.values(dirs)]) {
    await mkdir(directory, { recursive: true });
  }
  await mkdir(join(projectDir, ".vvoc"), { recursive: true });
  const traceDir = join(input.scratchDir, `${label}-trace`);
  await mkdir(traceDir, { recursive: true });

  if (input.discovery) {
    const setup = (await import(
      pathToFileURL(join(input.packageDir, "dist/lib/opencode.js")).href
    )) as typeof import("../../src/lib/opencode.js");
    const paths = await setup.resolvePaths({
      scope: "project",
      cwd: projectDir,
      configDir: dirs.cfg,
    });
    if (input.discovery === "external") {
      const external = join(projectDir, "external");
      await mkdir(join(external, "vv-spec"), { recursive: true });
      await writeFile(
        join(external, "vv-spec", "SKILL.md"),
        "---\nname: vv-spec\ndescription: Independent synthetic fixture\n---\nEXTERNAL-SKILL-MARKER\n",
      );
      const config = { skills: [external] };
      await mkdir(paths.opencodeBaseDir, { recursive: true });
      await writeFile(paths.opencodeConfigPath, JSON.stringify(config));
    }
    await setup.syncManagedAgentRegistrations(paths);
    await setup.installManagedAgentPrompts(paths, { force: false });
    await setup.syncManagedSkillFiles(paths, { force: true });
  }
  const providerPort = await getFreePort();
  const provider = await createLoopbackProvider({
    port: providerPort,
    checkpointFixture: input.checkpointFixture,
    tracePath: join(traceDir, "provider.jsonl"),
    catalog: JSON.parse(
      await readFile(
        join(input.workspaceRoot, "scripts", "e2e-v2", "fixtures", "model-catalog.json"),
        "utf8",
      ),
    ),
    ...(input.toolPlan === undefined ? {} : { toolPlan: input.toolPlan }),
    ...(input.toolPlanActivationText === undefined
      ? {}
      : { toolPlanActivationText: input.toolPlanActivationText }),
    ...(input.childReportText === undefined ? {} : { childReportText: input.childReportText }),
    ...(input.childHoldMs === undefined ? {} : { childHoldMs: input.childHoldMs }),
  });

  await writeFile(
    join(projectDir, "opencode.json"),
    JSON.stringify(
      aggregateOpencodeConfig({
        controllerSystem: input.controllerSystem,
        cacheProbe: input.cacheProbe,
        checkpointFixture: input.checkpointFixture,
        providerPort,
        packageDir: input.packageDir,
        ...(input.discovery ? {discovery: input.discovery} : {}),
        ...(input.transport === undefined ? {} : { transport: input.transport }),
        ...(input.permissions === undefined ? {} : { permissions: input.permissions }),
      }),
      null,
      2,
    ),
    "utf8",
  );
  const vvocModule = (await import(
    pathToFileURL(join(input.packageDir, "dist", "lib", "vvoc-config.js")).href
  )) as {
    createDefaultVvocConfig(): Record<string, unknown>;
    renderVvocConfig(config: Record<string, unknown>): string;
  };
  // Only non-discovery scenarios need the scripted aggregate agent overrides.
  if (!input.discovery) {
    const agentsDir = join(dirs.cfg, "opencode", "agents");
    await mkdir(agentsDir, { recursive: true });
    const names = ["vv-implementer", "vv-reviewer", "vv-reflector"];
    if (!input.controllerSystem) names.push("vv-controller");
    for (const name of names) {
      const template = join(input.packageDir, "templates", "agents", `${name}.md`);
      await writeFile(join(agentsDir, `${name}.md`), await readFile(template, "utf8"));
    }
  }
  const vvocConfig = vvocModule.createDefaultVvocConfig() as {
    roles: Record<string, string>;
    plugins: Record<string, unknown>;
  };
  vvocConfig.roles = {
    default: "loopback/seam-smart",
    smart: "loopback/seam-smart",
    fast: "loopback/seam-fast",
    reviewer: "loopback/seam-smart",
  };
  input.vvocOverrides?.(vvocConfig);
  await writeFile(
    join(projectDir, ".vvoc", "vvoc.json"),
    vvocModule.renderVvocConfig(vvocConfig),
    "utf8",
  );

  const env = buildHostEnv(process.env, {
    HOME: dirs.home,
    XDG_CONFIG_HOME: dirs.cfg,
    XDG_DATA_HOME: dirs.data,
    XDG_STATE_HOME: dirs.state,
    XDG_CACHE_HOME: dirs.cache,
    LOOPBACK_API_KEY: "e2e-loopback-key",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
  });
  const hostPort = await getFreePort();
  const host = input.owned.spawn(
    input.hostBinary,
    [
      "serve",
      "--service",
      "--hostname",
      "127.0.0.1",
      "--port",
      String(hostPort),
      "--log-level",
      "error",
    ],
    { cwd: projectDir, env },
  );
  let output = "";
  const attach = (chunk: Buffer): void => {
    if (output.length < 64 * 1024) output = (output + chunk.toString()).slice(0, 64 * 1024);
  };
  host.stdout?.on("data", attach);
  host.stderr?.on("data", attach);
  const password = await waitForRegisteredService({
    servicePath: join(dirs.state, "opencode", "service.json"),
    timeoutMs: 30_000,
  });
  const api = createNativeApi({
    baseUrl: `http://127.0.0.1:${hostPort}`,
    password,
    directory: projectDir,
  });
  return {
    api,
    projectDir,
    tracePath: provider.tracePath,
    hostOutput: () => output,
    stop: () => provider.stop(),
  };
}

/** Send one prompt through the native API and return the created session id. */
async function aggregatePrompt(
  api: ReturnType<typeof createNativeApi>,
  projectDir: string,
  text: string,
  timeoutMs = 60_000,
): Promise<string> {
  // Service registration is not registry readiness; retry until the location
  // registry accepts a session, then prompt once it accepts.
  const deadline = Date.now() + timeoutMs;
  let sessionID = "";
  for (;;) {
    const opened = await api("/api/session", {
      method: "POST",
      body: JSON.stringify({ location: { directory: projectDir } }),
    }).catch(() => undefined);
    const id = (opened?.body as { data?: { id?: string } } | undefined)?.data?.id;
    if (typeof id === "string") {
      sessionID = id;
      break;
    }
    if (Date.now() > deadline)
      throw new Error(`session did not open: ${opened?.text ?? "no response"}`);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  for (;;) {
    const result = await api(`/api/session/${sessionID}/prompt`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }).catch(() => undefined);
    if (result?.status !== undefined && result.status < 400) return sessionID;
    if (Date.now() > deadline) return sessionID;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
}

/** Match the first primary dispatch, never a title quoting the probe or a tool reply. */
function primarySystem(records: readonly ProviderRequestRecord[], probe: string): string | undefined {
  for (const record of records) {
    const body = record.body as { messages?: Array<{ role: string; content: unknown }> } | undefined;
    const tail = body?.messages?.at(-1);
    if (tail?.role !== "user" || tail.content !== probe) continue;
    return body?.messages?.filter((message) => message.role === "system")
      .map((message) => String(message.content)).join("\n");
  }
  return undefined;
}

async function checkNativeUsage(
  packageDir: string,
  dataDir: string,
  tracePath: string,
): Promise<{ ok: boolean; detail: string }> {
  const { version } = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"));
  // A fresh data home contains one turn. A version group must therefore
  // come from the first user prompt, not a stale session or a previous run.
  const rows = await pollFor(async () => {
    const result = await runCommand(process.execPath, [join(packageDir, "dist/cli.js"),
      "analytics", "cache-hit-rate", "--group-by", "vvoc", "--json"], {
      env: { XDG_DATA_HOME: dataDir }, timeoutMs: 10_000,
    });
    if (result.status !== 0) return undefined;
    return JSON.parse(result.stdout) as Array<{ group: string; input: number; steps: number }>;
  }, (items) => items.some((row) => row.input > 0), 20_000);
  const marked = rows?.length === 1 && rows[0]?.group === version && rows[0].steps > 0;
  const privateMarker = !(await readProviderTrace(tracePath)).some((row) =>
    JSON.stringify(row.body ?? {}).includes("vvocVersion"));
  const noLog = !existsSync(join(dataDir, "vvoc", "analytics"));
  return {
    ok: marked && privateMarker && noLog,
    detail: `nativeInput=${rows?.[0]?.input ?? "unavailable"} promptVersion=${marked} markerOffWire=${privateMarker} noLog=${noLog}`,
  };
}

/**
 * Drive the INSTALLED root aggregate on the real host for rows observable in
 * the actual provider payload: custom controller isolation, provider-reported
 * analytics usage, and peak-hours hard/soft PRIMARY dispatch gating. Every
 * observation comes from a real loopback host turn.
 */
export async function runAggregateParity(input: {
  readonly workspaceRoot: string;
  readonly hostBinary: string;
  readonly scratchDir: string;
  readonly packageDir: string;
  readonly owned: OwnedProcesses;
  readonly timeoutMs?: number;
}): Promise<AggregateCheck[]> {
  const checks: AggregateCheck[] = [];
  const timeoutMs = input.timeoutMs ?? 60_000;

  // An explicit system prompt must not acquire managed defaults at dispatch.
  try {
    const controllerSystem = "CUSTOM-CONTROLLER-ONLY";
    const host = await bootAggregateHost({ ...input, label: "sysctx", controllerSystem });
    try {
      const probe = "aggregate primary probe";
      await aggregatePrompt(host.api, host.projectDir, probe);
      const system = await pollFor(
        async () => primarySystem(await readProviderTrace(host.tracePath), probe),
        () => true, timeoutMs,
      );
      const preserved = system?.startsWith(controllerSystem) && !system.includes("<ownership>");
      checks.push({
        id: "plugin.system-context-injection",
        ok: preserved === true,
        detail: `customControllerPreserved=${preserved === true}`,
      });
      const analytics = await checkNativeUsage(input.packageDir, join(input.scratchDir, "sysctx-data"), host.tracePath);
      checks.push({
        id: "plugin.analytics",
        ok: analytics.ok,
        detail: analytics.detail,
      });
    } finally {
      host.stop();
    }
  } catch (error) {
    checks.push({
      id: "plugin.system-context-injection",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  // peak-hours: a covering hard window must deny BEFORE provider dispatch for a
  // bound family; the soft negative control on the same window must dispatch.
  const peakHoursOverrides =
    (mode: "soft" | "hard") =>
    (config: { roles: Record<string, string>; plugins: Record<string, unknown> }): void => {
      config.plugins["peak-hours"] = {
        enabled: true,
        mode,
        graceActiveSessions: false,
        schedules: {
          loopback: { windows: [{ start: "00:00", end: "23:59", tz: "UTC" }] },
        },
      };
    };
  // Auxiliary title generation can also carry the controller prefix. The
  // primary dispatch sends the probe itself, not a quoted title prompt.
  const countPrimaryDispatches = (records: readonly ProviderRequestRecord[], probe: string): number =>
    records.filter((record) => {
      const body = record.body as { messages?: Array<{role:string;content:unknown}> } | undefined;
      const tail = body?.messages?.at(-1);
      return record.path?.endsWith("/chat/completions") && tail?.role === "user" &&
        tail.content === probe;
    }).length;
  const openSession = async (
    api: ReturnType<typeof createNativeApi>,
    projectDir: string,
  ): Promise<string> => {
    // Service registration is not app/registry readiness: retry until the
    // location/agent/model registry actually accepts a session.
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const opened = await api("/api/session", {
        method: "POST",
        body: JSON.stringify({ location: { directory: projectDir } }),
      }).catch(() => undefined);
      const sessionID = (opened?.body as { data?: { id?: string } } | undefined)?.data?.id;
      if (typeof sessionID === "string") return sessionID;
      if (Date.now() > deadline) {
        throw new Error(`session did not open: ${opened?.text ?? "no response"}`);
      }
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
  };
  const promptSession = async (
    api: ReturnType<typeof createNativeApi>,
    sessionID: string,
    text: string,
  ): Promise<void> => {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const result = await api(`/api/session/${sessionID}/prompt`, {
        method: "POST",
        body: JSON.stringify({ text }),
      }).catch(() => undefined);
      const code = (result?.body as { code?: string } | undefined)?.code;
      if (result?.status !== undefined && result.status < 400) return;
      if (Date.now() > deadline) return;
      void code;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
  };
  const measureSecondPrompt = async (label: string, mode: "soft" | "hard"): Promise<number> => {
    const host = await bootAggregateHost({
      ...input,
      label,
      vvocOverrides: peakHoursOverrides(mode),
    });
    try {
      const sessionID = await openSession(host.api, host.projectDir);
      const probe = `peak ${mode} probe`;
      for (const [index,text] of ["peak binding warmup",probe].entries()) {
        await promptSession(host.api, sessionID, text);
        const terminal = await pollFor(async () => {
          const response = await host.api(`/api/session/${sessionID}/message`);
          const data = (response.body as {data?:Array<{type:string; outcome?:string;error?:{message?:string}}>})?.data;
          return data?.filter(row=>row.type==="idle");
        }, rows=>rows.length > index,timeoutMs,150);
        const latest = terminal?.[0];
        if (mode === "hard" ? latest?.outcome !== "failed" ||
          !latest.error?.message?.startsWith("PEAK_HOURS_BLOCK:") : latest?.outcome !== "succeeded") {
          throw new Error(`unexpected peak ${mode} outcome at turn ${index+1}`);
        }
      }
      return countPrimaryDispatches(await readProviderTrace(host.tracePath),probe);
    } finally {
      host.stop();
    }
  };
  try {
    const softExtra = await measureSecondPrompt("peak-soft", "soft");
    const hardExtra = await measureSecondPrompt("peak-hard", "hard");
    checks.push({
      id: "plugin.peak-hours",
      ok: softExtra > 0 && hardExtra === 0,
      detail: `softSecondPromptPrimaryDispatches=${softExtra} hardSecondPromptPrimaryDispatches=${hardExtra}`,
    });
  } catch (error) {
    checks.push({
      id: "plugin.peak-hours",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  // secrets-redaction real WebSocket transport: the host must open a session
  // WebSocket and the loopback responder must serve protocol frames (HTTP
  // fallback would not produce provider.websocket events).
  try {
    const host = await bootAggregateHost({
      ...input,
      label: "ws-transport",
      transport: "websocket",
    });
    try {
      await aggregatePrompt(host.api, host.projectDir, "ws transport probe");
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 4_000));
      const records = await readProviderTrace(host.tracePath);
      const wsOpened = records.some(
        (record) => record.event === "provider.websocket" && record.path === "open",
      );
      const wsMessages = records.filter(
        (record) => record.event === "provider.websocket" && record.path === "message",
      ).length;
      checks.push({
        id: "plugin.secrets-redaction.websocket-transport",
        ok: wsOpened && wsMessages > 0,
        detail: `wsOpened=${wsOpened} wsRequestFrames=${wsMessages}`,
      });
    } finally {
      host.stop();
    }
  } catch (error) {
    checks.push({
      id: "plugin.secrets-redaction.websocket-transport",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  return checks;
}
// END_BLOCK_AGGREGATE_PARITY

// START_BLOCK_TOOL_CONTROL_PLANE
/** Loopback HTTP target that counts inbound fetches (web_fetch side-effect oracle). */
function createFetchOracle(): { readonly port: number; count: () => number; stop: () => void } {
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch() {
      requests += 1;
      return new Response("oracle-body", { headers: { "content-type": "text/plain" } });
    },
  });
  return { port: server.port ?? 0, count: () => requests, stop: () => server.stop(true) };
}

const controlDelay = (ms: number) =>
  new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

/** Poll the native session permission list for the first pending request id. */
async function waitForPendingPermission(
  api: ReturnType<typeof createNativeApi>,
  sessionID: string,
  timeoutMs = 12_000,
): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const listed = await api(`/api/session/${sessionID}/permission`).catch(() => undefined);
    const entries = (listed?.body as { data?: Array<{ id?: string }> } | undefined)?.data;
    if (Array.isArray(entries) && entries.length > 0 && typeof entries[0]?.id === "string") {
      return entries[0].id;
    }
    await controlDelay(150);
  }
  return undefined;
}

/** Reply to one native permission request. */
async function replyPermission(
  api: ReturnType<typeof createNativeApi>,
  sessionID: string,
  requestID: string,
  decision: "once" | "reject",
): Promise<void> {
  await api(`/api/session/${sessionID}/permission/${requestID}/reply`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  }).catch(() => undefined);
}

/** Open a session with readiness retries, then prompt once. */
export async function controlPrompt(
  api: ReturnType<typeof createNativeApi>,
  projectDir: string,
  text: string,
  timeoutMs: number,
): Promise<string | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const opened = await api("/api/session", {
      method: "POST",
      body: JSON.stringify({ location: { directory: projectDir } }),
    }).catch(() => undefined);
    const sessionID = (opened?.body as { data?: { id?: string } } | undefined)?.data?.id;
    if (typeof sessionID === "string") {
      // Bind the family first, then send the tool-call prompt.
      await api(`/api/session/${sessionID}/prompt`, {
        method: "POST",
        body: JSON.stringify({ text: "control plane binding warmup" }),
      }).catch(() => undefined);
      await controlDelay(2_000);
      await api(`/api/session/${sessionID}/prompt`, {
        method: "POST",
        body: JSON.stringify({ text }),
      }).catch(() => undefined);
      return sessionID;
    }
    if (Date.now() > deadline) return undefined;
    await controlDelay(500);
  }
}

/** Inspect resolved host rules, not just the frontmatter written by setup. */
export function hasNativeAgentInventory(agents: readonly AnyRecord[]): boolean {
  const retired = ["enhancer", "investigator", "vv-spec-reviewer", "vv-code-reviewer"];
  if (agents.some((item) => retired.includes(String(item.name)))) return false;
  const agent = (name: string) => agents.find((item) => item.name === name);
  const denies = (name: string, action: string) => {
    const profile = agent(name);
    if (profile?.mode !== "subagent" || !Array.isArray(profile.permissions)) return false;
    const rule = profile.permissions.filter(isAnyRecord).reverse().find(
      (entry) => entry.action === action || entry.action === "*",
    );
    return rule?.resource === "*" && rule.effect === "deny";
  };
  return (
    String(agent("vv-controller")?.system).includes("You are vv-controller") &&
    String(agent("vv-reflector")?.system).includes("session-graph.py") &&
    agent("guardian")?.hidden === true &&
    denies("vv-implementer", "subagent") &&
    denies("vv-reviewer", "subagent") &&
    denies("vv-reviewer", "edit")
  );
}

/** Use separate native-only and externally registered hosts, never the developer's skill roots. */
export async function runIndependentDiscovery(
  input: Parameters<typeof bootAggregateHost>[0],
): Promise<AggregateCheck[]> {
  const checks: AggregateCheck[] = [];
  for (const discovery of ["native", "external"] as const) {
    const label = `discovery-${discovery}`;
    const id = `managed.${label}`;
    const projectDir = join(input.scratchDir, `${label}-project`);
    const target = join(projectDir, ".vvoc", "specs", "sample", "spec.xml");
    const invalid = "<broken>INDEPENDENT-READ-MARKER\n";
    try {
      await mkdir(dirname(target), { recursive: true });
      const host = await bootAggregateHost({
        ...input,
        label,
        discovery,
        vvocOverrides(config) {
          if (discovery === "external") {
            config.plugins["context-management"] = { enabled: true, compactSkillDiscovery: true };
          }
        },
        toolPlanActivationText: label,
        toolPlan:
          discovery === "native"
            ? [
                { tool: "write", args: { path: target, content: invalid } },
                { tool: "read", args: { path: target } },
              ]
            : [{ tool: "skill", args: { id: "vv-spec" } }],
      });
      try {
        const session = await controlPrompt(host.api, projectDir, label, 30000);
        if (!session) throw new Error("no session for discovery");
        const query = `?location[directory]=${encodeURIComponent(projectDir)}`;
        const inventory = async (kind: string) => {
          const response = await host.api(`/api/${kind}${query}`);
          if (
            response.status !== 200 ||
            !isAnyRecord(response.body) ||
            !Array.isArray(response.body.data)
          )
            throw new Error(`${kind} inventory unavailable: ${response.status}`);
          return response.body.data.filter(isAnyRecord);
        };
        const skills = await inventory("skill");
        const agents = await inventory("agent");
        const names = ["vvoc-usage-analytics", "vvoc-project-session-history"];
        const native = names.every(
          (name) =>
            skills.filter((item) => item.name === name && String(item.content).includes("mode=ro"))
              .length === 1,
        );
        const registered = hasNativeAgentInventory(agents);
        const extra = skills.filter((item) => String(item.name).startsWith("vv-"));
        const independent =
          discovery === "native"
            ? extra.length === 0
            : extra.length === 1 &&
              extra[0]?.name === "vv-spec" &&
              String(extra[0].content).includes("EXTERNAL-SKILL-MARKER");
        const parts = await pollFor(
          async () =>
            collectTypedParts((await host.api(`/api/session/${session}/message`)).body).filter(
              (p) =>
                p.type === "tool" &&
                isAnyRecord(p.state) &&
                ["completed", "error"].includes(String(p.state.status)),
            ),
          (values) => values.length >= (discovery === "native" ? 2 : 1),
          30000,
        );
        const succeeded = (name: string, marker?: string) =>
          parts?.some(
            (p) =>
              p.name === name &&
              isAnyRecord(p.state) &&
              p.state.status === "completed" &&
              (!marker || JSON.stringify(p.state.content ?? "").includes(marker)),
          );
        const trace = await readProviderTrace(host.tracePath);
        const system = primarySystem(trace, label);
        const delivered = system?.split("<ownership>").length === 2 && system.includes("</communication>");
        const catalog = system?.split("<available_skills>\n")[1]?.split("\n</available_skills>")[0];
        const listing = discovery === "native"
          ? names.every((name) => catalog?.includes(`<id>${name}</id>`))
          : catalog?.includes("- vv-spec: Independent synthetic fixture") &&
            !catalog.includes("<skill>") && names.every((name) => catalog.includes(`- ${name}: `));
        const clean = !/\[spec-guard\]/i.test(JSON.stringify([parts, trace]));
        const successful =
          discovery === "native"
            ? succeeded("write") &&
              succeeded("read", "INDEPENDENT-READ-MARKER") &&
              (await readFile(target, "utf8")) === invalid
            : succeeded("skill", "EXTERNAL-SKILL-MARKER");
        checks.push({
          id,
          ok: Boolean(native && registered && delivered && listing && independent && clean && successful),
          detail: `native=${native} agents=${registered} controller=${delivered} listing=${listing} independent=${independent} noVerdict=${clean} successful=${successful} tools=${parts?.map((p) => `${p.name}:${isAnyRecord(p.state) ? p.state.status : "missing"}`).join(",")}`,
        });
      } finally {
        host.stop();
      }
    } catch (error) {
      checks.push({
        id,
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return checks;
}

/**
 * Installed-aggregate tool control plane: script real native tool calls through
 * the loopback provider, decide the native permission via the host API, and
 * assert the guarded side effect happened (allow) or did not (deny). Also
 * proves a scripted subagent dispatch with an explicit model parameter keeps
 * that model on the child session and its dispatched provider request.
 */
export async function runToolControlPlaneParity(input: {
  readonly workspaceRoot: string;
  readonly hostBinary: string;
  readonly scratchDir: string;
  readonly packageDir: string;
  readonly owned: OwnedProcesses;
  readonly timeoutMs?: number;
}): Promise<AggregateCheck[]> {
  const checks: AggregateCheck[] = [];
  const timeoutMs = input.timeoutMs ?? 60_000;
  const oracle = createFetchOracle();
  const targetUrl = `http://127.0.0.1:${oracle.port}/resource`;
  const permissions = [{ action: "web_fetch", resource: targetUrl, effect: "ask" }];
  const runOne = async (
    decision: "once" | "reject",
    label: string,
  ): Promise<{ fetches: number; permissionSeen: boolean }> => {
    const before = oracle.count();
    const host = await bootAggregateHost({
      ...input,
      label,
      permissions,
      toolPlan: [{ tool: "web_fetch", args: { url: targetUrl, format: "text" } }],
    });
    let permissionSeen = false;
    try {
      const sessionID = await controlPrompt(
        host.api,
        host.projectDir,
        "control plane fetch probe",
        timeoutMs,
      );
      if (sessionID !== undefined) {
        const requestID = await waitForPendingPermission(host.api, sessionID, 12_000);
        if (requestID !== undefined) {
          permissionSeen = true;
          await replyPermission(host.api, sessionID, requestID, decision);
        }
        await controlDelay(5_000);
      }
      return { fetches: oracle.count() - before, permissionSeen };
    } finally {
      host.stop();
    }
  };
  try {
    const denied = await runOne("reject", "web-deny");
    const allowed = await runOne("once", "web-allow");
    checks.push({
      id: "plugin.web-tools",
      ok: denied.permissionSeen && denied.fetches === 0 && allowed.fetches > 0,
      detail: `deniedPermissionSeen=${denied.permissionSeen} deniedFetches=${denied.fetches} allowedPermissionSeen=${allowed.permissionSeen} allowedFetches=${allowed.fetches}`,
    });
  } catch (error) {
    checks.push({
      id: "plugin.web-tools",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  } finally {
    oracle.stop();
  }

  // guardian/permission-before-side-effect: a guarded native write must not
  // happen when the native permission is rejected, and must happen when allowed.
  const runGuardedWrite = async (
    decision: "once" | "reject",
  ): Promise<{ seen: boolean; written: boolean }> => {
    const target = join(input.scratchDir, `guardian-${decision}.txt`);
    await rm(target, { force: true });
    const host = await bootAggregateHost({
      ...input,
      label: `guardian-${decision}`,
      permissions: [
        { action: "write", resource: target, effect: "ask" },
        { action: "edit", resource: target, effect: "ask" },
      ],
      toolPlan: [{ tool: "write", args: { path: target, content: "guarded\n" } }],
    });
    let seen = false;
    try {
      const sessionID = await controlPrompt(
        host.api,
        host.projectDir,
        "guardian guarded write probe",
        timeoutMs,
      );
      if (sessionID !== undefined) {
        const requestID = await waitForPendingPermission(host.api, sessionID, 12_000);
        if (requestID !== undefined) {
          seen = true;
          await replyPermission(host.api, sessionID, requestID, decision);
        }
        await controlDelay(5_000);
      }
      return { seen, written: existsSync(target) };
    } finally {
      host.stop();
    }
  };
  try {
    const denied = await runGuardedWrite("reject");
    const allowed = await runGuardedWrite("once");
    checks.push({
      id: "plugin.guardian",
      ok: denied.seen && !denied.written && allowed.written,
      detail: `deniedPermissionSeen=${denied.seen} deniedWritten=${denied.written} allowedPermissionSeen=${allowed.seen} allowedWritten=${allowed.written}`,
    });
  } catch (error) {
    checks.push({
      id: "plugin.guardian",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  // hashline-edit: the routed edit tool is `hashline_edit` (native edit/patch
  // hidden), and an anchor that is stale after an external change is rejected.
  try {
    const target = join(input.scratchDir, "hashline-target.txt");
    await writeFile(target, "alpha\nbeta\n", "utf8");
    let anchor: string | undefined;
    const host = await bootAggregateHost({
      ...input,
      label: "hashline",
      permissions: [{ action: "edit", resource: target, effect: "allow" }],
      toolPlan: [
        { tool: "read", args: { path: target } },
        {
          tool: "hashline_edit",
          argsFromRequest: (body) => {
            const match = JSON.stringify(body ?? "").match(
              /(\d+#[ZPMQVRWSNKTXJBYH]{2}#[ZPMQVRWSNKTXJBYH]{2})\|/,
            );
            anchor = match?.[1];
            return anchor === undefined
              ? undefined
              : { filePath: target, edits: [{ op: "replace", pos: anchor, lines: ["ALPHA"] }] };
          },
          before: async () => {
            // Change the file after the read established the anchor, so the
            // emitted edit anchor is stale.
            await writeFile(target, "alpha changed\nbeta\n", "utf8");
          },
        },
      ],
    });
    try {
      await controlPrompt(host.api, host.projectDir, "hashline stale anchor probe", timeoutMs);
      await controlDelay(6_000);
      const records = await readProviderTrace(host.tracePath);
      const firstWithTools = records.find(
        (record) =>
          record.event === "provider.request" &&
          Array.isArray((record.body as { tools?: unknown[] } | undefined)?.tools) &&
          ((record.body as { tools?: unknown[] }).tools?.length ?? 0) > 0,
      );
      const toolNames = (
        (firstWithTools?.body as { tools?: Array<{ function?: { name?: string }; name?: string }> })
          ?.tools ?? []
      ).map((entry) => entry.function?.name ?? entry.name);
      const routed =
        toolNames.includes("hashline_edit") &&
        !toolNames.includes("edit") &&
        !toolNames.includes("patch");
      const staleRejected = records.some((record) =>
        JSON.stringify(record.body ?? "").includes("changed since last read"),
      );
      checks.push({
        id: "plugin.hashline-edit",
        ok: anchor !== undefined && routed && staleRejected,
        detail: `readAnchor=${anchor ?? "missing"} routedHashlineEdit=${routed} staleAnchorRejected=${staleRejected}`,
      });
    } finally {
      host.stop();
    }
  } catch (error) {
    checks.push({
      id: "plugin.hashline-edit",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  checks.push(...(await runIndependentDiscovery(input)));
  const { runContextParity, runCacheParity } = await import("./context-management.ts");
  checks.push(await runContextParity(input));
  checks.push(await runCacheParity(input));

  // tool-history-compaction: a long tool history is compacted on the real
  // dispatched request while the protected recent window stays intact.
  try {
    const label = "compaction";
    const bigDir = join(input.scratchDir, `${label}-project`, "big");
    await mkdir(bigDir, { recursive: true });
    await writeFile(
      join(bigDir, "big.txt"),
      Array.from(
        { length: 400 },
        (_, index) => `line ${index} MATCHTOKEN filler filler filler filler filler`,
      ).join("\n"),
      "utf8",
    );
    const grepArgs = { pattern: "MATCHTOKEN", path: bigDir };
    const host = await bootAggregateHost({
      ...input,
      label,
      vvocOverrides: (config) => {
        config.plugins["context-management"] = false;
        config.plugins["tool-history-compaction"] = {
          enabled: true,
          protectLastCalls: 1,
          protectRecentMessages: 0,
        };
      },
      toolPlanActivationText: "compaction probe",
      toolPlan: [
        { tool: "grep", args: grepArgs },
        { tool: "grep", args: grepArgs },
        { tool: "grep", args: grepArgs },
      ],
    });
    try {
      await controlPrompt(host.api, host.projectDir, "compaction probe", timeoutMs);
      await controlDelay(8_000);
      const records = await readProviderTrace(host.tracePath);
      const bodies = records
        .filter((record) => record.event === "provider.request")
        .map((record) => JSON.stringify(record.body ?? ""));
      const compacted = bodies.some((body) => body.includes("[... tool output pruned ...]"));
      const protectedRecent = bodies.some((body) => (body.match(/MATCHTOKEN/g)?.length ?? 0) >= 50);
      checks.push({
        id: "plugin.tool-history-compaction",
        ok: compacted && protectedRecent,
        detail: `olderOutputCompacted=${compacted} recentWindowPreserved=${protectedRecent}`,
      });
    } finally {
      host.stop();
    }
  } catch (error) {
    checks.push({
      id: "plugin.tool-history-compaction",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  // model-roles explicit subagent model: the subagent tool's `model` parameter
  // is an explicit creation-time choice, so vvoc role reconciliation must never
  // rewrite the child session's model or its dispatched provider model.
  try {
    const label = "explicit-model";
    const childMarker = "EXPLICIT_MODEL_CHILD_PROBE";
    const host = await bootAggregateHost({
      ...input,
      label,
      childReportText: `DONE\n\n${childMarker}: child report on the explicitly selected model.`,
      toolPlanActivationText: "explicit model probe",
      toolPlan: [
        {
          tool: "subagent",
          args: {
            agent: "vv-implementer",
            description: "Explicit model task",
            prompt: `<assignment>Apply the scoped change and include ${childMarker} in the report.</assignment>`,
            model: "loopback/seam-fast",
          },
        },
      ],
    });
    try {
      const rootSession = await controlPrompt(
        host.api,
        host.projectDir,
        "explicit model probe",
        timeoutMs,
      );
      // The dispatched child is the parented vv-implementer session.
      const childId = await pollFor(
        async () => {
          if (rootSession === undefined) return undefined;
          const res = await host
            .api(
              `/api/session?location[directory]=${encodeURIComponent(host.projectDir)}`,
            )
            .catch(() => undefined);
          const data =
            res !== undefined && res.status < 400
              ? (res.body as { data?: AnyRecord[] } | undefined)?.data
              : undefined;
          const child = (data ?? []).find(
            (entry) =>
              isAnyRecord(entry) && entry.parentID === rootSession && entry.agent === "vv-implementer",
          );
          return isAnyRecord(child) && typeof child.id === "string" ? child.id : undefined;
        },
        () => true,
        45_000,
      );
      await controlDelay(6_000);
      const childRequests = (await readProviderTrace(host.tracePath))
        .filter((record) => record.event === "provider.request")
        .filter((record) => {
          const body = record.body as { messages?: unknown[] } | undefined;
          return (
            Array.isArray(body?.messages) &&
            body.messages.length === 2 &&
            JSON.stringify(record.body ?? "").includes(childMarker)
          );
        });
      // The provider request model is the bare id on this provider shape.
      const dispatchedModels = childRequests.map((record) => record.model ?? "unknown");
      const dispatchedExplicit =
        childRequests.length > 0 && dispatchedModels.every((model) => model === "seam-fast");
      let childModelDetail = "no child session";
      let childModelKept = false;
      if (childId !== undefined) {
        const res = await host.api(`/api/session/${childId}`).catch(() => undefined);
        const model =
          res !== undefined && res.status < 400
            ? (res.body as { data?: { model?: AnyRecord } } | undefined)?.data?.model
            : undefined;
        childModelDetail = JSON.stringify(model ?? null);
        childModelKept = model?.providerID === "loopback" && model?.id === "seam-fast";
      }
      checks.push({
        id: "plugin.model-roles.explicit-subagent",
        ok: childId !== undefined && childModelKept && dispatchedExplicit,
        detail: `child=${childId ?? "none"} childModel=${childModelDetail} childRequests=${childRequests.length} dispatchedModels=${dispatchedModels.join(",") || "none"}`,
      });
    } finally {
      host.stop();
    }
  } catch (error) {
    checks.push({
      id: "plugin.model-roles.explicit-subagent",
      ok: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  }

  return checks;
}
// END_BLOCK_TOOL_CONTROL_PLANE

// START_BLOCK_NATIVE_DELIVERY_PARITY
type AnyRecord = Record<string, unknown>;

function isAnyRecord(value: unknown): value is AnyRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Collect every nested object that carries a `type` string (native part shapes). */
export function collectTypedParts(value: unknown, out: AnyRecord[] = [], depth = 0): AnyRecord[] {
  if (depth > 10 || out.length > 600) return out;
  if (Array.isArray(value)) {
    for (const item of value) collectTypedParts(item, out, depth + 1);
    return out;
  }
  if (isAnyRecord(value)) {
    if (typeof value.type === "string") out.push(value);
    for (const nested of Object.values(value)) collectTypedParts(nested, out, depth + 1);
  }
  return out;
}

export async function pollFor<T>(
  fn: () => Promise<T | undefined>,
  predicate: (value: T) => boolean,
  timeoutMs: number,
  pollMs = 400,
): Promise<T | undefined> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn().catch(() => undefined);
    if (value !== undefined && predicate(value)) return value;
    if (Date.now() >= deadline) return undefined;
    await controlDelay(pollMs);
  }
}

export function childCancellationOutcome(messages: AnyRecord[], childID: string): string | undefined {
  if (!childID) return undefined;
  for (const part of messages) {
    const metadata = part.metadata;
    if (part.type !== "synthetic" || !isAnyRecord(metadata) ||
        metadata.source !== "subagent" || metadata.childID !== childID) continue;
    if (JSON.stringify(part).includes(NATIVE_FINDING_MARKER)) return "finding delivered";
    return typeof metadata.state === "string" ? metadata.state : "missing";
  }
  return undefined;
}

/** Tool ids retired with the workflow plugin; they must never be visible to a model. */
export const RETIRED_WORKFLOW_TOOLS = [
  "work_item_open",
  "work_item_list",
  "work_item_close",
  "work_item_decide",
  "work_checkpoint",
] as const;

/**
 * Marker that proves a plain reviewer finding reached the parent session.
 * Unique enough that only the scripted child report can produce it.
 */
export const NATIVE_FINDING_MARKER = "SYNTHETIC-REVIEW-FINDING-7F3A";

/** Read every workflow-state sentinel file persisted under an isolated vvoc data home. */
export async function readWorkflowSentinelFiles(dataDir: string): Promise<string[]> {
  const root = join(dataDir, "vvoc", "workflow");
  const files: string[] = [];
  let sessions: string[] = [];
  try {
    sessions = await readdir(root);
  } catch {
    return files;
  }
  for (const session of sessions) {
    const candidate = join(root, session, "workflow-state.json");
    try {
      await readFile(candidate, "utf8");
      files.push(candidate);
    } catch {
      // directory without a state file
    }
  }
  return files;
}

/**
 * Drive native subagent delivery on the installed aggregate with the retired
 * tracker absent: a background vv-reviewer with a plain assignment (no
 * work-item header) returns a plain finding that reaches the parent session,
 * the retired tools are absent from the model-visible tool catalog in fresh and
 * resumed turns, a seeded unfinished workflow-state sentinel is untouched, and
 * a child cancellation is a distinct non-pass outcome.
 */
export async function runNativeDeliveryParity(input: {
  readonly workspaceRoot: string;
  readonly hostBinary: string;
  readonly scratchDir: string;
  readonly packageDir: string;
  readonly owned: OwnedProcesses;
  readonly timeoutMs?: number;
}): Promise<AggregateCheck[]> {
  const checks: AggregateCheck[] = [];
  const timeoutMs = input.timeoutMs ?? 60_000;
  const label = "native-review";
  const dataDir = join(input.scratchDir, `${label}-data`);

  // Seed the sentinel BEFORE any host exists: the retired layer must neither
  // read, rewrite, move, nor delete it, and no new state may appear next to it.
  const sentinelDir = join(dataDir, "vvoc", "workflow", "seed-session");
  await mkdir(sentinelDir, { recursive: true });
  const sentinelPath = join(sentinelDir, "workflow-state.json");
  const sentinelBody = `${JSON.stringify({ retired: true, unfinished: true }, null, 2)}\n`;
  await writeFile(sentinelPath, sentinelBody, "utf8");

  const childFindingReport = `PASS\n\n${NATIVE_FINDING_MARKER}: the reviewed file was only read; this plain finding is delivered without any protocol header.`;

  const subagentArgs = (body: unknown, args: AnyRecord) => {
    const tools = isAnyRecord(body) && Array.isArray(body.tools) ? body.tools : [];
    const properties = tools.find((tool) => tool?.function?.name === "subagent")?.function
      ?.parameters?.properties;
    if (!isAnyRecord(properties)) throw new Error("Missing subagent tool schema");
    return args;
  };
  const backgroundReviewStep = {
    tool: "subagent",
    argsFromRequest: (body: unknown) => subagentArgs(body, {
      agent: "vv-reviewer",
      description: "Background review",
      prompt: `<review-request>Review src/reviewed.ts and report findings as a plain report.</review-request>`,
    }),
  };

  let host: Awaited<ReturnType<typeof bootAggregateHost>> | undefined;
  try {
    // The reviewed file exists before the host boots; a read-only review must
    // leave its bytes identical.
    const projectDir = join(input.scratchDir, `${label}-project`);
    await mkdir(projectDir, { recursive: true });
    const reviewedPath = join(projectDir, "src", "reviewed.ts");
    await mkdir(dirname(reviewedPath), { recursive: true });
    const reviewedBefore = "export const REVIEWED_MARKER = 'unchanged';\n";
    await writeFile(reviewedPath, reviewedBefore, "utf8");

    host = await bootAggregateHost({
      ...input,
      label,
      childReportText: childFindingReport,
      childHoldMs: 0,
      toolPlanActivationText: "native review probe",
      toolPlan: [backgroundReviewStep],
    });
    const current = () => {
      if (host === undefined) throw new Error("native review host not started");
      return host;
    };
    const http = (path: string, init?: RequestInit) =>
      current()
        .api(path, init)
        .catch(() => undefined);
    const messageList = async (sessionID: string): Promise<AnyRecord[] | undefined> => {
      const res = await http(`/api/session/${sessionID}/message`);
      if (res === undefined || res.status >= 400) return undefined;
      const body = res.body;
      const data = isAnyRecord(body) && Array.isArray(body.data) ? body.data : undefined;
      return Array.isArray(data) ? (data as AnyRecord[]) : undefined;
    };
    const listSessions = async (): Promise<AnyRecord[] | undefined> => {
      const res = await http(
        `/api/session?location[directory]=${encodeURIComponent(current().projectDir)}`,
      );
      if (res === undefined || res.status >= 400) return undefined;
      const body = res.body;
      const data = isAnyRecord(body) && Array.isArray(body.data) ? body.data : undefined;
      return Array.isArray(data) ? (data as AnyRecord[]) : undefined;
    };
    const childrenOf = (list: AnyRecord[] | undefined, rootId: string): AnyRecord[] =>
      (list ?? []).filter(
        (entry) =>
          isAnyRecord(entry) &&
          typeof entry.id === "string" &&
          typeof entry.parentID === "string" &&
          entry.parentID === rootId,
      );

    try {
      const rootSession = await controlPrompt(
        current().api,
        current().projectDir,
        "native review probe",
        timeoutMs,
      );
      if (rootSession === undefined) throw new Error("native review probe session did not open");

      // 1. Background reviewer child launches with no work-item header.
      const child = await pollFor(
        async () => {
          const list = await listSessions();
          return childrenOf(list, rootSession).find((entry) => entry.agent === "vv-reviewer");
        },
        () => true,
        45_000,
      );
      const childId = isAnyRecord(child) ? (child.id as string) : undefined;

      // 2. The plain finding reaches the parent session: a background
      // subagent's completed report arrives as a synthetic message part
      // (metadata.source=subagent, state=completed), or as the completed
      // subagent tool part output.
      const parentDelivery = await pollFor(
        async () => {
          const list = await messageList(rootSession);
          if (list === undefined) return undefined;
          for (const part of collectTypedParts(list)) {
            if (JSON.stringify(part).includes(NATIVE_FINDING_MARKER)) {
              const metadata = isAnyRecord(part.metadata) ? part.metadata : undefined;
              if (part.type === "synthetic" && metadata?.state === "completed") return part;
              if (part.type === "tool") {
                const state = isAnyRecord(part.state) ? part.state : undefined;
                if (state?.status === "completed") return part;
              }
            }
          }
          return undefined;
        },
        () => true,
        90_000,
      );
      const deliveredChild =
        isAnyRecord(parentDelivery) && isAnyRecord(parentDelivery.metadata)
          ? (parentDelivery.metadata as { childID?: unknown }).childID
          : undefined;
      checks.push({
        id: "native.review.background-delivery",
        ok: childId !== undefined && parentDelivery !== undefined &&
          (deliveredChild === undefined || deliveredChild === childId),
        detail: `backgroundChild=${deliveredChild ?? childId ?? "none"} parentDelivery=${parentDelivery !== undefined ? "finding delivered" : "missing"} rootSession=${rootSession}`,
      });

      // Use only the isolated host's own synthetic history and the installed reader.
      const reader = join(
        input.packageDir,
        "templates/skills/vvoc-project-session-history/scripts/session-graph.py",
      );
      const extracted = await runCommand(
        "python3",
        [
          reader,
          "--db",
          join(dataDir, "opencode", "opencode.db"),
          "--session",
          rootSession,
          "--format",
          "json",
        ],
        {
          cwd: projectDir,
          env: buildHostEnv(process.env, { HOME: join(input.scratchDir, `${label}-home`) }),
        },
      );
      const tree = extracted.status === 0 ? JSON.parse(extracted.stdout) : undefined;
      checks.push({
        id: "managed.installed-history",
        ok:
          childId !== undefined &&
          tree?.target?.id === rootSession &&
          tree.tree.children.some((node: { id: string }) => node.id === childId),
        detail: `readerStatus=${extracted.status} children=${tree?.tree?.children?.length ?? 0}`,
      });

      // 3. Retired tools are absent from the model-visible catalog on the fresh
      // turn and on the resumed turn that carries the tool result.
      const requests = (await readProviderTrace(current().tracePath)).filter(
        (record) => record.event === "provider.request",
      );
      const withTools = requests.filter((record) => {
        const body = record.body as { tools?: unknown[]; messages?: unknown[] } | undefined;
        return Array.isArray(body?.tools) && (body?.tools.length ?? 0) > 0;
      });
      const fresh = withTools[0];
      const resumed = withTools.find(
        (record) =>
          ((record.body as { messages?: unknown[] } | undefined)?.messages?.length ?? 0) >
          ((fresh?.body as { messages?: unknown[] } | undefined)?.messages?.length ?? 0),
      );
      const schemaIssue = (record: ProviderRequestRecord | undefined): string | undefined => {
        if (record === undefined) return "no provider request observed";
        const text = JSON.stringify(record.body ?? {});
        const retiredSeen = RETIRED_WORKFLOW_TOOLS.filter((tool) => text.includes(tool));
        if (retiredSeen.length > 0) return `retired tools visible: ${retiredSeen.join(", ")}`;
        // The edit pair is routed per session model, so exactly one editor is
        // expected; the other surviving tools must always be present.
        const editors = ["hashline_edit", "str_replace_editor"].filter((tool) =>
          text.includes(tool),
        );
        if (editors.length !== 1) {
          return `expected exactly one routed editor, saw: ${editors.length === 0 ? "none" : editors.join(", ")}`;
        }
        const missing = ["web_search", "web_fetch"].filter((tool) => !text.includes(tool));
        if (missing.length > 0) return `surviving tools missing: ${missing.join(", ")}`;
        return undefined;
      };
      const freshIssue = schemaIssue(fresh);
      const resumedIssue = schemaIssue(resumed);
      checks.push({
        id: "native.review.schema-absence",
        ok: freshIssue === undefined && resumedIssue === undefined,
        detail: `requests=${withTools.length} fresh=${freshIssue ?? "clean"} resumed=${resumedIssue ?? "clean"}`,
      });

      // 4. The read-only review changed nothing, and the seeded unfinished
      // state is untouched with no new workflow directory in this data home.
      const reviewedAfter = await readFile(reviewedPath, "utf8");
      const sentinelAfter = await readFile(sentinelPath, "utf8");
      const sentinelFiles = await readWorkflowSentinelFiles(dataDir);
      checks.push({
        id: "native.review.state-untouched",
        ok:
          reviewedAfter === reviewedBefore &&
          sentinelAfter === sentinelBody &&
          sentinelFiles.length === 1,
        detail: `reviewedUnchanged=${reviewedAfter === reviewedBefore} sentinelUnchanged=${sentinelAfter === sentinelBody} workflowStateFiles=${sentinelFiles.length}`,
      });
    } finally {
      current().stop();
    }

    // 5. Cancel the running implementer job and verify its parent notification.
    host = await bootAggregateHost({
      ...input,
      label: "native-review-cancel",
      childReportText: childFindingReport,
      childHoldMs: 60_000,
      toolPlanActivationText: "native cancel probe",
      toolPlan: [
        {
          tool: "subagent",
          argsFromRequest: (body) => subagentArgs(body, {
            agent: "vv-implementer",
            description: "Cancellation task",
            prompt: `<assignment>Apply the scoped change.</assignment>`,
          }),
        },
      ],
    });
    try {
      const rootSession2 = await controlPrompt(
        current().api,
        current().projectDir,
        "native cancel probe",
        timeoutMs,
      );
      const list2 = await pollFor(async () => {
        if (rootSession2 === undefined) return undefined;
        const sessions = await listSessions();
        return sessions === undefined ? undefined : childrenOf(sessions, rootSession2)[0];
      }, () => true, 30_000);
      const child2Id = isAnyRecord(list2) ? (list2.id as string) : undefined;
      if (child2Id === undefined || rootSession2 === undefined) {
        checks.push({
          id: "native.review.cancellation",
          ok: false,
          detail: `cancel scenario could not launch a child (child=${child2Id ?? "none"} root=${rootSession2 ?? "none"})`,
        });
      } else {
        const childTurnInFlight = await pollFor(
          async () => {
            const records = await readProviderTrace(current().tracePath);
            const inFlight = records.some((record) => {
              if (record.event !== "provider.request") return false;
              const body = record.body as { messages?: unknown[] } | undefined;
              return (
                Array.isArray(body?.messages) &&
                JSON.stringify(body.messages).includes("<assignment>") &&
                !JSON.stringify(body.messages).includes("native cancel probe")
              );
            });
            return inFlight ? true : undefined;
          },
          () => true,
          30_000,
        );
        // Auxiliary children can appear first. Only the running job identifies
        // both the cancel handle and the child whose notification must arrive.
        const jobs = await http(`/api/experimental/job?sessionID=${rootSession2}`);
        const active = isAnyRecord(jobs?.body) && Array.isArray(jobs.body.data)
          ? jobs.body.data.filter((job) => job.kind === "subagent" &&
              job.sessionID === rootSession2 && job.agent === "vv-implementer" &&
              job.status === "running")
          : [];
        if (!childTurnInFlight || active.length !== 1)
          throw new Error(`Expected one active implementer job during child turn, got ${active.length}`);
        const job = active[0];
        if (typeof job.id !== "string" || !job.id ||
            typeof job.childSessionID !== "string" || !job.childSessionID)
          throw new Error("Missing active job or child session ID");
        const res = await http(`/api/experimental/job/${encodeURIComponent(job.id)}/cancel`, {
          method: "POST",
        });
        if (res?.status !== 204) throw new Error(`Job cancel HTTP ${res?.status ?? "unavailable"}`);
        const outcome = await pollFor(
          async () => childCancellationOutcome((await messageList(rootSession2)) ?? [], job.childSessionID),
          () => true,
          30_000,
        );
        const sentinelFiles = await readWorkflowSentinelFiles(
          join(input.scratchDir, "native-review-cancel-data"),
        );
        checks.push({
          id: "native.review.cancellation",
          ok: outcome === "cancelled" && sentinelFiles.length === 0,
          detail: `activeBackgroundJob=true parentOutcome=${outcome ?? "missing"} workflowStateFiles=${sentinelFiles.length}`,
        });
      }
    } finally {
      current().stop();
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    for (const id of [
      "native.review.background-delivery",
      "native.review.schema-absence",
      "native.review.state-untouched",
      "native.review.cancellation",
    ]) {
      if (!checks.some((check) => check.id === id)) {
        checks.push({ id, ok: false, detail });
      }
    }
  }
  return checks;
}
// END_BLOCK_NATIVE_DELIVERY_PARITY
// START_BLOCK_INSTALLED_SURFACE
/** The native server plugin named exports the packed root aggregate must publish. */
export const ROOT_PLUGIN_EXPORTS = [
  "GuardianPlugin",
  "EditRoutingPlugin",
  "HashlineEditPlugin",
  "ModelRolesPlugin",
  "SystemContextInjectionPlugin",
  "SecretsRedactionPlugin",
  "WebToolsPlugin",
  "ToolHistoryCompactionPlugin",
  "ContextManagementPlugin",
  "AnalyticsPlugin",
  "PeakHoursPlugin",
  "TelegramBridgePlugin",
] as const;

/** The vvoc-owned tool ids; the host `subagent` tool is never an owned registration. */
export const OWNED_TOOL_IDS = [
  "context_management",
  "hashline_edit",
  "str_replace_editor",
  "web_fetch",
  "web_search",
] as const;

/** One installed-artifact surface check. */
export interface InstalledSurfaceCheck {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

/** Outcome of the installed-artifact surface checks. */
export interface InstalledSurfaceResult {
  readonly ok: boolean;
  readonly checks: readonly InstalledSurfaceCheck[];
}

/** Assert a module value is a native `{ id, setup | effect }` entry. */
function nativeEntryIssue(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return "not a native entry object";
  const entry = value as { id?: unknown; setup?: unknown; effect?: unknown };
  if (typeof entry.id !== "string" || entry.id.length === 0) return "no string id";
  if (typeof entry.setup !== "function" && typeof entry.effect !== "function") {
    return "no setup or effect function";
  }
  return undefined;
}

/**
 * Verify the INSTALLED packed artifact's public native surface in-process: the
 * root aggregate default plus all named plugins, every standalone plugin
 * subpath, and the owned tools and their fixtures. The installed module graph
 * resolves its own declared dependencies under the isolated project.
 */
export async function runInstalledSurface(input: {
  readonly installedDir: string;
  readonly projectDir?: string | undefined;
  readonly hostBinary?: string | undefined;
}): Promise<InstalledSurfaceResult> {
  const checks: InstalledSurfaceCheck[] = [];
  const record = (id: string, ok: boolean, detail: string): void => {
    checks.push({ id, ok, detail });
  };
  let root: Record<string, unknown> = {};
  try {
    root = (await import(
      pathToFileURL(join(input.installedDir, "dist", "index.js")).href
    )) as Record<string, unknown>;
    const defaultIssue = nativeEntryIssue(root.default);
    const namedIssues = ROOT_PLUGIN_EXPORTS.map((name) => {
      const issue = nativeEntryIssue(root[name]);
      return issue === undefined ? undefined : `${name}: ${issue}`;
    }).filter((issue): issue is string => issue !== undefined);
    const editor = root.EditRoutingPlugin;
    if (editor !== root.HashlineEditPlugin ||
        (editor as { id?: unknown } | undefined)?.id !== "vvoc.hashline-edit") {
      namedIssues.push("editor exports must share the vvoc.hashline-edit entry");
    }
    const aggregate = root.VVOC_SERVER_PLUGINS;
    // Tool history has an aggregate-specific instance, so compare IDs for the full set.
    const ids = new Set(ROOT_PLUGIN_EXPORTS.map((name) => (root[name] as { id?: unknown })?.id));
    if (
      !Array.isArray(aggregate) || aggregate.length !== 11 || ids.size !== 11 ||
      !aggregate.includes(editor) || new Set(aggregate.map((entry) => entry?.id)).size !== 11 ||
      !aggregate.every((entry) => nativeEntryIssue(entry) === undefined && ids.has(entry.id))
    ) {
      namedIssues.push("expected eleven distinct registered plugins including the shared editor");
    }
    record(
      "root-aggregate",
      defaultIssue === undefined && namedIssues.length === 0 && !("SpecGuardPlugin" in root),
      `default=${defaultIssue ?? "ok"} named=${namedIssues.length === 0 ? "all native" : namedIssues.join("; ")}`,
    );
  } catch (error) {
    record("root-aggregate", false, error instanceof Error ? error.message : String(error));
  }

  const manifest = JSON.parse(readFileSync(join(input.installedDir, "package.json"), "utf8")) as {
    name: string;
    version: string;
    exports?: Record<string, unknown>;
  };
  const subpaths = Object.entries(manifest.exports ?? {}).filter(([subpath]) =>
    subpath.startsWith("./plugins/"),
  );
  const subpathFailures: string[] = [];
  const missingNames = new Set<string>(ROOT_PLUGIN_EXPORTS);
  const editorPaths = ["./plugins/edit-routing", "./plugins/hashline-edit"];
  for (const path of editorPaths) {
    if (!manifest.exports?.[path]) subpathFailures.push(`missing ${path}`);
  }
  if (manifest.exports?.["./plugins/spec-guard"]) subpathFailures.push("retired guard export");
  for (const [subpath, value] of subpaths) {
    const target =
      typeof value === "string"
        ? value
        : typeof value === "object" && value !== null
          ? ((value as Record<string, unknown>).import ??
            (value as Record<string, unknown>).default)
          : undefined;
    if (typeof target !== "string") {
      subpathFailures.push(`${subpath}: no import target`);
      continue;
    }
    try {
      const module = (await import(
        pathToFileURL(join(input.installedDir, target.replace(/^\.\//, ""))).href
      )) as Record<string, unknown>;
      // The telegram bridge ships under ./plugins/telegram but exports the
      // bridge-named plugin, so the subpath-derived name needs the explicit
      // bridge mapping; every other subpath derives its export name directly.
      const derivedName = `${subpath
        .replace(/^\.\/plugins\//, "")
        .split("-")
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join("")}Plugin`;
      const name =
        derivedName === "TelegramPlugin" && module["TelegramBridgePlugin"] !== undefined
          ? "TelegramBridgePlugin"
          : derivedName;
      const issue = nativeEntryIssue(module[name]);
      if (issue !== undefined) subpathFailures.push(`${subpath}: ${issue}`);
      if (!missingNames.delete(name) || module[name] !== root[name]) {
        subpathFailures.push(`${subpath}: unexpected or mismatched root export ${name}`);
      }
      if (editorPaths.includes(subpath)) {
        if (
          target !== "./dist/plugins/hashline-edit/index.js" ||
          (value as { types?: unknown }).types !== "./dist/plugins/hashline-edit/index.d.ts" ||
          module.default !== root.EditRoutingPlugin ||
          module.EditRoutingPlugin !== root.EditRoutingPlugin ||
          module.HashlineEditPlugin !== root.EditRoutingPlugin
        ) {
          subpathFailures.push(`${subpath}: editor target or identity mismatch`);
        }
      }
    } catch (error) {
      subpathFailures.push(`${subpath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const name of missingNames) subpathFailures.push(`missing plugin path for ${name}`);
  const standalone = subpaths.length === 12 && subpathFailures.length === 0;
  record(
    "standalone-subpaths",
    standalone,
    standalone
      ? `12 standalone plugin subpaths loaded for 11 native entries`
      : `count=${subpaths.length} failures=${subpathFailures.join("; ")}`,
  );

  try {
    const catalog = await loadBuiltToolCatalog(input.installedDir);
    const ids = catalog.map(({contract})=>contract.toolId).sort();
    const expected = [...OWNED_TOOL_IDS].sort();
    const identity = await import(
      pathToFileURL(join(input.installedDir, "dist/lib/agent-tool-contract.js")).href
    );
    const fixtures = validateAgentToolCatalog(catalog);
    const packageMatches = identity.PACKAGE_NAME === manifest.name &&
      identity.PACKAGE_VERSION === manifest.version;
    const matches =
      JSON.stringify(ids) === JSON.stringify(expected) &&
      packageMatches && fixtures.ok && fixtures.checked > 0;
    record(
      "tool-catalog-census",
      matches,
      `tools=${JSON.stringify(ids)} packageMatches=${packageMatches} fixtures=${fixtures.checked} failures=${fixtures.failures.length}`,
    );
  } catch (error) {
    record("tool-catalog-census", false, error instanceof Error ? error.message : String(error));
  }

  try {
    const presets = (await import(
      pathToFileURL(join(input.installedDir, "dist", "lib", "vvoc-preset-registry.js")).href
    )) as {
      BUILTIN_VVOC_PRESET_NAMES?: readonly string[];
      BUILTIN_VVOC_PRESET_REGISTRY?: Record<string, unknown>;
    };
    const registryText = JSON.stringify(presets.BUILTIN_VVOC_PRESET_REGISTRY ?? {});
    // Variant materialization belongs to provider patches, not model-registry.
    const patches = await import(
      pathToFileURL(join(input.installedDir, "dist/commands/patch-provider.js")).href
    );
    const patch = patches.resolvePatchProviderPreset("xiaomi");
    const model = patch.value.models["mimo-v2.6-flash"];
    const variant = model.variants.find((entry: { id: string }) => entry.id === "thinking");
    const variantText = JSON.stringify(model);
    const noKimi =
      !(presets.BUILTIN_VVOC_PRESET_NAMES ?? []).includes("vv-kimi") &&
      !registryText.includes("vv-kimi");
    const thinkingOk = variant?.body?.thinking?.type === "enabled";
    const noPdf = !/pdf/i.test(variantText);
    const noEffort = !variantText.includes("reasoningEffort");
    const thinkingModel =
      patch.providerID === "xiaomi" && registryText.includes("xiaomi/mimo-v2.6-flash#thinking");
    record(
      "presets-model-variants",
      noKimi && thinkingOk && noPdf && noEffort && thinkingModel,
      `noKimi=${noKimi} thinking.type.enabled=${thinkingOk} noPdf=${noPdf} noEffort=${noEffort} managedThinkingModel=${thinkingModel}`,
    );
  } catch (error) {
    record("presets-model-variants", false, error instanceof Error ? error.message : String(error));
  }

  try {
    const agents = (await import(
      pathToFileURL(join(input.installedDir, "dist", "lib", "managed-agents.js")).href
    )) as {
      MANAGED_SUBAGENT_NAMES?: readonly string[];
      getManagedSubagentDefinition?: (name: string) => { mode?: unknown };
      loadManagedAgentPromptTemplate?: (name: string) => Promise<string>;
    };
    const skills = (await import(
      pathToFileURL(join(input.installedDir, "dist", "lib", "managed-skills.js")).href
    )) as {
      MANAGED_SKILL_NAMES?: readonly string[];
      loadManagedSkillTemplate?: (name: string) => Promise<string>;
    };
    const requiredSubagents = ["vv-implementer", "vv-reviewer", "vv-reflector"];
    const subagentsPresent =
      agents.MANAGED_SUBAGENT_NAMES?.length === requiredSubagents.length &&
      requiredSubagents.every((name) => agents.MANAGED_SUBAGENT_NAMES?.includes(name));
    const requiredSkills = ["vvoc-usage-analytics", "vvoc-project-session-history"];
    const skillsPresent =
      skills.MANAGED_SKILL_NAMES?.length === 2 &&
      requiredSkills.every((name) => (skills.MANAGED_SKILL_NAMES ?? []).includes(name));
    const skillText = await Promise.all(
      requiredSkills.map((name) => skills.loadManagedSkillTemplate?.(name)),
    );
    const controllerText = (await agents.loadManagedAgentPromptTemplate?.("vv-controller")) ?? "";
    const nativeSemantics =
      requiredSubagents.every((name) => agents.getManagedSubagentDefinition?.(name)?.mode === "subagent") &&
      skillText.every((text) => text?.includes("mode=ro")) &&
      controllerText.length > 0;
    record(
      "managed-agents-skills",
      subagentsPresent && skillsPresent && nativeSemantics,
      `subagents=${subagentsPresent} skills=${skillsPresent} nativeSubagentSemantics=${nativeSemantics}`,
    );
  } catch (error) {
    record("managed-agents-skills", false, error instanceof Error ? error.message : String(error));
  }

  if (input.projectDir !== undefined && input.hostBinary !== undefined) {
    try {
      const scratchDir = dirname(input.projectDir);
      const binDir = join(scratchDir, "cli-bin");
      await mkdir(binDir, { recursive: true });
      await mkdir(join(scratchDir, "home"), { recursive: true });
      await symlink(input.hostBinary, join(binDir, "opencode"));
      const vvocBin = join(input.projectDir, "node_modules", ".bin", "vvoc");
      const env = buildHostEnv(process.env, {
        HOME: join(scratchDir, "home"),
        XDG_CONFIG_HOME: join(scratchDir, "cfg"),
        XDG_DATA_HOME: join(scratchDir, "data"),
        XDG_STATE_HOME: join(scratchDir, "state"),
        XDG_CACHE_HOME: join(scratchDir, "cache"),
        PATH: `${binDir}:${process.env.PATH ?? ""}`,
        OPENCODE_DISABLE_MODELS_FETCH: "1",
      });
      // `completion` needs a shell name; buildHostEnv intentionally allow-lists no SHELL.
      env.SHELL = process.env.SHELL ?? "/bin/zsh";
      const cliProject = join(scratchDir, "cli-project");
      await mkdir(join(cliProject, ".vvoc"), { recursive: true });
      await mkdir(join(cliProject, ".opencode"), { recursive: true });
      const runCli = (args: readonly string[]) =>
        runCommand(vvocBin, [...args], { cwd: cliProject, env, timeoutMs: 180_000 });

      const globalVvocPath = join(scratchDir, "cfg", "vvoc", "vvoc.json");
      const opencodePath = join(scratchDir, "cfg", "opencode", "opencode.json");
      const help = await runCli(["--help"]);
      const retired = await runCli(["lint"]);
      const globalInit = await runCli(["init", "--non-interactive"]);
      const projectInit = await runCli(["init", "--non-interactive", "--scope", "project"]);
      const globalValid = existsSync(globalVvocPath) ? await readFile(globalVvocPath, "utf8") : "";
      const sync1 = await runCli(["sync"]);
      const syncHash1 = existsSync(opencodePath) ? await sha256File(opencodePath) : "missing";
      const sync2 = await runCli(["sync"]);
      const syncHash2 = existsSync(opencodePath) ? await sha256File(opencodePath) : "missing";

      const status = await runCli(["status"]);
      const doctor = await runCli(["doctor"]);
      const versionLine = `OpenCode version: ${PINNED_HOST_VERSION}`;
      const versionObserved = [status, doctor].every((result) =>
        result.stdout.split(/\r?\n/).includes(versionLine),
      );
      record(
        "cli.status-doctor-upgrade",
        status.status === 0 && doctor.status === 0 && versionObserved,
        `status=${status.status} doctor=${doctor.status} versionObserved=${versionObserved} statusTimeout=${status.timedOut} doctorTimeout=${doctor.timedOut}`,
      );

      const configValidate = await runCli(["config", "validate"]);
      const guardianOff = await runCli(["plugin", "disable", "guardian"]);
      const guardianOn = await runCli(["plugin", "enable", "guardian"]);
      const pluginDisable = await runCli(["plugin", "disable", "hashline-edit"]);
      const pluginList = await runCli(["plugin", "list", "--scope", "global"]);
      const pluginEnable = await runCli(["plugin", "enable", "edit-routing"]);
      const restored = await runCli(["plugin", "list", "--scope", "global"]);
      const editorToggled = restored.status === 0 &&
        /^\s*edit-routing\s+disabled\s*$/m.test(pluginList.stdout) &&
        /^\s*edit-routing\s+enabled\s*$/m.test(restored.stdout) &&
        !/^\s*hashline-edit\s+/m.test(pluginList.stdout + restored.stdout);
      const completion = await runCli(["completion"]);
      record(
        "cli.config-plugin-completions",
        help.status === 0 &&
          !/\blint\b/.test(help.stdout) &&
          retired.status !== 0 &&
          /Unknown command/.test(retired.stdout + retired.stderr) &&
          configValidate.status === 0 &&
          guardianOff.status === 0 && guardianOn.status === 0 &&
          pluginList.status === 0 && editorToggled &&
          pluginDisable.status === 0 &&
          pluginEnable.status === 0 &&
          completion.status === 0,
        `configValidate=${configValidate.status} pluginList=${pluginList.status} toggle=${pluginDisable.status}/${pluginEnable.status} editorToggled=${editorToggled} completion=${completion.status}`,
      );

      // Invalid global config must be refused before any write, then restored.
      const globalBeforeInvalid = existsSync(globalVvocPath)
        ? await sha256File(globalVvocPath)
        : "missing";
      const opencodeBeforeInvalid = existsSync(opencodePath)
        ? await sha256File(opencodePath)
        : "missing";
      await writeFile(globalVvocPath, "{ invalid json\n", "utf8");
      const invalidSync = await runCli(["sync"]);
      const opencodeAfterInvalid = existsSync(opencodePath)
        ? await sha256File(opencodePath)
        : "missing";
      if (globalValid.length > 0) await writeFile(globalVvocPath, globalValid, "utf8");
      const invalidRefused =
        invalidSync.status !== 0 && opencodeAfterInvalid === opencodeBeforeInvalid;
      record(
        "cli.install-sync-init",
        globalInit.status === 0 &&
          projectInit.status === 0 &&
          sync1.status === 0 &&
          sync2.status === 0 &&
          syncHash1 === syncHash2 &&
          invalidRefused &&
          globalBeforeInvalid !== "missing",
        `globalInit=${globalInit.status} projectInit=${projectInit.status} sync=${sync1.status}/${sync2.status} idempotent=${syncHash1 === syncHash2} invalidRefusedBeforeWrite=${invalidRefused}`,
      );
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      record("cli.install-sync-init", false, detail);
      record("cli.status-doctor-upgrade", false, detail);
      record("cli.config-plugin-completions", false, detail);
    }
  }

  return { ok: checks.every((check) => check.ok), checks };
}
// END_BLOCK_INSTALLED_SURFACE
