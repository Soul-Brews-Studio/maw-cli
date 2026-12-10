import { mkdirSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fail } from "./mod.fail";
import { readPluginJson } from "./mod.readPluginJson";
import { safePath } from "./mod.safePath";
import { CONFIG_FILE, PREFER_KEY, configDir, isOrg, locate as locateOracle, readRegistry, savedPrefer, type LocateResult, type Oracle } from "./sdk";

export const LOCATE_USAGE = "usage: maw locate <oracle> [--path | --json] [--no-remote] [--prefer ORG[,ORG...]|none]";
const USAGE = LOCATE_USAGE;

// --prefer's value: GitHub orgs split on commas, each once; "none" alone clears the list. null = not valid.
function parsePrefer(value: string): string[] | null {
  const orgs = [...new Set(value.split(",").map(part => part.trim()).filter(Boolean))];
  if (orgs.some(org => org.toLowerCase() === "none")) return orgs.length === 1 ? [] : null;
  return orgs.length && orgs.every(isOrg) ? orgs : null;
}

// Stores locatePrefer in maw.config.json (removed when empty), preserving every other key, atomically.
function savePrefer(dir: string, prefer: string[]): string {
  const path = join(dir, CONFIG_FILE);
  let current: Record<string, unknown> = {};
  try { current = readPluginJson(path) ?? {}; }
  catch { throw new Error(`refusing to overwrite unreadable config: ${safePath(path)}`); }
  if (prefer.length) current[PREFER_KEY] = prefer; else delete current[PREFER_KEY];
  mkdirSync(dir, { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  let mode = 0o644;
  try { mode = statSync(path).mode & 0o777; } catch { /* new file */ }
  writeFileSync(temporary, `${JSON.stringify(current, null, 2)}\n`, { mode });
  try { renameSync(temporary, path); }
  catch (error) { try { unlinkSync(temporary); } catch { /* nothing left */ } throw error; }
  return path;
}

const slug = (oracle: { org: string; repo: string }) => `${oracle.org}/${oracle.repo}`;

export function locate(args: string[]): number {
  let target = "";
  let path = false;
  let json = false;
  let preferArg: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]!;
    if (argument === "--path") { if (path) return fail(USAGE); path = true; continue; }
    if (argument === "--json") { if (json) return fail(USAGE); json = true; continue; }
    if (argument === "--no-remote") continue;
    if (argument === "--prefer" || argument.startsWith("--prefer=")) {
      if (preferArg !== undefined) return fail(USAGE);
      preferArg = argument === "--prefer" ? args[++index] : argument.slice("--prefer=".length);
      if (preferArg === undefined) return fail(`--prefer needs GitHub orgs, comma separated, or none\n${USAGE}`);
      continue;
    }
    if (argument.startsWith("-")) return fail(`unknown option ${argument}\n${USAGE}`);
    if (target) return fail(USAGE);
    target = argument;
  }
  if ((!target && preferArg === undefined) || (path && json) || (!target && (path || json))) return fail(USAGE);

  const dir = configDir();
  let prefer: string[] = [];
  if (preferArg !== undefined) {
    // --prefer saves the orgs that win when a name matches oracles in several orgs, then locates the name if one was given
    const parsed = parsePrefer(preferArg);
    if (!parsed) return fail(`--prefer takes GitHub orgs, comma separated, or none: ${safePath(preferArg)}\n${USAGE}`);
    if (!dir) { console.error("maw: HOME is not set; cannot save --prefer"); return 1; }
    let file: string;
    try { file = savePrefer(dir, parsed); }
    catch (error) { console.error(`maw: ${(error as Error).message}`); return 1; }
    console.error(parsed.length
      ? `maw: prefer ${parsed.join(", ")} first when a name matches oracles in several orgs (${safePath(file)})`
      : `maw: prefer none, every match is listed again (${safePath(file)})`);
    if (!target) return 0;
    prefer = parsed;
  } else {
    // A broken config must not stop a lookup: say so and locate without preferred orgs.
    try { prefer = savedPrefer(dir); }
    catch (error) { console.error(`maw: ${(error as Error).message}; locating without preferred orgs`); }
  }

  let oracles: Oracle[];
  try { oracles = readRegistry(); }
  catch (error) { console.error(`maw: ${(error as Error).message}`); return 1; }
  const result: LocateResult = locateOracle(target, { oracles, prefer });

  if (result.kind === "ambiguous") {
    const shown = result.candidates.slice(0, 10);
    const width = Math.max(...shown.map(candidate => candidate.name.length));
    console.error(`maw: '${safePath(target)}' matches ${result.candidates.length} oracles${result.org ? ` in ${result.org}` : ""}:`);
    for (const candidate of shown) console.error(`    ${candidate.name.padEnd(width)}  maw locate ${slug(candidate)}`);
    if (result.candidates.length > 10) console.error(`    … ${result.candidates.length - 10} more`);
    return 1;
  }
  if (result.kind === "none") {
    console.error(`maw: oracle '${safePath(target)}' not found in ${oracles.length} registered`);
    return 1;
  }

  const { oracle, passedOver } = result;
  if (passedOver?.length) console.error(`maw: ${safePath(target)}: ${result.org} first, not ${passedOver.map(slug).join(", ")} (maw locate --prefer)`);
  if (json) {
    console.log(JSON.stringify({
      name: oracle.name, org: oracle.org, repo: oracle.repo, local_path: oracle.localPath, how: result.how,
      ...(passedOver?.length ? { passed_over: passedOver.map(slug) } : {}),
    }));
    return 0;
  }
  if (path) {
    if (!oracle.localPath) { console.error(`maw: oracle '${oracle.name}' has no local_path`); return 1; }
    console.log(oracle.localPath);
    return 0;
  }
  console.log(`${oracle.name}\t${slug(oracle)}\t${oracle.localPath || "(no local path)"}`);
  return 0;
}
