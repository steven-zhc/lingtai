/**
 * `lingtai remove <name>` (#1933, ADR 0128 §9): the check, the append and the archive move.
 *
 * **Append first, then move, and a second run finishes the move.** `removeProject` appends `ProjectRemoved`, naming the
 * archive folder; `archiveProject` moves what is left into that folder. A run that dies between the two leaves a
 * project that is off every list with files at their old paths, and `removeProject` on it answers `finish`.
 *
 * Every file operation goes through `ArchivePort`, which the CLI provides: this package decides every path (it owns
 * the recipe file, 0128 §7) and the port only does what it is told. **The port has no read method**, so nothing here
 * can read the env file, which holds the project's secret values.
 */
import { dirname, join } from 'node:path'

import {
  type Envelope,
  type PrState,
  parseTicketStream,
  projectStream,
  reducePr,
  reduceProject,
  reduceTicket,
  ticketStreamsOf,
} from '@lingtai/domain'
import type { Log } from '@lingtai/event-store/log'
import { Effect } from 'effect'

import { withOneRetry } from './commands.ts'
import { highestPr, readPrEvents } from './pr.ts'
import { readProjectEvents } from './state.ts'

/** What holds a removal: a sentence, and what to do about it. */
export interface Holder {
  readonly what: string
  readonly then: string
}

/** The disk, as `archiveProject` sees it. Every method is an Effect; there is deliberately no `read`. */
export interface ArchivePort {
  exists(path: string): Effect.Effect<boolean, Error>
  mkdir(path: string): Effect.Effect<void, Error>
  /** A rename, never a copy. `'gone'` when `from` does not exist any more. */
  rename(from: string, to: string): Effect.Effect<'moved' | 'gone', Error>
  /**
   * Sets `path`'s mode. A symlink is followed only to a real target inside `within` (the archive root), which the
   * archive owns. `'set'` when a mode was applied; `'link'` when `path` is a symlink dangling or pointing outside
   * `within`, which is not this command's to change, so nothing was changed.
   */
  chmod(path: string, mode: number, within: string): Effect.Effect<'set' | 'link', Error>
  /** The decoded key of every lock in the lock directory. */
  lockKeys(): Effect.Effect<readonly string[], Error>
  /** Who holds `key`, or null for nobody. Fails when it cannot tell. */
  lockHolder(key: string): Effect.Effect<string | null, Error>
}

/** What `removalCheck` found. */
export type RemovalCheck =
  | { kind: 'refused'; holders: readonly Holder[] }
  /** Not removed yet, and nothing holds it; `version` is the `prj-` stream's. */
  | { kind: 'ready'; version: number }
  /** Already removed: the move is what is left. `archive` is the event's own, home-relative. */
  | { kind: 'finish'; archive: string }

/** What `removeProject` did. */
export type RemoveAnswer =
  | { kind: 'refused'; holders: readonly Holder[] }
  | { kind: 'removed'; archive: string }
  | { kind: 'finish'; archive: string }

/** The home-relative paths of what a project owns, in the order they move. Exact paths, never a glob. */
export const archiveEntries = (project: string): string[] => [
  project,
  join('env', `${project}.env`),
  join('repos', `${project}.git`),
  join('worktrees', project),
  join('runs', project),
  join('cache', project),
]

/** The project part of a lock key, or null for a key that names no project. `add:` keys are lower-cased. */
export function lockKeyProject(key: string): string | null {
  const colon = key.indexOf(':')
  if (colon < 0) return null
  const kind = key.slice(0, colon)
  const rest = key.slice(colon + 1)
  if (kind === 'decide') return parseTicketStream(rest)?.project ?? null
  if (kind === 'add') return rest === '' ? null : rest
  if (kind === 'seed' || kind === 'merge') {
    const cut = rest.indexOf(':')
    const name = cut < 0 ? rest : rest.slice(0, cut)
    return name === '' ? null : name
  }
  return null
}

/** Whether `key` is one of `project`'s locks. */
export function lockKeyIsOf(key: string, project: string): boolean {
  const named = lockKeyProject(key)
  if (named === null) return false
  return key.startsWith('add:') ? named.toLowerCase() === project.toLowerCase() : named === project
}

const unreadable = (what: string, e: Error): RemovalCheck => ({
  kind: 'refused',
  holders: [{ what: `could not read ${what} — ${e.message}`, then: 'fix that, then run it again' }],
})

