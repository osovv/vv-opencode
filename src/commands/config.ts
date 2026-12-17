import { defineCommand } from "citty";
import validateCommand from "./config-validate.js";

export default defineCommand({
  meta: {
    name: "config",
    description: "Validate your VVOC configuration.",
  },
  subCommands: {
    validate: validateCommand,
  },
});
