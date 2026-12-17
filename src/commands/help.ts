import { renderUsage, type ArgsDef, type RunMainOptions, type SubCommandsDef } from "citty";

// Citty can resolve positional modes like `inspect diff` for help, but normal
// execution must still accept arbitrary session IDs and preset names.
export function helpModes(modes: Record<string, { description: string; args: ArgsDef }>) {
  if (!process.argv.slice(2).some((arg) => arg === "--help" || arg === "-h")) return {};
  // Citty uses `name in subCommands`. A preset named "constructor" is not a mode.
  const subCommands: SubCommandsDef = Object.create(null);
  for (const [name, { description, args }] of Object.entries(modes)) {
    subCommands[name] = { meta: { name, description }, args };
  }
  return { subCommands };
}

export function commandHelp(root: { name: string; version: string }): RunMainOptions["showUsage"] {
  return async (cmd, parent) => {
    // Citty supplies only the immediate parent. Restore the executable name
    // for nested commands without changing their actual dispatch names.
    const meta = typeof parent?.meta === "function" ? await parent.meta() : await parent?.meta;
    const name = meta && meta.name !== root.name ? `${root.name} ${meta.name}` : root.name;
    const prefix = parent ? { meta: { name, version: root.version } } : undefined;
    const usage = await renderUsage(cmd, prefix);
    // The command table already lists all alternatives. Keep the synopsis short.
    const lines = usage.split("\n").map((line) => {
      const plain = Bun.stripANSI(line).trimEnd();
      if (!plain.startsWith("USAGE ")) return line.trimEnd();
      if (!cmd.subCommands) return plain;
      return plain.replace(/ \S+$/, cmd.args ? "" : " <command> [options]");
    });
    console.log(lines.join("\n").trimEnd());
  };
}
