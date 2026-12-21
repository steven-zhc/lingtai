/**
 * The environment a `verify:` action started is stopped by the next conductor before it releases the claim (#1648).
 *
 * Integration, by 0060 §1: a real detached process group, a real directory for the home, `ps` and `kill`. The
 * claim is a memory log's, held by a worker that is gone, as in `unit/reconcile-release.test.ts`; what is new is
 * the group the dead conductor's run recorded under `<run>/verify/groups/` and that nothing else names.
 */
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { forgetPendingOf, groupsDirOf, verifyRunDirOf } from '@lingtai/conductor/environment-groups'
import { ticketStream } from '@lingtai/domain'
import type { ProjectState } from '@lingtai/domain'
import { aClaim } from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { killEnvironmentsEffect, reconcileEffect } from '../src/reconcile.ts'
import type { DaemonStore } from '../src/store.ts'

const PROJECT = 'lingtai'
const RUN = 'r1'
const STREAM = ticketStream(PROJECT, 1648)

const project: ProjectState = {
  project: PROJECT,
  owner: 'steven-zhc',
  base: 'main',
  configHash: 'seeded',
  fromSha: '0'.repeat(40),
  refused: null,
  paused: null,
  removed: null,
  recipe: null,
  sandboxObserved: null,
  highestPr: null,
  hosted: new Map(),
  version: 1,
  lastSeq: null,
}

let home: string
const spawned: number[] = []

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'reconcile-environments-'))
})
afterEach(() => {
  for (const pgid of spawned.splice(0)) {
    try {
      process.kill(-pgid, 'SIGKILL')
    } catch {
      // already gone
    }
  }
  rmSync(home, { recursive: true, force: true })
})

const groupAlive = (pgid: number): boolean => {
  try {
    process.kill(-pgid, 0)
    return true
  } catch {
    return false
  }
}

const settled = async (done: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 25))
}

/** A detached group of its own, as an environment's `start` is: the leader is a `sh -c`. */
const STARTED = 'Wed Dec 2 12:00:00 2026'

const serve = (): { pgid: number; command: string; live?: string } => {
  const child = spawn('sh', ['-c', 'sleep 300'], { detached: true, stdio: 'ignore' })
  child.unref()
  spawned.push(child.pid!)
  return { pgid: child.pid!, command: 'sh -c sleep 300' }
}

/**
 * The process table as `ps` prints it, for the groups this test made: `ps` itself is not reachable from every sandbox.
 * `live` is the command the leader runs now, which an `exec` makes other than the one recorded.
 */
const table =
  (started: string, ...groups: Array<{ pgid: number; command: string; live?: string }>) =>
  (): Promise<string> =>
    Promise.resolve(groups.map((g) => `${g.pgid} ${g.pgid} ${started} ${g.live ?? g.command}`).join('\n'))

/** A record as a conductor that is gone wrote it: owned by another pid. */
const record = (group: { pgid: number; command: string }, over: Record<string, unknown> = {}): string => {
  const dir = groupsDirOf(verifyRunDirOf(home, PROJECT, RUN))
  mkdirSync(dir, { recursive: true })
  const tmp = join(tmpdir(), `lingtai-env-${group.pgid}`)
  mkdirSync(tmp, { recursive: true })
  const file = join(dir, `${group.pgid}.json`)
  writeFileSync(
    file,
    JSON.stringify({
      host: process.env['HOSTNAME'] ?? 'local',
      owner: 1,
      pgid: group.pgid,
      step: 'start',
      command: group.command,
      started: STARTED,
      tmp,
      ...over,
    }),
  )
  return file
}

