/**
 * `lingtai pause [project]` / `lingtai resume [project]` and the refusal
 * `lingtai now` makes of a paused project (#992, 0126 §7).
 *
 * Each is an Effect over a store and a `log`, so the suite drives them against a
 * memory store and reads the appends back, rather than through `controlCommand`
 * (whose stub cannot see them). A person's pause carries no reason: it is a lock
 * on one project, and it holds until somebody lifts it.
 */
import { type ControlState, type Guard, lockFailure, resumeConductor, readControl } from '@lingtai/daemon'
import { CONTROL_STREAM, type ProjectState, lockSentence } from '@lingtai/domain'
import { paint } from '@lingtai/env/colour'
import { ConcurrencyError, type EventStore, eventStore } from '@lingtai/event-store'
import { loadProjects, pauseProject, resumeProject } from '@lingtai/project'
import { Effect } from 'effect'

import { symbol, table } from './output.ts'

export interface ProjectPauseOptions {
  /** The suite passes a memory store and a collector; nothing else should set them. */
  store?: EventStore
  log?: (line: string) => void
  /** The registered projects. Defaults to `loadProjects`. */
  projects?: () => Promise<readonly ProjectState[]>
  /** The terminal's width; unset reads stdout, and a redirect has none (0121 §4). */
  columns?: number | undefined
}

/** One project a pause or resume acted on, as the table draws it. */
export interface PauseRow {
  project: string
  state: 'paused' | 'resumed'
  by?: string | undefined
  since?: Date | undefined
}

const widthOf = (options: ProjectPauseOptions): number | undefined => options.columns ?? process.stdout.columns

const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

/** Exit code and nothing else: every line the command had to say is already printed. */
export type Outcome = 0 | 1 | 2

const readProjects = (options: ProjectPauseOptions) =>
  Effect.tryPromise({ try: () => (options.projects ?? (() => loadProjects()))(), catch: asError })

/**
 * The projects a command names: the one, or every registered one. A name that is
 * not registered is refused here, before anything is appended — `pauseProject` on
 * a stream that holds no project has nothing to answer with.
 */
function select(
  registered: readonly ProjectState[],
  name: string | undefined,
  log: (line: string) => void,
): ProjectState[] | null {
  const known = registered.filter((p) => p.project !== null)
  if (name === undefined) return known
  const found = known.find((p) => p.project === name)
  if (found) return [found]
  const names = known.map((p) => p.project).join(', ')
  log(`no project named "${name}" — registered: ${names === '' ? '(none)' : names}`)
  return null
}

export const IN_FLIGHT_FINISHES = 'an attempt already in flight finishes; nothing new starts'

/** The table of what a pause did, and the closing line unless `closing` is false (a failure part-way). */
export function pauseLines(
  rows: readonly PauseRow[],
  options: { columns?: number | undefined; closing?: boolean } = {},
): string[] {
  const withWho = rows.some((r) => r.since !== undefined)
  const header = withWho ? ['PROJECT', 'STATE', 'BY', 'SINCE'] : ['PROJECT', 'STATE']
  const body = rows.map((r) => [
    r.project,
    paint.held('paused'),
    ...(withWho ? [r.by ?? '', r.since === undefined ? '' : paint.muted(r.since.toISOString())] : []),
  ])
  return [
    ...table(header, body, { columns: options.columns }),
    ...(options.closing === false ? [] : [`${symbol.pass()} paused — ${IN_FLIGHT_FINISHES}`]),
  ]
}

/** The table of what a resume did, the setup's pause it lifted, and the closing line. */
export function resumeLines(
  rows: readonly PauseRow[],
  lifted: string | null,
  options: { columns?: number | undefined; closing?: boolean } = {},
): string[] {
  return [
    ...(rows.length === 0
      ? []
      : table(
          ['PROJECT', 'STATE'],
          rows.map((r) => [r.project, 'resumed']),
          { columns: options.columns },
        )),
    ...(lifted === null ? [] : [`lifted the setup's pause — ${lifted}`]),
    ...(options.closing === false ? [] : [`${symbol.pass()} resumed`]),
  ]
}

