import { pluginArgv } from "./mod.pluginArgv";
import type { InstalledPlugin } from "./types";

const LIMIT = 1048576;

// Runs one read-only contract verb of a backend (`resolve <target> --json`,
// `ls --json`) and returns the JSON it printed. Stdin is closed, stderr is
// dropped, stdout is capped at 1 MiB and the process is killed after the
// timeout (MAW_BACKEND_TIMEOUT_MS, 100 to 120000, default 10 s; a value outside
// that range means the default). Anything else is an error
// string, never a guess. MAW_BACKEND_CONTRACT=1 tells the backend the host is
// reading the answer, so a plugin whose own --json has another shape can print
// the contract one.
export async function askBackend(plugin: InstalledPlugin, args: string[]): Promise<{ value: unknown } | { error: string }> {
  const command = pluginArgv(plugin, plugin.command, args);
  if ("error" in command) return { error: command.error.replace(/^maw: /, "") };
  const configured = Number(process.env.MAW_BACKEND_TIMEOUT_MS);
  const timeout = Number.isFinite(configured) && configured >= 100 && configured <= 120000 ? configured : 10000;
  let child: ReturnType<typeof Bun.spawn>;
  try {
    child = Bun.spawn(command.argv, { stdin: "ignore", stdout: "pipe", stderr: "ignore", env: { ...process.env, ...command.env, MAW_BACKEND_CONTRACT: "1" } });
  } catch (error) { return { error: `cannot start: ${(error as Error).message}` }; }
  // The read is raced against the clock: a descendant that keeps the pipe open
  // after the backend exits must not hold the host past the limit.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<"expired">(done => { timer = setTimeout(() => done("expired"), timeout); });
  const reader = (child.stdout as ReadableStream<Uint8Array>).getReader();
  const stop = (reason: string) => { child.kill("SIGKILL"); reader.cancel().catch(() => {}); return { error: reason }; };
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const step = await Promise.race([reader.read(), expired]);
      if (step === "expired") return stop(`no answer within ${timeout} ms`);
      if (step.done) break;
      size += step.value.length;
      if (size > LIMIT) return stop("answer larger than 1 MiB");
      chunks.push(step.value);
    }
    const code = await Promise.race([child.exited, expired]);
    if (code === "expired") return stop(`no answer within ${timeout} ms`);
    if (code !== 0) return { error: `exit ${child.signalCode ?? code}` };
  } catch (error) { return { error: (error as Error).message }; }
  finally { clearTimeout(timer); }
  try { return { value: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))) }; }
  catch { return { error: "answer is not JSON" }; }
}