const prHolders = (project: string, state: PrState, events: readonly Envelope[]): Holder[] => {
  const out: Holder[] = []
  const wait = 'wait for it to finish, then run `lingtai remove ' + project + '` again'
  if (state.status === 'requested' || state.status === 'in-progress') {
    out.push({ what: `PR ${state.n} is ${state.status}`, then: wait })
  } else if (events[events.length - 1]?.type === 'SyncRoundStarted') {
    // A `SyncRoundStarted` hidden by a later person's event (a retry or a summary edit appended while the conflict
    // agent runs) is missed here. The pause stops the next round, and a second rule would cost more than it finds.
    out.push({ what: `PR ${state.n} has a sync round in flight`, then: wait })
  }
  return out
}

/**
 * Reads everything a removal depends on and says what holds it. **Read-only**: it appends and moves nothing. A read
 * that fails is a refusal, never *nothing is running*.
 */
export function removalCheck(project: string, log: Log, port: ArchivePort, home: string): Effect.Effect<RemovalCheck> {
  const gen = Effect.gen(function* () {
    const events = yield* readProjectEvents(project, log.store).pipe(
      Effect.mapError((e) => new Error(`the project's stream: ${e.message}`)),
    )
    const state = reduceProject(events)
    if (state.removed !== null) return { kind: 'finish', archive: state.removed.archive } as RemovalCheck
    if (state.project === null || state.configHash === null) {
      return {
        kind: 'refused',
        holders: [{ what: `no project named "${project}"`, then: 'lingtai status lists the registered ones' }],
      } as RemovalCheck
    }
    const holders: Holder[] = []
    if (state.paused === null) {
      holders.push({ what: `${project} is not paused`, then: `lingtai pause ${project}` })
    }

    const streams = yield* Effect.tryPromise({
      try: () => log.queries.projectStreams(ticketStreamsOf(project)),
      catch: (e) => (e instanceof Error ? e : new Error(String(e))),
    })
    for (const id of streams.filter((s) => parseTicketStream(s)?.project === project)) {
      const ticket = reduceTicket(
        yield* Effect.tryPromise({
          try: () => log.store.read(id),
          catch: (e) => (e instanceof Error ? e : new Error(String(e))),
        }),
      )
      if (ticket.lifecycle.status === 'claimed') {
        const ref = ticket.externalRef ?? parseTicketStream(id)?.issue ?? id
        holders.push({
          what: `${project}#${ref} is claimed (run ${ticket.lifecycle.runId}, worker ${ticket.lifecycle.worker})`,
          then: `wait for it to finish, then run \`lingtai remove ${project}\` again`,
        })
      }
    }

    const { highest } = yield* highestPr(project, log.store)
    for (let n = 1; n <= (highest ?? 0); n++) {
      const prEvents = yield* readPrEvents(project, n, log.store)
      if (prEvents.length === 0) continue
      holders.push(...prHolders(project, reducePr(prEvents), prEvents))
    }

    const keys = yield* port.lockKeys().pipe(Effect.mapError((e) => new Error(`the lock directory: ${e.message}`)))
    for (const key of keys.filter((k) => lockKeyIsOf(k, project))) {
      const who = yield* port.lockHolder(key).pipe(Effect.mapError((e) => new Error(`lock ${key}: ${e.message}`)))
      if (who !== null) {
        holders.push({
          what: `lock ${key} is held by ${who}`,
          then: `wait for it to finish, then run \`lingtai remove ${project}\` again`,
        })
      }
    }

    const folder = join(home, 'removed', project)
    if (yield* port.exists(folder)) {
      holders.push({
        what: `${folder} already exists`,
        then: 'move it away by hand; remove never merges into a folder',
      })
    }

    return (
      holders.length > 0 ? { kind: 'refused', holders } : { kind: 'ready', version: state.version }
    ) as RemovalCheck
  })
  return gen.pipe(
    Effect.match({ onFailure: (e) => unreadable('a fact the removal depends on', e), onSuccess: (r) => r }),
  )
}

/**
 * Checks, then appends `ProjectRemoved` at the `prj-` version the same attempt read, so the check that allowed the
 * append and the append are pinned to one read; a lost race re-runs both. (The ticket and PR streams are not pinned
 * by that version: the pause is what stops new claims and new PR agents after the check.) A project that is already
 * removed answers `finish` and appends nothing.
 */
export function removeProject(
  project: string,
  by: string,
  log: Log,
  port: ArchivePort,
  home: string,
): Effect.Effect<RemoveAnswer, Error> {
  return withOneRetry(
    Effect.gen(function* () {
      const check = yield* removalCheck(project, log, port, home)
      if (check.kind === 'refused') return { kind: 'refused', holders: check.holders } as RemoveAnswer
      if (check.kind === 'finish') return { kind: 'finish', archive: check.archive } as RemoveAnswer
      const archive = `removed/${project}`
      yield* Effect.tryPromise({
        try: () =>
          log.store.append(projectStream(project), check.version, [
            { type: 'ProjectRemoved', actor: by, data: { project, by, archive } },
          ]),
        catch: (e) => e,
      })
      return { kind: 'removed', archive } as RemoveAnswer
    }),
  )
}

