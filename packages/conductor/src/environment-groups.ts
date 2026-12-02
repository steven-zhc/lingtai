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
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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

/**
 * Forgets a group's record — **after** the pending record that announced it, never before: a group record gone with
 * its pending record left behind is a spawn nobody can account for, and a restart would hold the claim over it for
 * good. A pending record that cannot be removed throws, and the group's own record stays to be read.
 */
export const forgetGroup = (dir: string, pgid: number): void => {
  const file = fileOf(dir, pgid)
  let group: RecordedGroup | null = null
  try {
    group = parseGroup(readFileSync(file, 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
  }
  if (group !== null) forgetPendingOf(dir, group)
  rmSync(file, { force: true })
}

/**
 * The pending record that announced this group, when there is one: same step, `{tmp}`, owner and host. **True when
 * there is none now** — it was removed or was never there — and false when one is left standing because it is
 * another spawn's or is not readable, which a caller must not take for the group's own having been cleared.
 */
export const forgetPendingOf = (
  dir: string,
  group: Pick<RecordedGroup, 'step' | 'tmp' | 'owner' | 'host'>,
): boolean => {
  const file = pendingFileOf(dir, group.step)
  let pending: PendingSpawn | null = null
  try {
    pending = parsePending(readFileSync(file, 'utf8'))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return true
    throw e
  }
  if (pending === null || pending.tmp !== group.tmp || pending.owner !== group.owner || pending.host !== group.host)
    return false
  rmSync(file, { force: true })
  return true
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

/** A spawn that was announced and may not have been recorded: the record that exists before the group does. */
export interface PendingSpawn {
  readonly host: string
  readonly owner: number
  readonly step: string
  readonly tmp: string
}

const pendingFileOf = (dir: string, step: string): string => join(dir, `pending-${step}.json`)

/** Written synchronously, **before** the spawn: a `SIGKILL` after it leaves this for a restart to find. */
export const recordPending = (dir: string, pending: { step: string; tmp: string }): void => {
  mkdirSync(dir, { recursive: true })
  const recorded: PendingSpawn = { host: hostName(), owner: process.pid, ...pending }
  writeFileSync(pendingFileOf(dir, pending.step), `${JSON.stringify(recorded)}\n`)
}

export const forgetPending = (dir: string, step: string): void => {
  rmSync(pendingFileOf(dir, step), { force: true })
}

/** Whether a file name in the groups directory is a pending-spawn record. */
export const isPendingFile = (name: string): boolean => /^pending-.+\.json$/.test(name)

export const parsePending = (text: string): PendingSpawn | null => {
  try {
    const v = JSON.parse(text) as Partial<Record<keyof PendingSpawn, unknown>>
    if (
      typeof v.host === 'string' &&
      typeof v.owner === 'number' &&
      typeof v.step === 'string' &&
      typeof v.tmp === 'string'
    )
      return v as PendingSpawn
    return null
  } catch {
    return null
  }
}
