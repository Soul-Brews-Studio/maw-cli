import { fail } from "./mod.fail";
import { inventoryPaths } from "./mod.inventoryPaths";
import { backends } from "./mod.backends";
import { backendOrder } from "./mod.backendOrder";
import { askBackend } from "./mod.askBackend";

export const backendUsage = "maw backend [ls] [--json] | order <name>...|--clear | check <name>";
// The contract (docs/backends.md). A backend declares the ones it can do.
const CONTRACT = ["ls", "resolve", "hey", "peek", "wake", "kill", "attach"];

// `maw backend`: which installed plugins registered as a backend, the order
// they are asked in, and a read-only check of one against the contract.
export async function backendCommand(args: string[]): Promise<number> {
  const [subcommand = "ls", ...rest] = args[0] === "--json" ? ["ls", ...args] : args;
  let list: ReturnType<typeof backends>["registered"], used: string[];
  try { const found = backends(); list = found.registered; used = found.backends.map(plugin => plugin.command); list = [...found.backends, ...list.filter(plugin => !used.includes(plugin.command))]; }
  catch (error) { console.error(`maw backend: ${(error as Error).message}`); return 1; }
  if (subcommand === "ls" || subcommand === "list") {
    if (rest.some(arg => arg !== "--json")) return fail(`usage: ${backendUsage}`);
    if (rest.includes("--json")) {
      console.log(JSON.stringify(list.map(plugin => ({ name: plugin.command, plugin: plugin.name, version: plugin.version, verbs: plugin.backendVerbs, used: used.includes(plugin.command) }))));
      return 0;
    }
    if (list.length === 0) { console.log("no backend installed (a plugin registers with \"backend\": {\"verbs\": [...]} in plugin.json)"); return 0; }
    const width = Math.max(...list.map(plugin => plugin.command.length));
    list.forEach(plugin => console.log(`${used.includes(plugin.command) ? String(used.indexOf(plugin.command) + 1).padEnd(3) : "off"}  ${plugin.command.padEnd(width)}  ${plugin.backendVerbs.join(" ")}`));
    if (used.length === 0) console.log(`\nnone in use: verbs go where they went before. Turn on with: maw backend order ${list.map(plugin => plugin.command).join(" ")}`);
    return 0;
  }
  if (subcommand === "order") {
    const config = inventoryPaths().config;
    if (rest.length === 0) return fail(`usage: ${backendUsage}`);
    try {
      if (rest.length === 1 && rest[0] === "--clear") { backendOrder(config, null); console.log("backend order cleared: no backend in use"); return 0; }
    const unknown = rest.filter(name => !list.some(plugin => plugin.command === name));
    if (unknown.length || new Set(rest).size !== rest.length) {
      console.error(`maw backend: ${unknown.length ? `not an installed backend: ${unknown.map(name => JSON.stringify(name)).join(", ")}` : "a name is listed twice"}\ninstalled: ${list.map(plugin => plugin.command).join(" ") || "none"}`);
      return 1;
    }
      console.log(`backend order: ${backendOrder(config, rest).join(" ")}`);
      return 0;
    } catch (error) { console.error(`maw backend: ${(error as Error).message}`); return 1; }
  }
  if (subcommand === "check") {
    if (rest.length !== 1) return fail(`usage: ${backendUsage}`);
    const plugin = list.find(candidate => candidate.command === rest[0]);
    if (!plugin) { console.error(`maw backend: not an installed backend: ${JSON.stringify(rest[0])}\ninstalled: ${list.map(candidate => candidate.command).join(" ") || "none"}`); return 1; }
    let failed = 0;
    const report = (ok: boolean, text: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${text}`); if (!ok) failed++; };
    const extra = plugin.backendVerbs.filter(verb => !CONTRACT.includes(verb));
    report(extra.length === 0, `declares only contract verbs${extra.length ? ` (not in the contract: ${extra.join(" ")})` : ""}`);
    for (const verb of ["ls", "resolve"]) report(plugin.backendVerbs.includes(verb), `declares ${verb}`);
    if (plugin.backendVerbs.includes("resolve")) {
      const absent = `maw-backend-check-${process.pid}-no-such-target`;
      const answer = await askBackend(plugin, ["resolve", absent, "--json"]);
      const matches = "value" in answer && answer.value && typeof answer.value === "object" ? (answer.value as Record<string, unknown>).matches : undefined;
      report(Array.isArray(matches) && matches.length === 0, `resolve <absent target> --json answers {"matches": []}${"error" in answer ? ` (${answer.error})` : ""}`);
    }
    if (plugin.backendVerbs.includes("ls")) {
      const answer = await askBackend(plugin, ["ls", "--json"]);
      const rows = "value" in answer ? answer.value : undefined;
      const shaped = Array.isArray(rows) && rows.every(row => row && typeof row === "object" && typeof row.id === "string" && !!row.id && typeof row.name === "string");
      report(shaped, `ls --json answers a list of {"id", "name", ...}${"error" in answer ? ` (${answer.error})` : Array.isArray(rows) ? ` (${rows.length} rows)` : ""}`);
    }
    console.log(failed ? `${plugin.command}: ${failed} check(s) failed` : `${plugin.command}: conforms`);
    return failed ? 1 : 0;
  }
  return fail(`maw backend: unsupported subcommand ${JSON.stringify(subcommand)}\nusage: ${backendUsage}`);
}
