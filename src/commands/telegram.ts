import { defineCommand } from "citty";
import statusCommand from "./telegram-status.js";
import logCommand from "./telegram-log.js";

export default defineCommand({
  meta: {
    name: "telegram",
    description: "Telegram bridge commands.",
  },
  subCommands: {
    status: statusCommand,
    log: logCommand,
  },
});
