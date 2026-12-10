// maw-cli's oracle-lookup SDK: the one place a name becomes an oracle (#75).
//
// `maw locate` runs this, and other tools (purrbot, `maw purr`) import it instead of reaching into maw-cli's
// internal mod.*.ts files or spawning `maw locate --json`, so every tool gives the same answer for a name.
//
//   import { SDK_VERSION, locate } from "maw-cli/sdk";   // or the file beside cli.ts: …/src/js/src/sdk.ts
//   const r = locate("odin");                            // { kind: "found", oracle, how, passedOver? } | none | ambiguous
//
// Pure: node:fs, node:os and node:path only. It never imports the CLI, never writes, never spawns.
// SDK_VERSION goes up only on a breaking change to an export below; additions keep it.

import { closeSync, fstatSync, openSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve as resolvePath } from "node:path";

export const SDK_VERSION = 1;

/** One registered oracle. `localPath` is "" when this machine has no checkout. */
export type Oracle = { name: string; org: string; repo: string; localPath: string };

/** Which tier matched: the exact name, the org/repo slug, a name prefix, or a name substring (first tier with a match wins). */
export type How = "name" | "slug" | "prefix" | "substring";

export type LocateResult =
  /** passedOver: matches in other orgs dropped by the preferred orgs; org: the preferred org that decided. */
  | { kind: "found"; oracle: Oracle; how: How; org?: string; passedOver?: Oracle[] }
  | { kind: "none" }
  /** org is set when the preferred orgs narrowed the candidates to one org that still has several. */
  | { kind: "ambiguous"; candidates: Oracle[]; how: How; org?: string };

export type RegistryOptions = {
  /** The registry file; default `$MAW_HOME/oracles.json`, else `~/.maw/oracles.json`. */
  path?: string;
};

export type LocateOptions = RegistryOptions & {
  /** Orgs that win, in order, when a name matches oracles in several orgs. Default: maw config `locatePrefer`. [] = none. */
  prefer?: readonly string[];
  /** Search these rows instead of reading the registry (they are deduplicated the same way). */
  oracles?: readonly Oracle[];
  /** maw's config directory, for the default `prefer`; default as maw resolves it (MAW_HOME, MAW_CONFIG_DIR, XDG_CONFIG_HOME). */
  configDir?: string;
};

const MAX_BYTES = 4194304;
const MAX_ENTRIES = 4096;
const MAX_CONFIG_BYTES = 1048576;
export const CONFIG_FILE = "maw.config.json";
export const PREFER_KEY = "locatePrefer";

const printable = (path: string) =>
  path.replace(/[\u0000-\u001f\u007f-\u009f]/g, c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

function readBounded(path: string, max: number): Buffer {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > max) throw new Error("not a file or too big");
  const fd = openSync(path, "r");
  try {
    if (!fstatSync(fd).isFile()) throw new Error("not a file");
    const buffer = Buffer.alloc(Math.min(stat.size + 1, max + 1));
    let size = 0;
    while (size < buffer.length) {
      const count = readSync(fd, buffer, size, buffer.length - size, null);
      if (!count) break;
      size += count;
    }
    if (size > max) throw new Error("too big");
    return buffer.subarray(0, size);
  } finally { closeSync(fd); }
}

const decode = (data: Buffer): unknown => JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data));

export function registryPath(): string {
  const home = process.env.MAW_HOME;
  return home ? join(home, "oracles.json") : join(homedir(), ".maw", "oracles.json");
}

/** Every row of the registry as written, in file order. A missing file is an empty registry; an unreadable one throws. */
export function readRegistryRows(path = registryPath()): Oracle[] {
  let value: unknown;
  try { value = decode(readBounded(path, MAX_BYTES)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`cannot read oracle registry: ${printable(path)}`);
  }
  const oracles = (value as { oracles?: unknown })?.oracles;
  if (!Array.isArray(oracles)) throw new Error(`cannot read oracle registry: ${printable(path)}`);
  if (oracles.length > MAX_ENTRIES) throw new Error(`oracle registry exceeds ${MAX_ENTRIES} entries: ${printable(path)}`);
  const result: Oracle[] = [];
  for (const entry of oracles) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const { name, org, repo, local_path } = entry as Record<string, unknown>;
    if (typeof name !== "string" || !name) continue;
    result.push({
      name,
      org: typeof org === "string" ? org : "",
      repo: typeof repo === "string" ? repo : "",
      localPath: typeof local_path === "string" ? local_path : "",
    });
  }
  return result;
}

/**
 * One row per org/repo, compared without case. GitHub and a case-insensitive disk treat "Acme/x" and "acme/x" as one
 * repo: a clone found under one case and a `maw bud` fleet entry written with another are the same oracle, and the row
 * with a checkout is kept (purrbot #86). Rows without an org/repo are never merged. Order is kept.
 */
