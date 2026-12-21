/**
 * `removeProject` and `archiveProject` (#1933): what refuses a removal, what it appends, and what the port is asked.
 * The disk is a fake that records its calls; there is no read method on the port to record.
 */
import { prStream, projectStream, ticketStream } from '@lingtai/domain'
import type { Log } from '@lingtai/event-store'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type ArchivePort, archiveProject, loadProjectsEffect, lockKeyProject, removeProject } from '../src/index.ts'

const HOME = '/home/me/.lingtai'
const ev = (type: string, data: unknown) => ({ type, actor: 'human:me', data }) as never

async function world(options: { paused?: boolean; removed?: boolean } = {}) {
  const store = createMemoryEventStore()
  const streams: string[] = [projectStream('foo')]
  await store.append(projectStream('foo'), 0, [
    ev('ProjectConfigured', { project: 'foo', owner: 'o', base: 'main', configHash: 'h', fromSha: 's' }),
  ])
  if (options.paused !== false) {
    await store.append(projectStream('foo'), 1, [ev('ProjectPaused', { project: 'foo', by: 'human:me' })])
  }
  if (options.removed) {
    const v = options.paused !== false ? 2 : 1
    await store.append(projectStream('foo'), v, [
      ev('ProjectRemoved', { project: 'foo', by: 'human:me', archive: 'removed/foo' }),
    ])
  }
  const log = {
    store,
    queries: { projectStreams: async (prefix: string) => streams.filter((s) => s.startsWith(prefix)) },
  } as unknown as Log
  const add = async (stream: string, events: unknown[]) => {
    streams.push(stream)
    await store.append(stream, 0, events as never)
  }
  return { store, log, add }
}

function fakePort(files: string[], locks: Record<string, string | null> = {}) {
  const present = new Set(files)
  const calls: string[] = []
  const lockSet = new Map(Object.entries(locks))
  const port: ArchivePort = {
    exists: (p) => Effect.sync(() => present.has(p)),
    mkdir: (p) => Effect.sync(() => void calls.push(`mkdir ${p}`)),
    rename: (from, to) =>
      Effect.sync(() => {
        calls.push(`rename ${from} -> ${to}`)
        if (!present.has(from)) return 'gone' as const
        present.delete(from)
        present.add(to)
        return 'moved' as const
      }),
    chmod: (p, mode) => Effect.sync(() => void calls.push(`chmod ${p} ${mode.toString(8)}`)),
    lockKeys: () => Effect.sync(() => [...lockSet.keys()]),
    lockHolder: (k) => Effect.sync(() => lockSet.get(k) ?? null),
    deleteLock: (k) =>
      Effect.sync(() => {
        if (lockSet.get(k) != null) return 'held' as const
        calls.push(`deleteLock ${k}`)
        lockSet.delete(k)
        return 'deleted' as const
      }),
  }
  return { port, calls, present }
}

const run = <A>(e: Effect.Effect<A, Error>) => Effect.runPromise(e)
const claimed = ev('TicketClaimed', { runId: 'r1', worker: 'w', title: null, kind: null })

describe('removeProject refuses', () => {
  it('an unregistered name, appending nothing', async () => {
    const { log, store } = await world()
    const { port } = fakePort([])
    const a = await run(removeProject('nope', 'human:me', log, port, HOME))
    expect(a).toMatchObject({
      kind: 'refused',
      holders: [{ what: expect.stringContaining('no project named "nope"') }],
    })
    expect(await store.read(projectStream('nope'))).toEqual([])
  })

  it('an unpaused project, naming the command', async () => {
    const { log, store } = await world({ paused: false })
    const a = await run(removeProject('foo', 'human:me', log, fakePort([]).port, HOME))
    expect(a).toMatchObject({ kind: 'refused', holders: [{ then: 'lingtai pause foo' }] })
    expect((await store.read(projectStream('foo'))).length).toBe(1)
  })

  it('a claimed ticket, but not a queued one', async () => {
    const w = await world()
    await w.add(ticketStream('foo', 7), [
      ev('TicketDiscovered', {
        project: 'foo',
        source: 'github-issue',
        externalRef: '7',
        title: 't',
        kind: 'bug',
        labels: [],
      }),
    ])
    expect(await run(removeProject('foo', 'human:me', w.log, fakePort([]).port, HOME))).toMatchObject({
      kind: 'removed',
    })

    const c = await world()
    await c.add(ticketStream('foo', 8), [
      ev('TicketDiscovered', {
        project: 'foo',
        source: 'github-issue',
        externalRef: '8',
        title: 't',
        kind: 'bug',
        labels: [],
      }),
      claimed,
    ])
    const a = await run(removeProject('foo', 'human:me', c.log, fakePort([]).port, HOME))
    expect(a).toMatchObject({ kind: 'refused', holders: [{ what: expect.stringContaining('foo#8') }] })
    expect((a as unknown as { holders: { what: string }[] }).holders[0]!.what).toContain('r1')
    expect((await c.store.read(projectStream('foo'))).length).toBe(2)
  })

  it('a PR in progress, and a SyncRoundStarted as the last event', async () => {
    const inProgress = ev('PrInProgress', {
      because: 'submit',
      branch: 'b',
      main: 'm',
      frozenSha: 's',
      prBranch: 'p',
      tickets: [],
    })
    for (const events of [
      [ev('PrSubmitRequested', { by: 'x' }), inProgress],
      [
        ev('PrSubmitRequested', { by: 'x' }),
        ev('PrClosed', { headSha: 'h' }),
        ev('SyncRoundStarted', { merging: 'main', commit: 'c', start: 's', round: 1 }),
      ],
    ]) {
      const w = await world()
      await w.store.append(projectStream('foo'), 2, [ev('ProjectPrNumbered', { project: 'foo', n: 1 })])
      await w.add(prStream('foo', 1), events)
      const a = await run(removeProject('foo', 'human:me', w.log, fakePort([]).port, HOME))
      expect(a).toMatchObject({ kind: 'refused', holders: [{ what: expect.stringContaining('PR 1') }] })
    }
  })

  it('a held lock of the project, and a removed/<name> that already exists', async () => {
    const w = await world()
    const held = fakePort([], { 'seed:foo:1': 'pid 9' })
    expect(await run(removeProject('foo', 'human:me', w.log, held.port, HOME))).toMatchObject({ kind: 'refused' })
    const there = fakePort([`${HOME}/removed/foo`])
    const a = await run(removeProject('foo', 'human:me', w.log, there.port, HOME))
    expect(a).toMatchObject({ kind: 'refused', holders: [{ what: `${HOME}/removed/foo already exists` }] })
    expect(there.calls).toEqual([])
  })
})

