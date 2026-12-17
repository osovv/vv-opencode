import { defineCommand } from "citty";
import statusCommand from "./telegram-status.js";
import logCommand from "./telegram-log.js";

export default defineCommand({
  meta: {
    name: "telegram",
    description: "Check the Telegram bridge or read its log.",
  },
  subCommands: {
    status: statusCommand,
    log: logCommand,
  },
});
