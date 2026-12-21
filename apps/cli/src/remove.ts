/**
 * `lingtai remove <name> [--yes]` (#1933): asks, prints and calls. `@lingtai/project` decides every path and
 * every refusal (`removalCheck`, `removeProject`, `archiveProject`); this file holds the disk `ArchivePort` and what is
 * said. The env file's path is printed and its contents never are: nothing here can read it.
 */
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rename } from 'node:fs/promises'
import { join, sep } from 'node:path'

import { lockDir, stateDir } from '@lingtai/env'
import { createFileLocker } from '@lingtai/env/lock'
import { type Log } from '@lingtai/event-store'
import { log as processLog } from '@lingtai/event-store'
import {
  type ArchivePort,
  type ArchiveReport,
  type Holder,
  archiveEntries,
  archiveProject,
  removalCheck,
  removeProject,
} from '@lingtai/project'
import { Effect } from 'effect'

import { interactivity, askConfirm, refusal } from './prompt.ts'

const asError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)))
const attempt = <A>(try_: () => Promise<A>) => Effect.tryPromise({ try: try_, catch: asError })
const LOCK_FILES = ['.lock', '.held', '.who', '.queue'] as const

/** The real disk. `rename` is a rename and nothing else: `EXDEV` is a failure, never a copy. */
export const diskArchivePort = (): ArchivePort => ({
  // `lstat`: a dangling symlink is an entry that exists, and `rename` moves the link itself.
  exists: (path) =>
    attempt(() => lstat(path).then(() => true)).pipe(
      Effect.catchIf(
        (e) => (e as NodeJS.ErrnoException).code === 'ENOENT',
        () => Effect.succeed(false),
      ),
    ),
  mkdir: (path) => attempt(() => mkdir(path, { recursive: true }).then(() => undefined)),
  rename: (from, to) =>
    attempt(() => rename(from, to).then(() => 'moved' as const)).pipe(
      Effect.catchIf(
        (e) => (e as NodeJS.ErrnoException).code === 'ENOENT',
        () => Effect.succeed('gone' as const),
      ),
    ),
  // Never through a symlink as such: `O_NOFOLLOW` refuses a link (`ELOOP`) atomically, so nothing can swap one in
  // between a check and the chmod. A link whose real target lies inside the archive (`within`) is archive-owned, so the
  // mode is set on that target, opened the same way; one that points outside (it may be a tracked file in the
  // repository) or dangles is not ours to change, and the caller says no mode was applied.
  chmod: (path, mode, within) => {
    const isLoop = (e: Error) => (e as NodeJS.ErrnoException).code === 'ELOOP'
    const set = (p: string) =>
      attempt(() =>
        open(p, constants.O_RDONLY | constants.O_NOFOLLOW).then((handle) =>
          handle
            .stat()
            // Only a regular file is set: a directory at 0600 could no longer be entered.
            .then((st) => (st.isFile() ? handle.chmod(mode).then(() => 'set' as const) : ('link' as const)))
            .finally(() => handle.close()),
        ),
      )
    const real = (p: string) => attempt(() => realpath(p)).pipe(Effect.orElseSucceed(() => null))
    return set(path).pipe(
      Effect.catchIf(isLoop, () =>
        Effect.gen(function* () {
          const [target, root] = yield* Effect.all([real(path), real(within)])
          if (target === null || root === null || !target.startsWith(root + sep)) return 'link' as const
          return yield* set(target).pipe(Effect.catchIf(isLoop, () => Effect.succeed('link' as const)))
        }),
      ),
    )
  },
  lockKeys: () =>
    attempt(() => readdir(lockDir())).pipe(
      Effect.catchIf(
        (e) => (e as NodeJS.ErrnoException).code === 'ENOENT',
        () => Effect.succeed([] as string[]),
      ),
      Effect.map((names) => [
        ...new Set(
          names.flatMap((n) => {
            const ext = LOCK_FILES.find((x) => n.endsWith(x))
            return ext === undefined ? [] : [decodeURIComponent(n.slice(0, -ext.length))]
          }),
        ),
      ]),
    ),
  lockHolder: (key) => attempt(() => createFileLocker({ dir: lockDir() }).holder(key)),
})

