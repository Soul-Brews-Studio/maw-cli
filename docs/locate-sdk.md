# Oracle-lookup SDK (`maw-cli/sdk`)

`maw locate` turns a name into a registered oracle. The same code is an importable
SDK, so other tools (purrbot, `maw purr`) give the same answer without spawning
`maw locate --json` or importing maw-cli's internal `mod.*.ts` files (#75).

- File: `src/js/src/sdk.ts`, beside `cli.ts`.
- Package export: `"exports": { "./sdk": "./src/js/src/sdk.ts" }` in the root `package.json`.
- Pure: `node:fs`, `node:os` and `node:path` only. It never imports the CLI, never
  writes and never spawns.

```ts
import { SDK_VERSION, locate } from "maw-cli/sdk";
// or, found from the maw on PATH: join(dirname(realpathSync(Bun.which("maw"))), "sdk.ts")

if (SDK_VERSION !== 1) throw new Error("unsupported maw-cli SDK");
const r = locate("odin");                 // reads the registry and the saved preferred orgs
const s = locate("odin", { prefer: [] }); // ignore the saved orgs
```

## Contract (SDK_VERSION 1)

`SDK_VERSION` goes up only on a breaking change to an export below. New exports
and new optional fields keep it.

| Export | What it does |
|---|---|
| `type Oracle` | `{ name, org, repo, localPath }`; `localPath` is `""` when there is no checkout |
| `type LocateResult` | `found {oracle, how, org?, passedOver?}`, `none`, or `ambiguous {candidates, how, org?}` |
| `readRegistry({path?})` | the registry with **one row per org/repo**, compared without case; the row with a checkout wins |
| `readRegistryRows(path?)` | every row as written (what the old `readOracleRegistry` returns) |
| `locate(name, {prefer?, oracles?, path?, configDir?})` | the answer `maw locate` gives |
| `resolve(oracles, name, prefer?)` | the same over given rows, no file reads |
| `preferOrgs(matches, prefer)` | the preferred-org rule on its own |
| `savedPrefer(configDir?)` | the saved preferred orgs |
| `registryPath()`, `configDir()` | where maw reads from (`MAW_HOME`, `MAW_CONFIG_DIR`, `XDG_CONFIG_HOME`, `~`) |

Matching tiers, first tier with a match wins, all without case: exact name,
`org/repo` slug, name prefix, name substring.

**Preferred orgs.** When a tier matches oracles in several orgs, the preferred
orgs decide in order: the first of them with a match is the only org used, and the
other orgs' matches are dropped (`passedOver`). One match left: `found`. Several in
that org: `ambiguous` with `org` set. No preferred org matches: every match stays.
A unique match is found whatever the preference, and a full `org/repo` always
reaches an oracle outside the preferred orgs.

## Saved preference

Stored as `locatePrefer` (a list of GitHub orgs) in `maw.config.json` in maw's
config directory, the same file `maw default` and `maw backend` write.

```sh
maw locate --prefer laris-co           # save; laris-co wins a name in several orgs
maw locate odin --prefer laris-co      # save, then locate
maw locate --prefer laris-co,acme      # in order
maw locate --prefer none               # clear
```

`locate()` uses the saved list when no `prefer` is passed. A caller with its own
saved list (purrbot's `cli.json` `prefer`) passes it as `locate(name, {prefer})`.
An unreadable config does not stop `maw locate`: it warns and locates without
preferred orgs. `locate()` itself throws, so a caller can decide.

`maw locate --json` adds `how` and, when orgs were passed over, `passed_over`
(`org/repo` strings) to the existing `name`, `org`, `repo`, `local_path`.

## Compatibility

`mod.readOracleRegistry.ts` and `mod.resolveOracle.ts` stay, re-exporting from the
SDK with their old behaviour (raw rows; no preferred orgs), so a tool released
before the SDK keeps working.

Tests: `just js test` (`bun test` in `src/js`, always under a temporary `MAW_HOME`).
