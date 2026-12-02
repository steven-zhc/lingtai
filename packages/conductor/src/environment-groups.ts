/**
 * The process groups a `verify:` action's environment runs in, written down where a restart can read them (#1648).
 *
 * An environment's `setup` and `start` are detached groups, and the scope that stops them runs only while the
 * conductor that made it is alive: a `SIGKILL` of the daemon runs no finalizer and no `exit` listener, so the
 * application keeps serving and `{tmp}` stays. The claim names the worker, never the group, so `reconcile` could not
 * find it. One file per group under `<run>/verify/groups/` is what it reads instead, and `reconcile` kills what it
 * names before it releases the claim, as it does for a left-behind agent (`daemon/reconcile.ts`'s `killWorker`).
 *
 * Written **synchronously**, in the same turn the group is spawned in: an asynchronous write is a window in which the
 * daemon can die with a group nobody has recorded.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export interface RecordedGroup {
  /** The host that spawned it, spelled as `conductorWorker` spells it. */
  readonly host: string
  /** The conductor that spawned it. */
  readonly owner: number
  readonly pgid: number
  /** `setup` or `start`. */
  readonly step: string
  /** The leader's command line as `ps` printed it when it was spawned. For the person reading: an `exec` changes it. */
  readonly command: string
  /**
   * When the leader started, as `ps -o lstart=` prints it (`startedOf`). **This** tells the group from a stranger's
   * that took the number: a start command may `exec` into the application, which changes the command line and
   * keeps the pid, the group and the start time. Null when `ps` could not be read.
   */
  readonly started: string | null
  /** The environment's `{tmp}`, removed with the group when it is not under the system's temp directory's own name. */
  readonly tmp: string
}

/** `~/.lingtai/runs/<project>/<runId>/verify`: what the machine is handed, and what `reconcile` looks in. */
export const verifyRunDirOf = (home: string, project: string, runId: string): string =>
  join(home, 'runs', project, runId, 'verify')

/** Where a run's groups are recorded. */
export const groupsDirOf = (verifyRunDir: string): string => join(verifyRunDir, 'groups')

const hostName = (): string => process.env['HOSTNAME'] ?? 'local'

const fileOf = (dir: string, pgid: number): string => join(dir, `${pgid}.json`)

export const recordGroup = (
  dir: string,
  group: Omit<RecordedGroup, 'host' | 'owner' | 'started'> & { started?: string | null },
): void => {
  mkdirSync(dir, { recursive: true })
  const recorded: RecordedGroup = { host: hostName(), owner: process.pid, ...group, started: group.started ?? null }
  writeFileSync(fileOf(dir, group.pgid), `${JSON.stringify(recorded)}\n`)
}

export const forgetGroup = (dir: string, pgid: number): void => {
  rmSync(fileOf(dir, pgid), { force: true })
}

/** A recorded group as the file holds it, or null when it is not one. */
export const parseGroup = (text: string): RecordedGroup | null => {
  try {
    const v = JSON.parse(text) as Partial<Record<keyof RecordedGroup, unknown>>
    // A record from before the start time was kept has none, and says so.
    if (v.started === undefined) v.started = null
    if (v.started !== null && typeof v.started !== 'string') return null
    if (
      typeof v.host === 'string' &&
      typeof v.owner === 'number' &&
      typeof v.pgid === 'number' &&
      Number.isInteger(v.pgid) &&
      v.pgid > 1 &&
      typeof v.step === 'string' &&
      typeof v.command === 'string' &&
      typeof v.tmp === 'string'
    )
      return v as RecordedGroup
    return null
  } catch {
    return null
  }
}
