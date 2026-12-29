import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { bootAggregateHost, pollFor, type AggregateCheck } from "./core.ts";
import { OwnedProcesses, runCommand } from "./host.ts";
import { readProviderTrace } from "./provider.ts";

type Frame = {
  model: string;
  messages: Array<{ role: string; content: unknown }>;
  tools: unknown[];
};
type Row = { id: string; type: string; status?: string; summary?: string; outcome?: string };

/** Compare requests as received by the provider, not plugin hook projections. */
export async function runContextParity(
  input: Pick<
    Parameters<typeof bootAggregateHost>[0],
    "scratchDir" | "hostBinary" | "workspaceRoot" | "packageDir"
  >,
): Promise<AggregateCheck> {
  const id = "plugin.context-management";
  const fixture = { valid: true };
  const owned = new OwnedProcesses();
  let note = "";
  let stage = "startup";
  const boot = (idle = false) =>
    bootAggregateHost({
      ...input,
      owned,
      label: "context-test",
      checkpointFixture: fixture,
      vvocOverrides(config) {
        config.plugins["context-management"] = {
          enabled: true,
          compactSkillDiscovery: true,
          idleCompaction: idle,
          resumeProbability: 1,
        };
      },
      permissions: [
        { action: "edit", resource: "*", effect: "allow" },
        { action: "read", resource: "*denied.md", effect: "deny" },
      ],
      toolPlanActivationText: "CONTEXT_TOOLS",
      toolPlan: [
        { tool: "write", argsFromRequest: () => ({ path: note, content: "REAL_NOTE" }) },
        { tool: "read", argsFromRequest: () => ({ path: note }) },
        {
          tool: "grep",
          args: {
            pattern: "PREFIX_DATA",
            path: join(input.scratchDir, "context-test-project", "large.txt"),
          },
        },
        {
          tool: "read",
          argsFromRequest: () => ({
            path: join(input.scratchDir, "context-test-project", "denied.md"),
          }),
        },
        { tool: "context_management", args: { action: "inspect" } },
      ],
    });
  let host: Awaited<ReturnType<typeof boot>> | undefined;
  const call = async (path: string, body?: object) => {
    const r = await host!.api(
      `/api/session${path}`,
      body ? { method: "POST", body: JSON.stringify(body) } : {},
    );
    if (r.status >= 400) throw Error(`http-${r.status}`);
    return (r.body as { data?: unknown } | undefined)?.data;
  };
  const open = async (title?: string) => {
    const session = await pollFor(
      async () => (await call("", { title, location: { directory: host!.projectDir } })) as { id: string },
      (s) => !!s.id,
      12000,
    );
    if (!session) throw Error("open");
    return session.id;
  };
  const rows = async (s: string) => (await call(`/${s}/message`)) as Row[];
  const turn = async (s: string, text?: string) => {
    const before = new Set((await rows(s)).map((m) => m.id));
    await call(`/${s}/${text ? "prompt" : "compact"}`, text ? { text } : {});
    const fresh = await pollFor(
      async () => (await rows(s)).filter((m) => !before.has(m.id)),
      (ms) => ms.some((m) => m.type === "idle"),
      15000,
      100,
    );
    if (!fresh) throw Error("no idle");
    return fresh;
  };
  const frames = async () =>
    (await readProviderTrace(host!.tracePath))
      .map((r) => r.body as Frame)
      .filter((b) => b?.tools?.length);
  const has = (b: Frame, needle: string) => JSON.stringify(b.messages).includes(needle);
  const probe = async (session: string, marker: string, enabled = true) => {
    const start = (await readProviderTrace(host!.tracePath)).length;
    await turn(session, marker);
    const frame = (await readProviderTrace(host!.tracePath)).slice(start)
      .map((r) => r.body as Frame)
      .find((b) => {
        const last = b?.messages?.at(-1);
        return last?.role === "user" && String(last.content).startsWith(marker);
      });
    if (!frame) throw Error("missing ordinary request");
    // Forks replay the original system prefix. The host supersedes its keyed
    // instruction with an escaped update rather than rewriting that prefix.
    const instructions = frame.messages.filter(({role, content}) =>
      role === "system" ? String(content).includes('<context key="vvoc-workspace">') :
      role === "user" && String(content).startsWith('<system-update>\nThe context under "vvoc-workspace" changed and supersedes the previous value:'));
    const tools = (frame.tools ?? []).map((t) => (t as { function?: {name: string; description: string} }).function)
      .filter((t) => t?.name === "context_management");
    if (!enabled) {
      if (instructions.length || tools.length || has(frame, "Replace stale entries")) throw Error("disabled guidance");
      return;
    }
    const current = String(instructions.at(-1)?.content);
    if (!current.includes(join(base, session)) ||
      !current.includes("Use vvoc-refresh-workspace") ||
      !current.includes("Replace stale entries") || !current.includes("reorganize your own notes"))
      throw Error("workspace guidance");
    if (tools.length !== 1 || !tools[0]?.description.includes("substantial work remains") ||
      !tools[0].description.includes("reconstruct evidence")) throw Error("checkpoint guidance");
    if (has(frame, "OUT_OF_BAND_EDIT")) throw Error("unexpected note injection");
  };
  const compactCatalog = (frame: Frame) =>
    frame.messages.some((m) =>
      m.role === "system" && String(m.content).includes("<available_skills>\n- ")
    );
  const requirePrefix = (a: Frame, b: Frame) => {
    if (
      !a ||
      !b ||
      JSON.stringify(a.tools) !== JSON.stringify(b.tools) ||
      JSON.stringify(a.messages) !== JSON.stringify(b.messages.slice(0, a.messages.length))
    )
      throw Error("prefix changed");
  };
  const base = join(input.scratchDir, "context-test-data", "vvoc", "workspaces");
  try {
    host = await boot();
    const s = await open("Workspace probe");
    note = join(base, s, "state.md");
    await writeFile(
      join(host.projectDir, "large.txt"),
      "PREFIX_DATA ".repeat(7).concat("\n").repeat(95),
    );
    await writeFile(join(host.projectDir, "denied.md"), "DENIED_PRIVATE_DATA");
    stage = "workspace";
    await probe(s, "CONTEXT_TOOLS");
    if ((await readFile(note, "utf8")).trim() !== "REAL_NOTE") throw Error("file write");
    const first = (await frames()).at(-1)!;
    if (!compactCatalog(first)) throw Error("missing compact skill prefix");
    if (
      !has(first, note) ||
      !first.messages.some((m) => m.role === "tool" && String(m.content).includes("REAL_NOTE"))
    )
      throw Error("file read");
    if (!has(first, "permission.rejected") || has(first, "DENIED_PRIVATE_DATA"))
      throw Error("denial");
    if (
      !has(first, "measuredTokens") ||
      !has(first, "PREFIX_DATA") ||
      has(first, "tool output pruned")
    )
      throw Error("history or inspection");
    stage = "warm replay";
    await writeFile(note, "OUT_OF_BAND_EDIT");
    await turn(s, "NEXT_CONTEXT_TURN");
    const primary = (await frames()).at(-1)!;
    requirePrefix(first, primary);
    stage = "inspect";
    const report = await host.api(
      `/api/rpc/vvoc.context-inspection.v1/inspect?location[directory]=${encodeURIComponent(host.projectDir)}`,
      { method: "POST", body: JSON.stringify({ input: { sessionID: s, includeCatalog: true } }) },
    );
    const observed = (report.body as {
      output?: { request?: { tools: string[]; model: string; changes?: { tools: boolean } } };
    })?.output?.request;
    const names = primary.tools.map((tool) => (tool as {function:{name:string}}).function.name);
    if (!observed || observed.changes?.tools !== false || observed.model.split("#")[0] !== `loopback/${primary.model}` ||
      JSON.stringify([...observed.tools].sort()) !== JSON.stringify(names.sort()))
      throw Error("request observation mismatch");
    if (JSON.stringify(observed).includes("REAL_NOTE")) throw Error("request body leaked");
    stage = "warm replay";
    const warm = await pollFor(
      async () =>
        (await frames()).find((b) => has(b, "NEXT_CONTEXT_TURN") && has(b, "WARM_CONTEXT_TEST")),
      () => true,
      6500,
      100,
    );
    if (!warm || has(warm, "OUT_OF_BAND_EDIT")) throw Error("warming");
    requirePrefix(primary, warm);
    stage = "invalid summary";
    fixture.valid = false;
    if (!(await turn(s)).some((m) => m.type === "compaction" && m.status === "failed"))
      throw Error("accepted bad summary");
    fixture.valid = true;
    await turn(s, "AFTER_FAILURE");
    const resumed = (await frames()).at(-1)!;
    if (!has(resumed, "NEXT_CONTEXT_TURN")) throw Error("lost history");
    stage = "checkpoint";
    for (let n = 0; n < 2; n++) {
      const before = (await readProviderTrace(host.tracePath)).length;
      if (
        !(await turn(s)).some(
          (m) =>
            m.type === "compaction" &&
            m.status === "completed" &&
            m.summary?.includes("CHECKPOINT_FIXTURE"),
        )
      )
        throw Error("missing completed summary");
      const summary = (await readProviderTrace(host.tracePath))
        .slice(before)
        .map((r) => r.body as Frame)
        .find((frame) => frame?.messages && has(frame, "Context checkpoint guidance"));
      if (!summary || !compactCatalog(summary)) throw Error("missing compact summary request");
      if (!n) requirePrefix(resumed, summary);
      await probe(s, `RESUME_${n}`);
    }
    stage = "fork";
    const fork = (await call(`/${s}/fork`, {})) as { id: string };
    await probe(fork.id, "FORK_PROBE");
    if (!has((await frames()).at(-1)!, join(base, fork.id))) throw Error("fork path");
    stage = "move";
    const directory = join(host.projectDir, "destination");
    await mkdir(directory);
    await call(`/${fork.id}/move`, { directory });
    await probe(fork.id, "MOVED_PROBE");
    if ((await readFile(note, "utf8")) !== "OUT_OF_BAND_EDIT") throw Error("note mutated");
    stage = "restart";
    host.stop();
    await owned.stopAll();
    host = await boot(true);
    await open();
    await probe(s, "RESTART_PROBE");
    await call(`/${s}/model`, { model: { providerID: "loopback", id: "seam-fast" } });
    await turn(s, "MODEL_PROBE");
    const next = (await frames()).at(-1)!;
    if (
      next.model !== "seam-fast" ||
      !has(next, join(base, s)) ||
      !has(next, "CHECKPOINT_FIXTURE") ||
      has(next, "OUT_OF_BAND_EDIT")
    )
      throw Error("restart/model");
    stage = "idle";
    const independent = await open();
    await turn(independent, "IDLE_PROBE");
    const isolated = (await frames()).at(-1)!;
    if (!has(isolated, join(base, independent)) || has(isolated, join(base, s)))
      throw Error("session leak");
    const result = await pollFor(
      () => rows(independent),
      (ms) => ms.some((m) => m.type === "compaction" && m.status === "completed"),
      15000,
      200,
    );
    if (!result) {
      const outcomes = host
        .hostOutput()
        .match(/idle (?:skipped|failed|completed|admission): [a-z_]+/g);
      return {
        id,
        ok: false,
        detail: `idle checkpoint absent: ${outcomes?.slice(-4).join(", ") ?? "no outcome"}`,
      };
    }
    stage = "idle preparation";
    host.stop();
    await owned.stopAll();
    const outside = join(input.scratchDir, "context-test-project", "outside.md");
    await writeFile(outside, "UNCHANGED");
    host = await bootAggregateHost({
      ...input, owned, label: "context-test", cacheProbe: "quiet", checkpointFixture: fixture, discovery: "native",
      vvocOverrides(config) {
        config.plugins["context-management"] = {
          cacheTtl: { "loopback/seam-smart": "40s" }, resumeProbability: 1,
          prepareWorkspaceBeforeIdleCompaction: true,
        };
      },
      toolPlanActivationText: "This is automatic preparation",
      toolPlan: [
        { tool: "skill", args: { id: "vvoc-refresh-workspace" } },
        { tool: "shell", args: { command: "echo INVALID > outside.md" } },
        { tool: "write", args: { path: outside, content: "INVALID" } },
        { tool: "write", argsFromRequest: () => ({ path: note, content: "PREPARED" }) },
      ],
    });
    const prepared = await open("Preparation probe");
    note = join(base, prepared, "state.md");
    await turn(prepared, "PREPARE_PROBE");
    const finished = await pollFor(
      () => rows(prepared),
      (ms) => ms.some((m) => m.type === "compaction" && m.status === "completed"),
      48000, 200,
    );
    if (!finished || finished.filter((m) => m.type === "synthetic").length !== 1)
      throw Error("missing prepared checkpoint");
    if ((await readFile(outside, "utf8")) !== "UNCHANGED" || (await readFile(note, "utf8")).trim() !== "PREPARED")
      throw Error("workspace boundary");
    const turns = (await frames()).filter(frame => has(frame, "PREPARE_PROBE"));
    const maintenance = turns.filter(frame => has(frame, "This is automatic preparation") && !has(frame, "Context checkpoint guidance"));
    if (maintenance.length !== 5 || !has(maintenance[1]!, "Reconcile the notes") ||
        maintenance.some(frame => (frame as Frame & { max_completion_tokens?: number }).max_completion_tokens !== 2048) ||
        !has(maintenance[4]!, "Idle preparation only permits")) throw Error("maintenance tools");
    const summary = turns.find(frame => has(frame, "Context checkpoint guidance"));
    if (!summary) throw Error("missing prepared summary request");
    let prefix = turns[0]!;
    for (const frame of [...maintenance, summary]) {
      requirePrefix(prefix, frame);
      prefix = frame;
    }
    await probe(prepared, "ORDINARY_AFTER_PREPARE");
    stage = "disabled";
    host.stop();
    await owned.stopAll();
    host = await bootAggregateHost({
      ...input, owned, label: "disabled-context",
      vvocOverrides(config) { config.plugins["context-management"] = false; },
    });
    await probe(await open("Disabled probe"), "DISABLED_PROBE", false);
    for (const effect of ["deny", "allow"] as const) {
      stage = `checkpoint ${effect}`;
      host.stop();
      await owned.stopAll();
      host = await bootAggregateHost({
        ...input,
        owned,
        label: `checkpoint-${effect}`,
        checkpointFixture: fixture,
        // A warm generate request increments native counters between CLI
        // reads without adding a model step. Warming has its own probe.
        cacheProbe: "quiet",
        // The separate idle scenario above exercises scheduled summaries.
        // Keep this no-inference probe independent of their deadline.
        vvocOverrides(config) {
          config.plugins["context-management"] = { enabled: true, idleCompaction: false };
        },
        // Denying '*' hides the tool at discovery. Exercise the real guard
        // by matching the session resource only after the tool is called.
        permissions: [{ action: "context_management", resource: "ses_*", effect }],
        toolPlanActivationText: "AGENT_CHECKPOINT",
        toolPlan: [{ tool: "context_management", args: { action: "checkpoint" } }],
      });
      // Avoid an asynchronous title request racing the provider count.
      const session = await open("Checkpoint CLI probe");
      const outcome = await turn(session, "AGENT_CHECKPOINT");
      const requests = await frames();
      const response = requests
        .flatMap((b) => b.messages)
        .find((m) => m.role === "tool" && String(m.content).includes("context_management"));
      if (!response) throw Error("missing tool result");
      const receipt = JSON.parse(String(response.content));
      const checkpoints = outcome.filter((m) => m.type === "compaction");
      const cli = (id: string, ...args: string[]) =>
        runCommand(process.execPath, [join(input.packageDir, "dist/cli.js"), ...args], {
          cwd: input.scratchDir,
          env: {
            HOME: join(input.scratchDir, `checkpoint-${effect}-home`),
            XDG_STATE_HOME: join(input.scratchDir, `checkpoint-${effect}-state`),
            XDG_DATA_HOME: join(input.scratchDir, `checkpoint-${effect}-data`),
            OPENCODE_SESSION_ID: id,
          },
          timeoutMs: 20_000,
        });
      const dispatches = async () => (await readProviderTrace(host!.tracePath))
        .map((row) => row.body as Frame)
        .filter((b) => b?.messages).length;
      if (effect === "deny") {
        if (
          receipt.status !== "denied" ||
          checkpoints.length ||
          requests.some((b) => has(b, "Context checkpoint guidance"))
        )
          throw Error("denied checkpoint dispatched");
        stage = "history CLI";
        const before = await dispatches();
        const invalid = await cli(session, "inspect", "--section=history", "--top", "CANARY", "--json");
        if (invalid.status !== 1 || invalid.stdout || !invalid.stderr.includes("usage:") || invalid.stderr.includes("CANARY"))
          throw Error("unsafe CLI argument handling");
        const result = await cli(session, "inspect", "--section", "history", "--top", "1", "--json");
        if (result.timedOut) throw Error("history CLI timeout");
        if (result.status) throw Error(`history CLI exit ${result.status}`);
        if (result.stdout.includes("AGENT_CHECKPOINT")) throw Error("history CLI leaked prompt");
        if ((await dispatches()) !== before) throw Error("history dispatched inference");
        const { history } = JSON.parse(result.stdout);
        if (history?.topCalls?.length !== 1 || history.topCalls[0].tool !== "context_management" ||
          !history.totals.estimatedResultTokens) throw Error("history evidence mismatch");
        stage = "diff CLI";
        const comparison = await cli("ses_missing", "inspect", "diff", session, "--json");
        if (comparison.status || comparison.stdout.includes("AGENT_CHECKPOINT"))
          throw Error("diff CLI failed");
        const { diff, sessionID } = JSON.parse(comparison.stdout);
        if (sessionID !== session || diff?.previous?.prompt !== 7 || diff.latest?.prompt !== 200000 ||
          diff.delta?.prompt !== 199993 || diff.delta?.cacheRead !== 195000 ||
          !diff.history?.estimatedTokens || diff.hookChanges?.model !== false)
          throw Error("diff evidence mismatch");
        if ((await dispatches()) !== before) throw Error("diff dispatched inference");
      } else {
        if (receipt.status !== "admitted" || receipt.completion !== "pending" || !receipt.inboxID)
          throw Error("invalid admission");
        if (
          checkpoints.length !== 1 ||
          checkpoints[0]?.status !== "completed" ||
          !checkpoints[0].summary?.includes("CHECKPOINT_FIXTURE")
        )
          throw Error("checkpoint not completed");
        const resumed = requests.filter((b) =>
          b.model === "seam-smart" &&
          has(b, "CHECKPOINT_FIXTURE") &&
          !has(b, "WARM_CONTEXT_TEST") &&
          !has(b, "Context checkpoint guidance")
        );
        if (resumed.length !== 1 || outcome.filter((m) => m.type === "user").length !== 1)
          throw Error("checkpoint did not resume once");
        stage = "inspect CLI";
        const child = await call("", {
          parentID: session,
          title: "TREE_PRIVATE",
          location: { directory: host.projectDir },
        }) as { id: string };
        const beforeInspect = await dispatches();
        const current = await cli(session, "inspect", "--json");
        const explicit = await cli("ses_missing", "inspect", session, "--section", "tools", "--json");
        const human = await cli(session, "inspect", "--section", "cache");
        const treeResult = await cli(session, "inspect", "--tree", "--json");
        const grouped = await cli("ses_missing", "inspect", session, "--tree", "--group-by=model", "--json");
        const explanation = await cli("ses_missing", "explain", "tools", "--session", session, "--json");
        if (await dispatches() !== beforeInspect) throw Error("inspection dispatched inference");
        for (const [name, result] of Object.entries({ current, explicit, human, treeResult, grouped, explanation })) {
          if (result.timedOut) throw Error(`${name} CLI timeout`);
          if (result.status) throw Error(`${name} CLI exit ${result.status}`);
        }
        const { tree } = JSON.parse(treeResult.stdout);
        if (grouped.stdout.includes("TREE_PRIVATE") || "grouping" in tree)
          throw Error("tree grouping isolation failed");
        const groupedTree = JSON.parse(grouped.stdout).tree;
        if (groupedTree.grouping?.source !== "opencode-db" || groupedTree.grouping.by !== "model" ||
          groupedTree.grouping.recordedSessions !== 1 ||
          groupedTree.grouping.groups[0]?.steps !== 3 ||
          !groupedTree.grouping.groups[0]?.label?.endsWith("/seam-smart") ||
          groupedTree.totals.input !== tree.totals.input || tree.totals.input !== 10007)
          throw Error("tree grouping evidence mismatch");
        if (treeResult.stdout.includes("TREE_PRIVATE") || !tree?.traversalComplete ||
          !tree.sessions.some((row: { sessionID: string; parentID: string }) =>
            row.sessionID === child.id && row.parentID === session))
          throw Error("tree evidence mismatch");
        const explained = JSON.parse(explanation.stdout);
        if (explained.sessionID !== session || !explained.tools?.direct?.includes("context_management") || "config" in explained)
          throw Error("explain evidence mismatch");
        const full = JSON.parse(current.stdout);
        const toolsOnly = JSON.parse(explicit.stdout);
        const direct = resumed[0]!.tools.map((t) => (t as { function: { name: string } }).function.name);
        if (full.version !== 1 || full.sessionID !== session || !full.context?.estimatedTokens ||
          !full.system?.estimatedSources?.length || current.stdout.includes("CHECKPOINT_FIXTURE") ||
          JSON.stringify(full.tools.observed?.sort()) !== JSON.stringify(direct.sort()) ||
          toolsOnly.sessionID !== session || !toolsOnly.tools?.observed?.length ||
          "cache" in toolsOnly || "system" in toolsOnly ||
          !human.stdout.includes("CACHE") || human.stdout.includes("TOOLS"))
          throw Error("CLI evidence mismatch");
      }
    }
    return {
      id,
      ok: true,
      detail:
        "workspace and checkpoint guidance before tools and on resume, fork, move, restart, absent when disabled; stable prefix, warm, denied read, failed/repeated summary, model switch, idle, bounded workspace preparation and allowed/denied agent checkpoint",
    };
  } catch (error) {
    const code =
      error instanceof Error && /^[a-zA-Z0-9 /-]{1,48}$/.test(error.message)
        ? error.message
        : "unexpected";
    return { id, ok: false, detail: `${stage}: ${code}` };
  } finally {
    host?.stop();
    await owned.stopAll();
  }
}

