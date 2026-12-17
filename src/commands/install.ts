import { defineSetupCommand } from "./setup.js";

const install = defineSetupCommand({
  command: "install",
  description: "Set up VVOC agents, skills and plugins without prompts.",
  scopeDescription: "Write to global or project config.",
});

export const runInstall = install.run;
export default install.command;
