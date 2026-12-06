import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { findBun } from "./mod.findBun";
import type { InstalledPlugin } from "./types";

// Two plugin shapes exist in the wild. Script-style plugins do their work at
// import time; SDK-style ones export a handler and do nothing until it is
// called. Running the latter as a script silently produces no output, so the
// shape has to be decided before anything executes — inspecting by importing
// would fire the script-style side effects twice.
function isSdkStylePlugin(source: string): boolean {
  return /^\s*export\s+default\s+(async\s+)?function/m.test(source)
    || /^\s*export\s+default\s+[A-Za-z_$][\w$]*\s*;?\s*$/m.test(source)
    // A factory call, as in `export default createOracleHandler();` (#64).
    || /^\s*export\s+default\s+[A-Za-z_$][\w$]*\s*\([^\n]*\)\s*;?\s*$/m.test(source)
    || /^\s*export\s+(async\s+)?function\s+handler\b/m.test(source)
    || /^\s*export\s+const\s+handler\s*[:=]/m.test(source);
}

// The process that runs an installed plugin: Bun on its entry, or Bun on the
// handler host for a plugin that exports a handler. `matched` is the verb the
// user typed. Nothing is started here.
export function pluginArgv(plugin: InstalledPlugin, matched: string, args: string[]):
  { argv: string[]; env?: Record<string, string> } | { error: string; code: number } {
  if (!plugin.entry || plugin.missing) return { error: `maw: plugin ${plugin.name} entry is missing or not a regular file`, code: 126 };
  const bun = findBun();
  if (!bun) return { error: "TS/JS plugin requires prebuilt WASM artifact; no maw-js/Bun fallback", code: 2 };
  let sdkStyle = false;
  try { sdkStyle = isSdkStylePlugin(readFileSync(plugin.entry, "utf8")); } catch { /* unreadable: run as a script */ }
  if (!sdkStyle) return { argv: [bun, plugin.entry, ...args] };

  // From source the host is plugin-host.ts; `just js build` emits plugin-host.js
  // beside the bundle, which has no .ts file to find.
  const here = dirname(fileURLToPath(import.meta.url));
  const host = [join(here, "plugin-host.ts"), join(here, "plugin-host.js")].find(path => existsSync(path));
  if (!host) return { error: `maw: plugin ${plugin.name} exports a handler, and the handler host is missing beside ${here}`, code: 126 };
  return { argv: [bun, host, plugin.entry, ...args], env: { MAW_MATCHED_NAME: matched, MAW_PLUGIN_DIR: plugin.dir } };
}
