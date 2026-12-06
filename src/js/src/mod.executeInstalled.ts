import { inventoryPaths } from "./mod.inventoryPaths";
import { disabledPlugins } from "./mod.disabledPlugins";
import { scanInstalledPlugins } from "./mod.scanInstalledPlugins";
import { execute } from "./mod.execute";
import { pluginArgv } from "./mod.pluginArgv";
import { pluginCommit } from "./mod.pluginCommit";
import { resolveInstalled } from "./mod.resolveInstalled";
import { shellQuote } from "./mod.shellQuote";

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
    const command = pluginArgv(plugin, name, args);
    if ("error" in command) { console.error(command.error); return command.code; }
    return await execute(command.argv[0], command.argv.slice(1), command.env);
  } catch (error) {
    console.error(`maw: ${(error as Error).message}`);
    return 1;
  }
}
