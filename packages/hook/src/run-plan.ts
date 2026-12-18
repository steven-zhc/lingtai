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
