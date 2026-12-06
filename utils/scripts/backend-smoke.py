#!/usr/bin/env python3
"""Backend plugins (#68): actual processes, fake backends in a temporary plugin root. Bun port only."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

command = sys.argv[1:]
if command[:1] == ["--"]:
    command = command[1:]
if len(command) < 2:
    raise SystemExit("usage: backend-smoke.py -- BUN ENTRY")
command = [str(Path(part).resolve()) for part in command]
bun_dir = str(Path(shutil.which("bun") or command[0]).resolve().parent)

# One fake backend: answers the contract from MAW_FAKE_<NAME> (a JSON list of targets it has),
# and appends every call to the log so the test can see which backend really ran.
ENTRY = """
import { appendFileSync } from "node:fs";
const me = %r, args = process.argv.slice(2), [verb, ...rest] = args;
const has = JSON.parse(process.env["MAW_FAKE_" + me.toUpperCase()] || "[]");
const mode = process.env["MAW_FAKE_MODE_" + me.toUpperCase()] || "";
appendFileSync(process.env.MAW_FAKE_LOG, JSON.stringify({ me, args, contract: process.env.MAW_BACKEND_CONTRACT || "" }) + "\\n");
if (verb === "resolve" && rest.includes("--json")) {
  if (mode === "fail") process.exit(3);
  if (mode === "garbage") { console.log("not json"); process.exit(0); }
  if (mode === "shape") { console.log(JSON.stringify({ found: true })); process.exit(0); }
  if (mode === "hang") await new Promise(() => setInterval(() => {}, 1000));
  if (mode === "noid") { console.log(JSON.stringify({ matches: has.filter(t => t === rest[0]).map(t => ({ name: t })) })); process.exit(0); }
  if (mode === "nulls") { console.log(JSON.stringify({ matches: [null] })); process.exit(0); }
  if (mode === "big") { console.log(JSON.stringify({ matches: [], pad: "x".repeat(1100000) })); process.exit(0); }
  // A descendant that outlives the backend and keeps its stdout open.
  if (mode === "orphan") Bun.spawn(["sleep", "20"], { stdin: "ignore", stdout: "inherit", stderr: "ignore" }).unref();
  console.log(JSON.stringify({ matches: has.filter(t => t === rest[0]).map(t => ({ id: me + ":" + t, name: t })) }));
} else if (verb === "ls" && rest.includes("--json")) {
  if (mode === "badjson") { console.log("{"); process.exit(0); }
  console.log(JSON.stringify(mode === "badls" ? [{ name: "no id" }] : has.map(t => ({ id: me + ":" + t, name: t }))));
} else if (verb === "ls") {
  for (const t of has) console.log(me + " " + t);
} else console.log("ran:" + me + ":" + args.join(","));
if (mode === "exit5" && verb === "ls") process.exit(5);
"""

checks = 0


def check(condition, label):
    global checks
    checks += 1
    if not condition:
        raise SystemExit(f"backend-smoke: FAIL {label}")


with tempfile.TemporaryDirectory(prefix="maw-backend-") as temporary:
    root = Path(temporary)
    home, plugins, config = [root / name for name in ("home", "plugins", "config")]
    for directory in (home, plugins, config):
        directory.mkdir()
    log = root / "log"
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MAW_", "XDG_"))}
    env.update(HOME=str(home), USERPROFILE=str(home), MAW_PLUGINS_DIR=str(plugins), MAW_CONFIG_DIR=str(config),
               PATH=bun_dir + os.pathsep + "/usr/bin" + os.pathsep + "/bin", MAW_FAKE_LOG=str(log), NO_COLOR="1")

    def plugin(name, verbs=None, aliases=(), **changes):
        directory = plugins / name
        directory.mkdir(exist_ok=True)
        value = dict(name=name, version="1", runtime="bun-dev", target="js", entry="entry.mjs",
                     cli=dict(command=name, interactive=True, aliases=list(aliases)))
        if verbs is not None:
            value["backend"] = dict(verbs=verbs)
        value.update(changes)
        (directory / "plugin.json").write_text(json.dumps(value))
        (directory / "entry.mjs").write_text(ENTRY % name)

    def run(*args, code=0, **extra):
        log.write_text("")
        result = subprocess.run([*command, *args], env={**env, **extra}, stdin=subprocess.DEVNULL,
                                capture_output=True, text=True, timeout=15)
        check(result.returncode == code, f"maw {' '.join(args)}: exit {result.returncode}, wanted {code}\n{result.stdout}{result.stderr}")
        return result.stdout, result.stderr

    def ran():
        return [(entry["me"], entry["args"]) for entry in map(json.loads, log.read_text().splitlines())]

    def contract():
        return [entry["contract"] for entry in map(json.loads, log.read_text().splitlines())]

    # Nothing registered: nothing changes.
    plugin("plain", aliases=["peek"])
    out, _ = run("backend")
    check("no backend installed" in out, "backend ls with none installed")
    check(run("backend", "--json")[0].strip() == "[]", "backend --json with none installed")
    out, _ = run("peek", "x")
    check(out.strip() == "ran:plain:x", "an alias still runs when no backend declares the verb")
    run("hey", "x", code=2)
    check(ran() == [], "an unknown verb runs nothing")
    out, _ = run("--help")
    check("backend" in out, "root help lists backend")
    check(ran() == [], "root help runs no plugin")

    # One backend: it takes its declared verbs, ahead of another plugin's alias; other verbs are untouched.
    plugin("alpha", ["ls", "resolve", "hey", "peek", "wake"])
    # Registered is not in use: until it is turned on, verbs go where they went before.
    out, _ = run("backend")
    check(out.splitlines()[0] == "off  alpha  ls resolve hey peek wake" and "maw backend order alpha" in out, f"a registered backend is listed as off: {out!r}")
    check(ran() == [], "backend ls runs no plugin")
    listed = json.loads(run("backend", "--json")[0])
    check(listed == [dict(name="alpha", plugin="alpha", version="1", verbs=["ls", "resolve", "hey", "peek", "wake"], used=False)], "backend --json row, not in use")
    check(run("peek", "x")[0].strip() == "ran:plain:x", "a backend that is not in use does not take a verb from an alias")
    run("hey", "x", code=2)
    check(ran() == [], "a backend that is not in use does not take an unclaimed verb either")
    check(run("backend", "order", "alpha")[0].strip() == "backend order: alpha", "order turns a backend on")
    check(run("backend")[0].strip() == "1    alpha  ls resolve hey peek wake", "a backend in use shows its place")
    check(json.loads(run("backend", "--json")[0])[0]["used"] is True, "backend --json says it is in use")
    out, _ = run("peek", "x", "--lines", "3")
    check(out.strip() == "ran:alpha:peek,x,--lines,3", "a backend verb goes to the backend, argv kept")
    check(ran() == [("alpha", ["peek", "x", "--lines", "3"])], "one backend: no resolve probe, one run")
    run("kill", "x", code=2)
    check(ran() == [], "a contract verb nobody declares is still unknown")
    out, _ = run("alpha", "anything", "-x")
    check(out.strip() == "ran:alpha:anything,-x", "the backend still answers by its own name")

    # Invalid declarations register nothing.
    plugin("badone", "hey")
    plugin("badtwo", ["HEY", 3, "has space", ""])
    check([row["name"] for row in json.loads(run("backend", "--json")[0])] == ["alpha"], "invalid backend.verbs do not register")
    run("plugin", "ls")
    check(ran() == [], "plugin ls runs no plugin")

    # Two backends.
    plugin("beta", ["ls", "resolve", "hey", "peek", "kill", "attach"])
    check(run("peek", "x")[0].strip() == "ran:alpha:peek,x", "a second backend that is only installed changes nothing")
    run("backend", "order", "alpha", "beta")
    has = dict(MAW_FAKE_ALPHA='["one","both"]', MAW_FAKE_BETA='["two","both"]')
    out, _ = run("hey", "two", "hello there", **has)
    check(out.strip() == "ran:beta:hey,two,hello there", "the backend that has the target runs")
    check(ran() == [("alpha", ["resolve", "two", "--json"]), ("beta", ["resolve", "two", "--json"]), ("beta", ["hey", "two", "hello there"])], "both asked, in order, then one run")
    check(contract() == ["1", "1", ""], "a probe carries MAW_BACKEND_CONTRACT=1, the run itself does not")
    out, _ = run("peek", "one", "--lines", "5", **has)
    check(out.strip() == "ran:alpha:peek,one,--lines,5", "the first argument is the target; flags after it pass through")
    check(ran()[:2] == [("alpha", ["resolve", "one", "--json"]), ("beta", ["resolve", "one", "--json"])], "the probe asks for the first argument")
    # Which later word is the target cannot be known (a flag may take a value): refuse, never guess.
    for args in (["--lines", "5", "one"], ["--from", "one", "two", "hi"], ["--", "-y", "hi"], ["-y"], []):
        _, err = run("hey" if "hi" in args else "peek", *args, code=2, **has)
        check("put the target first" in err and "  maw alpha " in err and "  maw beta " in err, f"target not first is refused: {args}")
        check(ran() == [], f"target not first runs nothing, not even a probe: {args}")
    _, err = run("hey", "both", "it's", code=2, **has)
    check('"both" is on 2 backends (alpha, beta); none runs' in err, "a target on two backends is refused")
    check("  maw alpha hey both 'it'\\''s'" in err and "  maw beta hey both" in err, "the refusal lists runnable commands")
    check(all(args[0] == "resolve" for _, args in ran()), "a refused send runs only resolve")
    _, err = run("hey", "nowhere", "x", code=1, **has)
    check('no backend has "nowhere" (asked alpha, beta); nothing ran' in err and "  maw beta hey nowhere x" in err, "a target nobody has is refused")
    check(all(args[0] == "resolve" for _, args in ran()), "a target nobody has runs only resolve")
    out, _ = run("kill", "one", **has)
    check(out.strip() == "ran:beta:kill,one", "only backends that declare the verb are candidates")
    check(ran() == [("beta", ["kill", "one"])], "a single candidate is not probed")
    out, _ = run("wake", "one", **has)
    check(out.strip() == "ran:alpha:wake,one", "wake goes to the only backend declaring it")

    # A backend that cannot answer resolve stops the action.
    for mode, text in (("fail", "alpha: exit 3"), ("garbage", "alpha: answer is not JSON"), ("shape", "alpha: answer has no matches list"),
                       ("hang", "alpha: no answer within 300 ms"), ("orphan", "alpha: no answer within 300 ms"),
                       ("nulls", "alpha: answer has no matches list"), ("big", "alpha: answer larger than 1 MiB")):
        _, err = run("hey", "two", "x", code=1, MAW_FAKE_MODE_ALPHA=mode, MAW_BACKEND_TIMEOUT_MS="300", **has)
        check('cannot tell which backend has "two"; nothing ran' in err and text in err, f"resolve {mode}: {err!r}")
        check("  maw alpha hey two x" in err and "  maw beta hey two x" in err, f"resolve {mode} lists the direct commands")
        check(all(args[0] == "resolve" for _, args in ran()), f"resolve {mode}: nothing but resolve ran")
    plugin("gamma", ["hey"])
    run("backend", "order", "alpha", "beta", "gamma")
    _, err = run("hey", "two", "x", code=1, **has)
    check("gamma: does not declare resolve" in err, "a candidate without resolve stops a targeted verb")
    shutil.move(str(plugins / "gamma"), str(root / "gamma.off"))
    check(run("hey", "two", "x", **has)[0].strip() == "ran:beta:hey,two,x", "a listed backend that is no longer installed is skipped")
    run("backend", "order", "alpha", "beta")

    # ls and resolve go to every backend, in order; order is configurable.
    out, _ = run("ls", **has)
    check(out.splitlines() == ["== alpha ==", "alpha one", "alpha both", "== beta ==", "beta two", "beta both"], f"ls runs every backend: {out!r}")
    merged = json.loads(run("ls", "--json", **has)[0])
    check(merged == [dict(id="alpha:one", name="one", backend="alpha"), dict(id="alpha:both", name="both", backend="alpha"),
                     dict(id="beta:two", name="two", backend="beta"), dict(id="beta:both", name="both", backend="beta")], f"ls --json is one list, each row naming its backend: {merged}")
    check(contract() == ["1", "1"], "a merged ls --json asks in contract mode")
    run("alpha", "ls", "--json", **has)
    check(contract() == [""], "a backend run by name is not in contract mode")
    merged = json.loads(run("resolve", "both", "--json", **has)[0])
    check(merged == dict(matches=[dict(id="alpha:both", name="both", backend="alpha"), dict(id="beta:both", name="both", backend="beta")]), "resolve --json is one answer")
    out, err = run("ls", "--json", code=1, MAW_FAKE_MODE_BETA="badls", **has)
    check(out == "" and "backend beta did not answer ls --json (not the contract shape)" in err, "ls --json refuses a row without an id")
    out, err = run("resolve", "two", "--json", code=1, MAW_FAKE_MODE_BETA="noid", **has)
    check(out == "" and "backend beta did not answer resolve --json" in err, "resolve --json refuses a match without an id")
    _, err = run("hey", "two", "x", code=1, MAW_FAKE_MODE_BETA="noid", **has)
    check("beta: answer has no matches list" in err, "a probe answer whose match has no id stops a send")
    out, err = run("ls", "--json", code=1, MAW_FAKE_MODE_BETA="badjson", **has)
    check(out == "" and "backend beta did not answer ls --json" in err, "ls --json prints nothing when one backend answers wrongly")
    run("ls", code=5, MAW_FAKE_MODE_ALPHA="exit5", **has)
    check([me for me, _ in ran()] == ["alpha", "beta"], "ls goes on after one backend fails, and reports its exit code")
    _, err = run("backend", "order", "beta", "nope", code=1)
    check('not an installed backend: "nope"' in err, "order refuses an unknown name")
    run("backend", "order", "beta", "beta", code=1)
    check(json.loads((config / "maw.config.json").read_text()) == dict(backends=["alpha", "beta"]), "a refused order writes nothing")
    (config / "maw.config.json").write_text(json.dumps(dict(defaultPlugin="plain", other=[1], backends=["alpha", "beta"])))
    check(run("backend", "order", "beta", "alpha")[0].strip() == "backend order: beta alpha", "order confirms")
    check(json.loads((config / "maw.config.json").read_text()) == dict(defaultPlugin="plain", other=[1], backends=["beta", "alpha"]), "order keeps the other config keys")
    (config / "maw.config.json").chmod(0o600)
    run("backend", "order", "beta", "alpha")
    check((config / "maw.config.json").stat().st_mode & 0o777 == 0o600, "order keeps a private config private")
    check(list(config.glob("*.tmp")) == [], "order leaves no temporary file")
    check([line.split()[:2] for line in run("backend")[0].splitlines()[:2]] == [["1", "beta"], ["2", "alpha"]], "backends are listed in the configured order")
    check(run("wake", "x")[0].strip() == "ran:alpha:wake,x", "a verb only one backend declares ignores the order")
    plugin("omega", ["wake"])
    check(run("wake", "x")[0].strip() == "ran:alpha:wake,x", "a backend that is not in use is not a candidate")
    run("backend", "order", "alpha", "omega", "beta")
    check(run("wake", "x")[0].strip() == "ran:alpha:wake,x", "an untargeted verb goes to the first backend in order")
    run("backend", "order", "omega", "alpha", "beta")
    check(run("wake", "x")[0].strip() == "ran:omega:wake,x", "the configured order decides an untargeted verb")
    check(ran() == [("omega", ["wake", "x"])], "an untargeted verb is not probed")
    shutil.move(str(plugins / "omega"), str(root / "omega.off"))
    run("backend", "order", "beta", "alpha")
    check(run("ls", **has)[0].splitlines()[0] == "== beta ==", "ls follows the configured order")
    check(run("made-up", "y")[0].strip() == "ran:plain:made-up,y", "the default plugin still takes unmatched verbs")
    run("backend", "order", "--clear")
    check(json.loads((config / "maw.config.json").read_text()) == dict(defaultPlugin="plain", other=[1]), "order --clear removes only its key")
    check(run("peek", "x")[0].strip() == "ran:plain:x", "after --clear the alias answers again")
    check(run("hey", "two", **has)[0].strip() == "ran:plain:hey,two", "after --clear an unclaimed verb goes to the default plugin again")
    (config / "maw.config.json").write_text(json.dumps(dict(backends=["alpha", "beta"])))

    # A plugin whose command is the verb wins over backends; a disabled backend is not one.
    plugin("hey")
    check(run("hey", "two", **has)[0].strip() == "ran:hey:two", "a plugin command wins over a backend verb")
    shutil.move(str(plugins / "hey"), str(root / "hey.off"))
    (config / "maw.config.json").write_text(json.dumps(dict(disabledPlugins=["beta"], backends=["alpha", "beta"])))
    check([row["name"] for row in json.loads(run("backend", "--json")[0])] == ["alpha"], "a disabled backend is not listed")
    check(run("hey", "two", "x", **has)[0].strip() == "ran:alpha:hey,two,x", "a disabled backend is not asked")
    check(ran() == [("alpha", ["hey", "two", "x"])], "with one enabled backend left there is no probe")
    (config / "maw.config.json").write_text(json.dumps(dict(backends=["alpha", "beta"])))

    # An unreadable config: one line, no stack trace, nothing written.
    (config / "maw.config.json").write_text("[1]")
    for args in (["backend"], ["backend", "order", "beta"], ["backend", "check", "beta"]):
        out, err = run(*args, code=1)
        check(err.startswith("maw backend: cannot read JSON metadata") and len(err.strip().splitlines()) == 1 and out == "", f"unreadable config: {args}: {err!r}")
    check((config / "maw.config.json").read_text() == "[1]", "an unreadable config is not overwritten")
    (config / "maw.config.json").unlink()

    # check: the read-only conformance probe. It works on any registered backend, in use or not.
    out, _ = run("backend", "check", "beta", **has)
    check(out.splitlines()[-1] == "beta: conforms" and "FAIL" not in out, f"check passes a conforming backend: {out!r}")
    check([args for _, args in ran()] == [["resolve", args[1], "--json"] if args[0] == "resolve" else ["ls", "--json"] for _, args in ran()] and len(ran()) == 2, "check runs only resolve and ls")
    out, _ = run("backend", "check", "beta", code=1, MAW_FAKE_MODE_BETA="badls", **has)
    check("FAIL ls --json" in out and "beta: 1 check(s) failed" in out, "check fails a wrong ls shape")
    out, _ = run("backend", "check", "beta", code=1, MAW_FAKE_MODE_BETA="orphan", MAW_BACKEND_TIMEOUT_MS="300", **has)
    check("no answer within 300 ms" in out, "check does not wait for a descendant holding the pipe")
    out, _ = run("backend", "check", "beta", code=1, MAW_FAKE_MODE_BETA="shape", **has)
    check("FAIL resolve <absent target> --json" in out, "check fails a wrong resolve shape")
    plugin("delta", ["hey", "teleport"])
    out, _ = run("backend", "check", "delta", code=1)
    check("not in the contract: teleport" in out and "FAIL declares ls" in out and "FAIL declares resolve" in out, "check reports missing and extra verbs")
    _, err = run("backend", "check", "plain", code=1)
    check("not an installed backend" in err, "check refuses a plugin that is not a backend")
    run("backend", "bogus", code=2)
    run("backend", "check", code=2)
    run("backend", "order", code=2)

print(f"backend-smoke: {checks} checks ok")
