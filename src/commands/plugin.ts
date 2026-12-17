import { defineCommand } from "citty";
import listCommand from "./plugin-list.js";
import { enableCommand, disableCommand } from "./plugin-toggle.js";

export default defineCommand({
  meta: {
    name: "plugin",
    description: "List plugins and enable or disable VVOC features.",
  },
  subCommands: {
    list: listCommand,
    enable: enableCommand,
    disable: disableCommand,
  },
});