describe('removeProject appends', () => {
  it('one ProjectRemoved naming its archive, and the project leaves loadProjectsEffect', async () => {
    const w = await world()
    const before = await Effect.runPromise(loadProjectsEffect(w.log))
    expect(before.map((p) => p.project)).toEqual(['foo'])
    const a = await run(removeProject('foo', 'human:me', w.log, fakePort([]).port, HOME))
    expect(a).toEqual({ kind: 'removed', archive: 'removed/foo' })
    const events = await w.store.read(projectStream('foo'))
    expect(events.filter((e) => e.type === 'ProjectRemoved')).toHaveLength(1)
    expect(events.at(-1)!.data).toEqual({ project: 'foo', by: 'human:me', archive: 'removed/foo' })
    expect(await Effect.runPromise(loadProjectsEffect(w.log))).toEqual([])
  })

  it('a second run after a crash finishes the move and appends nothing', async () => {
    const w = await world({ removed: true })
    const env = `${HOME}/removed/foo/env/foo.env`
    const f = fakePort([`${HOME}/removed/foo`, env, `${HOME}/worktrees/foo`])
    const a = await run(removeProject('foo', 'human:me', w.log, f.port, HOME))
    expect(a).toEqual({ kind: 'finish', archive: 'removed/foo' })
    expect((await w.store.read(projectStream('foo'))).length).toBe(3)
    const report = await run(archiveProject('foo', 'removed/foo', HOME, f.port))
    expect(report.moved).toEqual(['worktrees/foo'])
    expect(f.calls).toContain(`rename ${HOME}/worktrees/foo -> ${HOME}/removed/foo/worktrees/foo`)
    // The env file crossed in the crashed run; the chmod is still owed and is applied.
    expect(f.calls).toContain(`chmod ${env} 600`)
  })
})

describe('archiveProject', () => {
  it('moves entries at home-relative paths, chmods the env file after its rename, deletes only foo`s locks', async () => {
    const f = fakePort([`${HOME}/foo`, `${HOME}/env/foo.env`, `${HOME}/repos/foo.git`, `${HOME}/repos/foo-bar.git`], {
      'add:foo': null,
      'decide:ticket-foo-3': null,
      'seed:foo:9': null,
      'merge:foo:main': null,
      'seed:foo-bar:1': null,
      'decide:ticket-foo-bar-2': null,
      'add:foo-bar': null,
    })
    const r = await run(archiveProject('foo', 'removed/foo', HOME, f.port))
    expect(r.moved).toEqual(['foo', 'env/foo.env', 'repos/foo.git'])
    expect(r.skipped).toEqual(['worktrees/foo', 'runs/foo', 'cache/foo'])
    const rename = f.calls.indexOf(`rename ${HOME}/env/foo.env -> ${HOME}/removed/foo/env/foo.env`)
    expect(rename).toBeGreaterThan(-1)
    expect(f.calls.indexOf(`chmod ${HOME}/removed/foo/env/foo.env 600`)).toBeGreaterThan(rename)
    expect(f.present.has(`${HOME}/repos/foo-bar.git`)).toBe(true)
    expect(f.calls.filter((c) => c.startsWith('deleteLock')).sort()).toEqual([
      'deleteLock add:foo',
      'deleteLock decide:ticket-foo-3',
      'deleteLock merge:foo:main',
      'deleteLock seed:foo:9',
    ])
    expect(Object.keys(f.port)).not.toContain('read')
  })

  it('never overwrites a destination, and says where it stopped', async () => {
    const f = fakePort([`${HOME}/env/foo.env`, `${HOME}/removed/foo/env/foo.env`])
    const r = await run(archiveProject('foo', 'removed/foo', HOME, f.port))
    expect(r.failure?.at).toBe('env/foo.env')
    expect(f.calls.some((c) => c.startsWith('rename'))).toBe(false)
  })

  it('leaves a held lock whole and names it', async () => {
    const f = fakePort([], { 'seed:foo:1': 'pid 9' })
    const r = await run(archiveProject('foo', 'removed/foo', HOME, f.port))
    expect(r.locksLeft).toEqual(['seed:foo:1'])
    expect(f.calls.some((c) => c.startsWith('deleteLock'))).toBe(false)
  })
})

