/**
 * #1103: the first Ctrl+C drains and says so once, and the drain is never interrupted. A fake loop
 * waits on a `Deferred`; the daemon is not stopped, and the beacon not given its last word, until
 * the pass finishes.
 */
import type { DaemonPort } from '@lingtai/daemon'
import { Context, Deferred, Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { daemonStopping } from '../src/daemon.ts'

const lines: string[] = []
beforeEach(() => {
  lines.length = 0
  process.env['NO_COLOR'] = '1'
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void lines.push(a.join(' ')))
})
afterEach(() => vi.restoreAllMocks())

const ticks = async (n = 5) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r))
}

function world(now?: () => number, extra: Partial<Parameters<typeof daemonStopping>[0]> = {}) {
  const release = Deferred.makeUnsafe<void>()
  const record: string[] = []
  const daemon: DaemonPort = {
    stopped: () => Effect.succeed('asked' as const),
    stop: () => Effect.sync(() => void record.push('daemon.stop')),
    stoppedProjections: [],
  }
  const stopping = daemonStopping({
    beacon: {
      say: (word) => Effect.sync(() => void record.push(`say ${word}`)),
      stop: (word) => Effect.sync(() => void record.push(`beacon.stop ${word}`)),
    },
    daemon,
    loop: () => ({
      stop: () =>
        Deferred.await(release).pipe(
          Effect.onInterrupt(() => Effect.sync(() => void record.push('interrupted'))),
          Effect.andThen(Effect.sync(() => void record.push('loop.stop'))),
        ),
    }),
    inFlight: () => Effect.succeed(['ticket-p-1']),
    clearListening: () => void record.push('clearListening'),
    services: Context.empty(),
    exit: (code) => void record.push(`exit ${code}`),
    ...(now ? { now } : {}),
    ...extra,
  })
  return { stopping, release, record }
}

describe('a SIGINT while a pass is in flight', () => {
  it('prints the draining lines once, and stops the daemon only after the pass finished', async () => {
    const { stopping, release, record } = world()
    stopping.onSignal('SIGINT')
    await ticks()

    const draining = lines.filter((l) => l.startsWith('draining —'))
    expect(draining).toHaveLength(1)
    expect(draining[0]).toContain('(ctrl-c)')
    expect(lines.filter((l) => l.includes('press ctrl-c again to stop now'))).toHaveLength(1)
    expect(record).toContain('say draining')
    // Waiting on the pass: nothing has been stopped.
    expect(record).not.toContain('daemon.stop')
    expect(record).not.toContain('beacon.stop stopping')

    Deferred.doneUnsafe(release, Effect.void)
    await ticks()
    expect(record.indexOf('loop.stop')).toBeLessThan(record.indexOf('beacon.stop stopping'))
    expect(record.indexOf('beacon.stop stopping')).toBeLessThan(record.indexOf('daemon.stop'))
    // The pass was never interrupted, and a drain does not exit the process itself.
    expect(record).not.toContain('interrupted')
    expect(record.some((r) => r.startsWith('exit'))).toBe(false)
  })

  it('a second press stops now, without waiting for the pass and without interrupting it', async () => {
    let t = 0
    const { stopping, release, record } = world(() => t)
    stopping.onSignal('SIGINT')
    await ticks()
    t = 600
    stopping.onSignal('SIGINT')
    await ticks()

    expect(lines.some((l) => l.startsWith('stopping now'))).toBe(true)
    expect(record).toContain('daemon.stop')
    expect(record).toContain('exit 0')
    expect(record).not.toContain('loop.stop')
    expect(record).not.toContain('interrupted')
    expect(lines.filter((l) => l.startsWith('draining —'))).toHaveLength(1)
    Deferred.doneUnsafe(release, Effect.void)
  })

  it.each([
    ['SIGINT', 'SIGINT'],
    ['SIGTERM', 'SIGINT'],
  ])('%s then %s 10 ms apart is one press: it drains and does not stop now (#1437)', async (a, b) => {
    let t = 0
    const { stopping, release, record } = world(() => t)
    stopping.onSignal(a)
    t = 10
    stopping.onSignal(b)
    await ticks()

    expect(lines.filter((l) => l.startsWith('draining —'))).toHaveLength(1)
    expect(lines.some((l) => l.startsWith('stopping now'))).toBe(false)
    Deferred.doneUnsafe(release, Effect.void)
    await ticks()
    expect(record).toContain('loop.stop')
    expect(record.some((r) => r.startsWith('exit'))).toBe(false)
  })
})