export interface RemoveOptions {
  yes: boolean
  /** The suite passes these; nothing else should. */
  home?: string
  log?: Log
  port?: ArchivePort
  out?: (line: string) => void
  /** Asks yes/no; defaults to the terminal's prompt, which refuses without one. */
  ask?: (message: string) => Effect.Effect<boolean, Error>
  by?: string
}

export const NOT_TOUCHED = 'the repository, its branches, issues and labels were not touched'
export const BOARD_KEEPS = "with no conductor up, the board keeps the project's cards until one runs"

const holderLines = (holders: readonly Holder[]): string[] => holders.map((h) => `  ${h.what} — ${h.then}`)

/** What an archive run says, from its report. The env file is named by path only. */
export function archiveLines(report: ArchiveReport, home: string, archive: string): string[] {
  const out: string[] = []
  const to = join(home, archive)
  for (const rel of report.moved) out.push(`moved ${join(home, rel)} → ${join(to, rel)}`)
  for (const rel of report.skipped) out.push(`not there, skipped: ${join(home, rel)}`)
  if (report.failure !== null) {
    out.push(`stopped at ${report.failure.at}: ${report.failure.why}`)
    for (const rel of report.notMoved) out.push(`not moved: ${join(home, rel)}`)
    out.push('run `lingtai remove` again to finish the move')
    return out
  }
  if (report.moved.length === 0 && report.skipped.length === archiveEntries('').length) out.push('nothing left to move')
  if (report.envFile !== null) {
    out.push(
      report.envMode === 'set'
        ? `env file: ${report.envFile} (mode 600, contents not shown)`
        : `env file: ${report.envFile} (a symlink whose target is outside the archive or missing, or is not a file; its target is not touched and no mode applied, contents not shown)`,
    )
  }
  for (const k of report.locksLeft) out.push(`lock ${k} left in place (lock files are never unlinked)`)
  return out
}

export const removeCommand = (name: string, options: RemoveOptions): Effect.Effect<number, Error> =>
  Effect.gen(function* () {
    const out = options.out ?? console.log
    const home = options.home ?? stateDir()
    const log = options.log ?? processLog
    const port = options.port ?? diskArchivePort()
    const by = options.by ?? `human:${process.env['USER'] ?? 'operator'}`
    const refused = (holders: readonly Holder[]) => {
      out(`cannot remove ${name}:`)
      for (const line of holderLines(holders)) out(line)
      return 1
    }

    const check = yield* removalCheck(name, log, port, home)
    if (check.kind === 'refused') return refused(check.holders)

    let archive: string
    if (check.kind === 'finish') {
      archive = check.archive
      out(`${name} is already removed — finishing the move into ${join(home, archive)}`)
    } else {
      out(`will remove ${name}; its files move to ${join(home, 'removed', name)}:`)
      for (const rel of archiveEntries(name)) out(`  ${join(home, rel)}`)
      if (!options.yes) {
        const why = options.ask === undefined ? refusal('--yes', interactivity(false)) : null
        if (why !== null) {
          out(`cannot ask — ${why}`)
          return 1
        }
        const ask = options.ask ?? ((m: string) => attempt(() => askConfirm(m, '--yes', interactivity(false), false)))
        const yes = yield* ask(`remove ${name}?`)
        if (!yes) {
          out('cancelled')
          return 1
        }
      }
      const answer = yield* removeProject(name, by, log, port, home)
      if (answer.kind === 'refused') return refused(answer.holders)
      archive = answer.archive
      if (answer.kind === 'removed') out(`ProjectRemoved is on the log — archive ${archive}`)
    }

    const report = yield* archiveProject(name, archive, home, port)
    for (const line of archiveLines(report, home, archive)) out(line)
    if (report.failure !== null) return 1
    out(BOARD_KEEPS)
    out(NOT_TOUCHED)
    return 0
  })
