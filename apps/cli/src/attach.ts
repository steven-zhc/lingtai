/**
 * `lingtai attach <runId>` — watch a run, or read the one that failed.
 *
 * The reading half of [0034](../../../doc/decisions-archive/0034-the-run-log.md), and
 * it is a `tail` and nothing more. Everything that makes it possible was
 * decided by the file: `#108` put a run's trace at
 * `~/.lingtai/runs/<project>/<runId>.log`, `#109` put the agent's own output in
 * it, and this opens it.
 *
 * **Three properties follow from it being a file, and each is a `Done when`.**
 *
 * It works on a run that is over, which is the main use — the log worth reading
 * is always the one from the run that just failed, and 0034 §4 keeps exactly
 * those. It works with the daemon down, and with Postgres down: **no query on
 * this path**, so a stopped system — the moment you most want to know what the
 * last run was doing — answers as readily as a busy one. And it starts at byte
 * zero however late you attach, which is the whole reason 0034 chose a file
 * over a socket: somebody attaching four minutes in wants the four minutes.
 *
 * **It never says how the run went.** The log is a trace and not a record
 * (§8) — `lingtai status` and the board answer that from `events`, and a second
 * source of truth is what the outbox was deleted for. What this reports on the
 * way out is narrower and is about the file: the writer let go, so there is
 * nothing more coming.
 *
 * **Only the header is the layout's (0121, #624).** Every line after it is the
 * run's own, byte for byte, and so is each ending: a log is a trace somebody
 * greps, and painting it would make the file and the screen disagree.
 */
import {
  findRunLogEffect,
  followRunLogStream,
  listRunLogsEffect,
  type FollowRunLogOptions,
  type RunLogFollowed,
} from '@lingtai/conductor/run-log'
import { paintOn } from '@lingtai/env/colour'
import { Effect, Stream } from 'effect'

import { keyValues, section, table, type Ink, symbol } from './output.ts'

export interface AttachOptions {
  runId: string
  /** Overridable for a test; `findRunLog` defaults it to `stateDir()`. */
  home?: string
  out?: (line: string) => void
  err?: (line: string) => void
  /** Ends the follow the way Ctrl-C does. */
  signal?: AbortSignal
  /** The file reads, overridable so a test needs no file (0060 §1). */
  find?: typeof findRunLogEffect
  list?: typeof listRunLogsEffect
  follow?: (options: FollowRunLogOptions) => Stream.Stream<RunLogFollowed, unknown>
}

export const attach = (options: AttachOptions): Effect.Effect<number> =>
  Effect.gen(function* () {
    const out = options.out ?? ((line: string) => console.log(line))
    const err = options.err ?? ((line: string) => console.error(line))

    const found = yield* (options.find ?? findRunLogEffect)(options.runId, options.home)
    if (!found) {
      // Deliberately not "no such run". This command knows about files and not
      // about runs, so the two things it cannot tell apart — a run id nobody has
      // heard of, and a run that landed and took its log with it (0034 §4) — are
      // named as the one question it can answer, with the list somebody wanting
      // to attach almost always actually wanted.
      const logs = yield* (options.list ?? listRunLogsEffect)(options.home)
      for (const line of noRunLog(options.runId, logs, {
        ink: paintOn(process.stderr),
        columns: process.stderr.columns,
      }))
        err(line)
      return 1
    }

    for (const line of attachHeader(found)) out(line)

    let ended = false
    let failed = false
    yield* (options.follow ?? followRunLogStream)({
      path: found.path,
      ...(options.signal ? { signal: options.signal } : {}),
    }).pipe(
      Stream.runForEach((seen) =>
        Effect.sync(() => {
          if ('line' in seen) {
            out(seen.line)
            return
          }
          ended = true
          // The file's ending, which is not the run's verdict — see the header.
          out(
            seen.ended === 'removed'
              ? '— the log is gone. Its run landed, or its work item did, and a landed run has nothing left to explain (0034 §4, §5)'
              : `— the run log ends here. ${seen.ended === 'landed' ? 'It is about to be deleted' : `It is kept at ${found.path}`}`,
          )
        }),
      ),
      // A read that failed leaves the log incomplete: said once, and the exit status is not 0.
      Effect.catch((cause) =>
        Effect.sync(() => {
          failed = true
          err(`${symbol.fail()} could not read ${found.path}: ${String(cause)}`)
        }),
      ),
    )

    if (failed) return 1

    // Only reachable without an ending through the signal. Said out loud
    // because a `tail` that simply stops looks the same as a run that simply
    // stopped, and only one of those is happening.
    if (!ended) out(`— detached. The run is still going; its log is at ${found.path}`)

    // Zero for a follow that worked, whatever the run did. A viewer's exit status
    // is about the viewing: making it carry the run's verdict would be this file
    // settling something, which is the one thing 0034 §8 forbids it.
    return 0
  })

/** The heading, where the log is, and one blank line before the run's own lines. */
export function attachHeader(found: { project: string; path: string }): string[] {
  return [...section(`attached to ${found.project}`, keyValues([['log', found.path]])).split('\n'), '']
}

/** The lines for a run id with no log: what is true, then the logs that are here. Pure; `attach` writes them to stderr. */
export function noRunLog(
  runId: string,
  logs: readonly { runId: string; project: string }[],
  options: { ink: Ink; columns?: number | undefined },
): string[] {
  const { ink, columns } = options
  const lines = [
    `${ink.fail('✗')} no run log for ${runId}`,
    'Either the run landed — a log is deleted when its diff reaches the base branch — or the id is not one.',
  ]
  if (logs.length === 0) return [...lines, 'There are no run logs on this machine.']
  const rows = logs.slice(0, ATTACH_LIST_MAX).map((log) => [log.runId, log.project] as const)
  const more = logs.length > ATTACH_LIST_MAX ? [`… and ${logs.length - ATTACH_LIST_MAX} more`] : []
  return [
    ...lines,
    '',
    ...section(
      'Logs that are here, newest first',
      [...table(['RUN', 'PROJECT'], rows, { columns, ink }), ...more],
      ink,
    ).split('\n'),
  ]
}

/** Enough of a list to recognise the one you meant, and not a page of scroll. */
const ATTACH_LIST_MAX = 20
