/**
 * What `lingtai-hook` was asked to do, decided from `argv` and the environment alone (#1848).
 *
 * Apart from the client so a test can read it: the client is a script that connects and exits at import. The two modes
 * have two bounds. A hook verdict fails closed on `LINGTAI_HOOK_TIMEOUT_MS`, 2 s by default, because it sits on every
 * tool call. A `run` request waits for a command that may take minutes, so it has a bound of its own and never
 * `TIMEOUT_MS`.
 */

/** The hook path's bound: a hook that has not answered in this long is a hook that failed. */
export const HOOK_TIMEOUT_MS = 2_000

export type Plan =
  | { readonly mode: 'hook'; readonly timeoutMs: number }
  | { readonly mode: 'run'; readonly name: string; readonly timeoutMs: number }
  | { readonly mode: 'refuse'; readonly reason: string }

export function planOf(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Plan {
  const rest = argv.slice(2)
  if (rest[0] !== 'run') {
    const timeoutMs = Number(env['LINGTAI_HOOK_TIMEOUT_MS'] ?? HOOK_TIMEOUT_MS)
    return { mode: 'hook', timeoutMs }
  }
  const name = rest[1]
  if (name === undefined || name === '' || rest.length !== 2) {
    return { mode: 'refuse', reason: 'lingtai-hook: usage is `lingtai-hook run <name>`, and a name only' }
  }
  const timeoutMs = Number(env['LINGTAI_HOOK_RUN_TIMEOUT_MS'])
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return {
      mode: 'refuse',
      reason: 'lingtai-hook: LINGTAI_HOOK_RUN_TIMEOUT_MS is not set — a run request needs its own bound',
    }
  }
  return { mode: 'run', name, timeoutMs }
}

/** What the client prints last, so an answer from an old binary or a cut-off one is not read as a pass. */
export function exitLine(name: string, code: number): string {
  return `lingtai-hook: ${name} exited ${code}`
}

/** The exit code the client leaves with for a command that ended without one (killed, or timed out). */
export function codeOf(reply: { exitCode: number | null; timedOut: boolean }): number {
  if (reply.exitCode !== null) return reply.exitCode
  return reply.timedOut ? 124 : 1
}

/** How the client ends: what it prints, where, and the code it leaves with. */
export type Ending = { readonly to: 'stdout' | 'stderr'; readonly text: string; readonly code: number }

/** A refusal: one reason on stderr, exit 2. */
export function refusal(reason: string): Ending {
  return { to: 'stderr', text: `${reason}\n`, code: 2 }
}

/** An answer: the output, then the `exited` line; a reply with no output is the one line. */
export function answered(name: string, output: string, code: number): Ending {
  const joined = output === '' || output.endsWith('\n') ? '' : '\n'
  return { to: 'stdout', text: `${output}${joined}${exitLine(name, code)}\n`, code }
}

/**
 * Write `text`, and leave only once the write has been handed over (#1921). `process.exit` does not wait for a pending
 * write to a pipe, so an exit right after the write can print nothing. The callback's error (a closed pipe) still exits
 * with the same code. `boundMs` is the hook path's own bound: whichever of the callback and the bound comes first exits,
 * once. A run request passes none, because the callback is its only way out.
 */
export function finish(
  stream: { write(text: string, cb: (err?: Error | null) => void): unknown },
  text: string,
  code: number,
  exit: (code: number) => void,
  boundMs?: number,
): void {
  let done = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const leave = () => {
    if (done) return
    done = true
    if (timer !== undefined) clearTimeout(timer)
    exit(code)
  }
  // Not unref'd: it is the thing that ends the process when the write never drains.
  if (boundMs !== undefined) timer = setTimeout(leave, Math.max(0, boundMs))
  try {
    stream.write(text, leave)
  } catch {
    leave()
  }
}
