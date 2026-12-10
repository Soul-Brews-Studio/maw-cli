# maw-cli

A help-first CLI: `maw-go`, `maw-rs`, `maw-js` and `maw-zig`.
Modular built-ins and external executable plugins; no tmux service or agent engine.

## Run maw

**The Bun port (`maw-js`) is the reference `maw`: install that one as your `maw`.**
It is the only port that runs handler plugins (the maw-js plugin shape), routes
unknown verbs to a default plugin (`maw default set <plugin>`), and has `locate`
(also importable as `maw-cli/sdk`: [docs/locate-sdk.md](docs/locate-sdk.md)).
Go, Rust and Zig are host-only ports: help, version, marketplace and the plugin
lifecycle, plus standalone Bun-script plugins. They refuse handler plugins with
exit **126** (#66). Go also adds `context`, verified self-`update`, detailed
marketplace rows and plugin `@`/`#` selectors. All ports share the basic
help/version/plugin contract.

**Install, then update? Choose Go, or the prebuilt `maw-js`: only those self-update.**
The pinned install examples below use the published
[v26.9.19-alpha.2047](https://github.com/Soul-Brews-Studio/maw-cli/releases/tag/v26.9.19-alpha.2047)
release, not a promise of the latest version. These install language-specific
names, not `maw`. Check for existing same-named executables before replacing them;
keep the relevant PATH export in your shell profile for future terminals.

- Install: [Go](#go-run-or-install-directly) · [Bun](#bun-install-globally) ·
  [Rust](#rust-install-from-github) · [Zig](#zig-build-and-install)
- No compiler: [prebuilts](#prebuilt-no-compiler-or-runtime)
- No persistent install: [bunx / npx](#bun--bunx-run-directly-from-github)

### Prebuilt: no compiler or runtime

Open [Releases](https://github.com/Soul-Brews-Studio/maw-cli/releases), choose a
published alpha tag, and download one archive plus `SHA256SUMS`:

- Default Go: `maw-go-<os>-<arch>.tar.gz` (includes `context`).
- Alternatives: `maw-rs-...`, `maw-js-...`, `maw-zig-...`.
- `<os>`: `linux` or `darwin` (macOS); `<arch>`: `amd64` (x64) or `arm64`.

In a new directory, verify your selected archive before extracting:

```sh
# Example: after downloading the Linux x64 Go archive and SHA256SUMS
grep '  maw-go-linux-amd64.tar.gz$' SHA256SUMS | sha256sum -c -
tar -xzf maw-go-linux-amd64.tar.gz
./maw-go --help
```

On macOS, use `shasum -a 256 -c -` instead of `sha256sum -c -`. Every archive
contains its language-named executable and `RELEASE.json`; extract into separate directories
to keep their metadata alongside them.
Bun's prebuilt embeds its runtime. Linux builds run on Ubuntu 24.04; older
Linux/libc compatibility is not guaranteed. macOS binaries are not notarized.
Use the source commands below if platform security or compatibility blocks a binary.
A queued build is not a published download; alpha prereleases have no `/latest` alias.

### Bun / bunx: run directly from GitHub

Requires **Bun 1.3.11+**, no clone required:

```sh
bunx --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js --help
```

Use `#alpha`, not the browser URL `/tree/alpha`. Replace the fragment with an exact
commit or published release tag to pin the source. This downloads the Git package,
not a prebuilt binary or npm package. See [bunx](https://bun.com/docs/pm/bunx) and
[Bun Git dependencies](https://bun.com/docs/pm/cli/add#git-dependencies).

Bun may reuse a cached `#alpha` checkout. To fetch current alpha without clearing
other packages, use a fresh temporary cache (verified with Bun 1.3.11):

```sh
(
  fresh=$(mktemp -d) || exit
  trap 'rm -rf "$fresh"' EXIT
  TMPDIR="$fresh" bunx --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js plugin ls
)
```

This bypasses bunx's [temporary executable cache](https://github.com/oven-sh/bun/blob/a04817ce2b7f1a1e8b7cbf8af8f2c027ab072f1d/src/cli/bunx_command.zig#L474-L534).

With npm/npx instead of an existing Bun install:

```sh
npx --yes --package=bun@1.3.11 -- bun x --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js --help
```

npx fetches Bun, then Bun runs the GitHub package; this is **not a native Node
port**. `--yes` accepts npm's install prompt. No registry package named maw-cli
is published. Both runners execute code with your user privileges.

### Bun: install globally

Requires Bun **1.3.11+**. This installs the Git package's `maw-js` executable;
Bun must remain on PATH to run it. See [global Git installs](https://bun.com/docs/pm/cli/add).

```sh
bun add --global 'git+https://github.com/Soul-Brews-Studio/maw-cli.git#v26.9.19-alpha.2047'
export PATH="$(bun pm bin -g):$PATH"

maw-js --help
maw-js plugin ls
```

### Go: run or install directly

Requires Go **1.22+**. No clone or GitHub authentication is needed:

```sh
go run github.com/Soul-Brews-Studio/maw-cli/src/go/cmd/maw-go@alpha --help
```

Install the pinned release into a user-writable directory:

```sh
mkdir -p "$HOME/.local/bin"
export PATH="$HOME/.local/bin:$PATH"

GOBIN="$HOME/.local/bin" go install github.com/Soul-Brews-Studio/maw-cli/src/go/cmd/maw-go@v0.20260919.2047-alpha

maw-go version
maw-go --help
```

For the moving branch, replace `@v0.20260919.2047-alpha` with `@alpha`.
Choose a different absolute `GOBIN` to avoid replacing an existing `maw-go` in
`~/.local/bin`. Without `GOBIN`, Go normally uses `$(go env GOPATH)/bin`.

### Update the Go host

```sh
maw-go update --check # current version, release tag, commit and status
maw-go update        # latest published alpha, not the alpha branch
```

To explicitly reinstall or downgrade to a published tag:

```sh
maw-go update --version v26.9.19-alpha.2047
```

An older installation without `update` needs the full Go install command above
once more. Self-update supports native Go-installed/prebuilt
executables on Linux/macOS, amd64/arm64. It downloads the matching prebuilt,
verifies checksums, metadata and its exact version, then replaces only the
current executable. No Go compiler, curl, tar or Git is needed for self-update.
Plugins/configuration stay untouched. The prebuilt `maw-js` has the same command
(`maw-js update [alpha] [--check] [--version TAG]`); Rust and Zig do not have it yet.
Local `dev`/`go run` builds can only `--check`. A newer source install waits for
a published release instead of silently downgrading. [Update contract](docs/self-update.md).

### Rust: install from GitHub

Requires Rust **1.69+**. [Cargo](https://doc.rust-lang.org/cargo/commands/cargo-install.html)
finds the `maw-rs` package inside this repository:

```sh
cargo install --git https://github.com/Soul-Brews-Studio/maw-cli \
  --tag v26.9.19-alpha.2047 --locked --bin maw-rs maw-rs

export PATH="${CARGO_HOME:-$HOME/.cargo}/bin:$PATH"
maw-rs --help
```

### Zig: build and install

Requires Zig **0.16.0** and Git. Run from a directory without an existing
`maw-cli` folder:

```sh
git clone --depth 1 --branch v26.9.19-alpha.2047 \
  https://github.com/Soul-Brews-Studio/maw-cli.git

(
  cd maw-cli/src/zig &&
  zig build -Doptimize=ReleaseFast \
    -Dversion=v26.9.19-alpha.2047 --prefix "$HOME/.local"
)

export PATH="$HOME/.local/bin:$PATH"
maw-zig --help
```

Rust and Zig do **not** self-`update`, nor does a Bun install from the Git package.
Install a newer published tag using the corresponding command instead. A Bun run
from a git checkout (`bun link`) is the exception: `maw-js update` fast-forwards
that checkout, and `maw-js update alpha` switches it to alpha first; a dirty or
diverged tree is refused ([contract](docs/self-update.md)). `plugin update` updates a plugin,
not the host CLI. Bun/Rust source installs may report `dev`; a source tag pin is
not necessarily an embedded release version. Prebuilt executables embed CalVer.

### Local source: Bun, Rust and Zig

```sh
git clone --branch alpha https://github.com/Soul-Brews-Studio/maw-cli.git
cd maw-cli
```

Run these commands from the repository root. You need only the selected runtime.

#### Bun 1.3.11

```sh
bun src/js/src/cli.ts --help
```

#### Rust 1.69+

```sh
cargo run --release --locked --manifest-path src/rs/Cargo.toml -- --help
```

#### Zig 0.16.0

```sh
(cd src/zig && zig build -Doptimize=ReleaseFast)
src/zig/zig-out/bin/maw-zig --help
```

### Pin a version

- `@alpha` in Go and `#alpha` in Bun follow the moving Git branch.
- An exact commit pins both runners without waiting for a release.
- New alpha releases use `vYY.M.D-alpha.HMM`; use published tags after `#` in Bun.
- Go uses the release's companion version `v0.YYYYMMDD.HMM-alpha`,
  shown in its downloadable `release.json`; put that version after `@`.

Tags use the source CI run's creation time in Bangkok. `HMM` is hour × 100 +
minute without leading zeros: 09:37 becomes `937`. CI run IDs are metadata only.

The Go Git tag is prefixed `src/go/`, but the install selector omits that prefix.
The companion tag keeps the current Go module path valid, unlike a `v26...`
major-version tag. `@latest` prefers stable versions; it does not mean the alpha
branch. See [Go version/tag mapping](https://go.dev/ref/mod#vcs-version) and
[release automation](docs/release.md). Running a command does not publish a release.

[Prebuilt builds](https://github.com/Soul-Brews-Studio/maw-cli/actions/workflows/release.yml)
run in the background after successful alpha CI.

## Commands

List installed plugins from `~/.maw/plugins` without loading or running them:

```sh
bunx --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js plugin ls
```

Help shows only `plugin`; `plugins ls` and the original `plugins` still work as
compatibility aliases. Default output
shows active/disabled totals, tiers, CLI/API metadata, entry-file health and names.
Add `-v` for `name`, `version`, `tier`, `enabled|disabled`, and directory rows;
add `--all` to include disabled plugins.

```sh
bunx --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js plugins ls -v
```

This is a **read-only JSON inventory**, not the old maw runtime loader. It reads
`plugin.json` only; TypeScript-only manifests are reported and skipped. Global
path/config overrides are supported; project overlays, active profiles and
runtime compatibility/hash validation are not. `health: ok` checks file existence,
not whether plugins are safe or runnable. See the [inventory contract](docs/installed-plugin-listing.md).
Root `help` lists built-ins, then enabled installed plugins with their aliases and
one-line descriptions, then `maw-<command>` PATH executables, each in its own
section. Listing never installs or changes plugin state.

### Install, update, and check

#### Tarball installation (Go only, no Git required)

Use a current `maw-go` with `FILE.tar.gz` in `maw-go help plugin`. The older
pinned `v26.9.19-alpha.2047` example above predates this feature; bootstrap from
`alpha` if needed:

```sh
GOBIN="$HOME/.local/bin" go install github.com/Soul-Brews-Studio/maw-cli/src/go/cmd/maw-go@alpha
export PATH="$HOME/.local/bin:$PATH"
```

Install a downloaded `.tar.gz`/`.tgz`, or supply a trusted HTTPS tarball URL:

```sh
maw-go plugin install ./maw-herdr-plugin-darwin-arm64.tar.gz
# Noninteractive replacement, keeping the previous plugin:
maw-go plugin install ./maw-herdr-plugin-darwin-arm64.tar.gz --backup
```

When the plugin already exists, the terminal asks **Back up and replace**
(default), **Replace without backup**, or **Cancel**. Scripts must explicitly
use `--backup` or `--replace`; EOF cancels. Validation happens before replacement.
The command prints the actual destination and backup path. Backups live outside
the active plugin root, normally `~/.maw/plugins-backups/`; existing path settings
such as `MAW_HOME` and `MAW_PLUGINS_DIR` are honored, including direnv overrides.

For ready-to-run Herdr, download the matching `maw-herdr-plugin-<os>-<arch>`
artifact from a successful [Herdr serve build](https://github.com/Soul-Brews-Studio/maw-herdr-plugin/actions/workflows/serve.yml).
Extract the outer Actions ZIP first, then pass its `.tar.gz` to the command above.
These are expiring CI artifacts, not published release URLs. Apple Silicon uses
`darwin-arm64`; Intel Mac uses `darwin-amd64`. The package includes the server;
no Git or Go compiler is needed to install/run it (Bun and Herdr are still required).

```sh
maw-go herdr serve --help
# Use an existing private token file; serving requires authentication.
maw-go herdr serve --token-file "$HOME/.maw-herdr-token" --listen 127.0.0.1:3457
```

GitHub **source** archives also install without Git, but do not contain native
prebuilt helpers:

```sh
maw-go plugin install https://github.com/Soul-Brews-Studio/maw-herdr-plugin/archive/6318e0f7c56d9272656c804d990de35ab50557d6.tar.gz
```

Archive installs stay non-Git: replace them with a newer archive, not `plugin update`.
Manifest SHA-256 checks detect inconsistent package files, not publisher identity;
install only trusted archives. No scripts, builds or server startup run on install.

#### Git installations (all four ports)

Basic Git management lives in maw-cli, not the plugins. Requires Git; no builds
or plugin scripts run during installation. The marketplace is just a small list.

```sh
maw-go marketplace
maw-go plugin install herdr
maw-go plugin list
maw-go plugin update herdr
maw-go plugin info herdr
maw-go plugin check herdr
```

Use `maw-rs`, `maw-js`, or `maw-zig` for the same commands. From GitHub:

```sh
bunx --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js plugin install herdr
```

Go marketplace rows add local `STATUS`, `VERSION`, `REF` and `COMMIT` columns.
`not-installed` means absent; `installed`/`disabled` comes from the existing
JSON inventory. `REF` is a local branch, exact tag or `detached`; `COMMIT` is
the first 12 Git SHA characters. Unknown Git metadata is `-`, not a remote
version guess. Listing never fetches; missing Git does not hide the installed
manifest version. Invalid installations and unreadable Git metadata are reported.

Go also accepts either Git selector spelling (quote arguments containing `#`):

```sh
maw-go plugin install 'Soul-Brews-Studio/maw-herdr-plugin@main'
maw-go plugin update 'herdr#main'
maw-go plugin update 'herdr@6318e0f7c56d9272656c804d990de35ab50557d6'
```

These are aliases for `--ref`, including HTTPS URLs. Do not combine both forms.
Explicit refs pin the resolved commit; omit a selector for ordinary branch
fast-forward updates. Other ports still use their existing `--ref` syntax.

To pin a **new installation** to the merged Herdr serve commit instead:

```sh
maw-go plugin install Soul-Brews-Studio/maw-herdr-plugin --ref 6318e0f7c56d9272656c804d990de35ab50557d6
# Existing installation: maw-go plugin update herdr --ref FULL_COMMIT_SHA
```

Default-branch installs update by fast-forward; explicit refs stay pinned until
you supply a new `--ref`. Local changes and existing install destinations are
never overwritten. `info` shows the commit and actual entry **Git blob hash**;
`check` compares bytes to Git HEAD. This is not a publisher signature or package
SHA-256 verification. [Small lifecycle contract](docs/plugin-lifecycle.md).

Herdr Git installs keep its Go source, **not a prebuilt server**. Serving requires
its separate native package or explicit `serve --build` with Go installed.

### Run an installed CLI plugin

With [maw-herdr-plugin](https://github.com/Soul-Brews-Studio/maw-herdr-plugin)
already installed and `bun` on PATH:

```sh
bunx --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js herdr
bunx --bun --package 'https://github.com/Soul-Brews-Studio/maw-cli#alpha' maw-js herdr ls
maw-go herdr help       # also maw-rs, maw-js, maw-zig
```

All four hosts launch standalone Bun plugins declaring `runtime: "bun-dev"`,
`target: "js"`, and `cli.interactive: true`. Disabled plugins are not launched.
Built-ins win first, then `maw-<command>` on PATH, then installed CLI metadata.
The plugin runs as a child with your terminal, arguments, environment and working
directory; **this is not a sandbox**. Native hosts also need `bun` to run these
JS plugins. Herdr operations additionally need the `herdr` binary on PATH.
Handler-module/WASM execution is not implemented.
See [dispatch rules](docs/plugins.md#installed-standalone-bun-clis).
If `#alpha` serves an old cached CLI, use the [fresh-fetch recipe](#run-maw)
or pin a commit containing installed-plugin dispatch.

All ports provide `help`, `version`, `marketplace`, plugin management, and external `maw <plugin> [args...]`.
The former benchmark-only `index` command has been removed. Go also provides
[`context`](docs/mcp.md) through local Serena and CodeGraph MCP servers. Plugins
run with your privileges, not in a sandbox.

## Repository

- `src/` — `go/`, `rs/`, `js/`, `zig/`
- `docs/` — guides and benchmark reports
- `utils/` — scripts and modular `just` tasks

[Development](docs/development.md) · [Plugins](docs/plugins.md) ·
[Architecture](docs/architecture.md) · [Benchmarks](docs/benchmarks/cli/README.md) ·
[Release workflow](docs/release.md)
