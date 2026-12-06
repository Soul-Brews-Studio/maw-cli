import { inventoryPaths } from "./mod.inventoryPaths";
import { disabledPlugins } from "./mod.disabledPlugins";
import { scanInstalledPlugins } from "./mod.scanInstalledPlugins";
import { backendOrder } from "./mod.backendOrder";
import type { InstalledPlugin } from "./types";

// Every installed plugin; of those, the enabled ones that registered as a
// backend (plugin.json backend.verbs); and of those, the ones in use: listed in
// `backends` in maw.config.json, in that order. Registering alone routes
// nothing: a machine keeps answering `maw peek` the way it did until someone
// turns a backend on (maw backend order ...). An unreadable config means none
// in use, never a failed dispatch.
export function backends(): { plugins: InstalledPlugin[]; registered: InstalledPlugin[]; backends: InstalledPlugin[] } {
  const paths = inventoryPaths();
  const plugins = scanInstalledPlugins(paths.plugins, disabledPlugins(paths.config));
  let order: string[] = [];
  try { order = backendOrder(paths.config); } catch { /* none in use */ }
  const registered = plugins.filter(plugin => plugin.cli && plugin.enabled && /^[a-z][a-z0-9-]*$/.test(plugin.command) && plugin.backendVerbs.length > 0);
  const used = order.map(name => registered.find(plugin => plugin.command === name)).filter((plugin): plugin is InstalledPlugin => !!plugin);
  return { plugins, registered, backends: used };
}
