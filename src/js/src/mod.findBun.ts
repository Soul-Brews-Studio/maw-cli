import { realpathSync, statSync } from "node:fs";
import { basename, delimiter, isAbsolute, join } from "node:path";

export function findBun(): string | undefined {
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    if (!isAbsolute(directory)) continue;
    try {
      const name = process.platform === "win32" ? "bun.exe" : "bun";
      const path = realpathSync(join(directory, name));
      // A version-manager shim (mise, asdf, proto) is a symlink to the manager's own
      // binary; following it would run `mise <script>` and mise treats the script as a task.
      if (basename(path) !== name) continue;
      const info = statSync(path);
      if (info.isFile() && (process.platform === "win32" || (info.mode & 0o111) !== 0)) return path;
    } catch { /* Continue past missing runtimes and broken symlinks. */ }
  }
}
