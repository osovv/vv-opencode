import { defineCommand } from "citty";
import { getTelegramLogPath, readTelegramLogTail } from "../plugins/telegram/log.js";

export default defineCommand({
  meta: {
    name: "log",
    description: "Print the tail of the vvoc Telegram plugin log.",
  },
  args: {
    lines: {
      type: "string",
      description: "Number of trailing lines to print (default 50).",
    },
    path: {
      type: "boolean",
      default: false,
      description: "Print only the log file path.",
    },
  },
  run({ args }) {
    if (args.path === true) {
      console.log(getTelegramLogPath());
      return;
    }
    const parsed = typeof args.lines === "string" ? Number.parseInt(args.lines, 10) : Number.NaN;
    const lines = Number.isFinite(parsed) && parsed > 0 ? parsed : 50;
    const tail = readTelegramLogTail(lines);
    if (tail.length === 0) {
      console.log(`(no log yet at ${getTelegramLogPath()})`);
      return;
    }
    for (const line of tail) {
      console.log(line);
    }
  },
});
