import { inventoryPaths } from "./mod.inventoryPaths";
import { disabledPlugins } from "./mod.disabledPlugins";
import { scanInstalledPlugins } from "./mod.scanInstalledPlugins";
import { backendOrder } from "./mod.backendOrder";
import type { InstalledPlugin } from "./types";

// Every installed plugin and, of those, the enabled ones that registered as a
// backend (plugin.json backend.verbs), in the order they are asked: the
// configured `backends` first, then the rest in inventory order. An unreadable
// config means no configured order, never a failed dispatch.
export function backends(): { plugins: InstalledPlugin[]; backends: InstalledPlugin[] } {
  const paths = inventoryPaths();
  const plugins = scanInstalledPlugins(paths.plugins, disabledPlugins(paths.config));
  let order: string[] = [];
  try { order = backendOrder(paths.config); } catch { /* no order */ }
  const rank = (plugin: InstalledPlugin) => { const at = order.indexOf(plugin.command); return at < 0 ? order.length : at; };
  const registered = plugins.filter(plugin => plugin.cli && plugin.enabled && /^[a-z][a-z0-9-]*$/.test(plugin.command) && plugin.backendVerbs.length > 0);
  return { plugins, backends: registered.map((plugin, index) => ({ plugin, index })).sort((a, b) => rank(a.plugin) - rank(b.plugin) || a.index - b.index).map(entry => entry.plugin) };
}