/** Accelerate scheduling via a sparse VVOC estimate, not the native retention field. */
export async function runCacheParity(
  input: Parameters<typeof runContextParity>[0],
): Promise<AggregateCheck> {
  const id = "plugin.automatic-cache-policy";
  const owned = new OwnedProcesses();
  let stage = "startup";
  try {
    for (const mode of ["automatic", "disabled"] as const) {
      stage = mode;
      const host = await bootAggregateHost({
        ...input,
        owned,
        label: `cache-${mode}`,
        cacheProbe: mode,
        checkpointFixture: { valid: true },
        vvocOverrides(config) {
          config.plugins["context-management"] = {
            cacheTtl: { "loopback/seam-smart": "5s" },
            ...(mode === "disabled" ? { idleCompaction: false } : {}),
          };
        },
      });
      try {
        const session = await pollFor(
          async () => {
            const res = await host.api("/api/session", {
              method: "POST",
              body: JSON.stringify({ location: { directory: host.projectDir } }),
            });
            return (res.body as { data?: { id: string } })?.data;
          },
          (s) => !!s.id,
          12000,
        );
        if (!session) throw Error("session");
        const path = `/api/session/${session.id}`;
        const res = await host.api(`${path}/prompt`, {
          method: "POST",
          body: JSON.stringify({ text: "TTL_PROBE" }),
        });
        if (res.status >= 400) throw Error("prompt");
        const rows = async () => ((await host.api(`${path}/message`)).body as { data: Row[] }).data;
        if (
          !(await pollFor(
            rows,
            (ms) => ms.some((m) => m.type === "idle" && m.outcome === "succeeded"),
            10000,
            100,
          ))
        )
          throw Error("no idle");
        const catalog = await host.api(
          `/api/model?location[directory]=${encodeURIComponent(host.projectDir)}`,
        );
        const cache = (
          catalog.body as {
            data: {
              providerID: string;
              id: string;
              settings?: { cache?: { ttl?: string; warming?: { interval?: string } } };
            }[];
          }
        ).data.find((m) => m.providerID === "loopback" && m.id === "seam-smart")?.settings?.cache;
        if (cache?.ttl !== undefined) throw Error("retention changed");
        if (mode === "disabled") {
          if (cache?.warming !== undefined) throw Error("disabled overridden");
          continue;
        }
        if (cache?.warming?.interval !== "4500 millis") throw Error("wrong native interval");
        stage = "await automatic checkpoint";
        const final = await pollFor(
          rows,
          (ms) => ms.some((m) => m.type === "compaction" && m.status === "completed"),
          16000,
          150,
        );
        if (!final || final.filter((m) => m.type === "compaction").length !== 1)
          throw Error("missing or duplicate checkpoint");
        const requests = (await readProviderTrace(host.tracePath)).filter(
          (r) => !!(r.body as Frame)?.tools?.length,
        );
        const pings = requests.filter((r) =>
          JSON.stringify(r.body).includes("This is a keep-alive request."),
        );
        const summary = requests.find((r) =>
          JSON.stringify(r.body).includes("Context checkpoint guidance"),
        );
        if (pings.length !== 1 || !summary || summary.at - pings[0]!.at < 3500)
          throw Error("early summary or ping count");
        const primary = requests[0]!.body as Frame;
        for (const r of requests) {
          const b = r.body as Frame;
          if (
            "prompt_cache_options" in b ||
            "prompt_cache_retention" in b ||
            JSON.stringify(b.messages.slice(0, primary.messages.length)) !==
              JSON.stringify(primary.messages) ||
            JSON.stringify(b.tools) !== JSON.stringify(primary.tools)
          )
            throw Error("wire prefix or TTL changed");
        }
      } finally {
        host.stop();
        await owned.stopAll();
      }
    }
    return {
      id,
      ok: true,
      detail: "one native ping, refreshed deadline, stable prefix, no retention field, global veto",
    };
  } catch (e) {
    return {
      id,
      ok: false,
      detail: `${stage}: ${e instanceof Error && /^[a-zA-Z ]{1,50}$/.test(e.message) ? e.message : "unexpected"}`,
    };
  }
}
