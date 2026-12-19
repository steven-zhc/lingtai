/**
 * What a seed's command answered (ADR 0132 §12, #1878): the last non-blank line of its stdout is one JSON object —
 * `{"taken": true|false, "message"}` from `taken-if:`, `{"made": true, "message"}` from `run:`, or
 * `{"is_error": true, "message"}` from either. Pure: no Effect, no IO, so the loop and the proving step read an
 * answer the same way.
 *
 * `is_error` is never `taken: false`: a check that could not look (HTTP 429, a store that would not open) says nothing
 * about whether the data is there, and reading it as "not there" made the data again.
 */

export type Taken = { kind: 'taken'; taken: boolean; message: string }
export type Made = { kind: 'made'; message: string }
export type IsError = { kind: 'is_error'; message: string }
export type SeedAnswer = Taken | Made | IsError

/** What the shell said of one command: its stdout (or the tail of it), its exit code, and whether it was killed at the timeout. */
export interface SeedRan {
  readonly stdout: string
  readonly exitCode: number | null
  readonly timedOut: boolean
}

/**
 * Whether the command ended on a signal: no exit code, or the `128 + n` a shell (and `lingtai __seed-shell`, which
 * exits so for a command it ended by signal) reports for one. A command killed before it finished did not answer,
 * whatever it had printed.
 */
export const endedOnSignal = (exitCode: number | null): boolean =>
  exitCode === null || (exitCode > 128 && exitCode <= 128 + 64)

/** An answer as the command wrote it, for the log and for the line that quotes it back. */
export const answerJson = (a: SeedAnswer): Record<string, unknown> =>
  a.kind === 'taken'
    ? { taken: a.taken, message: a.message }
    : a.kind === 'made'
      ? { made: true, message: a.message }
      : { is_error: true, message: a.message }

/** How much of a bad line is quoted back, the length the params answer is cut to. */
const QUOTED = 200

const quote = (line: string): string => (line.length > QUOTED ? `${line.slice(0, QUOTED)}…` : line)

/** The last non-blank line of `stdout`, trimmed; `null` when it has none. */
export const lastLine = (stdout: string): string | null =>
  stdout
    .split(/\r?\n/)
    .findLast((l) => l.trim() !== '')
    ?.trim() ?? null

/**
 * What `which` answered. The exit code is ignored when a valid answer was printed (*the exit code says nothing about
 * the data*), except that a command ended by a signal did not finish and its printed line is not read: a run killed at
 * the timeout, one ended by a signal, one that printed no line, and one whose line is not an answer to this command
 * are all `is_error`.
 */
export function readAnswer(which: 'taken-if', ran: SeedRan): Taken | IsError
export function readAnswer(which: 'run', ran: SeedRan): Made | IsError
export function readAnswer(which: 'taken-if' | 'run', ran: SeedRan): SeedAnswer
export function readAnswer(which: 'taken-if' | 'run', ran: SeedRan): SeedAnswer {
  const bad = (message: string): IsError => ({ kind: 'is_error', message })
  if (ran.timedOut) return bad(`${which} was killed at the timeout`)
  if (endedOnSignal(ran.exitCode)) {
    const how = ran.exitCode === null ? 'a signal' : `a signal (exit code ${ran.exitCode})`
    return bad(`${which} was ended by ${how} before it finished, so what it printed is not read`)
  }
  const line = lastLine(ran.stdout)
  const how = `with exit code ${ran.exitCode}`
  if (line === null)
    return bad(`${which} printed no answer (it ended ${how}); its last stdout line must be one JSON object`)
  let parsed: unknown
  try {
    parsed = JSON.parse(line)
  } catch {
    return bad(`${which}'s last stdout line is not JSON: ${quote(line)}`)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return bad(`${which}'s last stdout line is not one JSON object: ${quote(line)}`)
  }
  const o = parsed as Record<string, unknown>
  const message = typeof o['message'] === 'string' ? o['message'] : ''
  if (o['is_error'] === true) return { kind: 'is_error', message }
  if (which === 'taken-if' && typeof o['taken'] === 'boolean') return { kind: 'taken', taken: o['taken'], message }
  if (which === 'run' && o['made'] === true) return { kind: 'made', message }
  return bad(
    `${which}'s last stdout line answers ${which === 'taken-if' ? '{"taken": true|false}' : '{"made": true}'} or {"is_error": true}, and this does not: ${quote(line)}`,
  )
}
