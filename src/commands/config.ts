import { defineCommand } from "citty";
import validateCommand from "./config-validate.js";

export default defineCommand({
  meta: {
    name: "config",
    description: "Config-related commands.",
  },
  subCommands: {
    validate: validateCommand,
  },
});