describe('archiveProject after the append', () => {
  it('skips a source another removal moved between the two looks', async () => {
    const f = fakePort([`${HOME}/foo`])
    let looks = 0
    const exists = f.port.exists
    const port: ArchivePort = {
      ...f.port,
      exists: (p) =>
        p === `${HOME}/foo` && ++looks === 2
          ? Effect.sync(() => false)
          : p === `${HOME}/removed/foo/foo`
            ? Effect.succeed(true)
            : exists(p),
    }
    const r = await run(archiveProject('foo', 'removed/foo', HOME, port))
    expect(r.failure).toBeNull()
    expect(r.skipped).toContain('foo')
  })

  it('chmods an env file already moved even when a later move fails', async () => {
    const f = fakePort([`${HOME}/env/foo.env`, `${HOME}/repos/foo.git`])
    const port: ArchivePort = {
      ...f.port,
      rename: (from, to) => (from.endsWith('foo.git') ? Effect.fail(new Error('EXDEV')) : f.port.rename(from, to)),
    }
    const r = await run(archiveProject('foo', 'removed/foo', HOME, port))
    expect(r.failure?.at).toBe('repos/foo.git')
    expect(r.moved).toEqual(['env/foo.env'])
    expect(f.calls).toContain(`chmod ${HOME}/removed/foo/env/foo.env 600`)
  })

  it('reports errors from the chmod, the lock directory and a lock delete instead of throwing', async () => {
    const env = `${HOME}/env/foo.env`
    const a = fakePort([env])
    const chmodFails: ArchivePort = { ...a.port, chmod: () => Effect.fail(new Error('EPERM')) }
    const r1 = await run(archiveProject('foo', 'removed/foo', HOME, chmodFails))
    expect(r1.moved).toEqual(['env/foo.env'])
    expect(r1.failure?.why).toBe('EPERM')

    const b = fakePort([], { 'add:foo': null })
    const listFails: ArchivePort = { ...b.port, lockKeys: () => Effect.fail(new Error('EACCES')) }
    expect((await run(archiveProject('foo', 'removed/foo', HOME, listFails))).failure?.why).toBe('EACCES')
    const deleteFails: ArchivePort = { ...b.port, deleteLock: () => Effect.fail(new Error('EACCES')) }
    expect((await run(archiveProject('foo', 'removed/foo', HOME, deleteFails))).failure?.at).toBe('lock add:foo')

    const mkdirFails: ArchivePort = { ...b.port, mkdir: () => Effect.fail(new Error('EROFS')) }
    const r4 = await run(archiveProject('foo', 'removed/foo', HOME, mkdirFails))
    expect(r4.failure?.why).toBe('EROFS')
    expect(r4.notMoved).toHaveLength(6)
  })

  it('leaves a lock that was taken after the check, because the delete is asked to refuse a held one', async () => {
    const f = fakePort([], { 'decide:ticket-foo-7': null })
    const taken: ArchivePort = { ...f.port, deleteLock: () => Effect.succeed('held' as const) }
    const r = await run(archiveProject('foo', 'removed/foo', HOME, taken))
    expect(r.locksLeft).toEqual(['decide:ticket-foo-7'])
    expect(r.locksDeleted).toEqual([])
  })
})

describe('lockKeyProject', () => {
  it('reads the project out of each key kind, and nothing else`s', () => {
    expect(lockKeyProject('decide:ticket-foo-bar-3')).toBe('foo-bar')
    expect(lockKeyProject('add:foo-bar')).toBe('foo-bar')
    expect(lockKeyProject('seed:foo-bar:12')).toBe('foo-bar')
    expect(lockKeyProject('merge:foo-bar:main')).toBe('foo-bar')
    expect(lockKeyProject('conductor')).toBeNull()
    expect(lockKeyProject('board:3000')).toBeNull()
  })
})