export function oneRowPerRepo(rows: readonly Oracle[]): Oracle[] {
  const at = new Map<string, number>();
  const out: Oracle[] = [];
  for (const row of rows) {
    if (!row.org || !row.repo) { out.push(row); continue; }
    const key = `${row.org}/${row.repo}`.toLowerCase();
    const index = at.get(key);
    if (index === undefined) at.set(key, out.push(row) - 1);
    else if (!out[index]!.localPath && row.localPath) out[index] = row;
  }
  return out;
}

/** The registry with one row per org/repo (see oneRowPerRepo). */
export function readRegistry(opts: RegistryOptions = {}): Oracle[] {
  return oneRowPerRepo(readRegistryRows(opts.path));
}

/** maw's config directory, resolved as maw does; "" when HOME and every override are unset. */
export function configDir(): string {
  const e = process.env, home = e.HOME || e.USERPROFILE || "";
  if (e.MAW_HOME) return resolvePath(e.MAW_HOME, "config");
  if (e.MAW_CONFIG_DIR) return resolvePath(e.MAW_CONFIG_DIR);
  if (e.XDG_CONFIG_HOME) return resolvePath(e.XDG_CONFIG_HOME, "maw");
  return home ? resolvePath(home, ".config", "maw") : "";
}

/** A GitHub org name; "none" is not one (it clears the saved list). */
export const isOrg = (value: string) => /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(value) && value.toLowerCase() !== "none";

/**
 * The saved preferred orgs: `locatePrefer` in maw.config.json, a list of GitHub orgs. Missing file or key: [].
 * An unreadable config throws; entries that are not org names are skipped.
 */
export function savedPrefer(dir = configDir()): string[] {
  if (!dir) return [];
  const path = join(dir, CONFIG_FILE);
  let value: unknown;
  try { value = decode(readBounded(path, MAX_CONFIG_BYTES)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error(`cannot read maw config: ${printable(path)}`);
  }
  const list = value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>)[PREFER_KEY] : undefined;
  if (!Array.isArray(list)) return [];
  return [...new Set(list.filter((org): org is string => typeof org === "string" && isOrg(org)))];
}

/**
 * Matches in several orgs: the first preferred org (in order, without case) that has a match is the only org kept, and
 * the others are dropped. No preferred org has a match: everything is kept.
 */
export function preferOrgs<T extends { org: string }>(matches: readonly T[], prefer: readonly string[]): { kept: T[]; org?: string; dropped: T[] } {
  for (const want of prefer) {
    const kept = matches.filter(match => match.org.toLowerCase() === want.toLowerCase());
    if (kept.length) return { kept, org: kept[0]!.org, dropped: matches.filter(match => !kept.includes(match)) };
  }
  return { kept: [...matches], dropped: [] };
}

const slugOf = (oracle: Oracle) => oracle.org && oracle.repo ? `${oracle.org}/${oracle.repo}` : "";

const TIERS: [How, (oracle: Oracle, wanted: string) => boolean][] = [
  ["name", (o, w) => o.name.toLowerCase() === w],
  ["slug", (o, w) => slugOf(o).toLowerCase() === w],
  ["prefix", (o, w) => o.name.toLowerCase().startsWith(w)],
  ["substring", (o, w) => o.name.toLowerCase().includes(w)],
];

/** Resolve a name against given rows, as given (no dedupe, no config read). The first tier with a match decides. */
export function resolve(oracles: readonly Oracle[], name: string, prefer: readonly string[] = []): LocateResult {
  const wanted = name.toLowerCase();
  if (!wanted) return { kind: "none" };
  for (const [how, test] of TIERS) {
    const matches = oracles.filter(oracle => test(oracle, wanted));
    if (!matches.length) continue;
    if (matches.length === 1) return { kind: "found", oracle: matches[0]!, how };
    const { kept, org, dropped } = preferOrgs(matches, prefer);
    if (kept.length === 1) return { kind: "found", oracle: kept[0]!, how, org, passedOver: dropped };
    return org ? { kind: "ambiguous", candidates: kept, how, org } : { kind: "ambiguous", candidates: kept, how };
  }
  return { kind: "none" };
}

/**
 * Find an oracle by name (or org/repo), the answer `maw locate` gives. Reads the registry (one row per org/repo) unless
 * `oracles` is given, and the saved preferred orgs unless `prefer` is given. Throws when the registry or config cannot be read.
 */
export function locate(name: string, opts: LocateOptions = {}): LocateResult {
  const oracles = opts.oracles ? oneRowPerRepo(opts.oracles) : readRegistry(opts);
  const prefer = opts.prefer ?? savedPrefer(opts.configDir);
  return resolve(oracles, name, prefer);
}
