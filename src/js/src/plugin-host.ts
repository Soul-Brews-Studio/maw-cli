// Invokes an SDK-style plugin: one that exports a handler expecting an
// InvokeContext rather than running its work at import time.
//
// Running such a plugin as a plain script imports the module, fires whatever
// top-level side effects it has, and exits without ever calling the handler.
// On a machine with the full plugin set that looks like `maw ls` printing a
// stray "loaded config: ..." line and nothing else.
//
// argv: <entry> [args...]
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [entry, ...args] = Bun.argv.slice(2);
const matchedName = process.env.MAW_MATCHED_NAME || undefined;

// maw-js answered -h/--help for every handler plugin from its manifest and
// never called the handler (registry-invoke.ts, #388.1: anywhere in the
// arguments). These plugins rely on that: handed `--help`, `stop` stops every
// session and `broadcast` broadcasts. So the host answers here, before the
// entry is imported, and no plugin code runs (#64).
if (args.some(arg => arg === "-h" || arg === "--help" || arg === "-help")) {
  let manifest: Record<string, any> = {};
  const dir = process.env.MAW_PLUGIN_DIR || dirname(entry);
  try { manifest = JSON.parse(readFileSync(join(dir, "plugin.json"), "utf8")); } catch { /* answer from the command name alone */ }
  const cli = manifest.cli && typeof manifest.cli === "object" ? manifest.cli : {};
  const command = typeof cli.command === "string" && cli.command ? cli.command : manifest.name || matchedName || "<plugin>";
  const lines = [`${manifest.name || command}${manifest.version ? ` v${manifest.version}` : ""}`];
  if (typeof manifest.description === "string" && manifest.description) lines.push(`  ${manifest.description}`);
  lines.push("", `  usage: ${typeof cli.help === "string" && cli.help ? cli.help : `maw ${command}`}`);
  if (Array.isArray(cli.aliases) && cli.aliases.length) lines.push(`  aliases: ${cli.aliases.join(", ")}`);
  if (cli.flags && typeof cli.flags === "object") {
    lines.push("  flags:");
    for (const [flag, text] of Object.entries(cli.flags)) lines.push(`    ${flag.padEnd(20)} ${text}`);
  }
  lines.push("", `  dir: ${dir}`);
  process.stdout.write(`${lines.join("\n")}\n`);
  process.exit(0);
}

const module = await import(entry);
const handler = typeof module.default === "function"
  ? module.default
  : typeof module.handler === "function"
    ? module.handler
    : undefined;

if (!handler) {
  console.error(`maw: plugin entry ${entry} exports no handler`);
  console.error(`  bun ${entry} ${args.join(" ")}`);
  process.exit(126);
}

// source "cli" means the plugin streams straight to the terminal, which keeps
// interactive and long-running verbs live instead of buffering to the end.
//
// The writer must reach stdout directly. Plugins funnel their console.log into
// ctx.writer, so a writer that calls console.log recurses until the stack dies.
const result = await handler({
  source: "cli",
  args,
  matchedName,
  writer: (...parts: unknown[]) => {
    process.stdout.write(`${parts.map(part => typeof part === "string" ? part : Bun.inspect(part)).join(" ")}\n`);
  },
});

// Only a result that carries `ok` is a verdict. maw-js counted anything else,
// including a bare object, as success; exiting 1 for it failed plugins that
// had already done their work.
if (result && typeof result === "object" && "ok" in result) {
  if (result.output) process.stdout.write(result.output.endsWith("\n") ? result.output : `${result.output}\n`);
  if (result.error) console.error(result.error);
  process.exit(result.ok ? 0 : (result.exitCode ?? 1));
}
process.exit(0);
