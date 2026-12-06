import { mkdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPluginJson } from "./mod.readPluginJson";
import { safePath } from "./mod.safePath";

const FILE = "maw.config.json";

// The order backends are asked in: `backends` in maw.config.json, a list of
// plugin commands. Passing `write` (a list, or null to remove the key) stores
// it first, preserving every other key and replacing the file atomically.
export function backendOrder(config: string, write?: string[] | null): string[] {
  const path = join(config, FILE);
  if (write !== undefined) {
    let current: Record<string, unknown> = {};
    try { current = readPluginJson(path) ?? {}; }
    catch { throw new Error(`refusing to overwrite unreadable config: ${safePath(path)}`); }
    if (write === null) delete current.backends; else current.backends = write;
    mkdirSync(config, { recursive: true });
    const temporary = `${path}.${process.pid}.tmp`;
    // A config someone made private stays private.
    let mode = 0o644;
    try { mode = statSync(path).mode & 0o777; } catch { /* new file */ }
    writeFileSync(temporary, `${JSON.stringify(current, null, 2)}\n`, { mode });
    try { renameSync(temporary, path); }
    catch (error) { try { unlinkSync(temporary); } catch { /* nothing left */ } throw error; }
  }
  const value = readPluginJson(path)?.backends;
  return Array.isArray(value) ? [...new Set(value.filter((name): name is string => typeof name === "string" && !!name))] : [];
}
