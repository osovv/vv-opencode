import { defineSetupCommand } from "./setup.js";

const sync = defineSetupCommand({
  command: "sync",
  description: "Refresh managed agents, skills, presets and plugin registrations.",
  scopeDescription: "Sync global or project config.",
});

export const runSync = sync.run;
export default sync.command;
