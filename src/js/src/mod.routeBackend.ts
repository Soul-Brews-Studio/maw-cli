import { backends } from "./mod.backends";
import { askBackend } from "./mod.askBackend";
import { executeInstalled } from "./mod.executeInstalled";
import { shellQuote } from "./mod.shellQuote";

// Verbs whose first plain argument names something that already exists, so the
// backends can be asked which of them has it.
const TARGETED = ["hey", "peek", "kill", "attach"];
// Read-only verbs that every backend declaring them answers in turn.
const EVERY = ["ls", "resolve"];

// The contract shape of one row: an object with a non-empty string id and a string name.
const rows = (value: unknown): Record<string, unknown>[] | undefined =>
  Array.isArray(value) && value.every(row => row && typeof row === "object" && !Array.isArray(row)
    && typeof row.id === "string" && row.id !== "" && typeof row.name === "string") ? value : undefined;
const matchesOf = (value: unknown) => rows(value && typeof value === "object" ? (value as Record<string, unknown>).matches : undefined);

// A verb that installed backends declared (#68). Undefined means this is not a
// backend verb here and dispatch goes on as before: a plugin command of that
// name wins, and so does the case where no backend declares it.
//   one backend declares it        -> that backend runs
//   several, verb takes a target   -> the target must be the first argument;
//                                     each is asked `resolve <target> --json`;
//                                     one hit runs, anything else is refused
//   several, `ls` or `resolve`     -> every one runs, in order; with --json
//                                     the answers are merged into one
//   several, anything else         -> the first in order
export async function routeBackend(verb: string, args: string[]): Promise<number | undefined> {
  if (!/^[a-z][a-z0-9-]*$/.test(verb)) return;
  let found: ReturnType<typeof backends>;
  try { found = backends(); } catch { return; }
  if (found.plugins.some(plugin => plugin.cli && plugin.command === verb)) return;
  const able = found.backends.filter(plugin => plugin.backendVerbs.includes(verb));
  if (able.length === 0) return;
  const direct = (name: string) => `  ${["maw", name, verb, ...args.map(shellQuote)].join(" ")}`;
  const byName = (names: string[]) => `Run one by name:\n${names.map(direct).join("\n")}`;
  const all = able.map(plugin => plugin.command);
  if (able.length === 1) return await executeInstalled(able[0].command, [verb, ...args]);

  if (EVERY.includes(verb)) {
    if (args.includes("--json")) {
      const merged: Record<string, unknown>[] = [];
      for (const plugin of able) {
        const answer = await askBackend(plugin, [verb, ...args]);
        const list = "value" in answer ? (verb === "ls" ? rows(answer.value) : matchesOf(answer.value)) : undefined;
        if (!list) {
          console.error(`maw: backend ${plugin.command} did not answer ${verb} --json (${"error" in answer ? answer.error : "not the contract shape"}); nothing printed.\n${byName(all)}`);
          return 1;
        }
        for (const row of list) merged.push({ ...row, backend: plugin.command });
      }
      console.log(JSON.stringify(verb === "ls" ? merged : { matches: merged }));
      return 0;
    }
    let worst = 0;
    for (const plugin of able) {
      console.log(`== ${plugin.command} ==`);
      const code = (await executeInstalled(plugin.command, [verb, ...args])) ?? 126;
      if (code !== 0 && worst === 0) worst = code;
    }
    return worst;
  }

  if (!TARGETED.includes(verb)) return await executeInstalled(able[0].command, [verb, ...args]);

  // Which word is the target cannot be known from argv in general (a flag may
  // take a value), so with several backends it has to come first.
  const target = args[0];
  if (target === undefined || target.startsWith("-")) {
    console.error(`maw: ${able.length} backends do ${verb} (${all.join(", ")}); put the target first (maw ${verb} <target> ...) so they can be asked, or run one by name:\n${all.map(direct).join("\n")}`);
    return 2;
  }
  const hits: string[] = [], silent: string[] = [];
  for (const plugin of able) {
    if (!plugin.backendVerbs.includes("resolve")) { silent.push(`${plugin.command}: does not declare resolve`); continue; }
    const answer = await askBackend(plugin, ["resolve", target, "--json"]);
    const matches = "value" in answer ? matchesOf(answer.value) : undefined;
    if (!matches) { silent.push(`${plugin.command}: ${"error" in answer ? answer.error : "answer has no matches list"}`); continue; }
    if (matches.length > 0) hits.push(plugin.command);
  }
  // A backend that could not say whether it has the target might have it too:
  // acting on another one would be a guess.
  if (silent.length) {
    console.error(`maw: cannot tell which backend has ${JSON.stringify(target)}; nothing ran.\n${silent.map(line => `  ${line}`).join("\n")}\n${byName(all)}`);
    return 1;
  }
  if (hits.length > 1) {
    console.error(`maw: ${JSON.stringify(target)} is on ${hits.length} backends (${hits.join(", ")}); none runs. ${byName(hits)}`);
    return 2;
  }
  if (hits.length === 0) {
    console.error(`maw: no backend has ${JSON.stringify(target)} (asked ${all.join(", ")}); nothing ran. ${byName(all)}`);
    return 1;
  }
  return await executeInstalled(hits[0], [verb, ...args]);
}