describe('the environment a dead conductor left', () => {
  it('is killed before the claim is released, with its {tmp} and its record', async () => {
    const group = serve()
    const file = record(group)
    const tmp = join(tmpdir(), `lingtai-env-${group.pgid}`)
    expect(groupAlive(group.pgid)).toBe(true)

    const store = createMemoryEventStore()
    await store.append(STREAM, 0, aClaim(makeStream(STREAM), RUN, 'dead'))
    const daemonStore = { streams: () => Effect.succeed([STREAM]) } as unknown as DaemonStore
    const found = await Effect.runPromise(
      reconcileEffect({
        store,
        daemonStore,
        projects: [project],
        worker: 'elsewhere:1',
        home,
        ps: table(STARTED, group),
      }),
    )

    const released = found.find((f) => f.stream === STREAM)!
    expect(released.action).toBe('released')
    expect(released.actual).toContain(`killed start group ${group.pgid}`)
    expect((await store.read(STREAM)).map((e) => e.type)).toContain('TicketReleased')
    await settled(() => !groupAlive(group.pgid))
    expect(groupAlive(group.pgid)).toBe(false)
    expect(existsSync(tmp)).toBe(false)
    expect(existsSync(file)).toBe(false)
  })

  it('a pid that has been reused by something else is not killed', async () => {
    const group = serve()
    const file = record(group, { started: 'Tue Dec 1 09:00:00 2026' })
    const said = await Effect.runPromise(killEnvironmentsEffect(home, RUN, table(STARTED, group)))
    expect(said.join('\n')).toContain('not ours')
    expect(groupAlive(group.pgid)).toBe(true)
    expect(existsSync(file)).toBe(true)
    rmSync(join(tmpdir(), `lingtai-env-${group.pgid}`), { recursive: true, force: true })
  })

  it('a start that exec’d into the application is still killed, though its command line is no longer the recorded one', async () => {
    const group = { ...serve(), command: 'sh -c exec node server.js', live: 'node server.js' }
    const file = record(group)
    const said = await Effect.runPromise(killEnvironmentsEffect(home, RUN, table(STARTED, group)))
    expect(said.join('\n')).toContain(`killed start group ${group.pgid}`)
    await settled(() => !groupAlive(group.pgid))
    expect(groupAlive(group.pgid)).toBe(false)
    expect(existsSync(file)).toBe(false)
  })

  it('a leader that cannot be told by a start time is reported and left', async () => {
    const group = serve()
    const file = record(group, { started: null })
    const said = await Effect.runPromise(killEnvironmentsEffect(home, RUN, table(STARTED, group)))
    expect(said.join('\n')).toContain('no start time')
    expect(groupAlive(group.pgid)).toBe(true)
    expect(existsSync(file)).toBe(true)
    rmSync(join(tmpdir(), `lingtai-env-${group.pgid}`), { recursive: true, force: true })
  })

  it('a claim is not released over an environment that could not be stopped', async () => {
    const group = serve()
    const file = record(group, { started: null })
    const store = createMemoryEventStore()
    await store.append(STREAM, 0, aClaim(makeStream(STREAM), RUN, 'dead'))
    const daemonStore = { streams: () => Effect.succeed([STREAM]) } as unknown as DaemonStore
    const found = await Effect.runPromise(
      reconcileEffect({
        store,
        daemonStore,
        projects: [project],
        worker: 'elsewhere:1',
        home,
        ps: table(STARTED, group),
      }),
    )
    const held = found.find((f) => f.stream === STREAM)!
    expect(held.action).toBe('reported')
    expect(held.actual).toContain('its environment is not stopped')
    expect((await store.read(STREAM)).map((e) => e.type)).not.toContain('TicketReleased')
    expect(groupAlive(group.pgid)).toBe(true)
    expect(existsSync(file)).toBe(true)
    process.kill(-group.pgid, 'SIGKILL')
    rmSync(join(tmpdir(), `lingtai-env-${group.pgid}`), { recursive: true, force: true })
  })

  it('a group on another machine is reported and left', async () => {
    const group = serve()
    const file = record(group, { host: 'some-other-host' })
    const said = await Effect.runPromise(killEnvironmentsEffect(home, RUN))
    expect(said.join('\n')).toContain('some-other-host')
    expect(groupAlive(group.pgid)).toBe(true)
    expect(existsSync(file)).toBe(true)
    rmSync(join(tmpdir(), `lingtai-env-${group.pgid}`), { recursive: true, force: true })
  })

  it('a group that is already gone is said so, and its record removed', async () => {
    const group = serve()
    process.kill(-group.pgid, 'SIGKILL')
    await settled(() => !groupAlive(group.pgid))
    const file = record(group)
    const said = await Effect.runPromise(killEnvironmentsEffect(home, RUN))
    expect(said.join('\n')).toContain('is gone')
    expect(existsSync(file)).toBe(false)
  })

  const claimed = async () => {
    const store = createMemoryEventStore()
    await store.append(STREAM, 0, aClaim(makeStream(STREAM), RUN, 'dead'))
    const daemonStore = { streams: () => Effect.succeed([STREAM]) } as unknown as DaemonStore
    return { store, daemonStore }
  }
  const reconciled = (held: Awaited<ReturnType<typeof claimed>>, ps?: () => Promise<string>) =>
    Effect.runPromise(
      reconcileEffect({
        store: held.store,
        daemonStore: held.daemonStore,
        projects: [project],
        worker: 'elsewhere:1',
        home,
        ...(ps === undefined ? {} : { ps }),
      }),
    )
  const pendingFor = (group: { pgid: number }, over: Record<string, unknown> = {}): string => {
    const dir = groupsDirOf(verifyRunDirOf(home, PROJECT, RUN))
    const file = join(dir, 'pending-start.json')
    writeFileSync(
      file,
      JSON.stringify({
        host: process.env['HOSTNAME'] ?? 'local',
        owner: 1,
        step: 'start',
        tmp: join(tmpdir(), `lingtai-env-${group.pgid}`),
        ...over,
      }),
    )
    return file
  }

  // A directory that cannot be read is not a directory with nothing in it: a mode of 0 is how `EACCES` is made.
  it.skipIf(process.getuid?.() === 0)(
    'a groups directory that cannot be read is not an empty one: the claim is not released over it',
    async () => {
      const group = serve()
      record(group)
      const dir = groupsDirOf(verifyRunDirOf(home, PROJECT, RUN))
      const held = await claimed()
      chmodSync(dir, 0o000)
      try {
        const found = await reconciled(held, table(STARTED, group))
        const f = found.find((x) => x.stream === STREAM)!
        expect(f.action).toBe('reported')
        expect(f.actual).toContain('could not be read')
        expect((await held.store.read(STREAM)).map((e) => e.type)).not.toContain('TicketReleased')
        expect(groupAlive(group.pgid)).toBe(true)
      } finally {
        chmodSync(dir, 0o755)
      }
      rmSync(join(tmpdir(), `lingtai-env-${group.pgid}`), { recursive: true, force: true })
    },
  )

  it.skipIf(process.getuid?.() === 0)(
    'a runs directory that cannot be read is said so, not taken for none',
    async () => {
      const group = serve()
      record(group)
      chmodSync(join(home, 'runs'), 0o000)
      try {
        const said = await Effect.runPromise(killEnvironmentsEffect(home, RUN, table(STARTED, group)))
        expect(said.join('\n')).toContain('could not be read')
      } finally {
        chmodSync(join(home, 'runs'), 0o755)
      }
      expect(groupAlive(group.pgid)).toBe(true)
      process.kill(-group.pgid, 'SIGKILL')
      rmSync(join(tmpdir(), `lingtai-env-${group.pgid}`), { recursive: true, force: true })
    },
  )

  it('a pending record beside the group it announced is that group’s own: the group is killed, the claim released', async () => {
    const group = serve()
    record(group)
    const pending = pendingFor(group)
    const held = await claimed()
    const found = await reconciled(held, table(STARTED, group))
    expect(found.find((x) => x.stream === STREAM)!.action).toBe('released')
    expect((await held.store.read(STREAM)).map((e) => e.type)).toContain('TicketReleased')
    await settled(() => !groupAlive(group.pgid))
    expect(groupAlive(group.pgid)).toBe(false)
    expect(existsSync(pending)).toBe(false)
  })

  it('a pending record with no group beside it still holds the claim, and a pending record of another spawn does too', async () => {
    const group = serve()
    record(group)
    const other = pendingFor(group, { tmp: join(tmpdir(), 'lingtai-env-not-this-one') })
    const held = await claimed()
    const found = await reconciled(held, table(STARTED, group))
    const f = found.find((x) => x.stream === STREAM)!
    expect(f.action).toBe('reported')
    expect(f.actual).toContain('spawned and never recorded')
    expect((await held.store.read(STREAM)).map((e) => e.type)).not.toContain('TicketReleased')
    expect(existsSync(other)).toBe(true)
  })

  it('forgetPendingOf says whether the record is gone: another spawn’s is left standing and is not reported as removed', () => {
    const group = serve()
    const dir = groupsDirOf(verifyRunDirOf(home, PROJECT, RUN))
    mkdirSync(dir, { recursive: true })
    const own = {
      step: 'start',
      tmp: join(tmpdir(), `lingtai-env-${group.pgid}`),
      owner: 1,
      host: process.env['HOSTNAME'] ?? 'local',
    }
    expect(forgetPendingOf(dir, own)).toBe(true) // none there at all
    const other = pendingFor(group, { tmp: join(tmpdir(), 'lingtai-env-not-this-one') })
    expect(forgetPendingOf(dir, own)).toBe(false)
    expect(existsSync(other)).toBe(true)
    const mine = pendingFor(group)
    expect(forgetPendingOf(dir, own)).toBe(true)
    expect(existsSync(mine)).toBe(false)
  })

  it('nothing recorded for the run is nothing to do', async () => {
    expect(await Effect.runPromise(killEnvironmentsEffect(home, RUN))).toEqual([])
  })
})
