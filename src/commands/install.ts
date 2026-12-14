import { defineSetupCommand } from "./setup.js";

const install = defineSetupCommand({
  command: "install",
  description: "Install vv-opencode into OpenCode config.",
  scopeDescription: "Write to global or project config.",
});

export const runInstall = install.run;
export default install.command;
