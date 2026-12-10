// The oracle-lookup SDK (#75). Every test runs against a temporary MAW_HOME: never the user's registry or config.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as sdk from "../src/sdk";
import { readOracleRegistry, oracleRegistryPath } from "../src/mod.readOracleRegistry";
import { resolveOracle } from "../src/mod.resolveOracle";

const root = mkdtempSync(join(tmpdir(), "maw-sdk-test-"));
const home = join(root, "maw");
process.env.MAW_HOME = home;
delete process.env.MAW_CONFIG_DIR;
const cli = join(import.meta.dir, "..", "src", "cli.ts");

const row = (name: string, org: string, repo: string, local_path = "") => ({ name, org, repo, local_path });
const ODIN = [
  row("odin", "Soul-Brews-Studio", "odin-oracle", "/c/sbs-odin"),
  row("odin", "laris-co", "odin-oracle", "/c/laris-odin"),
];
function registry(rows: object[]) {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "oracles.json"), JSON.stringify({ oracles: rows }));
}
function config(value: object) {
  mkdirSync(join(home, "config"), { recursive: true });
  writeFileSync(join(home, "config", "maw.config.json"), JSON.stringify(value));
}
function maw(...args: string[]) {
  const r = Bun.spawnSync([process.execPath, cli, ...args], { env: { ...process.env, MAW_HOME: home }, stdout: "pipe", stderr: "pipe" });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

beforeEach(() => rmSync(home, { recursive: true, force: true }));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("contract", () => {
  test("SDK_VERSION is a positive integer", () => {
    expect(Number.isInteger(sdk.SDK_VERSION) && sdk.SDK_VERSION >= 1).toBe(true);
  });
  test("sdk.ts imports node built-ins only, never the CLI or a mod file", () => {
    const source = readFileSync(join(import.meta.dir, "..", "src", "sdk.ts"), "utf8");
    const imports = [...source.matchAll(/^\s*import\s[^;]*?from\s+"([^"]+)"/gm)].map(m => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const spec of imports) expect(spec).toMatch(/^node:/);
  });
  test("package.json exports ./sdk", async () => {
    const pkg = await Bun.file(join(import.meta.dir, "..", "..", "..", "package.json")).json();
    expect(pkg.exports["./sdk"]).toBe("./src/js/src/sdk.ts");
  });
});

describe("readRegistry", () => {
  test("missing registry is empty", () => {
    expect(sdk.readRegistry()).toEqual([]);
  });
  test("reads the MAW_HOME registry", () => {
    registry([row("a", "o", "a-oracle", "/a")]);
    expect(sdk.registryPath()).toBe(join(home, "oracles.json"));
    expect(sdk.readRegistry()).toEqual([{ name: "a", org: "o", repo: "a-oracle", localPath: "/a" }]);
  });
  test("one row per org/repo without case, the row with a checkout wins, order kept", () => {
    registry([
      row("x", "Acmeproject", "x-oracle"),
      row("y", "acme", "y-oracle", "/y"),
      row("x", "acmeproject", "X-Oracle", "/x"),
      row("x", "acmeproject", "x-oracle", "/x2"),
    ]);
    expect(sdk.readRegistry().map(o => [o.org, o.localPath])).toEqual([["acmeproject", "/x"], ["acme", "/y"]]);
    expect(sdk.readRegistryRows()).toHaveLength(4);
  });
  test("rows without org/repo are never merged", () => {
    expect(sdk.oneRowPerRepo([
      { name: "a", org: "", repo: "", localPath: "" },
      { name: "b", org: "", repo: "", localPath: "" },
    ])).toHaveLength(2);
  });
  test("an unreadable registry throws", () => {
    mkdirSync(home, { recursive: true });
    writeFileSync(join(home, "oracles.json"), "{nope");
    expect(() => sdk.readRegistry()).toThrow(/cannot read oracle registry/);
  });
  test("an explicit path wins", () => {
    const other = join(root, "other.json");
    writeFileSync(other, JSON.stringify({ oracles: [row("z", "o", "z")] }));
    expect(sdk.readRegistry({ path: other }).map(o => o.name)).toEqual(["z"]);
  });
});

describe("locate", () => {
  test("tiers: name, slug, prefix, substring", () => {
    registry([row("alpha", "acme", "alpha-oracle"), row("alphabet", "acme", "alphabet-oracle"), row("zeta", "acme", "zeta-oracle")]);
    expect(sdk.locate("alpha")).toMatchObject({ kind: "found", how: "name", oracle: { name: "alpha" } });
    expect(sdk.locate("ACME/alphabet-oracle")).toMatchObject({ kind: "found", how: "slug", oracle: { name: "alphabet" } });
    expect(sdk.locate("alphab")).toMatchObject({ kind: "found", how: "prefix", oracle: { name: "alphabet" } });
    expect(sdk.locate("bet")).toMatchObject({ kind: "found", how: "substring", oracle: { name: "alphabet" } });
    expect(sdk.locate("alp")).toMatchObject({ kind: "ambiguous", how: "prefix" });
    expect(sdk.locate("nothing")).toEqual({ kind: "none" });
    expect(sdk.locate("")).toEqual({ kind: "none" });
  });
  test("a name in several orgs is ambiguous with no preference", () => {
    registry(ODIN);
    const r = sdk.locate("odin");
    expect(r.kind).toBe("ambiguous");
    if (r.kind === "ambiguous") expect(r.candidates.map(c => c.org)).toEqual(["Soul-Brews-Studio", "laris-co"]);
  });
  test("prefer: the first preferred org with a match is the only org used", () => {
    registry(ODIN);
    const r = sdk.locate("odin", { prefer: ["nobody", "LARIS-CO", "Soul-Brews-Studio"] });
    expect(r).toMatchObject({ kind: "found", how: "name", org: "laris-co", oracle: { localPath: "/c/laris-odin" } });
    if (r.kind === "found") expect(r.passedOver?.map(o => o.org)).toEqual(["Soul-Brews-Studio"]);
  });
  test("prefer with no matching org keeps every match", () => {
    registry(ODIN);
    expect(sdk.locate("odin", { prefer: ["nobody"] })).toMatchObject({ kind: "ambiguous" });
  });
  test("prefer narrowing to one org with several matches stays ambiguous, naming the org", () => {
    registry([...ODIN, row("odin", "laris-co", "odin-two", "/c/odin-two")]);
    const r = sdk.locate("odin", { prefer: ["laris-co"] });
    expect(r).toMatchObject({ kind: "ambiguous", org: "laris-co" });
    if (r.kind === "ambiguous") expect(r.candidates).toHaveLength(2);
  });
  test("a unique match is found whatever the preference", () => {
    registry([row("solo", "Soul-Brews-Studio", "solo-oracle", "/s")]);
    expect(sdk.locate("solo", { prefer: ["laris-co"] })).toMatchObject({ kind: "found", oracle: { org: "Soul-Brews-Studio" } });
  });
  test("the saved maw config locatePrefer is the default; prefer: [] turns it off", () => {
    registry(ODIN);
    config({ locatePrefer: ["laris-co", "not an org"], other: 1 });
    expect(sdk.savedPrefer()).toEqual(["laris-co"]);
    expect(sdk.locate("odin")).toMatchObject({ kind: "found", org: "laris-co" });
    expect(sdk.locate("odin", { prefer: [] })).toMatchObject({ kind: "ambiguous" });
  });
  test("a case-duplicate org/repo is one oracle, not ambiguous (purrbot #86)", () => {
    registry([row("acme", "Acmeproject", "acme-oracle"), row("acme", "acmeproject", "acme-oracle", "/c/acme")]);
    expect(sdk.locate("acme")).toMatchObject({ kind: "found", oracle: { localPath: "/c/acme" } });
  });
  test("given rows are searched instead of the registry, deduplicated the same way", () => {
    const rows = [{ name: "q", org: "A", repo: "q", localPath: "" }, { name: "q", org: "a", repo: "Q", localPath: "/q" }];
    expect(sdk.locate("q", { oracles: rows, prefer: [] })).toMatchObject({ kind: "found", oracle: { localPath: "/q" } });
  });
});

describe("old mod files keep working (purrbot released before the SDK)", () => {
  test("readOracleRegistry returns raw rows; resolveOracle ignores preference", () => {
    registry(ODIN);
    config({ locatePrefer: ["laris-co"] });
    expect(oracleRegistryPath()).toBe(join(home, "oracles.json"));
    expect(readOracleRegistry()).toHaveLength(2);
    expect(resolveOracle(readOracleRegistry(), "odin").kind).toBe("ambiguous");
  });
});

describe("maw locate uses the SDK", () => {
  test("ambiguous without a preference, exit 1", () => {
    registry(ODIN);
    const r = maw("locate", "odin");
    expect(r.code).toBe(1);
    expect(r.err).toContain("matches 2 oracles");
  });
  test("--prefer saves to maw config and locates; later lookups use it", () => {
    registry(ODIN);
    config({ defaultPlugin: "keep-me" });
    const saved = maw("locate", "odin", "--prefer", "laris-co", "--path");
    expect(saved.code).toBe(0);
    expect(saved.out.trim()).toBe("/c/laris-odin");
    const file = JSON.parse(readFileSync(join(home, "config", "maw.config.json"), "utf8"));
    expect(file).toEqual({ defaultPlugin: "keep-me", locatePrefer: ["laris-co"] });
    const json = maw("locate", "odin", "--json");
    expect(json.code).toBe(0);
    expect(JSON.parse(json.out)).toEqual({
      name: "odin", org: "laris-co", repo: "odin-oracle", local_path: "/c/laris-odin", how: "name",
      passed_over: ["Soul-Brews-Studio/odin-oracle"],
    });
    expect(json.err).toContain("laris-co first, not Soul-Brews-Studio/odin-oracle");
  });
  test("--prefer none clears; --prefer alone with no name only saves", () => {
    registry(ODIN);
    expect(maw("locate", "--prefer", "laris-co").code).toBe(0);
    expect(sdk.savedPrefer()).toEqual(["laris-co"]);
    expect(maw("locate", "--prefer", "none").code).toBe(0);
    expect(sdk.savedPrefer()).toEqual([]);
    expect(maw("locate", "odin").code).toBe(1);
  });
  test("bad --prefer values are usage errors", () => {
    for (const bad of [["--prefer"], ["--prefer", "a b"], ["--prefer", "none,laris-co"], ["--prefer", ""]]) {
      expect(maw("locate", "odin", ...bad).code).toBe(2);
    }
  });
  test("a broken config does not stop a lookup", () => {
    registry([row("solo", "o", "solo-oracle", "/s")]);
    mkdirSync(join(home, "config"), { recursive: true });
    writeFileSync(join(home, "config", "maw.config.json"), "{broken");
    const r = maw("locate", "solo", "--path");
    expect(r.code).toBe(0);
    expect(r.out.trim()).toBe("/s");
    expect(r.err).toContain("locating without preferred orgs");
  });
});
