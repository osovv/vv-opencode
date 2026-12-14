import { defineSetupCommand } from "./setup.js";

const sync = defineSetupCommand({
  command: "sync",
  description: "Sync managed vv-opencode config files.",
  scopeDescription: "Sync global or project config.",
});

export const runSync = sync.run;
export default sync.command;