describe('a PR walk in flight (#1542)', () => {
  const walk = (over: Record<string, unknown> = {}) => ({
    project: 'comic-r3',
    n: 1,
    name: 'PR #5',
    step: 'sync',
    unread: false,
    ...over,
  })

  it('is named with its step, and with no attempt the second press does not say the next conductor kills it', async () => {
    let t = 0
    const { stopping, release } = world(() => t, {
      inFlight: () => Effect.succeed([]),
      prWalks: () => Effect.succeed([walk()]),
    })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.find((l) => l.startsWith('draining —'))).toContain('PR #5 of comic-r3 at sync')
    expect(lines.find((l) => l.startsWith('draining —'))).not.toContain('nothing is in flight')
    t = 600
    stopping.onSignal('SIGINT')
    await ticks()
    const second = lines.find((l) => l.startsWith('stopping now'))!
    expect(second).not.toContain('the next conductor kills it')
    expect(second).toContain('done again from its start')
    expect(second).toContain('nothing stops it')
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('with an attempt too, both are named and both costs said', async () => {
    let t = 0
    const { stopping, release } = world(() => t, { prWalks: () => Effect.succeed([walk()]) })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.find((l) => l.startsWith('draining —'))).toContain('PR #5 of comic-r3 at sync')
    t = 600
    stopping.onSignal('SIGINT')
    await ticks()
    const second = lines.find((l) => l.startsWith('stopping now'))!
    expect(second).toContain('the next conductor kills it')
    expect(second).toContain('done again from its start')
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('with only an attempt, the second press still says the next conductor kills its agent', async () => {
    let t = 0
    const { stopping, release } = world(() => t)
    stopping.onSignal('SIGINT')
    await ticks()
    t = 600
    stopping.onSignal('SIGINT')
    await ticks()
    const second = lines.find((l) => l.startsWith('stopping now'))!
    expect(second).toContain('the next conductor kills it')
    expect(second).not.toContain('done again')
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('a list that cannot be read is said so, never "nothing is in flight"', async () => {
    const { stopping, release } = world(undefined, {
      inFlight: () => Effect.succeed([]),
      prWalks: () => Effect.fail(new Error('store down')),
    })
    stopping.onSignal('SIGINT')
    await ticks()
    const first = lines.find((l) => l.startsWith('draining —'))!
    expect(first).toContain('a PR walk is in flight; which one could not be read')
    expect(first).not.toContain('nothing is in flight')
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('the wait sentence carries the limits it was given', async () => {
    const { stopping, release } = world(undefined, { limits: 'THE-RECIPES-CEILING' })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.some((l) => l.includes('THE-RECIPES-CEILING'))).toBe(true)
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('with nothing in flight and no walk it gives no limits and no wait line (#1579)', async () => {
    const { stopping, release } = world(undefined, {
      limits: 'THE-RECIPES-CEILING',
      inFlight: () => Effect.succeed([]),
    })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.some((l) => l.includes('THE-RECIPES-CEILING'))).toBe(false)
    expect(lines.some((l) => l.includes('What one may spend'))).toBe(false)
    expect(lines.some((l) => l.includes('waiting, not hung'))).toBe(false)
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('with only a PR walk in flight it is still waiting, but names no attempt limit', async () => {
    const { stopping, release } = world(undefined, {
      limits: 'THE-RECIPES-CEILING',
      inFlight: () => Effect.succeed([]),
      prWalks: () => Effect.succeed([{ project: 'p', n: 1, name: 'PR #5', step: 'sync', unread: false }]),
    })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.some((l) => l.includes('THE-RECIPES-CEILING'))).toBe(false)
    expect(lines.some((l) => l.includes('waiting, not hung'))).toBe(true)
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('with the attempt list unread it keeps the limits, because an attempt may be running', async () => {
    const { stopping, release } = world(undefined, {
      limits: 'THE-RECIPES-CEILING',
      inFlight: () => Effect.fail(new Error('task_view down')),
    })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.some((l) => l.includes('THE-RECIPES-CEILING'))).toBe(true)
    Deferred.doneUnsafe(release, Effect.void)
  })
})

describe('an attempt list that cannot be read (#1542)', () => {
  const unreadAttempts = () => Effect.fail(new Error('task_view down'))
  const walk = { project: 'comic-r3', n: 1, name: 'PR #5', step: 'sync', unread: false }

  it('is said so, and the second press still says the next conductor kills its agent', async () => {
    let t = 0
    const { stopping, release } = world(() => t, { inFlight: unreadAttempts })
    stopping.onSignal('SIGINT')
    await ticks()
    const first = lines.find((l) => l.startsWith('draining —'))!
    expect(first).toContain('which one could not be read')
    expect(first).not.toContain('nothing is in flight')
    t = 600
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.find((l) => l.startsWith('stopping now'))).toContain('the next conductor kills it')
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('with a named PR walk too, both costs are still said', async () => {
    let t = 0
    const { stopping, release } = world(() => t, { inFlight: unreadAttempts, prWalks: () => Effect.succeed([walk]) })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.find((l) => l.startsWith('draining —'))).toContain('PR #5 of comic-r3 at sync')
    t = 600
    stopping.onSignal('SIGINT')
    await ticks()
    const second = lines.find((l) => l.startsWith('stopping now'))!
    expect(second).toContain('the next conductor kills it')
    expect(second).toContain('done again from its start')
    Deferred.doneUnsafe(release, Effect.void)
  })

  it('both lists read empty is nothing held, however busy the loop is', async () => {
    let t = 0
    const { stopping, release } = world(() => t, { inFlight: () => Effect.succeed([]) })
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.find((l) => l.startsWith('draining —'))).toContain('nothing is in flight')
    t = 600
    stopping.onSignal('SIGINT')
    await ticks()
    expect(lines.find((l) => l.startsWith('stopping now'))).not.toContain('the next conductor kills it')
    Deferred.doneUnsafe(release, Effect.void)
  })
})
