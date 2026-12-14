#!/usr/bin/env bun

import { defineCommand, runMain } from "citty";
import analytics from "./commands/analytics.js";
import completion from "./commands/completion.js";
import config from "./commands/config.js";
import doctor from "./commands/doctor.js";
import explain from "./commands/explain.js";
import guardian from "./commands/guardian.js";
import init from "./commands/init.js";
import inspect from "./commands/inspect.js";
import install from "./commands/install.js";
import launch from "./commands/launch.js";
import patchProvider from "./commands/patch-provider.js";
import preset from "./commands/preset.js";
import plugin from "./commands/plugin.js";
import role from "./commands/role.js";
import session from "./commands/session.js";
import status from "./commands/status.js";
import sync from "./commands/sync.js";
import telegram from "./commands/telegram.js";
import upgrade from "./commands/upgrade.js";
import version from "./commands/version.js";
import { getPackageVersion } from "./lib/package.js";

const packageVersion = await getPackageVersion();

const main = defineCommand({
  meta: {
    name: "vvoc",
    version: packageVersion,
    description:
      "OpenCode integration — 11 plugins for the server, managed agents, two native skills, and the vvoc CLI.",
  },
  subCommands: {
    analytics,
    completion,
    config,
    doctor,
    explain,
    guardian,
    init,
    inspect,
    install,
    launch,
    "patch-provider": patchProvider,
    preset,
    plugin,
    role,
    session,
    status,
    sync,
    telegram,
    upgrade,
    version,
  },
});

await runMain(main);
