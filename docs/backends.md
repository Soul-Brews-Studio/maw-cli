# Backend plugins

Bun port only (#68). The Go, Rust and Zig ports do not have this.

A backend is a place where agents run and can be driven from outside: tmux, herdr, another agent host.
Each backend is a plugin. Any number can be installed, including none.

## Registering

A plugin registers by declaring the contract verbs it can do in `plugin.json`:

```json
{
  "name": "example",
  "cli": { "command": "example" },
  "backend": { "verbs": ["ls", "resolve", "hey", "peek", "wake"] }
}
```

Installing the plugin is the registration. The host reads this field and runs no plugin code to do so.

Registering routes nothing. A backend takes verbs only after it is turned on for this machine:

```
maw backend order herdr tmux     # these two are in use, asked in this order
maw backend order --clear        # none in use
```

Until then `maw peek`, `maw ls` and the rest go where they went before (a plugin alias, the default plugin),
and the backend answers only by its own name (`maw herdr peek ...`). This is deliberate: on a machine where
another plugin already answers `maw ls` or `maw kill`, installing or updating a plugin must not change what
those verbs do.
The backend's name is the plugin's command. Verb names that are not lower-case words are ignored;
a plugin with no valid verb is not a backend. A disabled plugin is not a backend.

## The contract

| Verb | Arguments | What it does |
|---|---|---|
| `ls` | `[--json]` | list the agents it has. With `--json`: a list of objects, each with a string `id` and a string `name` |
| `resolve` | `<target> --json` | print `{"matches": [...]}`, one object per agent the target names; an empty list and exit 0 when it has none. Never acts |
| `hey` | `<target> <text...>` | send text to an agent |
| `peek` | `<target> [flags]` | print an agent's recent output |
| `wake` | `<what> [flags]` | start an agent |
| `kill` | `<target>` | stop an agent |
| `attach` | `<target>` | bring an agent to the front |

A backend declares only the verbs it can do. `ls` and `resolve` are required for `maw backend check` to pass, and a backend without
`resolve` stops targeted verbs whenever a second backend declares the same verb.
Flags after the verb are the backend's own; the host passes argv through unchanged.

When the host itself reads the answer (a `resolve` probe, a merged `ls --json` or `resolve --json`,
`maw backend check`) it sets `MAW_BACKEND_CONTRACT=1`. A plugin whose own `--json` output has another shape prints
the contract shape when that variable is set, and keeps its own shape otherwise. A verb the host only passes
through (one backend, or `maw <backend> <verb>`) runs without it.

## How a verb is routed

Order of dispatch: built-in, `maw-<verb>` on PATH, a plugin whose command is the verb, **backend verb**,
plugin alias, default plugin.

For a verb that at least one backend **in use** declares ("several" below means several in use):

| Case | Result |
|---|---|
| one backend declares it | that backend runs; nothing is asked first |
| several, and the verb is `hey`, `peek`, `kill` or `attach` | the target must be the first argument (`maw hey <target> ...`). Each backend is asked `resolve <target> --json`. Exactly one has it: that one runs |
| ... and the first argument is missing or starts with `-` | nothing runs, not even a probe; exit 2. The host cannot know which later word is the target, because a flag may take a value |
| ... and more than one backend has the target | nothing runs; exit 2 |
| ... and no backend has the target | nothing runs; exit 1 |
| ... and a backend could not answer `resolve` (does not declare it, non-zero exit, not JSON, no `matches` list of objects each with a string `id` and `name`, too large, no answer in time) | nothing runs; exit 1 |
| several, and the verb is `ls` or `resolve` | every one runs in order, each under a `== name ==` line; the exit code is the first non-zero one |
| ... with `--json` | every row must have a non-empty string `id` and a string `name`. The answers are merged into one (`ls`: one list; `resolve`: one `{"matches": [...]}`), each row gaining `"backend": "<name>"`. If one backend does not answer in the contract shape, nothing is printed; exit 1 |
| several, any other verb (`wake`) | the first backend in order runs; nothing is asked |

Every refusal lists the direct commands, ready to paste.

`maw <backend> <verb> ...` always goes straight to that backend.

A verb no backend in use declares is not a backend verb: dispatch continues to aliases and the default plugin as
before. With no backend in use nothing changes.

A probe has stdin closed, a 1 MiB output limit and a 10 s limit (`MAW_BACKEND_TIMEOUT_MS`, 100 to 120000; a value
outside that range means 10 s). The limit also holds when a process the backend started keeps its output open.
The backend's stderr is not shown during a probe; the host prints only the reason (`exit 3`, `answer is not JSON`).
Run the backend's own `resolve` to see its message.

## Listing and order

`backends` in `maw.config.json` is the list of backends in use (plugin commands), in the order they are asked.
`maw backend order` writes it. A name in the list that is not installed, or is disabled, is skipped.

```
maw backend                      # in use first (with their place), then the registered ones marked off
maw backend --json               # each row has "used": true|false
maw backend order herdr tmux
maw backend order --clear
```

Turning backends on changes what these verbs do on that machine. Before: whatever alias or default answered.
After: the backends. Tools that read `maw ls --json` get the merged contract list instead of the old shape.

## Checking a backend

```
maw backend check <name>
```

Read-only, and works on any registered backend, in use or not. It checks that the plugin declares `ls` and `resolve` and nothing outside the contract, then runs
`resolve <a target that does not exist> --json` and `ls --json` and checks the shape of the answers.
It does not run `hey`, `peek`, `wake`, `kill` or `attach`. Exit 0 when every check passes, 1 otherwise.

## Known backend plugins

| Plugin | Install | Declares | Tested against |
|---|---|---|---|
| maw-herdr-plugin | `maw plugin install Soul-Brews-Studio/maw-herdr-plugin` | `ls resolve hey peek wake kill attach` | its own smoke (fake herdr) and a real herdr |
| maw-tmux-plugin | `maw plugin install Soul-Brews-Studio/maw-tmux-plugin` | `ls resolve hey peek attach` | a private tmux server (`MAW_TMUX_SOCKET`) |
| maw-rex-plugin | `maw plugin install Soul-Brews-Studio/maw-rex-plugin` | `ls resolve hey peek` | a fake `rex`, and Rex 1.0.0-preview.1 in a throwaway session |

Installing registers; nothing routes until `maw backend order` lists the name. Run `maw backend check <name>` first.

## Tests

`just js backend-smoke` (part of `just js check`): real processes, fake backends in a temporary plugin root.
