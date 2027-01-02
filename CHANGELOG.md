## 3.0.0-rc.15 (2027-01-02)

### Summary

VVOC now leaves cache percentage display to OpenCode 2.7's native prompt footer instead of registering its own analytics indicator, so users no longer see a duplicate percentage or rely on VVOC's fallback on older hosts. The `plugins.analytics` setting now controls only the VVOC version marker on prompts, and documentation and schemas were updated to match.

* fix(tui): leave the cache percentage to OpenCode (#155) ([8088fd9](https://github.com/osovv/vv-opencode/commit/8088fd9)), closes [#155](https://github.com/osovv/vv-opencode/issues/155)

## 3.0.0-rc.14 (2027-01-02)

### Summary

This release clarifies session workspace guidance so users keep resumable work where it belongs: the session's private workspace is now explicitly described as the place for notes and evidence needed to resume tasks, while disposable files should go in the host's temporary directory. This reduces confusion between throwaway artifacts and durable working state, making it more likely that important context survives across sessions.

* fix(context): distinguish disposable files from session workspace notes (#154) ([a38fd27](https://github.com/osovv/vv-opencode/commit/a38fd27)), closes [#154](https://github.com/osovv/vv-opencode/issues/154)

## 3.0.0-rc.13 (2026-12-30)

### Summary

This release adds verified support for OpenCode 2.7.0 while preserving the existing automation behavior on OpenCode 2.5.1, updating the host dependencies accordingly. Page reading with web_fetch is now clearly separated from Code Mode HTTP requests, with separate permissions for the VVOC tool and native HTTP even though OpenCode 2.7 no longer ships the standalone webfetch tool; stock VVOC subagent profiles now deny independent session creation, prompting, and interruption, and workers, reviewers, and reflectors deny API writes while Guardian denies all opencode_api calls, with prior known profiles refreshed without replacing user overrides. The documentation also clarifies that these rules do not sandbox shell commands, that automatic warming and idle compaction run only on verified host versions with a doctor warning elsewhere, and that Code Mode llm() usage is not included in the cache-hit-rate analytics.

* feat(host): verify OpenCode 2.7.0 and preserve 2.5.1 automation (#153) ([087ec07](https://github.com/osovv/vv-opencode/commit/087ec07)), closes [#153](https://github.com/osovv/vv-opencode/issues/153)

## 3.0.0-rc.12 (2026-12-29)

### Summary

This release adds an optional pre-compaction workspace checkpoint that lets the session agent save valuable context to private workspace notes before an idle summary, while restricting it to the current workspace and bounding its time and model steps; this helps preserve important work across compaction, though it may add cost and can be disabled with the idleCompaction setting. It also makes vvoc upgrade resilient to hung subprocesses by enforcing a one-minute deadline, killing the stuck process, and reporting a timeout instead of leaving the CLI running indefinitely.

* feat(context): prepare workspace notes before idle compaction (#152) ([12fa5d5](https://github.com/osovv/vv-opencode/commit/12fa5d5)), closes [#152](https://github.com/osovv/vv-opencode/issues/152)
* fix(upgrade): bound subprocess waits with a deadline (#151) ([164b7dc](https://github.com/osovv/vv-opencode/commit/164b7dc)), closes [#151](https://github.com/osovv/vv-opencode/issues/151)

## 3.0.0-rc.11 (2026-12-23)

### Summary

VVOC 3.0.0-rc.11 makes agent prompts cleaner and safer to customize: VVOC management notices are no longer sent to models, and ownership markers now live outside prompt bodies so sync can upgrade stock profiles without overwriting manual edits. The controller is now guided to keep initiative within delegated authority and ask before speaking or committing on your behalf, while workers can choose open solutions within scope and reviewers are prompted to challenge their own findings. Long sessions gain the `vvoc-refresh-workspace` skill for keeping concise, linkable `state.md` notes before compaction. This release also includes a breaking rename of `vv-implementer` to `vv-worker` with migration guidance, plus consolidated verification commands and shorter, current documentation for upgrading and maintaining installations.

* fix(agents): keep VVOC management notices out of model prompts (#150) ([07a0982](https://github.com/osovv/vv-opencode/commit/07a0982)), closes [#150](https://github.com/osovv/vv-opencode/issues/150)
* feat(agents): keep controller initiative within delegated authority (#149) ([900195f](https://github.com/osovv/vv-opencode/commit/900195f)), closes [#149](https://github.com/osovv/vv-opencode/issues/149)
* feat(context): add vvoc-refresh-workspace for resuming long sessions (#148) ([4d66f92](https://github.com/osovv/vv-opencode/commit/4d66f92)), closes [#148](https://github.com/osovv/vv-opencode/issues/148)
* feat(dev): verify the repository and pinned OpenCode with two commands ([ac0e466](https://github.com/osovv/vv-opencode/commit/ac0e466))
* feat(agents)!: rename vv-implementer to vv-worker (#147) ([600fc7b](https://github.com/osovv/vv-opencode/commit/600fc7b)), closes [#147](https://github.com/osovv/vv-opencode/issues/147)
* Give workers room to solve the task and reviewers room to challenge it (#146) ([f122c5b](https://github.com/osovv/vv-opencode/commit/f122c5b)), closes [#146](https://github.com/osovv/vv-opencode/issues/146)
* docs: consolidate developer checks and shorten maintainer procedures ([68b0e72](https://github.com/osovv/vv-opencode/commit/68b0e72))
* docs: focus agent instructions and review on VVOC decisions and risks ([bf1a589](https://github.com/osovv/vv-opencode/commit/bf1a589))
* docs: introduce VVOC through the workflow it keeps portable ([8b54982](https://github.com/osovv/vv-opencode/commit/8b54982))
* docs: retire historical studies and link to current runtime checks ([687b780](https://github.com/osovv/vv-opencode/commit/687b780))
* docs: retire user guides and keep a short VVOC 3 migration prompt ([03a5eab](https://github.com/osovv/vv-opencode/commit/03a5eab))

## 3.0.0-rc.10 (2026-12-21)

### Summary

Version 3.0.0-rc.10 updates controller delegation guidance so specialists receive the original task, evidence, constraints, and expected outcome while retaining judgment over local details, prerequisites, and material decisions. It also adds documentation explaining why VVOC exists and its product principles, and simplifies configuration handling to resolve only registered plugin settings. This release removes Secrets Redaction from model requests and tools, so messages, files, and command output may reach providers as written; users should review provider access and trust before upgrading, remove standalone redaction imports and obsolete settings, and treat any old placeholders in history as literal text.

* fix(controller): preserve specialist judgment when delegating work ([cccb281](https://github.com/osovv/vv-opencode/commit/cccb281))
* docs: explain why VVOC exists and the principles behind it ([7d67efe](https://github.com/osovv/vv-opencode/commit/7d67efe))
* refactor: resolve only registered plugin settings and remove unused secret helper ([fe24eba](https://github.com/osovv/vv-opencode/commit/fe24eba))
* feat!: remove Secrets Redaction from model requests and tools ([639e2bf](https://github.com/osovv/vv-opencode/commit/639e2bf))

## 3.0.0-rc.9 (2026-12-17)

### Summary

This release expands retrospective and context analytics: `vvoc analytics` now offers scoped history (`sessions --json`), a project research path, an on-demand masked decision-request ranking command (disabled with `decisionAnalytics: false`), and local compaction reports that compare input before and after checkpoints plus cache recovery in subsequent steps; split events from messages started before the review window and ambiguous checkpoint ordering are handled correctly. Configuration gains a documented, typed v4 schema with descriptions and defaults checked in CI, preserves optional web regions when switching providers, and validates factory defaults and resolver-backed Telegram values. The CLI now derives help and provider aliases from command declarations, fixing help-mode matching edge cases. Context management clarifies idle-disposition boundary cases, guides notes and checkpoint timing before decisions, and global profiles enable Code Mode agents by default while respecting explicit settings. Telegram delivery batches outbox writes, skips unchanged retry writes, and reclaims delivered slots before enforcing the queue limit, and the bundled skills teach retrospective investigation using native history and SQL.

* fix(analytics): include split events from messages started before the review window ([fa5fa69](https://github.com/osovv/vv-opencode/commit/fa5fa69))
* fix(analytics): preserve known neighbors across ambiguous checkpoint sequences ([a1a9971](https://github.com/osovv/vv-opencode/commit/a1a9971))
* fix(cli): match only declared help modes and derive provider aliases ([7c64a27](https://github.com/osovv/vv-opencode/commit/7c64a27))
* fix(config): check factory defaults before applying fallbacks ([ef0fbdf](https://github.com/osovv/vv-opencode/commit/ef0fbdf))
* fix(config): derive web types and check Telegram defaults from the resolver ([d1879cc](https://github.com/osovv/vv-opencode/commit/d1879cc))
* fix(context): clarify boundary cases for idle disposition ([c5888c9](https://github.com/osovv/vv-opencode/commit/c5888c9))
* fix(telegram): batch outbox updates and skip unchanged retry writes ([61c58d9](https://github.com/osovv/vv-opencode/commit/61c58d9))
* fix(telegram): reclaim delivered slots before enforcing the queue limit ([bec43e3](https://github.com/osovv/vv-opencode/commit/bec43e3))
* feat(analytics): expose local compaction reports in the CLI and usage skill ([ca172bb](https://github.com/osovv/vv-opencode/commit/ca172bb))
* feat(analytics): measure context and cache recovery around recorded compactions ([63d7933](https://github.com/osovv/vv-opencode/commit/63d7933))
* feat(analytics): rank masked decision requests on demand ([6909e54](https://github.com/osovv/vv-opencode/commit/6909e54))
* feat(analytics): report scoped history and resolve project research paths ([2a9d35c](https://github.com/osovv/vv-opencode/commit/2a9d35c))
* feat(cli): use Citty help instead of a manual command reference ([6667b8e](https://github.com/osovv/vv-opencode/commit/6667b8e))
* feat(config): enforce typed settings and generate the checked v4 schema ([f56293e](https://github.com/osovv/vv-opencode/commit/f56293e))
* feat(config): explain vvoc.json settings and defaults in the v4 schema ([6d07eb6](https://github.com/osovv/vv-opencode/commit/6d07eb6))
* feat(context): guide note maintenance and checkpoint timing before decisions ([7946ad0](https://github.com/osovv/vv-opencode/commit/7946ad0))
* feat(setup): enable Code Mode agents by default in global profiles ([6048338](https://github.com/osovv/vv-opencode/commit/6048338))
* test(config): compare schema hints with sparse profiles and clarify cache lifetime precedence ([7e22eaa](https://github.com/osovv/vv-opencode/commit/7e22eaa))
* refactor(analytics): keep reductions with outcomes and share pagination rules ([6147b6f](https://github.com/osovv/vv-opencode/commit/6147b6f))
* refactor(setup): apply server defaults through one path for new and existing profiles ([d53f2ad](https://github.com/osovv/vv-opencode/commit/d53f2ad))
* refactor(telegram): track persistence with each mirror and avoid rereading unchanged retries ([1767f04](https://github.com/osovv/vv-opencode/commit/1767f04))
* docs: archive adaptive context management specification and verification ([1f39d55](https://github.com/osovv/vv-opencode/commit/1f39d55))
* docs: archive applied history analytics specification and verification ([5aad5ca](https://github.com/osovv/vv-opencode/commit/5aad5ca))
* docs(skills): teach retrospective investigation with native history and SQL ([28ced57](https://github.com/osovv/vv-opencode/commit/28ced57))

## 3.0.0-rc.8 (2026-12-14)

### Summary

Version 3.0.0-rc.8 focuses on reliability and correctness across context management, model roles, setup, analytics, and the Telegram bridge. Context management now redacts native decision inputs, preserves deferred checkpoint deadlines, retires deleted workspace owners and drains pending writes, uses the selected agent's model window, and verifies the current model lifetime without recreating family settings; idle compaction also rechecks live policy and activity before acting. Runtime fixes ensure explicit child model choices are respected, overlapping generations are isolated, and model decisions and deactivation are handled correctly, while role migration retains diagnostics and falls back to the default role for unknown references. Setup preserves custom prompts and corrects cumulative cache reporting, analytics now reads OpenCode usage directly instead of relying on write-heavy usage logs, and the CLI gains richer session diagnostics including inspect diff, grouped recorded tree steps, session setting explanations, and subtree usage. The Telegram bridge scopes streams and tool progress to topics, stops late pollers, and reconnects after isolated stream closures. This release also requires `vvoc.json` schema 4, so users must migrate their profiles using the migration guide before syncing.

* fix(context): redact native decision inputs and preserve deferred checkpoint deadlines ([ccaab1a](https://github.com/osovv/vv-opencode/commit/ccaab1a))
* fix(context): retire deleted workspace owners and drain pending writes ([b6767f1](https://github.com/osovv/vv-opencode/commit/b6767f1))
* fix(context): use the selected agent window and share native usage reads ([0b25215](https://github.com/osovv/vv-opencode/commit/0b25215))
* fix(context): verify current model lifetime without recreating family settings ([5962ac5](https://github.com/osovv/vv-opencode/commit/5962ac5))
* fix(roles): retain migration diagnostics and default fallback for unknown roles ([8c5a900](https://github.com/osovv/vv-opencode/commit/8c5a900))
* fix(runtime): defer family settings for explicit child models ([c73ccef](https://github.com/osovv/vv-opencode/commit/c73ccef))
* fix(runtime): isolate overlapping generations and respect explicit model choices ([1f40a6d](https://github.com/osovv/vv-opencode/commit/1f40a6d))
* fix(runtime): separate family inspection from work and serialize local edits ([436c50c](https://github.com/osovv/vv-opencode/commit/436c50c))
* fix(runtime): separate model decisions and respect deactivation during reconciliation ([a9baadb](https://github.com/osovv/vv-opencode/commit/a9baadb))
* fix(setup): preserve custom prompts and correct cumulative cache reporting ([b8a9b60](https://github.com/osovv/vv-opencode/commit/b8a9b60))
* fix(setup): preserve role intent across native migration and align shell completions ([d68907f](https://github.com/osovv/vv-opencode/commit/d68907f))
* fix(telegram): scope streams and tool progress to topics and stop late pollers ([8d16c06](https://github.com/osovv/vv-opencode/commit/8d16c06))
* fix(telegram): supervise offset loading and reconnect after isolated stream closures ([188b549](https://github.com/osovv/vv-opencode/commit/188b549))
* test(editor): isolate smoke locations from the surrounding Git worktree ([ee109f7](https://github.com/osovv/vv-opencode/commit/ee109f7))
* test(host): share probe readiness checks and remove unused fixture routes ([757ed22](https://github.com/osovv/vv-opencode/commit/757ed22))
* test(telegram): distinguish eviction cleanup from a fresh topic key ([14f1823](https://github.com/osovv/vv-opencode/commit/14f1823))
* refactor: retire test-only model APIs and check production reachability ([11d87ec](https://github.com/osovv/vv-opencode/commit/11d87ec))
* refactor(analytics): replace usage logs with read-only OpenCode queries ([c05d22e](https://github.com/osovv/vv-opencode/commit/c05d22e))
* refactor(cli): unify profile mutations and retire unused config paths ([7715076](https://github.com/osovv/vv-opencode/commit/7715076))
* refactor(context): separate idle scheduling and recheck the live policy before compaction ([cd26167](https://github.com/osovv/vv-opencode/commit/cd26167))
* refactor(context): split pure idle decision and host timing ([369f757](https://github.com/osovv/vv-opencode/commit/369f757))
* refactor(editor): parse read anchors once and skip media snapshot loads ([62f621b](https://github.com/osovv/vv-opencode/commit/62f621b))
* refactor(package): run tool fixtures against shipped schemas without bundling the catalog ([25d181c](https://github.com/osovv/vv-opencode/commit/25d181c))
* refactor(plugins): share bounded diagnostics and clarify family recovery ([3ff967a](https://github.com/osovv/vv-opencode/commit/3ff967a))
* refactor(test): share the pinned OpenCode host across plugin smoke tests ([135a5bd](https://github.com/osovv/vv-opencode/commit/135a5bd))
* chore: retire GRACE and use .vv for project work ([31f126f](https://github.com/osovv/vv-opencode/commit/31f126f))
* chore(lint): enforce source layer import direction with Oxlint ([4346210](https://github.com/osovv/vv-opencode/commit/4346210))
* perf(checks): reuse OXC syntax trees and run repository checks on Bun 1.4.5 ([0cdeecc](https://github.com/osovv/vv-opencode/commit/0cdeecc))
* feat!: require schema 4 and retire competing context and workflow policies ([609f9bd](https://github.com/osovv/vv-opencode/commit/609f9bd))
* build: typecheck harness scripts and fix their diagnostics ([7645c25](https://github.com/osovv/vv-opencode/commit/7645c25))
* build: use tsrs for checking and emit and update Oxlint and Oxfmt ([288e698](https://github.com/osovv/vv-opencode/commit/288e698))
* docs: guide contributors from host decisions to independent verification ([6a8908f](https://github.com/osovv/vv-opencode/commit/6a8908f))
* feat(cli): compare recent prompt usage and indexed history with inspect diff ([70a058a](https://github.com/osovv/vv-opencode/commit/70a058a))
* feat(cli): group recorded tree steps and document workflow findings ([6ae9cc7](https://github.com/osovv/vv-opencode/commit/6ae9cc7))
* feat(cli): profile active tool history and explain session settings and subtree usage ([31ef346](https://github.com/osovv/vv-opencode/commit/31ef346))
* feat(context): share native idle decisions across warming and compaction and migrate Guardian ([7e46603](https://github.com/osovv/vv-opencode/commit/7e46603))
* feat(plugins): name model-specific editing edit-routing and preserve legacy profiles ([298f8a7](https://github.com/osovv/vv-opencode/commit/298f8a7))

### BREAKING CHANGE

* migrate vvoc.json using docs/migrate-to-v3.md before syncing.

## 3.0.0-rc.7 (2026-12-13)

### Summary

This release adds a new `vvoc inspect` command so you can review a session’s context from the shell, including current-session fallback, focused section filters, and versioned JSON output without requesting inference. The `/context` view now exposes primary tools, instruction sources, recent usage, and model-specific request details with clear separations between observed and estimated data. Context-management checkpoints now use step-boundary steering so an active turn can continue with the compaction summary without requiring another prompt, while manual and idle compaction behavior stays unchanged.

* feat(cli): inspect session context from the shell without requesting inference ([985a595](https://github.com/osovv/vv-opencode/commit/985a595))
* feat(context): inspect primary tools, instruction sources and recent usage ([518e3cd](https://github.com/osovv/vv-opencode/commit/518e3cd))
* fix(context): steer tool checkpoints before the next working step ([022331c](https://github.com/osovv/vv-opencode/commit/022331c))

## 3.0.0-rc.6 (2026-12-13)

### Summary

VVOC 3.0.0-rc.6 now requires stable OpenCode 2.x from 2.5.1, a breaking host-floor change that removes support for older 2.x releases. The release consolidates review into a single vv-reviewer profile and bounds delegated implementation, lets OpenCode deliver the native controller prompt, and adds opt-in compact native skill listings to reduce context overhead. File tool routing can now follow exact model IDs and family rules, including DeepSeek-oriented snake_case fields without replacing native executors. Family settings and analytics are rechecked and preserved when sessions move between projects, while runtime protections keep policy intact through credential rotation and migration failures. Sync is safer: ambiguous OpenCode migrations are refused before writing, backed-up migrations are staged before replacement, and init reruns can add missing global built-in defaults without reinstalling. Native web_fetch now requires permission for each redirect, and global setup disables unused OpenCode built-ins by default while preserving explicit opt-ins.

* test(host): require destination ownership and dispatch after worktree moves ([b37f6cf](https://github.com/osovv/vv-opencode/commit/b37f6cf))
* test(redaction): handle service startup before first smoke session ([a696e1a](https://github.com/osovv/vv-opencode/commit/a696e1a))
* fix(analytics): recheck ownership and family settings after session moves ([8cf3fb7](https://github.com/osovv/vv-opencode/commit/8cf3fb7))
* fix(init): add missing global built-in defaults on configured batch reruns ([6479d4d](https://github.com/osovv/vv-opencode/commit/6479d4d))
* fix(runtime): protect family policy through moves, rotation and migration failures ([558ce4c](https://github.com/osovv/vv-opencode/commit/558ce4c))
* fix(runtime): resolve family settings after session moves ([894423c](https://github.com/osovv/vv-opencode/commit/894423c))
* fix(sync): refuse ambiguous OpenCode config migrations before writing ([ef7aabb](https://github.com/osovv/vv-opencode/commit/ef7aabb))
* fix(sync): stage backed-up config migrations before replacement ([81929a8](https://github.com/osovv/vv-opencode/commit/81929a8))
* fix(web): require permission for each direct fetch redirect ([49cd43f](https://github.com/osovv/vv-opencode/commit/49cd43f))
* feat(agents): consolidate review and bound delegated implementation ([b711a47](https://github.com/osovv/vv-opencode/commit/b711a47))
* feat(context): offer compact native skill listings without rewriting updates ([bca2acd](https://github.com/osovv/vv-opencode/commit/bca2acd))
* feat(editors): route file tool profiles by model and family ([09bb2c8](https://github.com/osovv/vv-opencode/commit/09bb2c8))
* feat(setup): disable unused OpenCode built-ins by default in global profiles ([a2256a6](https://github.com/osovv/vv-opencode/commit/a2256a6))
* refactor(host)!: require stable OpenCode 2.x from 2.5.1 ([e82d758](https://github.com/osovv/vv-opencode/commit/e82d758))
* docs: align agent and tool inventories with native registrations ([948545b](https://github.com/osovv/vv-opencode/commit/948545b))
* docs: explain native editor limits and tested model overrides ([d1d34c1](https://github.com/osovv/vv-opencode/commit/d1d34c1))
* docs(grace): record native selector precedence in config verification ([3105935](https://github.com/osovv/vv-opencode/commit/3105935))
* refactor(agents): consolidate session reflector instructions ([12f6787](https://github.com/osovv/vv-opencode/commit/12f6787))
* refactor(analytics): streamline session titles in collection and reporting ([9608c32](https://github.com/osovv/vv-opencode/commit/9608c32))
* refactor(controller): let OpenCode deliver the native controller prompt ([9ef56ac](https://github.com/osovv/vv-opencode/commit/9ef56ac))
* refactor(web): keep native web visibility request-local ([63987f0](https://github.com/osovv/vv-opencode/commit/63987f0))
* perf(context): skip history reads for fully protected short requests ([556ddde](https://github.com/osovv/vv-opencode/commit/556ddde))
* chore(grace): apply and archive native runtime cleanup ([4f57947](https://github.com/osovv/vv-opencode/commit/4f57947))

## 3.0.0-rc.5 (2026-12-12)

### Summary

With context management enabled, vvoc now automatically schedules cache warming based on your provider and model, including supported proxy configurations. It also evaluates idle checkpoints near estimated cache expiry and proceeds only when expected savings justify the cost. Both features can incur charges, respect existing opt-outs and manual settings, and leave provider retention unchanged. You can customize scheduling or exclude individual providers and models using cacheTtl.

* feat(context): automate cache warming and idle checkpoint timing ([fd4ab78](https://github.com/osovv/vv-opencode/commit/fd4ab78))

## 3.0.0-rc.4 (2026-12-12)

### Summary

The new context-management plugin helps long sessions retain requirements, decisions, and next steps through portable checkpoints and private session notes. It preserves previously sent tool outputs to improve cache reuse and lets agents inspect context usage and request checkpoints. Idle compaction requires explicit opt-in and runs only when estimated savings outweigh the cost.

* chore(grace): apply and archive context management ([457cdee](https://github.com/osovv/vv-opencode/commit/457cdee))
* feat(context): preserve replay prefixes and support portable session checkpoints ([74da9b2](https://github.com/osovv/vv-opencode/commit/74da9b2))

## 3.0.0-rc.3 (2026-12-12)

### Summary

VVOC 3.0.0-rc.3 verifies OpenCode 2.5.1 as the primary host, aligning the native SDK packages and Effect to the 2.5.1/4.1.0 pins while keeping 2.2.5 verified with regression evidence. Setup now stops at broken project links instead of falling back, refusing dangling and cyclic local config links and preserving actionable diagnostics; migration backups for project, linked and Git-managed profiles move to private XDG_DATA_HOME/vvoc/backups locations outside working trees, with value-free safety refusals that name the destination and existing recovery files left untouched. Upgrades distinguish installed-newer versions and never downgrade, and the publishing workflow independently rejects mismatched version/channel pairs, requiring stable versions on latest and numbered rc.N candidates on rc while rejecting other prerelease families. Documentation now scopes stable readiness and the OpenCode 2.5.1 verification, giving users a clearer, safer upgrade path from earlier releases.

* fix: stop setup at broken project links and preserve actionable diagnostics ([d8d0ddd](https://github.com/osovv/vv-opencode/commit/d8d0ddd))
* feat: verify OpenCode 2.5.1 and harden VVOC 3.0 upgrades and release gates ([a48e3b9](https://github.com/osovv/vv-opencode/commit/a48e3b9))
* docs: scope stable readiness and OpenCode 2.5.1 verification ([5600faa](https://github.com/osovv/vv-opencode/commit/5600faa))

## 3.0.0-rc.2 (2026-12-12)

### Summary

VVOC 3.0.0-rc.2 focuses on safer configuration handling and clearer release-candidate guidance. Sync now preserves a user-linked vvoc.json symlink instead of rewriting it, backs up and replaces only the resolved target when retired settings must change, and reports "symlink preserved" so dotfile-managed setups keep working across repeat runs. The installed-host acceptance harness was clarified to distinguish foreground subagent interruption from background cancellation and now records passing checks against both OpenCode 2.2.5 and 2.5.1. Test runs are bounded by an outer timeout so a busy-looping test cannot hang CI or local checks. Documentation was reorganized to separate RC onboarding, migration and contributor guidance, with acceptance criteria for the remaining 3.0 readiness work. Together these changes make the release candidate easier to evaluate and less likely to disturb existing linked configurations.

* docs: propose acceptance criteria for remaining 3.0 readiness work ([52bba3b](https://github.com/osovv/vv-opencode/commit/52bba3b))
* docs: record passing installed-host checks on both OpenCode versions ([ae7a89b](https://github.com/osovv/vv-opencode/commit/ae7a89b))
* docs: separate RC onboarding, migration and contributor guidance ([181b56e](https://github.com/osovv/vv-opencode/commit/181b56e))
* docs: specify linked vvoc.json sync and background-only host acceptance ([66eb40a](https://github.com/osovv/vv-opencode/commit/66eb40a))
* fix: clarify preserved symlink and foreground interruption diagnostics ([ffc8a32](https://github.com/osovv/vv-opencode/commit/ffc8a32))
* fix: preserve linked vvoc configs and verify background subagent cancellation ([b655949](https://github.com/osovv/vv-opencode/commit/b655949))
* chore(test): bound Bun test runs with an outer timeout ([d1bf79d](https://github.com/osovv/vv-opencode/commit/d1bf79d))

## 3.0.0-rc.1 (2026-12-12)

### Summary

VVOC now ships only the OpenCode usage analytics and project session history skills. Native agents, review, model roles and tools work without a separate workflow. The reflector uses the history skill's read-only session reader. Tool validators and contract checks remain; the generated Markdown manual is no longer shipped.

* fix: migrate retired Spec Guard settings and remove the generated tool manual ([d0614d7](https://github.com/osovv/vv-opencode/commit/d0614d7))
* feat!: decouple VVOC from portable workflows and retire Spec Guard ([bb38c0e](https://github.com/osovv/vv-opencode/commit/bb38c0e))

### BREAKING CHANGE

* `vvoc lint`, `SpecGuardPlugin` and `./plugins/spec-guard` are removed. `vvoc sync` automatically backs up affected project and global `vvoc.json` files and removes `plugins.spec-guard`, even if disabled. No manual edit is required for this key.
* VVOC no longer ships or updates eleven portable `vv-*` skills. Inspect warnings about old copies that may shadow independently installed skills. Existing workflow files and archived XML are left untouched.

## <small>2.14.2 (2026-12-10)</small>

### Summary

Version 2.14.2 tightens the shipped managed skill instructions so each rule appears in one authoritative place, references point to exact block or file names, and completion blocks describe outcomes rather than procedures. Users get clearer routing for vv-review and vv-improve-context, more reliable vv-execute delegation packets that preserve CDATA and name correction-packet fields, and vv-reflect guidance that again rejects recaps that merely retell the session. The vvoc usage-analytics guidance also now checks for V1 tables first and reports the source as unavailable on a V2-only database instead of guessing, reducing ambiguity and making the skills easier to follow correctly.

* fix(managed-skills): align managed skill text with the vv-write-for-agents guide ([f402b8b](https://github.com/osovv/vv-opencode/commit/f402b8b))
* fix(managed-skills): drop the delivery-rule pointer and keep the recap rejection ([3ba64f0](https://github.com/osovv/vv-opencode/commit/3ba64f0))

## <small>2.14.1 (2026-12-10)</small>

### Summary

This release fixes a runtime reconciliation issue that could silently override an explicitly chosen model when creating a managed subagent. A subagent created with an explicit model now keeps that model instead of being switched back to the role-default model, so built-in and bundled agents run with the model the caller intended. Role reconciliation still preserves existing family role-model behavior for children whose model comes from a known agent policy.

* fix(runtime): preserve explicit subagent model choices from role reconciliation ([e754e93](https://github.com/osovv/vv-opencode/commit/e754e93))

## 2.14.0 (2026-12-09)

### Summary

This release fixes vv-reflect so its session-graph pre-pass recognizes test and check gates hidden behind task runners, build tools and versioned interpreters — make-style targets with flags and -C directories, dotnet test/format, mvn/mvnw and gradlew/gradle test and verify goals with lifecycle phases and project task paths, and python -m unittest or pytest — while keeping build-only, compile-only, filtered and variable-assignment commands out, so a fully verified session is no longer misread as edits made without tests. It also aligns the managed guidance and repository context documents with current contracts, updates the publish workflow and deployment policy to run the test suite through `bun run test`, and shrinks AGENTS.md while routing task-specific contributor checks into a new CONTRIBUTING.md, making repository guidance easier to follow and less likely to drift from actual behavior.

* fix: align managed guidance and repair host-check setup ([e9e731c](https://github.com/osovv/vv-opencode/commit/e9e731c))
* fix(vv-reflect): count test gates hidden behind task runners and build tools ([5f049d3](https://github.com/osovv/vv-opencode/commit/5f049d3))
* docs: shorten project agent instructions and route contributor checks ([b813070](https://github.com/osovv/vv-opencode/commit/b813070))

## 2.13.0 (2026-12-09)

### Summary

Version 2.13.0 fixes plugin-owned edit tools so their permission checks run in-process through the host's native permission domain instead of relying on the authenticated HTTP client. On hosts from 2.0.30 onward, hashline_edit and str_replace_editor now drive the same rules, saved approvals, permission evaluate hook, and awaited user prompts as built-in tools, so editing keeps working with real prompts in standalone and private one-off server setups where the client could never be acquired; older hosts retain the existing client-backed permission transport unchanged. Fail-closed behavior is preserved, with policy denials, user rejections, and aborts mapped to typed errors and pending requests rejected on cancellation. This resolves the factory-reported total str_replace_editor failure rate in standalone scenes, where every call previously failed with RUNTIME_CHALLENGE_FAILED before any edit could occur.

* fix: evaluate resource permissions in-process through the plugin permission domain ([2cf3aaf](https://github.com/osovv/vv-opencode/commit/2cf3aaf))

## 2.12.0 (2026-12-08)

### Summary

Version 2.12.0 removes the WorkflowPlugin and its five work-item and checkpoint tools as a breaking change, so reviews and delegated implementation now run as plain native subagent calls with no protocol header, registration, or close step; this matters because a native reviewer can finish and deliver findings immediately, instead of the controller spending turns closing or relaunching work that had already completed. The root WorkflowPlugin export and the ./plugins/workflow subpath are gone with no compatibility shim or hidden replacement, and the model-visible tool catalog now carries only hashline_edit, str_replace_editor, web_search, and web_fetch. Fresh install, init, and sync no longer emit the managed workflow plugin toggle, while an existing vvoc.json key remains a valid, inert entry that survives sync untouched, and any saved workflow-state.json files are treated as inert history that is never read, migrated, resumed, or deleted. Plans that explicitly require the retired tracked classic or delegated execution modes now stop at the plan boundary with guidance to finish on a prior release or obtain an approved amendment, while ordinary and inline plans continue to run unchanged.

* docs: drop the pre-release Unreleased changelog section ([445418d](https://github.com/osovv/vv-opencode/commit/445418d))
* feat!: remove the WorkflowPlugin and its five tools ([cc3f90a](https://github.com/osovv/vv-opencode/commit/cc3f90a))

## 2.11.0 (2026-12-07)

### Summary

This release adds the vv-improve-context skill for recurring, paired reviews of repository instructions and documentation, backed by a paginated read-only local session-history reader and on-demand guides for agent instructions, repository docs, and optional evaluation, so stale or contradictory guidance can be found and updated with evidence. It also tightens repository quality gates: a docs-sync check now validates README and AGENTS claims against the plugin, host, pin, and CLI registries as part of bun run check; lint fails on warnings; tests are limited to the source trees; and plugin counts match the twelve-plugin package surface. Secrets redaction now uses credentials-first defaults, preserves media payloads byte-for-byte, and fails closed on unresolved placeholder references, while system-context injection applies only to vv-controller and leaves other agents' prompts untouched. A manifest-driven tool for pruning merged remote branches was also added, along with documentation updates that point live-host checks at the verified OpenCode version.

* docs: align docs-sync symbol maps with existing helpers ([8399138](https://github.com/osovv/vv-opencode/commit/8399138))
* docs: archive the applied paired context review change ([2bf2c0b](https://github.com/osovv/vv-opencode/commit/2bf2c0b))
* docs: point live-host checks to the verified OpenCode version ([9e84316](https://github.com/osovv/vv-opencode/commit/9e84316))
* docs: record paired context review and pilot plan ([2f75238](https://github.com/osovv/vv-opencode/commit/2f75238))
* docs: sync README and AGENTS claims with the code registries ([0076103](https://github.com/osovv/vv-opencode/commit/0076103))
* feat: add docs-sync gate to bun run check ([f001125](https://github.com/osovv/vv-opencode/commit/f001125))
* feat: add paired repository context review with local session evidence ([1d45c8d](https://github.com/osovv/vv-opencode/commit/1d45c8d))
* feat: guide context reviews by instruction scope and document purpose ([f7cfb11](https://github.com/osovv/vv-opencode/commit/f7cfb11))
* fix: align plugin-count registries with the twelve-plugin package exports ([7fb6310](https://github.com/osovv/vv-opencode/commit/7fb6310))
* fix: bound paired review evidence to the selected sources ([6a98210](https://github.com/osovv/vv-opencode/commit/6a98210))
* fix: fail lint gate on warnings via --deny-warnings ([c9602c0](https://github.com/osovv/vv-opencode/commit/c9602c0))
* fix: limit Bun tests to the source trees ([25f82e1](https://github.com/osovv/vv-opencode/commit/25f82e1))
* fix: preserve context evidence across path aliases and malformed records ([c2d9902](https://github.com/osovv/vv-opencode/commit/c2d9902))
* fix: project shared agent guidance by stable identifiers ([9869242](https://github.com/osovv/vv-opencode/commit/9869242))
* fix: restrict system context injection to vv-controller ([bece145](https://github.com/osovv/vv-opencode/commit/bece145))
* fix(secrets): credentials-first defaults, media integrity, and strict unresolved-reference failures ([d00a69e](https://github.com/osovv/vv-opencode/commit/d00a69e))
* chore: add manifest-driven prune tool for merged remote branches ([999d3e1](https://github.com/osovv/vv-opencode/commit/999d3e1))

## 2.10.0 (2026-11-27)

### Summary

Version 2.10.0 bundles a new managed skill, vvoc-project-session-history, which recaps recent project work from OpenCode's local session database, and adds flat scripts/ delivery support so the skill's extractor is installed and kept up to date during install and sync. Both that extractor and the vv-reflect session-graph pre-pass now read the post-migration session_part store, restoring assistant messages, changed-file lists, and tool/file counts for the newest sessions instead of reporting empty recaps, while inline content still wins so older and transition-era sessions stay unchanged. The session-history skill's routing description was rewritten into a single clear English trigger line with the usage-analytics exclusion, and new tests pin archive call-id precedence and inline-wins behavior. A workflow fix (issue #43) releases a checkpoint reviewer binding that is provably dead after a transport-level launch failure, so a stuck review slot can be relaunched instead of blocking verify, recover, and start forever, while live and completed reviews still reject relaunches as before.

* test(vv-reflect): pin archive precedence and tree inline-wins with discriminating fixtures ([a02515c](https://github.com/osovv/vv-opencode/commit/a02515c)), closes [#64](https://github.com/osovv/vv-opencode/issues/64)
* fix(managed-skills): read session_part so new sessions keep assistant messages ([4e088b3](https://github.com/osovv/vv-opencode/commit/4e088b3))
* fix(managed-skills): reduce the session-history description to pure routing triggers ([501e73c](https://github.com/osovv/vv-opencode/commit/501e73c))
* fix(managed-skills): rewrite the session-history skill description, drop Russian text ([413bc4a](https://github.com/osovv/vv-opencode/commit/413bc4a))
* fix(vv-reflect): read session_part so reflection sees post-migration sessions ([2b7fe2a](https://github.com/osovv/vv-opencode/commit/2b7fe2a))
* fix(workflow): release a provably dead checkpoint reviewer binding ([c62d5c0](https://github.com/osovv/vv-opencode/commit/c62d5c0)), closes [#43](https://github.com/osovv/vv-opencode/issues/43)
* feat(managed-skills): bundle project-session recap skill with scripts/ delivery ([8181b0d](https://github.com/osovv/vv-opencode/commit/8181b0d))

## 2.9.0 (2026-11-25)

### Summary

Version 2.9.0 removes session-wide orchestration profiles (single-session, balanced, orchestrated, and delegated) as a public CLI, config, preset, and session-settings choice, so execution behavior is now driven by the request or selected plan instead of a session-wide policy that could also shift the cached request prefix. Legacy vvoc.json files carrying root or per-preset orchestration sections are migrated by `vvoc sync`, which removes those sections from both project and global configs with a timestamped backup and a change report before strict validation, while other documents that still contain orchestration now fail loudly. Families without a recorded profile receive a stable `work_policy_default` section in the managed controller prompt, legacy families keep their frozen tail policy, the `vvoc orchestration` command and `/vv-settings` profile action are gone, and `/context` now accepts profile-less records. This is a breaking change for anyone relying on the removed profiles or the deleted command.

* fix(orchestration): close review findings on migration coverage and projections ([28d7769](https://github.com/osovv/vv-opencode/commit/28d7769))
* feat(orchestration)!: remove session-wide orchestration profiles ([77145bd](https://github.com/osovv/vv-opencode/commit/77145bd))

## 2.8.0 (2026-11-24)

### Summary

Version 2.8.0 standardizes all eleven managed skills on a canonical six-block grammar with scope, workflow, rules, and done blocks plus optional artifact and refs sections, removing the old universal root, identity, and task envelopes while preserving the skills' existing obligations. It also unifies the VV-plan and VV-execute execution vocabulary, restores English-output rules and lifecycle guidance, adds contents sections to long references, and introduces a deterministic grammar and reference gate that rejects malformed structures such as nested or uppercase elements, unterminated CDATA, and missing or poorly placed contents. These changes give users more consistent, predictable skill prompts and stronger validation that installed skills remain well-formed.

* fix(skills): restore preserved obligations and harden grammar gate ([135285e](https://github.com/osovv/vv-opencode/commit/135285e))
* feat(skills): adopt canonical six-block grammar for managed skills ([0bb0e0a](https://github.com/osovv/vv-opencode/commit/0bb0e0a))

## <small>2.7.1 (2026-11-24)</small>

### Summary

Version 2.7.1 expands the bundled managed skills that guide day-to-day work. A new vv-verification skill adds one language-agnostic decision workflow with six on-demand references covering strategy, oracles, evidence, formal methods, maintenance, and bootstrapping a project verification stack, while vv-spec and vv-plan now ask for verification intent inside their existing fields so plans name the property and oracle behind each criterion. Two new writing skills, vv-write-for-humans for reader-facing prose and vv-write-for-agents for agent-executed instructions, are hardened with clearer trigger wording and tighter content, banned-token, and volume gates so they install predictably. The design-guidance skill is renamed from vv-design-principles to vv-ui-design-principles, so anyone invoking the old name should switch to the new one. Install and sync test expectations are now derived from the skill registry, keeping counts accurate as skills are added, and the guidance docs gained a rule against piping gate commands without pipefail plus a pinned reviewer prompt shape.

* refactor(skills): rename vv-design-principles to vv-ui-design-principles ([1d5c5e2](https://github.com/osovv/vv-opencode/commit/1d5c5e2))
* docs: steering and review-template follow-ups from session reflection ([0098498](https://github.com/osovv/vv-opencode/commit/0098498))
* docs(grace): add approved C-WRITE-FOR-AGENTS-SKILL spec bundle ([9ade2d0](https://github.com/osovv/vv-opencode/commit/9ade2d0))
* docs(grace): add approved C-WRITE-FOR-HUMANS-SKILL spec bundle ([bf3729a](https://github.com/osovv/vv-opencode/commit/bf3729a))
* docs(grace): document vv-verification and archive C-VV-VERIFICATION-SKILL ([41eb1fd](https://github.com/osovv/vv-opencode/commit/41eb1fd))
* feat(skills): add vv-verification and require verification intent ([088339d](https://github.com/osovv/vv-opencode/commit/088339d))
* feat(skills): add vv-write-for-humans and vv-write-for-agents writing skills ([b979d56](https://github.com/osovv/vv-opencode/commit/b979d56))
* test(opencode): derive managed-skill install/sync counts from the registry ([8c0d650](https://github.com/osovv/vv-opencode/commit/8c0d650))
* fix(skills): harden writing-skill gates and align routing/ask-trigger wording ([984ca1c](https://github.com/osovv/vv-opencode/commit/984ca1c)), closes [#57](https://github.com/osovv/vv-opencode/issues/57)
* chore: apply and archive C-WRITE-FOR-HUMANS-SKILL and C-WRITE-FOR-AGENTS-SKILL ([160e54b](https://github.com/osovv/vv-opencode/commit/160e54b))

## 2.7.0 (2026-11-24)

### Summary

Version 2.7.0 adds the vv-design-principles managed skill, giving agents a build-and-audit design process for web and app UI: it plans design tokens before writing code, enforces a measurable quality floor, runs a subtractive audit against a catalog of generic design tells, and anchors decisions in a project DESIGN.md design-system file, with the tell catalog, quality-floor numbers, and DESIGN.md contract loaded on demand from three bundled references. The skill is registered in the managed-skill list so vvoc install and sync ship it and doctor can report drift, and it is documented in the README as an additive companion to existing design skills. The release also tightens DESIGN.md discovery so it stays within the current package, reorganizes and clarifies several catalog entries for more accurate guidance, and improves the quality-floor verification steps to distinguish what was actually checked from what still needs confirmation.

* chore: apply and archive C-VV-DESIGN-PRINCIPLES-SKILL ([bd2707d](https://github.com/osovv/vv-opencode/commit/bd2707d))
* fix(skills): bound DESIGN.md discovery and recategorize copy tell ([e54538c](https://github.com/osovv/vv-opencode/commit/e54538c))
* fix(skills): resolve review findings in vv-design-principles wording ([b53bb11](https://github.com/osovv/vv-opencode/commit/b53bb11))
* docs(grace): document vv-design-principles and sync skill ownership ([6b35c3e](https://github.com/osovv/vv-opencode/commit/6b35c3e))
* feat(skills): add vv-design-principles templates and references ([69cc704](https://github.com/osovv/vv-opencode/commit/69cc704))
* feat(skills): register vv-design-principles and cover its catalog ([8f2f334](https://github.com/osovv/vv-opencode/commit/8f2f334))
* grace: approve C-VV-DESIGN-PRINCIPLES-SKILL spec and plan ([1f16e30](https://github.com/osovv/vv-opencode/commit/1f16e30))

## <small>2.6.1 (2026-11-22)</small>

### Summary

Version 2.6.1 fixes runtime session handling so that session-created reconciliation, family-settings resolution and birth, and auxiliary work only act on sessions whose location directory matches the plugin runtime. Role application is now location-owned, family roots keep their native model, and creation reconciliation compares the freshly read session model instead of the creation event. This prevents cross-location interference and keeps sessions outside the runtime's location read-only, which matters for users running multiple locations who need predictable model selection and isolation between them; foreign-location and family-root coverage was added to lock in the behavior.

* fix(runtime): isolate session mutation to the owning location ([613510f](https://github.com/osovv/vv-opencode/commit/613510f))

## 2.6.0 (2026-11-10)

### Summary

Version 2.6.0 fixes a data-corruption bug in the str_replace_editor tool used by the Hashline Edit plugin. Concurrent edits to the same file could previously collide and leave contents corrupted; the plugin now serializes complete read, check, write, and cache cycles per canonical target across sessions in one process, and publishes byte-verified staged UTF-8 writes atomically while preserving file mode and symlinks. As a result, users and agents can safely edit the same files from multiple sessions without producing mangled or truncated content, and failed or cancelled operations recover cleanly instead of leaving stale output behind.

* fix(editor): prevent concurrent str_replace_editor corruption ([a991c13](https://github.com/osovv/vv-opencode/commit/a991c13))

## 2.5.0 (2026-11-08)

### Summary

Version 2.5.0 replaces the previous family snapshot and rebind machinery with session-owned settings stored in native session metadata: the resolved roles, orchestration profile, and plugin toggles of the effective configuration are recorded once for a session family's root and resolved through lineage for every member, while read-modify-write updates preserve unrelated metadata. Settings are now changed explicitly through the new `vvoc session set --session <id>` command (preset, profile, role, plugin toggle, or pull-defaults) and the TUI `/vv-settings` command, so only the named family changes; the `--force` and `--session` rebind flags on preset, role, and plugin commands and the `/vv-rebind` command are removed, and all native plugins read their policy through the shared settings service instead of the deleted snapshot configFor/accept pair. Controller guidance was also consolidated into the bundled seven-section template delivered exactly once by system-context-injection without duplicate injection, with other primary agents receiving shared guidance fragments. Documentation, GRACE projections, the real-host harness cases, and integration tests were synchronized for session settings, including isolated workflow test persistence and stability of recorded settings across configuration changes and host restarts.

* fix(prompts): consolidate controller guidance without duplicate injection ([1ce1636](https://github.com/osovv/vv-opencode/commit/1ce1636))
* test: isolate workflow integration persistence root per process ([47b63eb](https://github.com/osovv/vv-opencode/commit/47b63eb))
* test(e2e): rewrite the real-host harness for session settings ([216724c](https://github.com/osovv/vv-opencode/commit/216724c))
* test(secrets-redaction): drop the removed admission error name from drift notes ([ac91757](https://github.com/osovv/vv-opencode/commit/ac91757))
* test(workflow): align the settings-stability scenario title with session-owned settings ([88cca8a](https://github.com/osovv/vv-opencode/commit/88cca8a))
* docs: synchronize README and GRACE projections for session settings ([4a5f92c](https://github.com/osovv/vv-opencode/commit/4a5f92c))
* feat(cli): explicit session-settings commands for one family ([5b9e727](https://github.com/osovv/vv-opencode/commit/5b9e727))
* feat(plugins): resolve plugin policy through the family settings service ([1bac194](https://github.com/osovv/vv-opencode/commit/1bac194))
* feat(runtime): store family settings in native session metadata ([8774209](https://github.com/osovv/vv-opencode/commit/8774209))
* refactor(prompts): dedupe vv-controller template sections into universal injection ([4edde2e](https://github.com/osovv/vv-opencode/commit/4edde2e))

## <small>2.4.0 (2026-11-04)</small>

### Summary

Version 2.4.0 closes the verified agent-facing workflow, managed-prompt sync, doctor, and reflection gaps. Managed skills and agents now describe the literal `VVOC_WORK_ITEM_ID: wi-<n>` launch header, the state-to-agent map, the standalone `work_item_open` field rule, and controller-only work-item lifecycle, so workers copy the assignment header instead of a sample id. `vvoc sync` refreshes legacy inline managed `{file:...}` system prompts, preserves and reports user-owned inline sources, and deduplicates `skills` roots by real path; `vvoc doctor` warns about stale managed prompts and skills, duplicate skill roots, and deprecated permission actions such as `apply_patch`, while missing file references remain fail-closed problems. The bundled `vv-reflect` extractor gains a streaming `--archive` mode with since/until/project/agent/skill filters, call-id deduplication, legacy `part` union, deterministic JSON/Markdown output, and a documented machine-wide workflow. README and GRACE context now point at the native `opencode/agents` discovery path and describe legacy `vvoc/agents` files as migration inputs.

## <small>2.3.3 (2026-11-04)</small>

### Summary

Analytics now records the OpenCode host version from the native app identity, so usage records stay correctly attributed on 2.2 hosts that no longer deliver session lifecycle events, and session titles are recovered lazily from the native session record with bounded retries while a failed read never blocks a usage record. The isolated host contract matrix was also made self-consistent on OpenCode 2.2.5 by pinning every vvoc role to the cohort model and keeping the isolated vvoc config at the host child's working directory, and a nonzero host exit now prints bounded stderr and stdout tails so matrix failures are diagnosable.

* fix(analytics): attribute host version from the native app and recover titles lazily ([39ab5ac](https://github.com/osovv/vv-opencode/commit/39ab5ac))

## <small>2.3.2 (2026-11-04)</small>

### Summary

Version 2.3.2 fixes a mismatch between the published package manifest and the runtime host-compatibility range. The previous release declared engines.opencode as >=2.0.18 <2.0.19 even though the runtime already supported >=2.0.18 <3.0.0, which could cause installs to be rejected on otherwise supported OpenCode hosts. The manifest now declares the same widened window as the runtime, and a regression test pins engines.opencode to the host-compat range so the two cannot drift apart again. Users on supported newer hosts should now be able to install and use the package without a false compatibility failure.

* fix(host-compat): declare the widened host window in engines.opencode ([8dc3117](https://github.com/osovv/vv-opencode/commit/8dc3117))

## <small>2.3.1 (2026-11-04)</small>

### Summary

Version 2.3.1 widens OpenCode host compatibility from an exact 2.0.18 pin to a major-bounded supported window of >=2.0.18 <3.0.0, backed by a data-driven verified-host list, so routine upstream patch and minor releases no longer block vvoc install, init, sync, or launch. In-window hosts without live-host evidence are now classified as tolerated and reported with a single warning, while versions outside the window still fail closed before any config write. The release also reports the support level and verified hosts in vvoc status and doctor, moves build pins to 2.2.5 with matching effect and TUI peers, parameterizes the live host gates by the host version under test, and adds a host:check drift reporter plus documented host-update procedure so maintainers can classify new upstream releases and refresh verified evidence without ad-hoc changes.

* feat(host-compat): major-bounded host window with verified list ([65a7eda](https://github.com/osovv/vv-opencode/commit/65a7eda))

## 2.3.0-rc.9 (2026-10-26)

### Summary

This release adds direct DeepSeek search and fetch support to the provider-neutral web tools, giving users another search and retrieval backend with freshness mapping, bounded rate-limit retries, and credential-safe errors such as insufficient balance. It fixes model-role admission so location-only sessions complete their first turn on the family-qualified variant, and closes the first-work window when a user model choice is observed. Release and harness behavior is also corrected: host and end-to-end evidence now stays under the scratch base instead of the workspace GRACE tree, a missing host-evidence directory reports the exact mkdir command, and prerelease versions are accepted in packed-version assertions. Packaging now mirrors every non-TypeScript source asset into dist and fails the package check when an asset is missing, while a new CI gate runs typecheck, lint, formatting, GRACE markup, and tool-contract checks on pushes and pull requests. The changelog also records the previously shipped vv-reflect environment-reflection dispatcher, read-only vv-reflector subagent, and session-graph extractor, and several test suites were made more deterministic.

* docs(changelog): record the vv-reflect v2 and vv-reflector feature shipped in 2.3.0-rc.7 ([225fabe](https://github.com/osovv/vv-opencode/commit/225fabe))
* fix(contracts): report the exact mkdir command when the host evidence bundle directory is missing ([cdcd0c2](https://github.com/osovv/vv-opencode/commit/cdcd0c2))
* fix(contracts): write host evidence under the scratch base, not the GRACE active tree ([988ecd3](https://github.com/osovv/vv-opencode/commit/988ecd3))
* fix(e2e): accept prerelease semver in the activation packed-version assertion ([56abd10](https://github.com/osovv/vv-opencode/commit/56abd10))
* fix(e2e): write harness evidence under the scratch base, not the GRACE tree ([9319fa9](https://github.com/osovv/vv-opencode/commit/9319fa9))
* fix(runtime): admit the pre-binding bare-base dispatch of an implicit first turn ([6948e11](https://github.com/osovv/vv-opencode/commit/6948e11))
* fix(runtime): close the first-work window on a pump-missed user choice ([8d475a2](https://github.com/osovv/vv-opencode/commit/8d475a2))
* fix(test): restore comment prefix on merged CHANGE_SUMMARY marker line ([b41b7d0](https://github.com/osovv/vv-opencode/commit/b41b7d0))
* feat(web-tools): add direct DeepSeek search and fetch provider ([fb3d86b](https://github.com/osovv/vv-opencode/commit/fb3d86b))
* test: use ephemeral loopback ports in the model-roles host smoke ([a55df42](https://github.com/osovv/vv-opencode/commit/a55df42))
* test(commands): bound registered-CLI spawns through one shared helper ([3b57eed](https://github.com/osovv/vv-opencode/commit/3b57eed))
* test(e2e): restore LAST_CHANGE and PREVIOUS prefixes in harness CHANGE_SUMMARY ([f9ea5f5](https://github.com/osovv/vv-opencode/commit/f9ea5f5))
* test(e2e): restore required LAST_CHANGE entry in harness coverage markup ([b92f241](https://github.com/osovv/vv-opencode/commit/b92f241))
* test(e2e): restore required LAST_CHANGE entry in harness coverage markup ([fe61708](https://github.com/osovv/vv-opencode/commit/fe61708))
* test(secrets-redaction): reconcile the distinct-context host contract with the pinned host ([5ac63ec](https://github.com/osovv/vv-opencode/commit/5ac63ec))
* test(workflow): determinize continuation timing and post-finish state reads ([5a32c04](https://github.com/osovv/vv-opencode/commit/5a32c04))
* ci: add push/PR gate running typecheck, lint, format, grace markup, and tool contracts ([579360f](https://github.com/osovv/vv-opencode/commit/579360f))
* build: mirror non-ts src assets into dist and gate package check on completeness ([7c9ddf1](https://github.com/osovv/vv-opencode/commit/7c9ddf1))

## 2.3.0-rc.8 (2026-10-07)

### Summary

This release fixes the Telegram bridge so it stays bounded and observable. Topics are now created only for top-level sessions, so child and helper sessions no longer spawn their own topics and instead render as cards in the parent topic. The topic surface is capped at a configurable maxTopics (default 20) most recent sessions, with evicted topics removed via deleteForumTopic, a method the Bot API supports in private chats, and their topic/session rows, mirrors, and outbox records purged so nothing later targets a dead thread. New top-level sessions are adopted immediately on session.created, the event pump now resubscribes and resyncs after a stream end instead of going silent, and a periodic resync keeps the surface current. Plugin diagnostics now append to a bounded log at $XDG_DATA_HOME/vvoc/telegram/telegram.log, and two new commands, vvoc telegram status and vvoc telegram log, report config/token/state/verdict and tail the log so operators can diagnose issues on any machine without reading server code, with the token never printed.

* feat(telegram): top-level-only topics, delete-based rotation, log, and status CLI ([59deaaa](https://github.com/osovv/vv-opencode/commit/59deaaa))

## 2.3.0-rc.7 (2026-10-05)

### Summary

This release fixes Telegram delivery so that final messages are actually routed through the rich markdown delivery path instead of bypassing it. Previously, finals could fall through to a plain path, so users could see formatting and markdown rendered incorrectly or inconsistently on Telegram; with this fix, completed responses consistently use the rich markdown renderer, ensuring the delivered message matches the intended formatting.

* fix(telegram): actually route finals through the rich markdown delivery path ([ec2e1db](https://github.com/osovv/vv-opencode/commit/ec2e1db))
* feat(skills): rework vv-reflect into an environment-reflection dispatcher with a read-only vv-reflector subagent on the new seeded reflector role and the bundled session-graph extractor over the OpenCode 2.x session and subagent tree, applied only after per-entry approval ([ec2e1db](https://github.com/osovv/vv-opencode/commit/ec2e1db))

## 2.3.0-rc.6 (2026-10-04)

### Summary

The Telegram bridge now uses a native raw HTTP Bot API transport instead of a third-party client library, removing the grammy dependency and related packages from the package. This makes rich markdown rendering of delivered messages more faithful, since payloads are shaped directly with owner chat and topic thread targeting for sends, edits, callbacks, commands, and polling reads. The injectable call seam and the existing behaviors are preserved: topics can be created, edited, closed, and reopened; drafts still latch permanently when the server reports them unsupported; callbacks can be answered; commands can be registered; file downloads enforce declared and actual size caps; apiRoot and proxyUrl remain mutually exclusive at construction; and normalized errors still avoid leaking the token while surfacing retry hints. Users benefit from more accurate rich markdown output and a leaner dependency footprint with no change to configuration.

* fix(telegram): raw HTTP Bot API transport for true rich markdown rendering ([37fa4f3](https://github.com/osovv/vv-opencode/commit/37fa4f3))

## 2.3.0-rc.5 (2026-10-04)

### Summary

This release adds editable Telegram tool status lines, so each tool call now appears as a single message that updates in place as it progresses from a start state through its key argument to a success or failure outcome, instead of posting a separate message per call; this keeps long Telegram sessions cleaner and less noisy. The change also caps editable status lines with a FIFO half-trim and falls back to sending a fresh line if an in-place edit fails, and it folds the status-line capability into the TelegramDelivery module export so the delivery surface accurately advertises the new behavior.

* fix(grace): fold the status-line map entry into the TelegramDelivery export ([7929c8d](https://github.com/osovv/vv-opencode/commit/7929c8d))
* chore: bump version from 2.3.0-rc.3 to 2.3.0-rc.4 with changelog ([1a4e09e](https://github.com/osovv/vv-opencode/commit/1a4e09e))
* feat(telegram): hermes-style editable tool status lines ([a46211e](https://github.com/osovv/vv-opencode/commit/a46211e))

## 2.3.0-rc.4 (2026-10-04)

### Summary

The Telegram bridge now renders each tool call as a single editable status line that updates in place, progressing from a ⏳ start through the tool's key argument to a ✅ success or ❌ failure outcome, rather than posting a separate message per call. This keeps Telegram conversations cleaner and less noisy during long sessions, with status lines bounded by a 512-entry cap that trims the oldest half and a fallback that sends a fresh line if editing fails.

* feat(telegram): hermes-style editable tool status lines ([a46211e](https://github.com/osovv/vv-opencode/commit/a46211e))

## 2.3.0-rc.3 (2026-10-04)

### Summary

This release refines the Telegram bridge so conversations render more cleanly and accurately. Final agent messages now use Telegram's native rich-message formatting, with long text split in a fence-balanced way and an automatic plain-text fallback when rich messages are unsupported, so answers arrive well-formatted and complete rather than truncated. Tool calls are shown as compact one-line summaries using the most telling argument, making activity easier to follow, and prompts submitted through the bridge no longer echo back as if they were user messages. Together these changes make Telegram sessions read more naturally and reduce noise while preserving reliable, exactly-once delivery of finals.

* feat(telegram): rich markdown finals, tool-call lines, and no self echo ([bd636d0](https://github.com/osovv/vv-opencode/commit/bd636d0))

## 2.3.0-rc.2 (2026-10-04)

### Summary

This release fixes the Telegram bridge so it routes events onto the real V2 vocabulary — session, step, text-delta, inbox, tool, execution, permission, and form events — meaning Telegram topics now track actual session activity instead of missing or misreading updates. Admitted user prompts are echoed back as quoted messages so conversation context stays clear in the topic. Permission prompts now match the native asked/replied shapes, and interactive question prompts carry decoded form fields and submit answers through the native form answer record with label-to-value mapping and boolean parsing, so users can reliably answer choice and free-text questions from Telegram.

* fix(telegram): route events onto the real V2 vocabulary with user-prompt echo ([99850da](https://github.com/osovv/vv-opencode/commit/99850da))

## 2.3.0-rc.1 (2026-10-04)

### Summary

This release fixes a Telegram gateway startup problem where awaiting the native client during plugin setup could stall server boot for an extended period until it was interrupted. The gateway bootstrap—including native client acquisition, session resync, General topic creation, pending-permission resurfacing, command registration, and polling—now runs as a supervised background task with bounded backoff retries after setup returns, so the plugin loads promptly instead of blocking. Each bootstrap attempt is contained and retried on failure, and every wait is abortable so cleanup still resolves even if the client never becomes ready, making Telegram integration startup more reliable and preventing the host from hanging on launch.

* fix(telegram): bootstrap the gateway in a supervised background task ([c8a0e82](https://github.com/osovv/vv-opencode/commit/c8a0e82))

## 2.3.0-rc.0 (2026-10-04)

### Summary

This release candidate introduces the TelegramBridgePlugin, a native server plugin that bridges OpenCode sessions to Telegram, letting users drive and monitor multiple parallel sessions directly from a phone. Each active session gets its own private-chat forum topic, with live status shown as an emoji in the topic title, so several sessions can run side by side without opening each conversation. Users can create and sync sessions, switch models through an inline picker, answer agent questions and permission requests with inline actions, view subagent activity, fork or revert messages, and send file attachments, while assistant output streams through durable, throttled delivery that survives server restarts without duplicating messages or topics. The plugin is configured through a new optional top-level telegram section in strict schema v3, including bot token with environment-placeholder substitution, an allowed-user list, an activity window defaulting to 240 minutes, and mutually exclusive custom API root or outbound proxy options for corporate networks, with the plugin toggling itself off via a value-free diagnostic when the token is missing. This matters because it turns OpenCode into a remotely controllable, multi-session workflow available from a chat client, while keeping bot credentials out of logs and stored state and preserving exactly-once delivery.

* feat(telegram): add TelegramBridgePlugin for parallel Telegram session control ([1e01e54](https://github.com/osovv/vv-opencode/commit/1e01e54))

## <small>2.2.1 (2026-10-04)</small>

### Summary

Version 2.2.1 removes the unused System One shadow mode from Guardian, simplifying the permission-review configuration. The `guardian.systemone.shadow` option has been dropped from the config schema and documentation, so Guardian now uses the System One decision backend only when it is explicitly selected and the provider is available, otherwise it falls back to the fast backend, while a runtime provider failure still defers to manual approval. This removes a calibration-only setting that no longer served a purpose, keeping the fail-safe behavior intact and making the documented configuration example cleaner for users opting into System One.

* fix(guardian): remove unused System One shadow mode ([11d6bac](https://github.com/osovv/vv-opencode/commit/11d6bac))

## 2.2.0 (2026-10-04)

### Summary

Guardian now supports a provider-neutral System One decision backend alongside its existing default, letting teams route bounded low-risk permission assessments through a configurable endpoint that speaks the POST /v1/systemone protocol. A new optional systemone connection section and plugin toggle let you select any compliant base URL and model without vendor lock-in, while a guardian decisionBackend option lets you choose between the fast backend and systemone. A shadow-calibration mode lets you log and compare systemone verdicts before trusting them, an explicit low-risk threshold keeps auto-approval conservative, and apiKey values can be resolved from environment placeholders so secrets stay out of persisted config. The fast backend remains the default, no hosted endpoint is assumed, and any disabled, unreachable, timed-out, or malformed response falls closed to manual approval, so existing behavior is preserved unless you opt in.

* feat(guardian): add provider-neutral System One decision backend ([e8f3962](https://github.com/osovv/vv-opencode/commit/e8f3962))

## <small>2.1.6 (2026-10-04)</small>

### Summary

This release fixes configuration drift between the server and the terminal UI so that both stay on the same vvoc version. OpenCode v2 runs the TUI as a separate client that loads plugins from the global cli.json, and machines upgraded from V1 carried a second, outdated vvoc entry there that vvoc tooling never touched. As a result, the server could be current while the TUI silently lagged behind on an older version, hiding new commands such as /vv-rebind even though upgrade and status reported everything up to date. Now install, init, and sync mirror an existing managed cli.json entry to the pinned specifier, preserving comments, client preferences, options, and unrelated entries, while never creating a cli.json entry that was not already there, so fresh machines behave exactly as before. In addition, doctor and status print the TUI client pin alongside the server pin and warn when the two drift apart, making any version mismatch visible and pointing users to vvoc sync to repair it.

* fix(config): mirror the cli.json TUI client pin beside the opencode.json pin ([d62beed](https://github.com/osovv/vv-opencode/commit/d62beed))

## <small>2.1.5 (2026-10-04)</small>

### Summary

Version 2.1.5 redesigns how session families keep their bound models, plugin policy, and orchestration profile, replacing the version-coupled full-configuration capture with a credential-free, content-addressed behavior snapshot plus a small per-family pointer. This matters because bindings now survive /reload and full server restarts without breaking on package upgrades, credentials are no longer written to disk, and a corrupt or missing snapshot only rebinds the affected family with a diagnostic instead of failing plugin load for the whole project. Families now bind on their first workload and change only when explicitly requested, and the existing force flags on the preset, plugin, and role commands were extended with --force and --session scoping. A new /vv-rebind slash command lets you re-resolve the current session family's configuration from inside the TUI, applying on the next message without leaving the session. The orchestration policy is now injected only into the tail of the last user message rather than the system prefix, which preserves the cached prompt prefix across profile changes while keeping tool and assistant message payloads intact. An additional fix matches explicit model selections against the host-resolved family-qualified variant so the first request of an explicitly created session is no longer blocked.

* feat(snapshot): content-addressed family bindings with force rebind ([595a64b](https://github.com/osovv/vv-opencode/commit/595a64b))
* feat(tui): add /vv-rebind slash command for the current session family ([73c5feb](https://github.com/osovv/vv-opencode/commit/73c5feb))
* chore(grace): archive C-SNAPSHOT-ANCHORING-REDESIGN as applied ([a7cb59d](https://github.com/osovv/vv-opencode/commit/a7cb59d))
* fix(snapshot): match explicit selections against host-resolved family variants ([c8da85f](https://github.com/osovv/vv-opencode/commit/c8da85f))
* fix(system-context): inject the orchestration policy only into user-turn tails ([a43e289](https://github.com/osovv/vv-opencode/commit/a43e289))
* test(e2e): align core admission cases with content-addressed bindings ([e046dc9](https://github.com/osovv/vv-opencode/commit/e046dc9))

## <small>2.1.4 (2026-10-03)</small>

### Summary

This release fixes the hashline-edit plugin so an explicit host permission denial is honored as final: when a session exposes no edit-family tool, session visibility now leaves the tool set untouched instead of throwing or resurrecting removed tools, preventing a crashed session and a capability-boundary bypass when an agent denies all tools. Tool definitions are split by ownership, restoring plugin-owned tools (hashline_edit, str_replace_editor) from the plugin's own definitions and host-native tools (edit, write, patch) from the captured host map, while preserving the honest refusal when a genuine host definition was never observed. The test registry fixture was corrected to match the real capture order, and deny-all plus plugin-owned restore regressions were added, so locked-down agents and custom routing no longer abort runs or silently override permission boundaries.

* fix(hashline-edit): honor permission denial and split tool-definition ownership ([6642984](https://github.com/osovv/vv-opencode/commit/6642984))

## <small>2.1.3 (2026-10-03)</small>

### Summary

This release makes upgrading from a vvoc 1.7.0 setup far easier by materializing legacy V1 OpenCode configuration into the native V2 shape automatically during vvoc sync, with a timestamped backup and validate-before-write safety, so users no longer need to hand-edit opencode.json; the migration runs only once the host is inside the supported window and aborts without writing when a document cannot be converted unambiguously. It also improves vvoc upgrade by printing method-aware host guidance and exiting non-zero when the host is out of window or the post-install sync fails, replacing the previous silent success. Additionally, release automation now polls npm package metadata with a longer bounded retry window so delayed registry propagation no longer forces manual tag and GitHub Release finalization, and a missing internal module-map entry in the release-summary tooling was corrected to keep repository checks passing.

* feat(upgrade): materialize V1 OpenCode config during vvoc sync ([da32ee0](https://github.com/osovv/vv-opencode/commit/da32ee0))
* fix(release): extend npm metadata retry window for delayed propagation ([8c52843](https://github.com/osovv/vv-opencode/commit/8c52843))
* chore(grace): register renderCommitDiff in release-summary module map ([157b1a0](https://github.com/osovv/vv-opencode/commit/157b1a0))

## <small>2.1.2 (2026-10-02)</small>

### Summary

Version 2.1.2 fixes two issues that could block normal setup and synchronization. Managed prompt sync now resolves {file:} tokens using the declaring config directory, so a global opencode.json that references an external prompt file no longer causes the entire vvoc sync to fail; this restores reliable agent prompt synchronization for configurations that use file references. The package's TUI peer dependency ranges were also aligned with the native host by dropping the unused @opentui/keymap peer and widening solid-js to >=1.9.0 to match @opencode/plugin, which prevents npm install from failing with ERESOLVE when plugins load. The TUI peers remain required rather than optional, since optional peers are not installed and the ./tui export would otherwise fail module resolution. Together these changes make installs and prompt synchronization more dependable for users running the supported native host.

* fix(opencode): resolve {file:} tokens during managed prompt sync ([725288c](https://github.com/osovv/vv-opencode/commit/725288c))
* fix(package): align TUI peer ranges with the native host ([a85e7c3](https://github.com/osovv/vv-opencode/commit/a85e7c3))

## <small>2.1.1 (2026-10-02)</small>

### Summary

Version 2.1.1 fixes two packaging and release-tooling issues. The solid-js peer dependency range is relaxed from >=1.9.15 to >=1.9.12 so the declared peers align with the @opentui packages that are pinned by the project, avoiding peer-resolution conflicts during installation. In addition, the release workflow now invokes `opencode run --standalone` instead of the prior `--pure` flag when generating the required release changelog summary, and the README and release script documentation were updated to match. Together these changes make installs smoother for consumers and keep the automated release process producing its mandatory summary reliably.

* fix(package): relax solid-js peer range to satisfy @opentui pin ([8da6f6d](https://github.com/osovv/vv-opencode/commit/8da6f6d))
* fix(release): use opencode run --standalone for the v2 release summary ([5dca67e](https://github.com/osovv/vv-opencode/commit/5dca67e))

## 2.1.0 (2026-10-01)

### Summary

Version 2.1.0 completes the migration to a native OpenCode 2.0.18 integration, replacing the earlier dual-runtime approach so that install, init, sync, and launch now target the supported host window (>=2.0.18 <2.0.19) and fail closed outside it, and it drops legacy V1 dependencies and the Kimi preset while preserving user-owned configuration. Workflow tracking and recovery are ported to the native host, including correct cancellation settlement on the live native root-interrupt shape and safe handling of failed report repair, while the context TUI gains real-PTY acceptance coverage. Reliability and safety fixes matter to users throughout: secrets restoration and redaction now rebuild owned copies so frozen native tool inputs can no longer throw, WebSocket framing state is isolated per session and reset at each request boundary so abandoned streams no longer poison later responses, native file boundaries, read anchoring, and permission checks are enforced, snapshot admission and auxiliary lineage are correlated and persisted, and setup validates the native document before any write while keeping role intent in the modelIntent envelope instead of native model literals. The release also bounds commit diffs in the release-summary prompt so large releases no longer exceed the summary model's context window and fail release preparation, aggregating installed-parity evidence that verifies the packed artifact and its surfaces against the pinned host. For users this means a cleaner, more predictable native experience with stronger guarantees around secrets, edits, cancellation recovery, and configuration safety.

* fix(release): bound commit diffs in summary prompt to model context ([1c6f722](https://github.com/osovv/vv-opencode/commit/1c6f722))
* fix(v2): contain midpoint stream and workflow failures ([5ff4290](https://github.com/osovv/vv-opencode/commit/5ff4290))
* fix(v2): copy-on-write secret restore for frozen native tool input ([3a4f72f](https://github.com/osovv/vv-opencode/commit/3a4f72f))
* fix(v2): correlate snapshot admission and persist auxiliary lineage ([029eb62](https://github.com/osovv/vv-opencode/commit/029eb62))
* fix(v2): enforce native file boundaries and read anchoring ([4b1e953](https://github.com/osovv/vv-opencode/commit/4b1e953))
* fix(v2): isolate websocket framing by request lifetime ([7fb9ac1](https://github.com/osovv/vv-opencode/commit/7fb9ac1))
* fix(v2): validate native setup and preserve model intent ([67424d7](https://github.com/osovv/vv-opencode/commit/67424d7))
* fix(workflow): settle cancellation on live native root-interrupt shape ([c77f36d](https://github.com/osovv/vv-opencode/commit/c77f36d))
* chore(grace): apply and archive C-OPENCODE-V2-NATIVE ([01f13b8](https://github.com/osovv/vv-opencode/commit/01f13b8))
* chore(grace): record native V2 rewrite plan and findings ([c003724](https://github.com/osovv/vv-opencode/commit/c003724))
* chore(v2): checkpoint host gating and Kimi removal ([0dfa6ad](https://github.com/osovv/vv-opencode/commit/0dfa6ad))
* chore(v2): checkpoint native setup awaiting acceptance ([9afd855](https://github.com/osovv/vv-opencode/commit/9afd855))
* chore(v2): checkpoint safety ports pending native boundary fixes ([2dc7ac6](https://github.com/osovv/vv-opencode/commit/2dc7ac6))
* chore(v2): checkpoint unfinished native runtime and snapshots ([25c4db1](https://github.com/osovv/vv-opencode/commit/25c4db1))
* docs(grace): record final spec review pass ([4bdf00a](https://github.com/osovv/vv-opencode/commit/4bdf00a))
* docs(grace): retain native file boundary and creation findings ([537a5d2](https://github.com/osovv/vv-opencode/commit/537a5d2))
* docs(v2): reconcile README/AGENTS/GRACE to native V2-only ([0cf66b9](https://github.com/osovv/vv-opencode/commit/0cf66b9))
* docs(v2): record final delivery evidence snapshot ([6671291](https://github.com/osovv/vv-opencode/commit/6671291))
* docs(v2): restore grace-lint-clean semantic markup ([d5c573e](https://github.com/osovv/vv-opencode/commit/d5c573e))
* test(v2): add isolated packed core acceptance harness ([3403e2e](https://github.com/osovv/vv-opencode/commit/3403e2e))
* test(v2): aggregate guardian + hashline parity (32/38) ([62906e5](https://github.com/osovv/vv-opencode/commit/62906e5))
* test(v2): aggregate spec-guard + compaction parity (34/38) ([f54fdcf](https://github.com/osovv/vv-opencode/commit/f54fdcf))
* test(v2): aggregate tool control plane, web-tools parity (30/38) ([cfe96d7](https://github.com/osovv/vv-opencode/commit/cfe96d7))
* test(v2): aggregate-root parity tier (27/38 rows) ([d028207](https://github.com/osovv/vv-opencode/commit/d028207))
* test(v2): correct workflow cancellation parity harness; native interrupt-observability wall ([c8aab64](https://github.com/osovv/vv-opencode/commit/c8aab64))
* test(v2): drive workflow foreground launch in aggregate parity ([f3e90ba](https://github.com/osovv/vv-opencode/commit/f3e90ba))
* test(v2): finalize installed-parity evidence with honest AC-11 residuals ([f507ced](https://github.com/osovv/vv-opencode/commit/f507ced))
* test(v2): installed-artifact parity harness foundation (26/38 rows) ([50c4f91](https://github.com/osovv/vv-opencode/commit/50c4f91))
* test(v2): rewrite tool-contract host harness for native 2.0.18 ([e6a5161](https://github.com/osovv/vv-opencode/commit/e6a5161))
* test(v2): verify analytics usage in aggregate parity (29/38) ([868810f](https://github.com/osovv/vv-opencode/commit/868810f))
* test(v2): verify peak-hours primary gating in aggregate parity (28/38) ([d931df9](https://github.com/osovv/vv-opencode/commit/d931df9))
* feat(v2): assemble native package and coordinate snapshot admission ([1755af5](https://github.com/osovv/vv-opencode/commit/1755af5))
* feat(v2): deliver native context TUI and PTY acceptance ([caa1244](https://github.com/osovv/vv-opencode/commit/caa1244))
* feat(v2): port context telemetry compaction and peak policies ([98b5680](https://github.com/osovv/vv-opencode/commit/98b5680))
* feat(workflow): port tracking and recovery to native V2 ([7aa723d](https://github.com/osovv/vv-opencode/commit/7aa723d))

## <small>2.0.1 (2026-09-26)</small>

### Summary

Version 2.0.1 closes silent parity gaps discovered in the post-release audit of the OpenCode v2 migration, tightening behavior that previously differed from the v1 runtime. Guardian now registers its tool-intent tracker and derives command intents from prompt admission metadata, and both event subscriptions filter by location directory so shared servers never cross-review projects outside their own. Peak-hours restores the static managed subagent set, keeping continuation work soft-exempt in hard mode. Secrets redaction now protects auxiliary title, generate, and compaction requests input-side, since v2 exposes no completion-output hook, so those models never observe placeholders and cannot echo them into persisted titles or summaries. Workflow bridges the v2 event stream into the shared handler, with user prompt admissions, tool failure and progress states, and session deletions driving child-freshness taints, live binding consumption, and store cleanup under the same fail-closed rules. Together these fixes make the v2 runtime behave consistently with v1, prevent placeholder leakage into generated titles, and add regression coverage through event-translation and redaction tests verified against a real v2 server.

* fix(v2): close the silent v2 parity gaps from the post-release audit ([4b48034](https://github.com/osovv/vv-opencode/commit/4b48034))
* chore(grace): apply and archive C-OPENCODE-V2-MIGRATION ([013c032](https://github.com/osovv/vv-opencode/commit/013c032))

## 2.0.0 (2026-09-26)

### Summary

Version 2.0.0 makes the package dual-runtime, so the same pinned install now loads under both OpenCode v1 (via the object server() entrypoint, floor raised to 1.18.29) and OpenCode v2 (via Plugin.define setup, floor 2.0.18), and vvoc install and sync work unchanged on either major line. All eleven server plugins — including Guardian, Hashline Edit, Model Roles, Workflow, Secrets Redaction, Web Tools, Tool-History Compaction, Analytics, Peak Hours, Spec Guard, and System Context Injection — were ported onto the v2 domain APIs, with configuration now resolved per session location so one shared server can host projects with different toggles, role maps, and policies. On v2, changes to vvoc.json apply through replayable transforms and a config watcher without restarting OpenCode, and each session pins its role-resolved model on the first prompt so long-running sessions stay anchored to their starting preset while new sessions pick up a switched one, verified end to end against a real sandboxed v2 server via the new bun run e2e:v2 harness. The TUI module gained a v2 entrypoint registering the /context command, README documents the dual-runtime support matrix and behaviors, and the failure semantics of existing plugins were preserved, with workflow continuation degrading fail-closed under the v2 prompt shape.

* feat(analytics): port event collection to OpenCode v2 event stream (T-003 1/5) ([6b368fe](https://github.com/osovv/vv-opencode/commit/6b368fe))
* feat(e2e): repeatable sandboxed v2 harness; TUI dual entry (T-007/T-009) ([0126f13](https://github.com/osovv/vv-opencode/commit/0126f13))
* feat(grace): approve C-OPENCODE-V2-MIGRATION spec and plan ([2ce153a](https://github.com/osovv/vv-opencode/commit/2ce153a))
* feat(grace): synchronize graph, verification, requirements, and harness tests (T-010) ([6cc061b](https://github.com/osovv/vv-opencode/commit/6cc061b))
* feat(guardian): port permission review to v2 events via client shim (T-003) ([9feadfa](https://github.com/osovv/vv-opencode/commit/9feadfa))
* feat(hashline-edit): port per-model edit routing to v2 (T-004) ([51227ec](https://github.com/osovv/vv-opencode/commit/51227ec))
* feat(model-roles): per-session prompt model application with preset anchoring (T-006 E2E) ([e44e6ba](https://github.com/osovv/vv-opencode/commit/e44e6ba))
* feat(model-roles): v2 transforms with restart-free preset switching (T-006) ([a68da72](https://github.com/osovv/vv-opencode/commit/a68da72))
* feat(plugins): dual-runtime entrypoints for OpenCode v1 and v2 (T-001) ([72f3100](https://github.com/osovv/vv-opencode/commit/72f3100))
* feat(plugins): port peak-hours and web-tools to v2 (T-003/T-004) ([0b98419](https://github.com/osovv/vv-opencode/commit/0b98419))
* feat(plugins): port tool-history-compaction, spec-guard, secrets-redaction to v2 (T-003/T-004) ([2c2496a](https://github.com/osovv/vv-opencode/commit/2c2496a))
* feat(system-context-injection): port guidance injection to v2 session context hook (T-004 1/4) ([7b5ec94](https://github.com/osovv/vv-opencode/commit/7b5ec94))
* feat(v2-runtime): add server/tui package shims and raw-config agent role references ([8183077](https://github.com/osovv/vv-opencode/commit/8183077))
* feat(v2-runtime): per-location config resolver and debounced watcher (T-002) ([dee353b](https://github.com/osovv/vv-opencode/commit/dee353b))
* feat(workflow): bridge full enforcement surface onto v2 domains (T-005) ([ecf5763](https://github.com/osovv/vv-opencode/commit/ecf5763))
* docs(readme): document dual-runtime v2 support matrix and behaviors (T-008) ([9104eb2](https://github.com/osovv/vv-opencode/commit/9104eb2))
* fix(grace): complete v2-runtime module maps ([a8044c3](https://github.com/osovv/vv-opencode/commit/a8044c3))
* fix(grace): synchronize module maps with dual entrypoint exports ([acd7024](https://github.com/osovv/vv-opencode/commit/acd7024))

## 1.7.0 (2026-09-25)

### Summary

Version 1.7.0 refines the correctness and evidence discipline carried by vvoc-managed agent prompts and the universal guidance injected into primary sessions. Agents now keep an evidence-supported conclusion settled until a concrete trigger reopens it — contradictory evidence, a specific counterexample, a changed requirement, or changed relevant inputs — rather than flipping on vague doubt or unsupported pressure, and they surface false premises and investigate the actual mechanism instead of silently substituting a different goal or adding an unnecessary dependency. Test results are treated as evidence against the request and established contracts rather than as the authoritative specification, so a failing test that contradicts the agreed contract is reported rather than triggering automatic rewrites of code or tests, and conflicting or mutually exclusive reviewer findings are routed back to the controller instead of quietly redefining requirements. This matters because it keeps agent work anchored to the task contract and observed evidence, reduces churn and unrequested changes, and makes disagreements and unmet checks visible to users. In addition, the release tooling now defaults release changelog summary generation to the deepseek/deepseek-flash model, restoring reliable release summaries after the previous default began returning server errors.

* feat(prompts): refine evidence-based revision discipline ([4534b81](https://github.com/osovv/vv-opencode/commit/4534b81))
* fix(release): default release summary model to deepseek/deepseek-flash ([995656e](https://github.com/osovv/vv-opencode/commit/995656e))

## 1.6.0 (2026-09-24)

### Summary

Version 1.6.0 strengthens the public contract of all nine vvoc-owned agent tools so agents can call them reliably without reverse-engineering installed code. Every tool now publishes a closed input schema and rejects invalid or contradictory arguments before it mutates state, edits a file, or dispatches a provider request: unknown keys are refused instead of silently stripped, and a supplied value that conflicts with the chosen action or decision is diagnosed rather than ignored. Workflow failures now return machine-readable results with a stable error code and a category (input, state, authorization, host context, persistence, or internal) plus bounded, field-level issues, and outcomes stay truthful after side effects so a reporting failure is never misreported as a rejected call or an invitation to replay. `work_item_list` also gains read-only same-session inspection of work items and generic/native executions with the loaded package and contract identity, and a generated on-demand nine-tool reference ships with the vv-execute skill. Two new gates keep this honest: a read-only contracts check wired into `check` and `pack:check`, and an isolated live-host matrix exercised against the built package. Tool names, exports, schema v3, persistence v4, defaults, and authorization semantics are unchanged, so existing workflows keep working; the tightening only stops accepting calls whose constraints were previously dropped.

* chore(grace): apply and archive C-AGENT-TOOL-CONTRACTS ([df24116](https://github.com/osovv/vv-opencode/commit/df24116))
* feat(tools): enforce strict public contracts for all nine vvoc agent tools ([0831078](https://github.com/osovv/vv-opencode/commit/0831078))

## 1.5.0 (2026-09-22)

### Summary

Version 1.5.0 expands the shipped preset lineup around Xiaomi's MiMo models and moves the fast role to OpenAI's newer GPT-6 Luna model. A new vv-osovv-mimo preset assigns xiaomi/vv-mimo-v2.6-flash-high to the default and smart roles with GLM-5.3 Max review on the single-session profile, the vv-osovv-zai, vv-osovv-qwen, vv-astra-solo, and vv-astra-workers presets now route their worker default role to MiMo Flash High, and a new xiaomi patch-provider preset installs the vv-mimo-v2.6-flash-high alias over mimo-v2.6-flash with 1M context, 131K output, high reasoning effort, and text, image, audio, video, and PDF input, included in the all preset and shell completions. The fast role across vv-codex, the vv-osovv presets, and the astra presets now points at vv-codex-gpt-6-luna-low, replacing the retired GPT-5.6 Luna entry with the official GPT-6 contract of 1.05M context, 922K input, and 128K output, giving fast-role sessions a much larger usable context window. Under the hood, a behavior-preserving refactor split the opencode.ts and spec-lint.ts monoliths into concern-scoped zone modules behind unchanged public barrels, single-sourced the five workflow tool argument schemas with derived z.infer types, extracted the authorization and committed-recovery seams from the workflow plugin closure, and normalized the test layout by renaming plugin-entry suites to *.integration.test.ts and moving unit suites beside their implementations, with all 1289 tests passing unmodified and the public package surface unchanged.

* feat(presets): add vv-osovv-mimo preset with MiMo Flash High roles ([37c3a0e](https://github.com/osovv/vv-opencode/commit/37c3a0e))
* feat(presets): route fast roles to GPT-6 Luna low ([17b4ff6](https://github.com/osovv/vv-opencode/commit/17b4ff6)), closes [PR#33972](https://github.com/PR/issues/33972)
* feat(presets): route worker defaults to MiMo Flash High and add xiaomi patch ([cc8facb](https://github.com/osovv/vv-opencode/commit/cc8facb))
* refactor: split opencode/spec-lint monoliths, single-source workflow schemas, normalize test layout ([684b9bd](https://github.com/osovv/vv-opencode/commit/684b9bd))
* chore: bump version from 1.4.3 to 1.4.4 with changelog ([caca561](https://github.com/osovv/vv-opencode/commit/caca561))
* chore: bump version from 1.4.3-rc.1 to 1.4.3 with changelog ([ef30770](https://github.com/osovv/vv-opencode/commit/ef30770))
* chore: bump version from 1.4.4 to 1.4.5 with changelog ([e366f32](https://github.com/osovv/vv-opencode/commit/e366f32))

## <small>1.4.5 (2026-09-22)</small>

### Summary

Version 1.4.5 expands the shipped preset and provider-patch lineup around Xiaomi's MiMo models. A new vv-osovv-mimo preset assigns xiaomi/vv-mimo-v2.6-flash-high to both the default and smart roles, keeps openai/vv-codex-gpt-5.6-luna-low as the fast role, uses zai-coding-plan/vv-glm-5.3-max for review, and runs the single-session orchestration profile, so it can be applied directly with vvoc preset vv-osovv-mimo. The vv-osovv-zai, vv-osovv-qwen, vv-astra-solo, and vv-astra-workers presets now route their worker default role to xiaomi/vv-mimo-v2.6-flash-high while leaving their smart, fast, and reviewer assignments and profiles unchanged. A new xiaomi patch-provider preset installs the vv-mimo-v2.6-flash-high alias over mimo-v2.6-flash with 1M context and 131K output limits, high reasoning effort, and text, image, audio, video, and PDF input, and is included in the all preset; the README preset, orchestration, and patch-provider tables plus bash, zsh, and fish completions were updated so the new preset, provider, and aliases appear consistently in listings and shell completion. Note that live effort mapping for the Xiaomi alias is not smoke-verified because the public API documents a thinking toggle, so real model behavior remains unmeasured.

* chore: bump version from 1.4.3 to 1.4.4 with changelog ([caca561](https://github.com/osovv/vv-opencode/commit/caca561))
* chore: bump version from 1.4.3-rc.1 to 1.4.3 with changelog ([ef30770](https://github.com/osovv/vv-opencode/commit/ef30770))
* feat(presets): add vv-osovv-mimo preset with MiMo Flash High roles ([37c3a0e](https://github.com/osovv/vv-opencode/commit/37c3a0e))
* feat(presets): route worker defaults to MiMo Flash High and add xiaomi patch ([cc8facb](https://github.com/osovv/vv-opencode/commit/cc8facb))

## <small>1.4.4 (2026-09-22)</small>

### Summary

Version 1.4.4 expands the shipped preset and provider-patch lineup around Xiaomi's MiMo models. A new vv-osovv-mimo preset assigns xiaomi/vv-mimo-v2.6-flash-high to both the default and smart roles, keeps openai/vv-codex-gpt-5.6-luna-low as the fast role, uses zai-coding-plan/vv-glm-5.3-max for review, and runs the single-session orchestration profile, so it can be applied directly with vvoc preset vv-osovv-mimo. The vv-osovv-zai, vv-osovv-qwen, vv-astra-solo, and vv-astra-workers presets now route their worker default role to xiaomi/vv-mimo-v2.6-flash-high while leaving their smart, fast, and reviewer assignments and profiles unchanged. A new xiaomi patch-provider preset installs the vv-mimo-v2.6-flash-high alias over mimo-v2.6-flash with 1M context and 131K output limits, high reasoning effort, and text, image, audio, video, and PDF input, and is included in the all preset; the README preset, orchestration, and patch-provider tables plus bash, zsh, and fish completions were updated so the new preset, provider, and aliases appear consistently in listings and shell completion. Note that live effort mapping for the Xiaomi alias is not smoke-verified because the public API documents a thinking toggle, so real model behavior remains unmeasured.

* feat(presets): add vv-osovv-mimo preset with MiMo Flash High roles ([37c3a0e](https://github.com/osovv/vv-opencode/commit/37c3a0e))
* feat(presets): route worker defaults to MiMo Flash High and add xiaomi patch ([cc8facb](https://github.com/osovv/vv-opencode/commit/cc8facb))
* chore: bump version from 1.4.3-rc.1 to 1.4.3 with changelog ([ef30770](https://github.com/osovv/vv-opencode/commit/ef30770))

## <small>1.4.3 (2026-09-22)</small>

### Summary

Version 1.4.3 adds a new built-in preset, vv-osovv-mimo, giving users a personal osovv stack built around MiMo Flash High. The preset assigns xiaomi/vv-mimo-v2.6-flash-high to the default and smart roles, keeps openai/vv-codex-gpt-5.6-luna-low as the fast role, uses zai-coding-plan/vv-glm-5.3-max for review, and runs with the single-session orchestration profile, so teams can apply it directly with vvoc preset vv-osovv-mimo. The preset registry, shell completions for bash, zsh, and fish, and the README preset and orchestration tables were updated alongside it, so the new option appears consistently in listings, completion, and documentation.

* feat(presets): add vv-osovv-mimo preset with MiMo Flash High roles ([37c3a0e](https://github.com/osovv/vv-opencode/commit/37c3a0e))

## <small>1.4.3-rc.1 (2026-09-12)</small>

### Summary

This release makes delegated workflow execution independent of native plan documents and hardens recovery authority. Requirements can now come from a native spec/plan package, a provided plan reference, or the current conversation through one common execution contract, with generic registration and checkpoints exposed through work_item_open and work_checkpoint actions such as start, review, bind, complete, and amend, so a small request no longer needs spec/plan files or a multi-stage ceremony. Required reviews are exactly those declared by the source, the user, or an explicit controller decision, with a no-review result honestly reported as controller-accepted rather than independently reviewed, and assigned reviewers are enforced mechanically against the current revision. A bounded advance authority with a shared three-unit reserve lets an explicit user instruction fund a finite continuation after ordinary allowances are exhausted, without weakening post-stop validation, refilling on replay, or turning authority into acceptance or a passing review. The release also fixes a generic-review resume wedge by giving each checkpoint generation a fresh identity, settles reviewer NEEDS_CONTEXT as a cost-free recoverable stop, validates and reserves advance units before mutating state, binds authority recovery to the owning execution, rejects asserted reviewer statuses, and adds a whole-store fingerprint guard so staged transactions never publish over concurrent live mutations. Workflow state now persists at snapshot version 4, preserving v1/v2/v3 recovery and rejected-report history, while documentation and instructions scope source-independent execution claims to the implemented surface. Runtime plugin upgrades still require an OpenCode restart.

* chore(grace): apply and archive C-WORKFLOW-PLAN-INDEPENDENCE ([190ee03](https://github.com/osovv/vv-opencode/commit/190ee03))
* fix(workflow): close generic-review resume wedge and harden authority recovery ([4838f2b](https://github.com/osovv/vv-opencode/commit/4838f2b))
* feat(workflow): add source-independent execution contract and bounded advance authority ([8059770](https://github.com/osovv/vv-opencode/commit/8059770))
* feat(workflow): expose source-independent execution and advance authority through workflow tools ([4ed5e2c](https://github.com/osovv/vv-opencode/commit/4ed5e2c))
* docs(workflow): scope source-independent execution claims to the implemented domain surface ([fce2342](https://github.com/osovv/vv-opencode/commit/fce2342))

## <small>1.4.3-rc.0 (2026-09-12)</small>

### Summary

This release makes delegated workflow execution recoverable instead of dead-ending: tasks and checkpoint review cycles that stop or exhaust their ordinary budgets can now resume through a bounded, explicitly recorded recovery operation, with one autonomous grant per target and any further unit requiring a fresh root-user message that the runtime validates for role, session identity, and timing. A worker whose report stays protocol-invalid is now settled truthfully as a rejected report with bounded diagnostics rather than appearing permanently in flight, while observed hard stops are preserved and never converted into success. Persistence advances to version 3, adding recovery and rejected-report records while conservatively loading older snapshots, and recovery changes are written durably before new launch permissions appear. Managed controller, worker, and reviewer prompts were also recalibrated to distinguish stops, recovery, and completion, reserve handoff files for genuine transfers, and scope re-reviews to prior findings and the fix's effects — so users get clearer guidance and fewer unnecessary dead ends without weakening mandatory review.

* feat(workflow): add bounded recovery, report-rejection settlement, and calibrated prompts ([f5fa9d3](https://github.com/osovv/vv-opencode/commit/f5fa9d3))

## <small>1.4.2 (2026-09-11)</small>

### Summary

This release strengthens the reliability of vvoc's managed prompts and workflow recovery. Managed agents, skills, and the universal guidance injected into primary sessions now carry explicit correctness obligations: for behavior changes, agents derive the material properties that must be preserved, separate write scope from impact and verification scope, investigate directly affected consumers, challenge a material assumption with a diagnostic counterexample, and choose verification at the level where the risk arises, while controllers and reviewers distinguish "no defect discovered" from sufficient evidence and can fail a change for a material verification gap. In addition, when a tracked subagent returns a malformed result, the workflow plugin now performs at most one bounded continuation in the same child session without a tools override, preserving that session's persisted permissions and requiring a truthful post-continuation status, while explicit BLOCKED or NEEDS_CONTEXT output still fails closed. Together these changes make agent verification more honest and keep workflow recovery from silently altering permissions.

* feat(prompts): add correctness obligations to managed agents, skills, and universal guidance ([6f2dd21](https://github.com/osovv/vv-opencode/commit/6f2dd21))
* fix(workflow): preserve permissions during result continuation ([5342a31](https://github.com/osovv/vv-opencode/commit/5342a31))

## <small>1.4.1 (2026-09-11)</small>

### Summary

Version 1.4.1 corrects the GPT-6 Astra alias limits to the official 1.05M context, 922K input, and 128K output contract, so patched sessions no longer compact roughly 500K tokens earlier than the model actually supports. The built-in preset registry is refreshed with DeepSeek Flash Max and GLM-5.3 Max/Flash Max role assignments, new vv-osovv-ds and vv-osovv-zai presets, and Luna Low in place of the legacy Spark alias, while retired presets, custom presets, and active role or profile settings are preserved across install and sync. Delegated workflow handling now records a confirmed foreground worker launch failure as a distinct failed attempt with bounded evidence, keeping the item retryable against the same two-attempt budget instead of stranding an in-flight attempt until restart. The release also archives the applied delegated-workflow and Astra-presets change bundle and checkpoints foreground failure-recovery work, which remains unfinished pending review fixes.

* fix(patch-provider): correct GPT-6 Astra alias limits to official 1.05M/922K/128K contract ([cd2610d](https://github.com/osovv/vv-opencode/commit/cd2610d)), closes [PR#33972](https://github.com/PR/issues/33972)
* chore(grace): archive C-DELEGATED-WORKFLOW-ASTRA-PRESETS as applied ([5fabfb9](https://github.com/osovv/vv-opencode/commit/5fabfb9))
* chore(workflow): checkpoint foreground failure recovery ([7a1c29c](https://github.com/osovv/vv-opencode/commit/7a1c29c))
* feat(presets): refresh role assignments and provider aliases ([2bbfa70](https://github.com/osovv/vv-opencode/commit/2bbfa70))

## 1.4.0 (2026-09-11)

### Summary

Version 1.4.0 introduces a delegated execution workflow alongside two new Astra presets, making it possible to run ordinary implementation work with fewer slow independent-review barriers without weakening acceptance or auditability. A new delegated orchestration profile keeps architecture, important code reading, task contracts, explicit acceptance, and final synthesis in the primary controller session while workers own implementation, tests, formatting, and reviewer-requested fixes through bounded task packets. Delegated work items now carry declared write scopes, host-callID-bound attempts, a two-attempt budget, and explicit accept, request_changes, or checkpoint-authorized rework decisions, so a worker returning DONE parks its item in awaiting_acceptance instead of closing or self-accepting it, while BLOCKED and NEEDS_CONTEXT remain hard stops. Independent review moves to declared plan checkpoints: work_checkpoint register loads and lints an approved plan and its linked spec with content-hash binding, start captures a fresh scope fingerprint and opens exactly the declared reviewer set, and verify derives passed, failed, stale, or stopped outcomes from recorded results and recomputed hashes, with wave barriers, overlapping-write exclusions, and final sealing via complete: true. Spec linting gains delegated execution and review-checkpoint validation (LINT_VERSION 2), workflow state persists as version 2 with conservative version 1 hydration and atomic writes, and the vv-astra-solo and vv-astra-workers presets plus codex Astra max, Spark medium, DeepSeek Flash high, and zai GLM-5.3 high provider aliases make explicit-reasoning setups directly applicable. Documentation, managed skills, and reviewer guidance were updated so the inline, classic, and delegated vocabulary stays consistent, and a deterministic twenty-task scenario with two milestone checkpoints plus a final spec/code checkpoint requires exactly four initial reviewer launches rather than forty.

* feat(workflow): add delegated execution, review checkpoints, and astra presets ([709d41b](https://github.com/osovv/vv-opencode/commit/709d41b))

## <small>1.3.8 (2026-09-09)</small>

### Summary

Version 1.3.8 fixes a Brave Web Search integration issue where queries returning zero results caused a spurious tool error instead of cleanly reporting no matches. Brave responds to such queries with HTTP 200 and omits the usual results field, which the parser previously rejected as a malformed response. The search adapter now recognizes that zero-result envelope as a legitimate empty result set, so web_search returns an empty result instead of failing, while genuinely unrecognized responses still fail closed to preserve safety. This eliminates confusing errors during legitimate searches that simply have no web results.

* fix(web-tools): treat zero-result brave envelopes as empty results ([291b989](https://github.com/osovv/vv-opencode/commit/291b989))

## <small>1.3.7 (2026-09-09)</small>

### Summary

Release 1.3.7 fixes environment variable handling for web provider API credentials. Previously, ${VAR} placeholders in the web.search.apiKey or web.fetch.apiKey config values were passed to providers as literal strings, causing authentication failures even when the referenced environment variable contained a valid key. Configured apiKey values now support ${VAR} substitution resolved from the OpenCode process environment at startup, with canonical variables such as ZAI_API_KEY still taking precedence over config values, and a safe startup warning is emitted whenever a placeholder references an unset or empty variable. The new shared substitution helper also feeds the secrets-redaction plugin, so redaction rules are built from the resolved real key value rather than the placeholder text, meaning the actual credential is protected in provider-bound message flows instead of just the literal placeholder.

* fix(web-tools): resolve ${VAR} env placeholders in web apiKey credentials ([f9ac6ee](https://github.com/osovv/vv-opencode/commit/f9ac6ee))

## <small>1.3.6 (2026-09-02)</small>

### Summary

This release fixes the peak-hours plugin so its default soft mode no longer injects a cost notice into the system prompt. Previously, requests made during configured peak windows had a soft notice appended to the system prompt to warn about elevated pricing; now soft mode is fully pass-through so the plugin never mutates messages or their system prompts. Users still see the persistent orange TUI banner with the peak window, elevated-pricing warning, and off-peak provider suggestions, and the hard-block behavior that rejects peak-hour requests with a clear error remains unchanged. The result keeps system prompts clean and untouched during peak hours while keeping peak-cost awareness visible in the interface.

* fix(peak-hours): stop injecting the soft notice into the system prompt ([d82f99b](https://github.com/osovv/vv-opencode/commit/d82f99b))

## <small>1.3.6-rc.8 (2026-08-29)</small>

### Summary

This release fixes a reliability issue in the spec-guard plugin and corrects the documented GRACE CLI workflow. Read-path validation previously linted the tool's rendered output, which hosts may decorate with envelope tags and line-number prefixes, causing false well-formedness errors on valid spec files; read verdicts are now derived from the actual artifact file on disk, so validation results are accurate and independent of host rendering. In addition, the agent documentation now directs users to invoke the installed stable `grace` binary directly rather than the stale `rc` dist-tag, ensuring linting and status checks run against the correct validator version.

* docs(agents): invoke the installed grace binary instead of the stale rc tag ([8e59a00](https://github.com/osovv/vv-opencode/commit/8e59a00))
* fix(spec-guard): derive read verdicts from the artifact file, not the tool rendering ([ea8bd52](https://github.com/osovv/vv-opencode/commit/ea8bd52))

## <small>1.3.6-rc.7 (2026-08-29)</small>

### Summary

This release introduces deterministic, host-side verification for spec-package artifacts with a new COMPONENT identity format: spec, plan, and design-context components now share element-name identities across documents, fields are unified to snake_case, and the plan-subset-of-spec traceability rule is enforced mechanically rather than left to convention. A new strict lint engine checks well-formedness, template contracts, identity uniqueness, references, and lifecycle-aware severity, with results cached content-addressed under the XDG cache home. Users get a new `vvoc lint` command that targets files, packages, or whole specs trees with stable exit codes plus strict, JSON, no-cache, and archive flags (archived packages are skipped by default), and a new SpecGuardPlugin that appends lint verdicts to reads of active artifacts and validates writes through the same cache, defaulting to warn mode while enforce only refuses ERROR-severity writes so in-progress draft composition is never blocked and internal failures degrade fail-open. Schema v3, plugin toggles, exports, templates, skills, and README stay synchronized with the new format and command.

* feat(spec-lint): add COMPONENT identity format, vvoc lint, and spec-guard ([a28cde6](https://github.com/osovv/vv-opencode/commit/a28cde6))

## <small>1.3.6-rc.6 (2026-08-27)</small>

### Summary

Version 1.3.6-rc.6 makes Hashline Edit tool routing more predictable by selecting the edit mode from the session model ID only, removing the previous providerID matching pass. Edit format is now treated purely as a property of the model, which eliminates a subtle precedence bug where a provider-level rule could shadow a more specific model-level rule regardless of declaration order, causing sessions to receive an unexpected editing tool. The default routing table is unchanged—deepseek, kimi, qwen, glm, and gpt/codex models still resolve to their usual editing tools—so existing setups behave the same while users with overlapping provider/model patterns now get deterministic, sensible routing, and every session still sees exactly one editing tool.

* feat(hashline-edit): route edit modes by modelID only ([2382afd](https://github.com/osovv/vv-opencode/commit/2382afd))

## <small>1.3.6-rc.5 (2026-08-26)</small>

### Summary

This release fixes a backward-compatibility regression in the hashline-edit plugin's routing configuration. The previous release candidate narrowed the accepted routing values, which caused vvoc.json configs created by older releases — containing legacy values like hashline, replace, or passthrough — to fail strict schema validation and break vvoc sync after upgrading. Now those legacy values are accepted as aliases and normalized at parse time to the canonical vocabulary (hashline becomes hashline_edit, while replace and passthrough become edit), with schema v3 and the embedded config schema updated to accept them. As a result, existing configs validate and sync cleanly after an upgrade without rewriting user values.

* fix(hashline-edit): accept legacy routing values from pre-rc.4 configs ([13a69f4](https://github.com/osovv/vv-opencode/commit/13a69f4))

## <small>1.3.6-rc.4 (2026-08-26)</small>

### Summary

This release improves edit reliability by routing edit cohorts to the host's built-in edit tool. The hashline-edit plugin no longer registers its own `edit` tool or replace engine, so qwen, kimi, and glm sessions now edit through OpenCode's native matching layers, prior-read enforcement, and unified diff output instead of the shadowing replace profile that caused duplicated lines and false "not read/drifted" rejections. Routing now uses native tool names (`apply_patch | edit | str_replace_editor | hashline_edit`), with deepseek mapped to `str_replace_editor`, gpt/codex to `apply_patch`, and unmatched models to `hashline_edit`; each session exposes exactly one edit tool, the removed `replace`/`passthrough` values are rejected loudly, and the vvoc.json schema and README are updated to match.

* feat(hashline-edit): route edit cohorts to the host built-in edit ([d6bdc2f](https://github.com/osovv/vv-opencode/commit/d6bdc2f))

## <small>1.3.6-rc.3 (2026-08-25)</small>

### Summary

The peak-hours cost-gating plugin now defaults to soft mode, so by default a message to a provider inside a peak-pricing window still goes through with a one-line cost notice and the orange TUI banner, with per-provider `mode` overrides and a top-level `"mode": "hard"` available for users who want stricter enforcement. When hard mode is enabled, blocking now occurs in `chat.params` after the user message has been persisted, which means blocked messages remain visible in session history and the rejection renders as a standard message error part naming the provider, window end, wait time, and off-peak provider suggestions instead of being dropped with a transient toast. This makes peak-hour enforcement less disruptive by default and prevents message loss when strict blocking is configured.

* fix(peak-hours): default to soft mode and block in chat.params so messages persist ([51ee91a](https://github.com/osovv/vv-opencode/commit/51ee91a))

## <small>1.3.6-rc.2 (2026-08-25)</small>

### Summary

This release moves all Kimi presets and provider patches from the previous provider to the kimi-for-coding subscription provider, updating the vv-kimi role assignments for default, fast, smart, and reviewer agents with the correct provider-scoped model IDs (such as k3 instead of the older kimi-k3 ID) and refreshed context and output limits. This matters to users because applying a Kimi preset now resolves to the intended subscription models directly, with accurate limits and routing behavior, so configured agents connect to the right endpoints without stale provider or model identifiers.

* feat(presets): move kimi presets and patches to the kimi-for-coding subscription provider ([0029fda](https://github.com/osovv/vv-opencode/commit/0029fda))

## <small>1.3.6-rc.1 (2026-08-25)</small>

### Summary

This release fixes the peak-hours plugin so peak-hour surcharge scheduling is applied only to subscription plan provider ids verified in the OpenCode provider registry (models.dev). GLM Coding Plan ids (`zai-coding-plan`, `zhipuai-coding-plan`) map to the Z.AI schedule, while Alibaba Token Plan ids (`alibaba-token-plan`, `alibaba-token-plan-cn`) map to the Qwen schedule; bare pay-per-token API providers such as `zai`, `zhipuai`, `alibaba`, `alibaba-cn`, and `openai` are never gated because their tariffs publish no peak surcharge. This prevents users on pay-per-token APIs from being incorrectly warned about or blocked by peak-hour windows, while unknown providers remain unblocked and malformed schedules still fail open.

* fix(peak-hours): gate subscription plan provider ids only with registry-verified aliases ([61b84bb](https://github.com/osovv/vv-opencode/commit/61b84bb))

## <small>1.3.6-rc.0 (2026-08-21)</small>

### Summary

This release adds the PeakHoursPlugin, which makes peak-priced billing windows visible and optionally gates new work: in hard mode a message whose provider is inside a configured peak window is rejected before any LLM request with the window end, wait time, and connected providers currently outside peak, while soft mode appends a bounded cost notice and keeps a persistent orange TUI banner visible; sessions created before a window started, subagent-like agents, and internal OpenCode agents are never hard-blocked, revision-dated default schedules for DeepSeek, Z.AI, and Qwen are materialized into vvoc.json by sync/init without overwriting user edits, and unknown providers are never gated. The release also makes the npm publication channel explicit end to end: pre-release versions now publish to a dedicated rc dist-tag with pre-release-marked GitHub Releases instead of silently moving the latest tag, so default `vvoc upgrade` stays on stable releases, and users can deliberately opt into candidates with `vvoc upgrade --rc` (or `--allow-prerelease`), which resolves the rc dist-tag and reports clearly when no candidate is available.

* chore(grace): add approved C-PLUGIN-PEAK-HOURS spec and plan bundle ([02aefdb](https://github.com/osovv/vv-opencode/commit/02aefdb))
* chore(grace): add approved C-RELEASE-RC-CHANNEL spec and plan bundle ([39a2e76](https://github.com/osovv/vv-opencode/commit/39a2e76))
* chore(grace): apply and archive C-PLUGIN-PEAK-HOURS ([5069639](https://github.com/osovv/vv-opencode/commit/5069639))
* chore(grace): apply and archive C-RELEASE-RC-CHANNEL ([3de9627](https://github.com/osovv/vv-opencode/commit/3de9627))
* chore(grace): synchronize release channel projections for C-RELEASE-RC-CHANNEL ([a47c700](https://github.com/osovv/vv-opencode/commit/a47c700))
* docs(peak-hours): document modes, grace, defaults, aliases, and the TUI banner ([9b01d07](https://github.com/osovv/vv-opencode/commit/9b01d07))
* docs(release): document the rc dist-tag channel, upgrade flags, and maintainer workflow ([2906a51](https://github.com/osovv/vv-opencode/commit/2906a51))
* feat(peak-hours): add chat.message server plugin with grace and suggestions ([760f418](https://github.com/osovv/vv-opencode/commit/760f418))
* feat(peak-hours): add persistent app_bottom TUI banner ([5fb1853](https://github.com/osovv/vv-opencode/commit/5fb1853))
* feat(peak-hours): add pure provider-level schedule library ([419fc8d](https://github.com/osovv/vv-opencode/commit/419fc8d))
* feat(peak-hours): add toggle, revision-dated default schedules, schema arm, and sync materialization ([2acf947](https://github.com/osovv/vv-opencode/commit/2acf947))
* feat(peak-hours): synchronize GRACE graph, verification, and requirements projections ([cfb8cf1](https://github.com/osovv/vv-opencode/commit/cfb8cf1))
* feat(publish): publish through a validated channel input with an explicit npm dist-tag ([f33d386](https://github.com/osovv/vv-opencode/commit/f33d386))
* feat(release): derive publish channel from version and mark rc releases pre-release ([1b78336](https://github.com/osovv/vv-opencode/commit/1b78336))
* feat(upgrade): resolve rc upgrades from the npm rc dist-tag ([c6b3664](https://github.com/osovv/vv-opencode/commit/c6b3664))
* test(peak-hours): update canonical plugin count in CLI toggle coverage ([fbb60a5](https://github.com/osovv/vv-opencode/commit/fbb60a5))
* test(release): fix channel contradiction test to assert the exit path ([2fc2190](https://github.com/osovv/vv-opencode/commit/2fc2190))
* fix(grace): sync analytics and branding MODULE_MAP blocks with actual symbols ([3ec0f02](https://github.com/osovv/vv-opencode/commit/3ec0f02))
* fix(peak-hours): describe the peak-hours schema arm in both schema surfaces ([302d2a4](https://github.com/osovv/vv-opencode/commit/302d2a4))

## <small>1.3.5 (2026-08-21)</small>

### Summary

Release 1.3.5 clarifies what vv-opencode offers and makes plan documents easier to work with by hand. The docs are restructured around an outcome-first pitch that reframes the package as an opinionated agentic development layer for OpenCode, adds a "You just talk to OpenCode normally" section showing how vv-controller picks the lightest trajectory for each request while explicit spec, plan, and execute skills take over only when the work needs them, and surfaces provider-neutral web tools in a new Why section. On the functional side, plan tasks and waves now carry their identity in unique element names (`<TASK-T-NNN>` and `<WAVE-N>`) instead of generic tags with child id/num elements, so long task blocks stay addressable and grep/sed extraction used by vv-plan and vv-execute remains exact without a separate query language; the plan template, skill format rules, plan-validation checks, and README grep examples are updated to match.

* docs(readme): reframe pitch as agentic layer and add natural-trajectory section ([d197955](https://github.com/osovv/vv-opencode/commit/d197955))
* docs(readme): restructure around outcome-first pitch and runtime value ([9e6910b](https://github.com/osovv/vv-opencode/commit/9e6910b))
* docs(readme): surface provider-neutral web tools in the Why section ([c90ecf0](https://github.com/osovv/vv-opencode/commit/c90ecf0))
* feat(skills): give plan tasks and waves unique element-name boundaries ([8f52f0c](https://github.com/osovv/vv-opencode/commit/8f52f0c))

## <small>1.3.4 (2026-08-19)</small>

### Summary

Version 1.3.4 reworks the tool-history-compaction plugin to protect your active working context and make pruning recoverable. The previous call-count-based tail protection is replaced with an absolute recent-message window (protectRecentMessages, default 8) anchored by message recency time, so outputs inside the newest messages are never rewritten regardless of call count, output size, tool class, or parallel batching, even when OpenCode reorders messages before the transform hook. A protection-budget leak was also fixed: retained tools such as task, agent, websearch, and skill no longer consume the per-call protection budget, so older bash/read outputs stay protected in agent-heavy sessions. Additionally, pruning is now recoverable by default (savePrunedOutput): the full pruned output is persisted once per tool call under your XDG data home in the vvoc tool-output directory, and the prune marker embeds the saved path so the model can re-read the complete output instead of reconstructing it from head and tail fragments. Schema v3, sync materialization, and the README were updated to reflect the new configuration options.

* feat(tool-history-compaction): protect the recent message window and persist pruned outputs ([b44eeeb](https://github.com/osovv/vv-opencode/commit/b44eeeb))

## <small>1.3.3 (2026-08-19)</small>

### Summary

In this release the TUI branding footer is upgraded to show a single combined version line in the sidebar — `• OpenCode <version> · vvoc vX.Y.Z` — replacing the previous standalone vvoc label in the bottom app bar. The new footer reads the OpenCode version from the running app, renders with the active theme colors, and deliberately wins the sidebar footer slot so it appears in a native-looking, always-visible location. This makes it easier for users to see at a glance which OpenCode and vvoc versions are active in a session.

* feat(tui): render combined OpenCode and vvoc versions in the sidebar footer ([ea5aa66](https://github.com/osovv/vv-opencode/commit/ea5aa66))

## <small>1.3.2 (2026-08-19)</small>

### Summary

The vvoc version label in the TUI has been relocated from the sidebar footer slot to the append-mode `app_bottom` slot, so it now appears in the bottom app bar on every screen without displacing OpenCode's own footer or prompt content, which previously owned that single-winner slot. Theme colors are now passed directly as RGBA values instead of being converted to hex strings, making both the version label and the live cache indicator render with accurate theme colors more reliably, and both slot registrations now include explicit plugin IDs as required by the OpenCode runtime.

* fix(tui): move vvoc label to append-mode app_bottom slot and apply theme fg color directly ([a01453d](https://github.com/osovv/vv-opencode/commit/a01453d))

## <small>1.3.1 (2026-08-19)</small>

### Summary

Version 1.3.1 fixes a TUI stability issue where the live cache hit rate indicator and the vvoc branding footer rendered label text in a way that OpenTUI rejected, which could crash the OpenCode terminal interface. Labels are now wrapped in proper text elements, and theme colors are converted to a reliable hex format that OpenTUI parses consistently. Regression tests were added with real OpenTUI rendering to prevent this class of crash from returning.

* fix(tui): wrap slot labels in text elements to prevent OpenTUI orphan text crashes ([70589a7](https://github.com/osovv/vv-opencode/commit/70589a7))

## 1.3.0 (2026-08-19)

### Summary

Version 1.3.0 introduces a new analytics system to help users understand and optimize token usage and prompt-cache effectiveness. A new AnalyticsPlugin collects per-step token and cache telemetry with vvoc and OpenCode version attribution into local-only JSONL files, the new `vvoc analytics cache-hit-rate` command aggregates and compares cache hit rates by day, week, month, model, provider, project, session, or vvoc/OpenCode version with date/project filters and JSON output, and the TUI gains a live per-session cache percentage indicator plus a vvoc version footer. A new vvoc-usage-analytics managed skill lets users ask usage, cache, and cost questions conversationally during a session, including historical comparisons from opencode.db that predate the plugin. All telemetry stays on the machine, and analytics collection can be disabled via the plugin toggle.

* feat(analytics): add analytics types, JSONL store, metrics, and version helper export ([a709547](https://github.com/osovv/vv-opencode/commit/a709547))
* feat(analytics): add cache-hit-rate CLI command with grouping and JSON output ([8d0e70f](https://github.com/osovv/vv-opencode/commit/8d0e70f))
* feat(analytics): add live cache indicator and vvoc version footer for the TUI ([8098f10](https://github.com/osovv/vv-opencode/commit/8098f10))
* feat(analytics): add server plugin collecting step-finish telemetry with version attribution ([9db2cb3](https://github.com/osovv/vv-opencode/commit/9db2cb3))
* feat(analytics): register analytics toggle, CLI command, and TUI wiring ([e54d4b0](https://github.com/osovv/vv-opencode/commit/e54d4b0))
* feat(skills): add vvoc-usage-analytics managed skill with read-only opencode.db queries ([d61cda0](https://github.com/osovv/vv-opencode/commit/d61cda0))
* docs(analytics): document cache hit rate analytics in README and stabilize CLI exit-code tests ([8519eab](https://github.com/osovv/vv-opencode/commit/8519eab))

## <small>1.2.11 (2026-08-18)</small>

### Summary

This release strengthens the system-context guidance that vv-opencode injects into sessions. The assumption discipline now requires every claim to be tagged as verified, asserted, or refuted, with unmarked claims treated as unverified, so material assumptions can no longer silently become downstream premises. The working-state guidance adds a one-line restatement of the requirement before acting to catch dropped constraints early, and reroute guidance now demands that a retry carry a named diagnosis of the prior failure rather than blankly repeating the same attempt. A new delivery-discipline block keeps internal reasoning compact while forcing clean, complete output for anything user- or tool-facing, and the vv-controller's final response format now requires reading the goal back line by line, marking each line as met, partly met, or not met, and naming the edge that was not checked before claiming completion. Together these changes reduce wasted retries and premature completion claims, and make the verification status of assumptions explicit throughout a session.

* feat(system-context-injection): add epistemic tags, re-encode-first, diagnosis retry, and done-check ([8524ee4](https://github.com/osovv/vv-opencode/commit/8524ee4))

## <small>1.2.10 (2026-08-18)</small>

### Summary

Release 1.2.10 introduces the ToolHistoryCompactionPlugin, which shrinks the conversation context replayed to the model on every turn without touching on-disk storage or tool inputs: old file reads collapse to compact "[Read &lt;file&gt;, lines X-Y]" headers, oversized ephemeral outputs (bash/grep/glob) are pruned to head/marker/tail form, and session-long knowledge results (web fetch/search, skills, subagent reports) are always retained, with a protected recent tail and minimum-savings guard to keep rewrites deterministic and prompt-cache friendly. The release also materializes the default hashline edit-routing table into vvoc.json on sync/init so it is visible and editable without ever overwriting user-changed values, and routes GLM models to the replace editing profile that matches their training, improving edit reliability for GLM users. These changes reduce token pressure and context-limit pressure in long sessions, expose edit-routing configuration more transparently, and lower edit error rates for GLM-based workflows.

* chore: bump version from 1.2.8 to 1.2.9 with changelog ([fac201b](https://github.com/osovv/vv-opencode/commit/fac201b))
* feat(config): materialize hashline edit-routing table into vvoc.json on sync ([eb9da0e](https://github.com/osovv/vv-opencode/commit/eb9da0e))
* feat(hashline-edit): route glm models to the replace profile ([f0c8dc2](https://github.com/osovv/vv-opencode/commit/f0c8dc2))
* feat(tool-history-compaction): non-destructive compaction of replayed tool history ([6a4fb56](https://github.com/osovv/vv-opencode/commit/6a4fb56))

## <small>1.2.9 (2026-08-18)</small>

### Summary

Release 1.2.9 introduces a new ToolHistoryCompactionPlugin that shrinks the conversation context replayed to the model on every turn without touching on-disk storage or tool inputs: old file reads collapse to compact "[Read <file>, lines X-Y]" headers, oversized ephemeral outputs (bash/grep/glob) are pruned to head/marker/tail form, and session-long knowledge results (web fetch/search, skills, subagent reports) are always retained, with a protected recent tail and minimum-savings guard to keep rewrites deterministic and prompt-cache friendly. The release also materializes the default hashline edit-routing table into vvoc.json on sync/init so it is visible and editable without ever overwriting user-changed values, and routes GLM models to the replace editing profile that matches their training, improving edit reliability for GLM users. These changes reduce token pressure and context-limit pressure in long sessions, expose edit-routing configuration more transparently, and lower edit error rates for GLM-based workflows.

* feat(config): materialize hashline edit-routing table into vvoc.json on sync ([eb9da0e](https://github.com/osovv/vv-opencode/commit/eb9da0e))
* feat(hashline-edit): route glm models to the replace profile ([f0c8dc2](https://github.com/osovv/vv-opencode/commit/f0c8dc2))
* feat(tool-history-compaction): non-destructive compaction of replayed tool history ([6a4fb56](https://github.com/osovv/vv-opencode/commit/6a4fb56))

## <small>1.2.8 (2026-08-18)</small>

### Summary

Version 1.2.8 introduces per-model edit-format routing to the hashline-edit plugin, so each session only sees the editing tool matching its active model's native format. DeepSeek sessions use the dsh str_replace_editor contract, Qwen and Kimi use an exact oldString/newString replace tool with prior-read enforcement and visible fallback matching, GPT/Codex pass through to the host editor, and unmatched models keep the hash-anchored editing tool (renamed from edit to hashline_edit). Hashline editing is hardened with mandatory three-part LINE#HASH#ANCHOR references, unified replace semantics with an optional end anchor, and visible warnings when insert payloads would duplicate neighboring lines. The vvoc config now accepts a boolean or an object with enabled and routing for the plugin, letting users override the default routing per provider or model, and every edit result reports its edit mode along with provider and model identifiers. This reduces failed and wrong-location edits by ensuring each model works with the editing format it was designed for, backed by stale-file and drift protections across all profiles.

* feat(hashline-edit): route per-model edit formats with native profiles ([e43e410](https://github.com/osovv/vv-opencode/commit/e43e410)), closes [HASH#ANCHOR](https://github.com/HASH/issues/ANCHOR)

## <small>1.2.7 (2026-08-14)</small>

### Summary

Hashline Edit now applies edit payloads literally, removing the silent autocorrect heuristics that could lose or duplicate lines; ambiguous payloads such as blank entries or entries containing embedded newlines are rejected fail-closed instead of being guessed at, while exact duplicate echoes are trimmed and reported as visible warnings. End-of-file appends no longer introduce a phantom blank line, and every successful edit returns a bounded diff with added/removed line counts and the first changed line, making it easier to confirm edits match intent before continuing.

* feat(hashline-edit): apply edit payloads literally and report bounded post-edit diffs ([5da05e6](https://github.com/osovv/vv-opencode/commit/5da05e6))

## <small>1.2.6 (2026-08-13)</small>

### Summary

Version 1.2.6 adds DeepSeek to the provider patching workflow. `vvoc patch-provider` now accepts a `deepseek` preset that installs the `vv-deepseek-v4-flash-max` alias with max reasoning effort and official text modalities, so users can opt into the higher-reasoning variant without hand-editing OpenCode config. The default preset lineup now routes the `smart` agent role to that alias, the `deepseek` preset is included in the `all` patch and in shell completions, and every patched provider (stepfun-ai, codex, kimi, alibaba) now declares its official input/output modalities so models are advertised with accurate text, image, video, and PDF capabilities.

* feat(presets): add deepseek vv-deepseek-v4-flash-max alias with official modalities ([0e9fe65](https://github.com/osovv/vv-opencode/commit/0e9fe65))

## <small>1.2.5 (2026-08-12)</small>

### Summary

Release 1.2.5 reworks the built-in preset and role lineup to keep model-role assignments current and user-safe. The unused vision role is removed, leaving four built-in roles (default, smart, fast, reviewer) while legacy configs that still contain a vision value remain valid. The vv-codex preset now relies entirely on the GPT-5.6 codex family, with a new vv-codex-gpt-5.6-luna-low fast tier replacing the old gpt-5.4-mini alias with a smarter, cheaper model, and the vv-osovv-* fast tier switches to the same Luna alias so the whole lineup shares one 5.6 family. New self-contained vv-kimi and vv-alibaba presets add kimi-k3 and qwen3.8-max reasoning-effort aliases, and the osovv family is renamed and expanded into vv-osovv-sol, vv-osovv-flash, vv-osovv-kimi, and vv-osovv-qwen, which share one base and differ only in the smart role; the stale vv-minimax preset and dead zai models are dropped in favor of the official plan lineup. vvoc patch-provider also gains kimi and alibaba alias patches plus an all preset that patches every registered provider at once, and the /btw side-question idea is now marked unblocked for the OpenCode TUI plugin.

* chore(patch-provider): drop the unused vv-codex-gpt-5.4-mini-low alias ([932356a](https://github.com/osovv/vv-opencode/commit/932356a))
* feat(presets): drop vision role, rework lineup, add kimi/alibaba and patch-provider all ([33f71a9](https://github.com/osovv/vv-opencode/commit/33f71a9))
* feat(presets): switch vv-osovv-* fast tier to vv-codex-gpt-5.6-luna-low ([e8892dd](https://github.com/osovv/vv-opencode/commit/e8892dd))
* fix(presets): drop vv-minimax, remove dead zai models, pin official plan lineup ([221a4bc](https://github.com/osovv/vv-opencode/commit/221a4bc))
* docs(ideas): mark /btw unblocked with re-evaluation evidence ([d329987](https://github.com/osovv/vv-opencode/commit/d329987)), closes [#21002](https://github.com/osovv/vv-opencode/issues/21002)

## <small>1.2.4 (2026-08-12)</small>

### Summary

Release 1.2.4 reworks the built-in preset lineup and drops the dead vision role. Built-in roles shrink from five to four (default, smart, fast, reviewer): vision was bound to no OpenCode agent and is removed from the schema minimum, default config, all presets, and completion while legacy configs with a vision value stay valid. The vv-codex preset moves fully onto the GPT-5.6 codex family (terra-high default, a new vv-codex-gpt-5.6-luna-low alias as fast, sol-xhigh smart and reviewer) and plain gpt-5.4 is dropped; fresh-install default roles use plain gpt-5.6-terra/sol/luna. New branded self-contained presets vv-kimi (kimi-k3 with the vv-kimi-k3-max effort alias) and vv-alibaba (qwen3.8-max with the vv-qwen3.8-max-xhigh alias) work with only that provider's subscription. The author osovv family is renamed and expanded: vv-osovv becomes vv-osovv-sol, vv-osovv-cheap becomes vv-osovv-flash (smart deepseek-v4-flash), and new vv-osovv-kimi and vv-osovv-qwen variants join — all four share one base and differ only in smart. vvoc patch-provider gains kimi and alibaba alias patches plus an all preset that patches every registered provider at once. The v3 schema roles minimum loosens from 5 to 4 properties, requiring a package version bump.

## <small>1.2.3 (2026-08-11)</small>

### Summary

This release fixes a Guardian plugin regression that affected users running OpenCode in the embedded TUI. In that environment, OpenCode supplies a legacy SDK client that lacks the standard `client.permission.reply` method, and the previous raw HTTP fallback targeted a placeholder server URL with no listener, causing low-risk auto-allow permission responses to fail with `PERMISSION_REPLY_FAILED`. Guardian now restores the deprecated SDK respond endpoint as the first path for such embedded clients, so auto-allow replies succeed as expected, while the HTTP fallback remains in place for hosted servers; it also preserves the underlying cause of any reply failure in logs for easier diagnosis.

* fix(guardian): restore legacy permission respond fallback for embedded clients ([1bee1ca](https://github.com/osovv/vv-opencode/commit/1bee1ca))

## <small>1.2.2 (2026-08-11)</small>

### Summary

Release 1.2.2 hardens editing safety, config validation, and repository integrity. The hash-anchored edit tool now explicitly directs structural insertions to safer append/prepend operations so new code is added next to surviving lines instead of replacing closing braces or other structural syntax, and it requires preservation of consumed closing syntax during range rewrites to prevent unbalanced code; this guidance is backed by new regression tests and corrected examples. The Guardian config command now strictly rejects zero, negative, fractional, or malformed duration values like `--timeout-ms` before printing or writing anything, preventing schema-invalid configuration (including silently rounded zero durations) and documenting the accepted positive-integer input in the README. The web_search tool now reliably applies its declared default result count of eight at execution time when the count argument is omitted, so searches return the expected number of results regardless of how OpenCode passes optional arguments. The release also restores corrupted file-local markup that had made a test file unrecognized, adds a repository-wide GRACE markup check (`grace:check`) that enforces governed-file coverage and single accurate change summaries across the codebase, corrects workflow dependency ownership to match the actual source structure, and strengthens planning policy so behavior-changing work requires meaningful content baselines. Together these changes make edits less likely to break file structure, make CLI configuration writing schema-safe, and close several gaps in verification and documentation coverage.

* test(guardian): avoid redundant CLI subprocesses ([682ebae](https://github.com/osovv/vv-opencode/commit/682ebae))
* chore(grace): keep current hashline change summary ([9d4a449](https://github.com/osovv/vv-opencode/commit/9d4a449))
* fix(edit): guide structural insert operations ([d64f5d8](https://github.com/osovv/vv-opencode/commit/d64f5d8))
* fix(grace): remediate integrity and coverage gaps ([ce9ced7](https://github.com/osovv/vv-opencode/commit/ce9ced7))

## <small>1.2.1 (2026-07-27)</small>

### Summary

Version 1.2.1 fixes a robustness gap in the web_fetch tool where omitted format and timeout arguments from OpenCode could cause undefined behavior; the tool now applies markdown formatting and a standard timeout as sensible defaults when those values are not provided at runtime, ensuring fetch operations complete reliably even when callers omit optional parameters.

* fix(web-tools): default omitted fetch arguments ([060869d](https://github.com/osovv/vv-opencode/commit/060869d))
* chore(grace): reconcile semantic metadata ([26c9bb4](https://github.com/osovv/vv-opencode/commit/26c9bb4))

## 1.2.0 (2026-07-26)

### Summary

This release introduces the unified WebToolsPlugin, which replaces provider-specific search and fetch schemas with two canonical tools—web_search and web_fetch—supporting Exa, Brave, native retrieval, Spider extraction, and direct Z.AI/Zhipu Tool API providers with explicit region selection and secure credential handling. Secrets redaction now covers configured web API keys and tool-part state payloads, closing a bypass where tool inputs, outputs, and errors could reach the provider unredacted. The Guardian plugin hardens auto-approval by requiring an explicit low risk level, runs review as the constrained guardian agent, and makes debug logging opt-in. Hashline edit rename operations prevent data loss by detecting path-equivalent source and target and refusing to overwrite existing files. Workflow tracking no longer strands work items in an in-flight state when a tracked result fails, and session cleanup correctly reads the SDK event shape. GPT-5.6 patch-provider limits are corrected to the post-PR#33972 Codex metadata, keeping sessions out of premium pricing. Across the board, runtime hardening, documentation, and GRACE governance updates make the package more reliable and secure for disciplined agentic development.

* chore(grace): add verification trace assertions ([826e4d1](https://github.com/osovv/vv-opencode/commit/826e4d1))
* chore(grace): repair artifacts and semantic markup ([a8c308d](https://github.com/osovv/vv-opencode/commit/a8c308d))
* chore(web-tools): sync GRACE governance and contracts ([0c5b1a9](https://github.com/osovv/vv-opencode/commit/0c5b1a9))
* docs(web-tools): document providers and runtime behavior ([b390202](https://github.com/osovv/vv-opencode/commit/b390202))
* docs(web-tools): record multiprovider search idea ([5763c31](https://github.com/osovv/vv-opencode/commit/5763c31))
* feat(secrets-redaction): redact configured web api keys ([16964bf](https://github.com/osovv/vv-opencode/commit/16964bf))
* feat(web-tools): add direct Z.AI providers ([e0b8467](https://github.com/osovv/vv-opencode/commit/e0b8467))
* feat(web-tools): add HTTP transport, HTML conversion, media loader, and providers ([94d211e](https://github.com/osovv/vv-opencode/commit/94d211e))
* feat(web-tools): add vvoc web config schema, plugin toggle, and runtime resolver ([303ab96](https://github.com/osovv/vv-opencode/commit/303ab96))
* feat(web-tools): add web fetch tool service ([df959e9](https://github.com/osovv/vv-opencode/commit/df959e9))
* feat(web-tools): add web search tool service ([f5dec5a](https://github.com/osovv/vv-opencode/commit/f5dec5a))
* feat(web-tools): register plugin and package exports ([ba8d724](https://github.com/osovv/vv-opencode/commit/ba8d724))
* feat(web-tools): sync guardian and context attribution ([62613a7](https://github.com/osovv/vv-opencode/commit/62613a7))
* fix: harden redaction, guardian, hashline, and workflow runtime ([726d330](https://github.com/osovv/vv-opencode/commit/726d330))
* fix(edit): preserve indented range boundaries ([84366de](https://github.com/osovv/vv-opencode/commit/84366de))
* fix(patch-provider): correct GPT-5.6 context limits to post-PR#33972 Codex metadata ([bceb41f](https://github.com/osovv/vv-opencode/commit/bceb41f)), closes [post-PR#33972](https://github.com/post-PR/issues/33972) [#33972](https://github.com/osovv/vv-opencode/issues/33972)
* test(web-tools): cover CLI toggle inventory ([05ecf18](https://github.com/osovv/vv-opencode/commit/05ecf18))

## <small>1.1.6 (2026-07-17)</small>

### Summary

This release hardens the release automation pipeline by fixing tag identity configuration in CI and moving tag and GitHub Release finalization to the authenticated local process after successful npm publication. Previously, the CI workflow attempted to create release tags using the GITHUB_TOKEN, which cannot tag commits containing workflow changes; now the local release wrapper waits for CI to publish the package, retries npm metadata propagation to verify the published gitHead matches the exact release commit, and only then creates the annotated tag and GitHub Release using the maintainer's authenticated git and gh clients. This ensures verification-before-tagging while avoiding GitHub App token restrictions, and uses bounded retries with exponential backoff to handle delayed npm metadata propagation.

* fix(release): configure CI tag identity ([cae54af](https://github.com/osovv/vv-opencode/commit/cae54af))
* fix(release): finalize tags after CI publication ([707170e](https://github.com/osovv/vv-opencode/commit/707170e))

## <small>1.1.5 (2026-07-16)</small>

### Summary

Release automation was hardened to require explicit GitHub Actions dispatch with an exact version and commit SHA, replacing the previous tag-push trigger so that all CI gates—typecheck, lint, format, tests, build, pack validation, and release consistency checks—complete successfully before npm publication, remote tag creation, and GitHub Release creation, preventing accidental or premature publishing and enabling safe reruns for tag recovery.

* fix(release): gate publishing and tags behind CI ([55908c5](https://github.com/osovv/vv-opencode/commit/55908c5))

## <small>1.1.4 (2026-07-16)</small>

### Summary

This release delivers a major upgrade to the `/context` TUI dialog, transforming it from a single aggregate view into a detailed three-tabbed inspector with Overview, Tools, and MCP panels that show per-tool schema and active-history estimates, context-window percentages derived only from the model's positive context limit, and deterministic MCP server attribution through longest-prefix naming. Connected MCP schema catalogs unavailable through OpenCode's public APIs are now explicitly marked as such rather than incorrectly shown as zero, and the dialog content is vertically centered within the host window. A new `tui:local` script enables pre-release smoke testing by building and launching the local TUI export through an isolated temporary config without modifying the user's selected OpenCode, TUI, or vvoc configuration files.

* fix(tui): mark unavailable MCP schemas ([b5b7dd6](https://github.com/osovv/vv-opencode/commit/b5b7dd6))
* feat(tui): add detailed context attribution ([c7bc1c8](https://github.com/osovv/vv-opencode/commit/c7bc1c8))
* feat(tui): add local testing and center context dialog ([0d9f587](https://github.com/osovv/vv-opencode/commit/0d9f587))

## <small>1.1.3 (2026-07-16)</small>

### Summary

Release 1.1.3 fixes a layout issue in the `/context` dialog where a duplicate dialog wrapper caused incorrect rendering. The fix moves dialog container ownership to the host and applies "xlarge" sizing after the content is replaced, ensuring the context breakdown displays with the intended dimensions and no nested modals. This improves the reliability of the context inspection interface for all users.

* fix(tui): correct context dialog layout ([0e22c00](https://github.com/osovv/vv-opencode/commit/0e22c00))

## <small>1.1.2 (2026-07-16)</small>

### Summary

This release fixes the TUI plugin registration to use the pinned base package specifier instead of the legacy `/tui` subpath, ensuring OpenCode correctly selects the managed `./tui` export. Existing installations with the old subpath are automatically migrated during sync. Additionally, `vvoc status` and `vvoc doctor` now report the installed OpenCode version and check whether it meets the minimum 1.18.2 requirement for TUI compatibility, making it easier to diagnose host version issues.

* fix(tui): register pinned package entry ([55920a2](https://github.com/osovv/vv-opencode/commit/55920a2))

## <small>1.1.1 (2026-07-16)</small>

### Summary

This release introduces a new `/context` TUI command that gives users real-time visibility into their OpenCode session's context usage directly within the editor interface. The feature displays the latest provider-reported token consumption alongside a clearly labeled, approximate breakdown of observable context contributors—such as system instructions, loaded skills, tool schemas, conversation messages, files, and compaction summaries—without claiming exact provider attribution. It also surfaces MCP server statuses and reports estimation drift when visible estimates exceed measured usage. The plugin is enabled by default and can be toggled via `vvoc plugin`. The installation, sync, launch, status, and doctor commands now also manage a dedicated TUI configuration file (`tui.json` / `tui.jsonc`) conservatively, preserving unrelated settings and existing plugin entries. Package dependencies have been updated to OpenCode 1.18.2 and OpenTUI 0.4.3 to support the modern TUI plugin API, and a new `@osovv/vv-opencode/tui` package subpath is published for consumers.

* feat(tui): add context usage inspector ([328ed9f](https://github.com/osovv/vv-opencode/commit/328ed9f))

## 1.1.0 (2026-07-11)

### Summary

This release introduces orchestration profiles—single-session, balanced, and orchestrated—that let users control how vv-controller delegates work at runtime, with built-in presets automatically selecting a sensible default, a new `vvoc orchestration show|set` CLI command for explicit profile management, and status diagnostics that report the effective profile from the selected config source; alongside this, the managed OpenAI preset has been renamed to vv-codex with explicit Codex subscription-safe token limits to prevent compaction failures, the managed controller prompt and skill templates have been made profile-neutral to eliminate context pollution, and the repository agent guide has been rewritten for clarity.

* chore: archive applied orchestration profiles change ([09228ac](https://github.com/osovv/vv-opencode/commit/09228ac))
* chore(grace): archive applied Codex preset change ([5d7157c](https://github.com/osovv/vv-opencode/commit/5d7157c))
* docs: document orchestration profiles ([01b5786](https://github.com/osovv/vv-opencode/commit/01b5786))
* docs(grace): improve repository agent guide ([f5e9e3b](https://github.com/osovv/vv-opencode/commit/f5e9e3b))
* docs(grace): project orchestration modules and flows ([e66875c](https://github.com/osovv/vv-opencode/commit/e66875c))
* feat(cli): add scoped orchestration command ([c5bb612](https://github.com/osovv/vv-opencode/commit/c5bb612))
* feat(cli): register orchestration completions ([ec26cfc](https://github.com/osovv/vv-opencode/commit/ec26cfc))
* feat(config): add orchestration profiles to schema v3 ([6c920c3](https://github.com/osovv/vv-opencode/commit/6c920c3))
* feat(context): inject concrete controller policy ([1941c34](https://github.com/osovv/vv-opencode/commit/1941c34))
* feat(grace): plan preset orchestration profiles ([997a1ea](https://github.com/osovv/vv-opencode/commit/997a1ea))
* feat(orchestration): add profile policy domain ([6de8219](https://github.com/osovv/vv-opencode/commit/6de8219))
* feat(preset): apply orchestration profiles atomically ([161d7ff](https://github.com/osovv/vv-opencode/commit/161d7ff))
* feat(status): report effective orchestration profile ([473d92e](https://github.com/osovv/vv-opencode/commit/473d92e))
* feat(workflow): select profile-compatible guidance ([b664d4b](https://github.com/osovv/vv-opencode/commit/b664d4b))
* test(skills): protect workflow discovery metadata ([be76244](https://github.com/osovv/vv-opencode/commit/be76244))
* refactor(controller): keep managed prompt profile neutral ([092b995](https://github.com/osovv/vv-opencode/commit/092b995))
* fix(codex): rename managed presets and set safe limits ([ae77c7c](https://github.com/osovv/vv-opencode/commit/ae77c7c))

## <small>1.0.2 (2026-07-10)</small>

### Summary

This release fixes the fast role alias in the built-in osovv presets by replacing the unavailable GPT-5.6 Luna Low model with GPT-5.4 Mini Low, restoring functionality for users relying on that role assignment without affecting the Terra and Sol models.

* fix(models): use GPT-5.4 mini for fast role ([5068545](https://github.com/osovv/vv-opencode/commit/5068545))

## <small>1.0.1 (2026-07-10)</small>

### Summary

The osovv presets in `vvoc patch-provider` now replace the deprecated StepFun model with GPT-5.6 aliases (Luna Low, Terra High, Sol XHigh), delivering consistently higher throughput for the explore subagent after StepFun performance degraded from over 150 TPS to approximately 25 TPS. The `vv-osovv` and `vv-osovv-cheap` preset role assignments are updated to use these new fast and smart models, and the `patch-provider openai` preset now includes all three GPT-5.6 variants alongside the existing GPT-5.4 and GPT-5.5 aliases, ensuring users get reliable performance without manual reconfiguration.

* feat(models): adopt GPT-5.6 in osovv presets ([fd36444](https://github.com/osovv/vv-opencode/commit/fd36444))

## 1.0.0 (2026-07-03)

### Summary

vv-opencode reaches version 1.0, establishing a daily-driver baseline for the curated OpenCode workflow. The release formalizes a stability posture where setup commands, managed skill names, public package exports, schema v3, and the spec artifact layout are treated as compatibility surfaces, meaning breaking changes to these areas will be explicitly documented in future release notes. User-owned config is never silently clobbered, and invalid config continues to fail loudly. This marks the transition from iterative development to a practical, documented baseline for real project use.

* docs: declare 1.0 stability posture ([8a3e590](https://github.com/osovv/vv-opencode/commit/8a3e590))

## <small>0.35.33 (2026-06-26)</small>

### Summary

This release removes the harmful RTK (rtk-ai/rtk) recommendation from the interactive `vvoc init` outro and the README, because RTK proxies developer commands and distorts their output shape, causing automated sessions to receive unexpected responses and work around RTK instead of completing the intended work. Users will now see a clean init success message and no longer be directed to install a proxy that interferes with standard command output.

* fix(init): drop harmful RTK recommendation that distorted command output ([cd5c12a](https://github.com/osovv/vv-opencode/commit/cd5c12a))

## <small>0.35.32 (2026-06-26)</small>

### Summary

Workflow result preservation is now implemented: when a tracked subagent returns BLOCKED or NEEDS_CONTEXT, the controller receives the actual explanation in the error and can inspect it later through work_item_list, significantly improving recovery after hard stops. Protocol parsing now extracts the freeform result body after the required blank line, and if a subagent forgets that blank line, the error provides an actionable diagnostic with a corrected format example instead of a confusing generic message. The repair system also gains missing-blank-line guidance, increasing the chance of automatic format recovery without changing the subagent's outcome. All excerpts are bounded and explicitly truncated to prevent unbounded storage in persisted workflow state.

* docs(grace): add workflow result preservation spec and plan ([c4f05fa](https://github.com/osovv/vv-opencode/commit/c4f05fa))
* docs(grace): archive workflow result preservation change ([6efdc37](https://github.com/osovv/vv-opencode/commit/6efdc37))
* feat(workflow): preserve tracked result context ([078e926](https://github.com/osovv/vv-opencode/commit/078e926))

## <small>0.35.31 (2026-06-25)</small>

### Summary

This release adds the `vv-handoff` managed skill, a lightweight end-of-session tool that writes a project-local XML handoff note from already-visible session context—recording the original request, completed work, current state and decisions, important files, known command results, blockers, and the next safe step—without running shell commands or collecting fresh evidence, and with automatic secret redaction and collision-safe directory naming. The `vv-spec` skill documentation was also clarified to ensure spec package date prefixes remain date-only, excluding any time or timezone components.

* docs(grace): add vv-handoff skill spec and plan ([490c96e](https://github.com/osovv/vv-opencode/commit/490c96e))
* docs(vv-spec): clarify date-only spec package prefix ([cba76f5](https://github.com/osovv/vv-opencode/commit/cba76f5))
* feat(skills): add vv-handoff managed skill ([a386c5a](https://github.com/osovv/vv-opencode/commit/a386c5a))

## <small>0.35.30 (2026-06-24)</small>

### Summary

Spec packages created by the vv-spec skill now use date-prefixed directory names (YYYY-MM-DD-slug) so active packages sort by creation date and are easier to identify, with corresponding updates to the vv-spec, vv-plan, and vv-controller skill and agent templates. The project documentation has been fully migrated to the GRACE 4 artifact model, replacing legacy XML sources under docs/ with the current .grace/ directory structure, and all GRACE context artifacts—requirements, technology, principles, deployment, and UX guidelines—have been refined for clarity and accuracy. Legacy GRACE 3 XML documents and superseded workflow plan handoff notes have been removed, and stale migration references have been cleaned up from graph and verification indexes.

* feat(vv-spec): date-prefix spec packages ([0dba659](https://github.com/osovv/vv-opencode/commit/0dba659))
* docs: drop migration report artifact ([327812d](https://github.com/osovv/vv-opencode/commit/327812d))
* docs: finalize GRACE migration cleanup ([496236f](https://github.com/osovv/vv-opencode/commit/496236f))
* docs: migrate project to GRACE 4 ([ba3e162](https://github.com/osovv/vv-opencode/commit/ba3e162))
* docs: refine GRACE context requirements ([73245b1](https://github.com/osovv/vv-opencode/commit/73245b1))
* docs: refine GRACE deployment context ([cd2da0f](https://github.com/osovv/vv-opencode/commit/cd2da0f))
* docs: refine GRACE principles context ([ad1b050](https://github.com/osovv/vv-opencode/commit/ad1b050))
* docs: refine GRACE technology context ([eeff4d2](https://github.com/osovv/vv-opencode/commit/eeff4d2))
* docs: refine GRACE UX guidelines ([09d075a](https://github.com/osovv/vv-opencode/commit/09d075a))
* docs: remove legacy GRACE 3 artifacts ([c9b910d](https://github.com/osovv/vv-opencode/commit/c9b910d))
* docs: remove stale GRACE migration references ([6ad640a](https://github.com/osovv/vv-opencode/commit/6ad640a))

## <small>0.35.29 (2026-06-22)</small>

### Summary

This release adds the `vv-osovv-cheap` preset, which provides a more cost-effective set of model role assignments by combining deepseek, stepfun, minimax, and zai models, and updates the project documentation to clarify vvoc's role as a curated, opinionated plugin set that adds a structured spec-to-code process layer for safer, more portable agentic development—including formalized trajectories, review-driven execution, and long-run safety features.

* feat(preset): add vv-osovv-cheap preset with zai smart and deepseek reviewer ([dfe1efe](https://github.com/osovv/vv-opencode/commit/dfe1efe))
* docs: clarify vvoc process positioning ([3d78927](https://github.com/osovv/vv-opencode/commit/3d78927))
* docs: explain plugin user benefits ([baf716b](https://github.com/osovv/vv-opencode/commit/baf716b))
* docs: update project positioning ([7af2865](https://github.com/osovv/vv-opencode/commit/7af2865))

## <small>0.35.28 (2026-06-21)</small>

### Summary

This release completes the strict cutover from legacy behavior: vvoc config parsing now rigidly enforces canonical schema v3 with the `plugins` section as required, rejecting old, incomplete, or malformed `vvoc.json` files instead of silently migrating or repairing them; `vvoc status` and `vvoc doctor` report parse errors without mutating the file, and `vvoc upgrade` treats a failed post-install sync as a reported partial upgrade requiring manual config fix. Runtime compatibility fallbacks have been removed — Guardian permission replies use only the current OpenCode permission API or HTTP reply, Hashline edit anchors accept only current hashing algorithms, and `vvoc sync` no longer deletes old managed-agent names or managed command entries, leaving them untouched while writing current registrations. Users with existing v1/v2 configs must manually update to schema v3 before any sync, install, or plugin runtime will proceed.

* feat(preset): add vv-osovv-cheap preset with zai smart and deepseek reviewer ([c2b7fb0](https://github.com/osovv/vv-opencode/commit/c2b7fb0))
* docs: complete launch polish pass ([b026a79](https://github.com/osovv/vv-opencode/commit/b026a79))
* docs: document strict legacy cutover ([cf99ccf](https://github.com/osovv/vv-opencode/commit/cf99ccf))
* feat(config): enforce strict vvoc config parsing ([299a398](https://github.com/osovv/vv-opencode/commit/299a398))
* feat(upgrade): report partial sync failures ([fad286c](https://github.com/osovv/vv-opencode/commit/fad286c))
* refactor(runtime): remove legacy compatibility fallbacks ([7517d0d](https://github.com/osovv/vv-opencode/commit/7517d0d))

## <small>0.35.27 (2026-06-20)</small>

### Summary

Runtime plugins now load the effective vvoc configuration once during startup and share an immutable snapshot for the lifetime of the process, replacing the previous pattern where each plugin independently discovered and loaded the config. This internal refactor ensures all plugins see the same configuration values, eliminates redundant filesystem reads, and makes plugin toggle checks a pure operation on the already-loaded config object. Users should restart OpenCode after changing <code>vvoc.json</code> — there is no live reload — but otherwise no behavioral changes are expected; this change primarily improves consistency and startup efficiency across Guardian, Hashline Edit, Model Roles, Secrets Redaction, System Context Injection, and Workflow plugins.

* refactor(config): load vvoc runtime config once ([04e414e](https://github.com/osovv/vv-opencode/commit/04e414e))

## <small>0.35.26 (2026-06-19)</small>

### Summary

This release memoizes config resolution to eliminate a 5–10 second startup delay on slow filesystems, and introduces explicit intent review rounds in the WorkflowPlugin, giving users deterministic control over implementation and review-only pipelines—work items now require a <code>mode</code> and <code>requiredReviewers</code> set, reviewers launch in parallel with collect-all round aggregation, and review-only failures are treated as completed findings rather than routing back to the implementer. It also restores the OpenAI patch‑preset context limit to 1.05M after a brief compliance adjustment.

* chore: bump version from 0.35.24 to 0.35.25 with changelog ([70854dc](https://github.com/osovv/vv-opencode/commit/70854dc))
* perf(config): memoize loadEffectiveVvocConfigForRuntime to fix startup regression ([a83c73c](https://github.com/osovv/vv-opencode/commit/a83c73c))

## <small>0.35.25 (2026-06-19)</small>

### Summary

This release introduces explicit intent review rounds to the WorkflowPlugin, giving users deterministic control over implementation and review-only pipelines—work items now require a `mode` and `requiredReviewers` set, reviewers launch in parallel with collect-all round aggregation, and review-only failures are treated as completed findings rather than routing back to the implementer. It also memoizes config resolution to eliminate a 5–10 second startup regression on slow filesystems, and restores the OpenAI patch-preset context limit to 1.05M after a brief compliance adjustment.

* perf(config): memoize loadEffectiveVvocConfigForRuntime to fix startup regression ([6ef4f4e](https://github.com/osovv/vv-opencode/commit/6ef4f4e))
* fix: restore 1.05M openai patch-preset limits ([9d5df8a](https://github.com/osovv/vv-opencode/commit/9d5df8a))
* fix: set openai patch-preset context to 400K for ChatGPT Pro plan compliance ([0177f03](https://github.com/osovv/vv-opencode/commit/0177f03))
* fix: use 400K context limit for openai patch-preset (ChatGPT Pro plan) ([84c6029](https://github.com/osovv/vv-opencode/commit/84c6029))
* feat(workflow): add explicit intent review rounds ([f02e784](https://github.com/osovv/vv-opencode/commit/f02e784))

## <small>0.35.24 (2026-06-18)</small>

### Summary

This release restores the 1.05M context limit for the openai patch-preset after a brief adjustment to 400K for ChatGPT Pro plan compliance, and introduces explicit intent review rounds to the WorkflowPlugin: work items now require `mode` (implementation or review_only) and `requiredReviewers` (spec, code, or both), reviewers are launched and tracked in parallel, results are collected into a full review round before deciding the next lifecycle state, and review-only mode treats reviewer FAIL as a completed finding without routing to the implementer—giving users more deterministic and flexible pipeline control.

* fix: restore 1.05M openai patch-preset limits ([9d5df8a](https://github.com/osovv/vv-opencode/commit/9d5df8a))
* fix: set openai patch-preset context to 400K for ChatGPT Pro plan compliance ([0177f03](https://github.com/osovv/vv-opencode/commit/0177f03))
* fix: use 400K context limit for openai patch-preset (ChatGPT Pro plan) ([84c6029](https://github.com/osovv/vv-opencode/commit/84c6029))
* feat(workflow): add explicit intent review rounds ([f02e784](https://github.com/osovv/vv-opencode/commit/f02e784))

## <small>0.35.23 (2026-06-18)</small>

### Summary

This release improves compatibility and model configuration by adding explicit 1.05M context and 128k output limits to OpenAI patch-preset models (GPT-5.4 and GPT-5.5), ensuring those models operate at their intended capacity, and by switching the sync, read, and guardian config paths to use lenient config parsing so that older 4-role configurations without the reviewer role are gracefully upgraded with defaults instead of causing errors. This prevents upgrade breakage for users with legacy configs and ensures the new reviewer role is automatically populated.

* fix: add 1.05M context / 128k output limits to openai patch-preset models ([8c5b48c](https://github.com/osovv/vv-opencode/commit/8c5b48c))
* fix: use lenient config parsing in sync/read paths to handle old 4-role configs ([ae11b70](https://github.com/osovv/vv-opencode/commit/ae11b70))

## <small>0.35.22 (2026-06-18)</small>

### Summary

This release removes the orchestrator role, simplifying the built-in role system to five roles with a clean smart and reviewer split. The vv-controller agent has been re-bound to the smart role, and all built-in presets have been updated to drop the orchestrator entry. Additionally, the vv-zai preset now correctly assigns the GLM-5.1 model to the reviewer role and the GLM-5-turbo model to the orchestrator role before its removal, ensuring proper review model selection. This reduces configuration complexity and clarifies the separation between primary smart agents and dedicated reviewers.

* refactor: remove orchestrator role, keep only smart + reviewer split ([86779bd](https://github.com/osovv/vv-opencode/commit/86779bd))
* fix: swap zai reviewer/orchestrator models — glm-5.1 for review, glm-5-turbo for orchestration ([877a57b](https://github.com/osovv/vv-opencode/commit/877a57b))
* feat: add reviewer and orchestrator roles, split smart role bindings ([42baa72](https://github.com/osovv/vv-opencode/commit/42baa72))

## <small>0.35.21 (2026-06-16)</small>

### Summary

This maintenance release removes the dead `.vvoc/plans/` directory path and stale `vv-analyst` and `vv-architect` agent references, as planning artifacts now live exclusively under the `.vvoc/specs/<id>/` layout. The GRACE documentation (development plan, verification plan, knowledge graph, and requirements) has been updated to reflect the current architecture, and several module contracts, maps, and change summaries have been corrected or added. These changes reduce code surface, eliminate confusion from outdated references, and ensure that project documentation accurately describes the managed skills and spec-driven planning flow.

* chore: refresh GRACE artifacts after full integrity scan ([e0df404](https://github.com/osovv/vv-opencode/commit/e0df404))
* refactor: remove dead .vvoc/plans/ code path and stale vv-analyst/vv-architect references ([f4076e1](https://github.com/osovv/vv-opencode/commit/f4076e1))

## <small>0.35.20 (2026-06-16)</small>

### Summary

This release introduces layered project-scope configuration, allowing users to isolate vv-opencode setup to individual projects with `vvoc install --scope project`, while the new `vvoc launch` command launches OpenCode with deterministic config sources for sandboxed testing. Complex spec sessions now support an optional `design-context.xml` companion that preserves decision rationale and rejected alternatives for planners and reviewers without expanding the normative spec, and the skill sync system gains config-safety rules that prevent silent overwrites of user-owned reference files. Documentation and templates have been cleaned up by removing stale references to legacy sub-agents and folder layouts, consolidating the spec package directory as the canonical organizational unit and making the user-facing workflow documentation more accurate.

* docs: remove legacy folder references from docs and templates ([10879d4](https://github.com/osovv/vv-opencode/commit/10879d4))
* docs: remove stale vv-analyst/vv-architect references ([30e9bab](https://github.com/osovv/vv-opencode/commit/30e9bab))
* feat(config): support layered project scope ([beaaa4b](https://github.com/osovv/vv-opencode/commit/beaaa4b))
* feat(skills): add spec package design context ([5181cdf](https://github.com/osovv/vv-opencode/commit/5181cdf))

## <small>0.35.19 (2026-06-15)</small>

### Summary

The vv-reflect skill now synthesizes generalized lessons and reusable procedures instead of session recaps, capturing durable domain knowledge, business context, and product intent so that future agents can apply insights to similar-but-not-identical tasks rather than replaying what happened in a single session.

* feat(skills): improve vv-reflect lesson synthesis ([d458c15](https://github.com/osovv/vv-opencode/commit/d458c15))

## <small>0.35.18 (2026-06-15)</small>

### Summary

Updated the vv-osovv preset's smart agent to use `openai/vv-gpt-5.5-xhigh`, replacing the previous DeepSeek-based model, to deliver higher-quality responses for complex reasoning tasks while continuing to use existing fast, vision, and default agents for other workloads.

* feat(preset): update vv-osovv smart model to openai/vv-gpt-5.5-xhigh ([89752e2](https://github.com/osovv/vv-opencode/commit/89752e2))

## <small>0.35.17 (2026-06-14)</small>

### Summary

This release improves the accuracy of automatically generated changelog summaries by feeding the full textual diff of each commit into the summary generation prompt, so the model can ground its output in the actual file changes rather than relying solely on commit titles and metadata. This means release notes are now more faithful to what was really modified, reducing the risk of invented or misleading descriptions in the changelog.

* fix(release): include commit diffs in summaries ([f1c930c](https://github.com/osovv/vv-opencode/commit/f1c930c))

## <small>0.35.16 (2026-06-14)</small>

### Summary

This release introduces lifecycle statuses for skills specs and plans, giving users clearer visibility into the state of their skill workflows—whether a spec is being drafted, reviewed, or finalized, and whether a plan is in progress, completed, or blocked—making it easier to track progress and identify next steps in skills-based automation.

* feat(skills): add spec and plan lifecycle statuses ([5c7c095](https://github.com/osovv/vv-opencode/commit/5c7c095))
* chore: add typecheck to lefthook pre-commit ([cca0f03](https://github.com/osovv/vv-opencode/commit/cca0f03))

## <small>0.35.15 (2026-06-14)</small>

### Summary

This release fixes a test issue by adding a missing `id` field to an inline type in the patch-provider test, ensuring test accuracy and preventing potential false failures during validation.

* fix: add missing id field to inline type in patch-provider test ([6f6e33c](https://github.com/osovv/vv-opencode/commit/6f6e33c))

## <small>0.35.14 (2026-06-14)</small>

### Summary

This release adds the `reasoning: true` flag to the `vv-gpt-5.4-xhigh` and `vv-gpt-5.5-xhigh` OpenAI model configurations in the provider patch, enabling reasoning capabilities for these high-capacity models and ensuring consistent behavior with other models in the lineup.

* fix(patch-provider): add reasoning:true to vv-gpt-5.4-xhigh and vv-gpt-5.5-xhigh openai models ([88975ec](https://github.com/osovv/vv-opencode/commit/88975ec))

## <small>0.35.13 (2026-06-14)</small>

### Summary

This release introduces interview UX guardrails to the vv-spec module, adding a roadmap preview, per-section progress markers, honest depth estimates that expand rather than limit context, and a standardized question-card format with per-section recap. These changes make decision-tree walks more transparent and predictable while ensuring critical forks are never skipped. Additionally, the project metadata is polished with an MIT LICENSE, live CI/coverage badges, and aligned repository topics for improved discoverability.

* feat(vv-spec): add interview UX guardrails — roadmap, progress, depth estimate, recap ([d05aef9](https://github.com/osovv/vv-opencode/commit/d05aef9))
* docs: polish repo metadata, add LICENSE, live badges, and aligned topics ([4fbe4e7](https://github.com/osovv/vv-opencode/commit/4fbe4e7))

## <small>0.35.12 (2026-06-13)</small>

### Summary

This release introduces an inline execution mode choice for the vv-execute plugin, giving you more control over how commands are launched. The release process now automatically generates a changelog summary for each version, ensuring every release includes a clear, user-friendly overview of changes. Additionally, several fixes improve the reliability of summary generation, including support for single-line summary envelopes and corrected configuration handling.

* fix(release): accept single-line summary envelopes ([f2b7b93](https://github.com/osovv/vv-opencode/commit/f2b7b93))
* fix(release): use valid opencode summary config ([9b8b38d](https://github.com/osovv/vv-opencode/commit/9b8b38d))
* feat(release): add mandatory AI-generated release changelog summary ([592615d](https://github.com/osovv/vv-opencode/commit/592615d))
* feat(vv-execute): add inline execution mode choice ([4822a7a](https://github.com/osovv/vv-opencode/commit/4822a7a))

## <small>0.35.11 (2026-06-13)</small>

### Summary

This release makes the release and upgrade path easier to trust by tightening changelog validation and improving compatibility with generated conventional-changelog output. Users get clearer upgrade notes backed by GitHub Releases and jsDelivr, while maintainers get stronger automated checks around the artifacts that ship each release.

* fix(release): make changelog patterns compatible with conventional-changelog format ([582c2f4](https://github.com/osovv/vv-opencode/commit/582c2f4))
* test(upgrade): add multi-version changelog, graceful degradation, and prerelease tests ([3f634db](https://github.com/osovv/vv-opencode/commit/3f634db))
* feat(release): add CHANGELOG.md validation to release-check ([2e37a77](https://github.com/osovv/vv-opencode/commit/2e37a77))
* feat(release): add GitHub Releases and jsDelivr-based changelog for vvoc upgrade ([e0f9863](https://github.com/osovv/vv-opencode/commit/e0f9863))
* feat(release): integrate changelog generation into release-bump ([b90a079](https://github.com/osovv/vv-opencode/commit/b90a079))
* chore(config): add changelog and commitlint configuration ([88dc806](https://github.com/osovv/vv-opencode/commit/88dc806))
* chore(config): add commitlint commit-msg hook ([888abf1](https://github.com/osovv/vv-opencode/commit/888abf1))