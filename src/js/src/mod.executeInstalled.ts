import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { inventoryPaths } from "./mod.inventoryPaths";
import { disabledPlugins } from "./mod.disabledPlugins";
import { scanInstalledPlugins } from "./mod.scanInstalledPlugins";
import { findBun } from "./mod.findBun";
import { execute } from "./mod.execute";
import { pluginCommit } from "./mod.pluginCommit";
import { resolveInstalled } from "./mod.resolveInstalled";
import { shellQuote } from "./mod.shellQuote";

// Two plugin shapes exist in the wild. Script-style plugins do their work at
// import time; SDK-style ones export a handler and do nothing until it is
// called. Running the latter as a script silently produces no output, so the
// shape has to be decided before anything executes — inspecting by importing
// would fire the script-style side effects twice.
export function isSdkStylePlugin(source: string): boolean {
  return /^\s*export\s+default\s+(async\s+)?function/m.test(source)
    || /^\s*export\s+default\s+[A-Za-z_$][\w$]*\s*;?\s*$/m.test(source)
    // A factory call, as in `export default createOracleHandler();` (#64).
    || /^\s*export\s+default\s+[A-Za-z_$][\w$]*\s*\([^\n]*\)\s*;?\s*$/m.test(source)
    || /^\s*export\s+(async\s+)?function\s+handler\b/m.test(source)
    || /^\s*export\s+const\s+handler\s*[:=]/m.test(source);
}

// maw-rs dispatches any enabled plugin whose cli command (or alias) matches and
// that has an entry path, running it under Bun. There is no runtime/target/
// interactive gate: `today` declares no cli.interactive and `dropbox` no target,
// and both run there, so requiring them here made maw refuse real plugins.
export async function executeInstalled(name: string, args: string[]): Promise<number | undefined> {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || ["go", "rs", "js", "zig", "index"].includes(name)) return;
  try {
    const paths = inventoryPaths();
    const plugins = scanInstalledPlugins(paths.plugins, disabledPlugins(paths.config));
    const { plugin, ambiguous } = resolveInstalled(plugins, name);
    if (ambiguous.length) {
      console.error(`maw: ${JSON.stringify(name)} is an alias of ${ambiguous.length} plugins (${ambiguous.map(p => p.name).join(", ")}); neither runs. Run one by name:\n`
        + ambiguous.map(p => `  ${["maw", p.command, ...args.map(shellQuote)].join(" ")}`).join("\n"));
      return 2;
    }
    if (!plugin) return;
    if (!plugin.enabled) {
      console.error(`maw: plugin ${plugin.name} is disabled`);
      return 1;
    }
    // Reserved verb (#52): the host answers from plugin.json; no plugin code runs.
    if (args.length === 1 && (args[0] === "version" || args[0] === "--version")) {
      console.log(`${plugin.name} ${plugin.version} (${pluginCommit(plugin.dir) || "not a Git checkout"})`);
      return 0;
    }
    if (!plugin.entry || plugin.missing) {
      console.error(`maw: plugin ${plugin.name} entry is missing or not a regular file`);
      return 126;
    }
    const bun = findBun();
    if (!bun) {
      console.error("TS/JS plugin requires prebuilt WASM artifact; no maw-js/Bun fallback");
      return 2;
    }
    let sdkStyle = false;
    try { sdkStyle = isSdkStylePlugin(readFileSync(plugin.entry, "utf8")); } catch { /* unreadable: run as a script */ }
    if (!sdkStyle) return await execute(bun, [plugin.entry, ...args]);

    // From source the host is plugin-host.ts; `just js build` emits plugin-host.js
    // beside the bundle, which has no .ts file to find.
    const here = dirname(fileURLToPath(import.meta.url));
    const host = [join(here, "plugin-host.ts"), join(here, "plugin-host.js")].find(path => existsSync(path));
    if (!host) {
      console.error(`maw: plugin ${plugin.name} exports a handler, and the handler host is missing beside ${here}`);
      return 126;
    }
    return await execute(bun, [host, plugin.entry, ...args], { MAW_MATCHED_NAME: name, MAW_PLUGIN_DIR: plugin.dir });
  } catch (error) {
    console.error(`maw: ${(error as Error).message}`);
    return 1;
  }
}