/** What `archiveProject` did. */
export interface ArchiveReport {
  /** Home-relative paths moved. */
  readonly moved: readonly string[]
  /** Home-relative paths that were not there. */
  readonly skipped: readonly string[]
  /** Where the move stopped, and why; null when it ran through. */
  readonly failure: { readonly at: string; readonly why: string } | null
  /** Home-relative paths not attempted because of the failure. */
  readonly notMoved: readonly string[]
  /** The archived env file, when it is there; its contents are never read. */
  readonly envFile: string | null
  /** `'set'` when mode 600 was applied to `envFile`; `'link'` when it is a symlink dangling, pointing outside the archive, or pointing at something that is not a regular file (its target is never touched) and none was. */
  readonly envMode: 'set' | 'link' | null
  /** The project's lock keys, left in place: a lock file is inode-backed and `lock.ts` forbids unlinking it. */
  readonly locksLeft: readonly string[]
}

/**
 * Moves what is left of a removed project into `join(home, archive)` at home-relative paths, sets the env file to
 * `0600` (a symlink is followed only to a target inside the archive; one pointing outside is left alone), and names the project's lock files, which it never unlinks. Never overwrites a destination, never copies: a failure stops the
 * move and is reported, and a second run finishes it.
 *
 * **Nothing here fails the Effect once the append is committed**: every error, wherever it happens, lands in
 * `failure` so the caller can print what moved and what did not.
 *
 * The chmod is not tied to this run's rename and not to the later moves: an env file at its destination is set to
 * `0600` whenever it is there, even when a later move failed, so archived secrets never stay readable.
 *
 * Lock files are never unlinked (`packages/env/src/lock.ts`: a decision that opened the old inode could still acquire
 * it while another holds the replacement). They are named so the output can say they stayed.
 */
export function archiveProject(
  project: string,
  archive: string,
  home: string,
  port: ArchivePort,
): Effect.Effect<ArchiveReport, Error> {
  return Effect.gen(function* () {
    const root = join(home, archive)
    const moved: string[] = []
    const skipped: string[] = []
    const entries = archiveEntries(project)
    let failure: ArchiveReport['failure'] = null
    let notMoved: string[] = []
    const fail = (at: string, e: Error) => {
      failure ??= { at, why: e.message }
    }

    const made = yield* port.mkdir(root).pipe(Effect.match({ onFailure: (e) => e, onSuccess: () => null }))
    if (made !== null) {
      fail(archive, made)
      notMoved = entries
    }
    for (const [i, rel] of made === null ? entries.entries() : []) {
      const from = join(home, rel)
      const to = join(root, rel)
      const step = Effect.gen(function* () {
        if (!(yield* port.exists(from))) return 'skipped' as const
        if (yield* port.exists(to)) {
          // Another removal may have moved it between the two looks: a source that is gone is that, not a collision.
          if (!(yield* port.exists(from))) return 'skipped' as const
          return yield* Effect.fail(new Error(`${to} already exists; ${from} left where it is`))
        }
        yield* port.mkdir(dirname(to))
        return yield* port.rename(from, to)
      })
      const outcome = yield* step.pipe(Effect.match({ onFailure: (e) => e, onSuccess: (r) => r }))
      if (outcome instanceof Error) {
        fail(rel, outcome)
        notMoved = entries.slice(i)
        break
      }
      if (outcome === 'moved') moved.push(rel)
      else skipped.push(rel)
    }

    let envFile: string | null = null
    const env = join(root, 'env', `${project}.env`)
    let envMode: ArchiveReport['envMode'] = null
    const chmodded = yield* port.exists(env).pipe(
      Effect.flatMap((there) => (there ? port.chmod(env, 0o600, root) : Effect.succeed(null))),
      Effect.match({ onFailure: (e) => e, onSuccess: (r) => r }),
    )
    if (chmodded instanceof Error) fail(`chmod ${env}`, chmodded)
    else if (chmodded !== null) {
      envFile = env
      envMode = chmodded
    }

    const locksLeft: string[] = []
    if (failure === null) {
      const keys = yield* port.lockKeys().pipe(Effect.match({ onFailure: (e) => e, onSuccess: (k) => k }))
      if (keys instanceof Error) fail('the lock directory', keys)
      else {
        locksLeft.push(...keys.filter((k) => lockKeyIsOf(k, project)))
      }
    }
    return { moved, skipped, failure, notMoved, envFile, envMode, locksLeft }
  })
}
