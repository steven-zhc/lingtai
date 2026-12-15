/**
 * `lingtai ceiling raise` with stubbed spend ports and the memory store (#1003):
 * a spend that cannot be read, or one whose projection is stalled or being
 * rebuilt, is a refusal by name and appends nothing.
 */
import { CONTROL_STREAM, localDay } from '@lingtai/domain'
import { RAISE_REFUSALS } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ceilingRaise, parseUsd } from '../src/ceiling-raise.ts'

const NOW = new Date(2026, 10, 11, 14, 0, 0)
const REACHED = { day: localDay(NOW), reportedUsd: 20, estimatedUsd: 5, ceilingUsd: 25 }

async function setup() {
  const store = createMemoryEventStore()
  await store.append(CONTROL_STREAM, 0, [{ type: 'DayCeilingReached', actor: 'conductor', data: REACHED }])
  const lines: string[] = []
  return { store, lines, log: (l: string) => lines.push(l) }
}

const healthy = {
  lags: () => Effect.succeed([]),
  rebuilding: () => null,
  rebuilds: () => 0,
  now: () => NOW,
  rows: () => Effect.succeed([]),
  ceiling: () => 25 as number | undefined,
}

let savedNoColor: string | undefined
beforeEach(() => {
  savedNoColor = process.env['NO_COLOR']
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  if (savedNoColor === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = savedNoColor
})

describe('ceilingRaise', () => {
  it('refuses, and appends nothing, when the spend cannot be read', async () => {
    const { store, lines, log } = await setup()
    const code = await Effect.runPromise(
      ceilingRaise({
        ...healthy,
        rows: () => Effect.die(new Error('no table')),
        toUsd: 40,
        by: 'human:steven',
        store,
        log,
      }),
    )
    expect(code).toBe(1)
    expect(lines.join('\n')).toContain('no table')
    expect(await store.read(CONTROL_STREAM)).toHaveLength(1)
  })

  it('refuses, and appends nothing, when limits.day_usd does not parse', async () => {
    const { store, lines, log } = await setup()
    const code = await Effect.runPromise(
      ceilingRaise({
        ...healthy,
        ceiling: () => {
          throw new Error('day_usd: not a number')
        },
        toUsd: 40,
        by: 'human:steven',
        store,
        log,
      }),
    )
    expect(code).toBe(1)
    expect(lines.join('\n')).toContain('day_usd')
    expect(await store.read(CONTROL_STREAM)).toHaveLength(1)
  })

  it('refuses, and appends nothing, while the spend projection is rebuilding', async () => {
    const { store, lines, log } = await setup()
    const code = await Effect.runPromise(
      ceilingRaise({
        ...healthy,
        rebuilding: () => 'the spend projection is being rebuilt',
        toUsd: 40,
        by: 'human:steven',
        store,
        log,
      }),
    )
    expect(code).toBe(1)
    expect(lines.join('\n')).toContain('being rebuilt')
    expect(await store.read(CONTROL_STREAM)).toHaveLength(1)
  })

  it('refuses, and appends nothing, while the spend projection is stalled', async () => {
    const { store, lines, log } = await setup()
    const code = await Effect.runPromise(
      ceilingRaise({
        ...healthy,
        lags: () =>
          Effect.succeed([{ name: 'spend', lag: 9n, updatedAt: new Date(NOW.getTime() - 3_600_000) } as never]),
        toUsd: 40,
        by: 'human:steven',
        store,
        log,
      }),
    )
    expect(code).toBe(1)
    expect(lines.join('\n')).toContain('behind')
    expect(await store.read(CONTROL_STREAM)).toHaveLength(1)
  })

  it('raises, and says what the configuration still says', async () => {
    const { store, lines, log } = await setup()
    const code = await Effect.runPromise(ceilingRaise({ ...healthy, toUsd: 40, by: 'human:steven', store, log }))
    expect(code).toBe(0)
    expect(lines).toEqual([
      '✓ ceiling raised',
      "  today's ceiling raised to $40.00 by human:steven — until midnight; the configuration still says $25.00",
    ])
    expect(lines.join('\n')).not.toContain('\x1b')
    expect((await store.read(CONTROL_STREAM)).map((e) => e.type)).toEqual(['DayCeilingReached', 'DayCeilingLifted'])
  })

  it('answers no-ceiling with the sentence that names limits.day_usd when none is configured', async () => {
    const store = createMemoryEventStore()
    const lines: string[] = []
    const code = await Effect.runPromise(
      ceilingRaise({
        ...healthy,
        ceiling: () => undefined,
        toUsd: 40,
        by: 'human:steven',
        store,
        log: (l) => lines.push(l),
      }),
    )
    expect(code).toBe(1)
    expect(lines).toEqual(['✗ ceiling not raised (no-ceiling)', `  ${RAISE_REFUSALS['no-ceiling']}`])
    expect(await store.read(CONTROL_STREAM)).toEqual([])
  })

  it('raises with nothing standing', async () => {
    const store = createMemoryEventStore()
    const lines: string[] = []
    const code = await Effect.runPromise(
      ceilingRaise({ ...healthy, toUsd: 40, by: 'human:steven', store, log: (l) => lines.push(l) }),
    )
    expect(code).toBe(0)
    expect((await store.read(CONTROL_STREAM)).map((e) => e.type)).toEqual(['DayCeilingLifted'])
  })
})

describe('parseUsd', () => {
  it('takes a positive number of dollars and nothing else', () => {
    expect(parseUsd('40')).toBe(40)
    expect(parseUsd('12.5')).toBe(12.5)
    for (const bad of [undefined, '', '0', '-3', 'abc', '40abc', 'Infinity', 'NaN'])
      expect(parseUsd(bad)).toBeUndefined()
  })
})
