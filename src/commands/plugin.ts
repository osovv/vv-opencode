import { defineCommand } from "citty";
import listCommand from "./plugin-list.js";
import { enableCommand, disableCommand } from "./plugin-toggle.js";

export default defineCommand({
  meta: {
    name: "plugin",
    description: "Plugin management commands.",
  },
  subCommands: {
    list: listCommand,
    enable: enableCommand,
    disable: disableCommand,
  },
});
