// What a seed's command prints (ADR 0132 §12, #1878): one JSON object as the last line of stdout, which Lingtai reads.
// `run:` answers `{"made": true, "message"}`, `taken-if:` answers `{"taken": true|false, "message"}`, and either answers
// `{"is_error": true, "message"}` when it could not do what it was asked. Pure: `main` and `takenBy` print what this says.

/**
 * A check that looked and found the data absent, or different from what was asked for. It is the only failure that is
 * `taken: false`: anything else (a store that will not open, a claim that cannot be read) says nothing about whether the
 * data is there, so it is `is_error` — reading it as "not there" is what made data again when a check failed (#1878).
 */
export class NotThere extends Error {
  override readonly name = 'NotThere'
}

export type Result = { readonly ok: true; readonly message: string } | { readonly ok: false; readonly error: unknown }

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** The one line `command` prints for `result`, without its newline. */
export const answerOf = (command: 'run' | 'taken-if', result: Result): string => {
  if (result.ok) {
    return JSON.stringify(
      command === 'run'
        ? { made: true, message: result.message }
        : { taken: true, message: result.message },
    )
  }
  if (command === 'taken-if' && result.error instanceof NotThere) {
    return JSON.stringify({ taken: false, message: result.error.message })
  }
  return JSON.stringify({ is_error: true, message: messageOf(result.error) })
}

/** The exit code that goes with an answer: 0 for taken or made, 1 for `is_error`. Lingtai reads the line, never this. */
export const exitCodeOf = (line: string): number => (line.includes('"is_error":true') ? 1 : 0)