export const pauseProjects = (name: string | undefined, by: string, options: ProjectPauseOptions = {}) =>
  Effect.gen(function* () {
    const log = options.log ?? console.log
    const registered = yield* readProjects(options).pipe(
      Effect.mapError((e) => new Error(`could not read the registered projects — ${e.message}`)),
    )
    const chosen = select(registered, name, log)
    if (chosen === null) return 2 as Outcome
    if (chosen.length === 0) {
      log('no registered projects — nothing to pause')
      return 0 as Outcome
    }
    const rows: PauseRow[] = []
    const columns = widthOf(options)
    yield* Effect.gen(function* () {
      for (const p of chosen) {
        const project = p.project!
        const answer = yield* pauseProject(project, by, options.store ?? eventStore).pipe(
          Effect.mapError((e) => new Error(`could not pause ${project} — ${e.message}`)),
        )
        if (answer.kind === 'appended') rows.push({ project, state: 'paused', by })
        else if (answer.kind === 'already') rows.push({ project, state: 'paused', by: answer.by, since: answer.since })
      }
    }).pipe(
      // What landed before the failure stays on screen: the pauses are in the log.
      Effect.onError(() =>
        Effect.sync(() => {
          if (rows.length > 0) for (const line of pauseLines(rows, { columns, closing: false })) log(line)
        }),
      ),
    )
    for (const line of pauseLines(rows, { columns })) log(line)
    return 0 as Outcome
  })

export const resumeProjects = (name: string | undefined, by: string, options: ProjectPauseOptions = {}) =>
  Effect.gen(function* () {
    const log = options.log ?? console.log
    const registered = yield* readProjects(options).pipe(
      Effect.mapError((e) => new Error(`could not read the registered projects — ${e.message}`)),
    )
    const chosen = select(registered, name, log)
    if (chosen === null) return 2 as Outcome
    const rows: PauseRow[] = []
    let lifted: string | null = null
    let notPaused = false
    const columns = widthOf(options)

    yield* Effect.gen(function* () {
      for (const p of chosen) {
        const project = p.project!
        // Bare resume says nothing of a project that was not paused; a named one says so.
        if (name === undefined && p.paused === null) continue
        const answer = yield* resumeProject(project, by, options.store ?? eventStore).pipe(
          Effect.mapError((e) => new Error(`could not resume ${project} — ${e.message}`)),
        )
        if (answer.kind === 'appended') rows.push({ project, state: 'resumed' })
        else notPaused = true
      }

      if (name === undefined) {
        // Read and append at the head the read was taken at: a pause that lands in
        // between (the setup's, say) fails the append and is read again, so what
        // is printed is what this resume lifted and not what it saw a moment before.
        const store = options.store ?? eventStore
        const lift = (attempt: number): Effect.Effect<ControlState | null, unknown> =>
          Effect.gen(function* () {
            const head = yield* Effect.tryPromise({ try: () => store.head(CONTROL_STREAM), catch: asError })
            const control = yield* Effect.tryPromise({ try: () => readControl(options.store), catch: asError })
            if (!control.paused) return null
            return yield* Effect.tryPromise({
              try: () => resumeConductor(by, options.store, head),
              catch: (e) => e,
            }).pipe(
              Effect.as(control),
              Effect.catchIf(
                (e) => e instanceof ConcurrencyError && attempt < 4,
                () => lift(attempt + 1),
              ),
            )
          })
        const control = yield* lift(0).pipe(
          Effect.mapError((e) => new Error(`could not lift the conductor-wide pause — ${asError(e).message}`)),
        )
        if (control !== null) lifted = control.reason ?? 'no reason given'
      }
    }).pipe(
      Effect.onError(() =>
        Effect.sync(() => {
          if (rows.length > 0) for (const line of resumeLines(rows, lifted, { columns, closing: false })) log(line)
        }),
      ),
    )

    if (rows.length === 0 && lifted === null) {
      log(name === undefined || !notPaused ? 'nothing to resume' : `nothing to resume — ${name} is not paused`)
    } else for (const line of resumeLines(rows, lifted, { columns })) log(line)
    return 0 as Outcome
  })

/**
 * `lingtai now`'s check, through the guard rather than `locksOn`, so a lock added
 * to the guard later refuses here with no edit. Null is *nothing holds it*.
 */
export const refuseIfLocked = (project: string, guard: Guard) =>
  guard.locksFor(project).pipe(
    Effect.match({
      onFailure: (e): string => lockFailure(project, e),
      onSuccess: (locks): string | null => {
        const sentence = lockSentence(project, locks)
        if (sentence === null) return null
        // The ceiling's own sentence names what lifts it; `resume` does not.
        return locks.some((l) => l.kind === 'ceiling') ? sentence : `${sentence} — lingtai resume ${project} first`
      },
    }),
  )
