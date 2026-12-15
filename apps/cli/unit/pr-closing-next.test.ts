/** The closing `next:` names the first wait the report displays, and a table is budgeted for the indent a section adds. */
import { prStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { EventStore } from '@lingtai/event-store/store'
import { recordPrNumber } from '@lingtai/project/test/pr-numbers'
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { stripColour } from '../src/output.ts'
import { type PrWorld, prReport } from '../src/pr.ts'

const team = {
  mode: 'team',
  branch: { main: 'main', personal: 'lingtai-team' },
  runtime: { agent: 'claude-code', limits: { attempt: { conflictResolutions: 3 } } },
} as unknown as Recipe
const MAIN = 'a'.repeat(40)
const HEAD = 'f'.repeat(40)

const world = (store: EventStore): PrWorld => ({
  store,
  recipe: () => Effect.succeed(team),
  describe: () => Effect.succeed({ title: 'T', body: 'B' }),
  prFixes: { tasks: () => Effect.succeed([]), claim: () => Effect.succeed({ cutFromPr: null, claimedAt: null }) },
  holder: async () => null,
  now: () => 0,
  sleep: async () => {},
})

/** PR `n` merged on the host whose catch-up conflicted and waits on a person. */
const mergedWaiting = async (store: EventStore, n: number): Promise<void> => {
  await store.append(prStream('p', n), 0, [
    { type: 'PrSubmitRequested', actor: 'human:steven', data: { by: 'human:steven' } },
    {
      type: 'PrInProgress',
      actor: 'conductor',
      data: {
        because: 'submit',
        branch: 'lingtai-team',
        main: 'main',
        prBranch: `lingtai-team-pr-${n}`,
        frozenSha: HEAD,
        tickets: [],
      },
    },
    { type: 'PrMerged', actor: 'conductor', data: { how: 'host', headSha: HEAD, mergeSha: 'c'.repeat(40) } },
    { type: 'PrCatchUpFailed', actor: 'conductor', data: { mainSha: MAIN, why: 'conflict', detail: 'x' } },
  ] as never)
  await recordPrNumber(store, 'p', n)
}

const lines = async (store: EventStore, columns?: number): Promise<string[]> =>
  (await Effect.runPromise(prReport('p', world(store), { columns }))).lines.map(stripColour)

describe('the closing next: names the first displayed wait', () => {
  it('a merged PR whose catch-up waits, with no open PR, closes with the retry', async () => {
    const store = createMemoryEventStore()
    await mergedWaiting(store, 1)
    const out = await lines(store)
    expect(out.join('\n')).toContain('catch-up waiting: conflict')
    expect(out.at(-1)).toBe('next: lingtai pr retry p --pr 1')
  })

  it('an earlier PR’s catch-up comes before a newer open PR’s own wait', async () => {
    const store = createMemoryEventStore()
    await mergedWaiting(store, 1)
    await store.append(prStream('p', 2), 0, [
      { type: 'PrSubmitRequested', actor: 'human:steven', data: { by: 'human:steven' } },
      {
        type: 'PrInProgress',
        actor: 'conductor',
        data: {
          because: 'submit',
          branch: 'lingtai-team',
          main: 'main',
          prBranch: 'lingtai-team-pr-2',
          frozenSha: HEAD,
          tickets: [],
        },
      },
      {
        type: 'PrWaiting',
        actor: 'conductor',
        data: { step: 'ci', reason: 'ci-red', detail: 'a check failed', headSha: HEAD },
      },
    ] as never)
    await recordPrNumber(store, 'p', 2)
    const out = await lines(store)
    expect(out.at(-1)).toBe('next: lingtai pr retry p --pr 1')
    expect(out.filter((l) => l.startsWith('next:'))).toHaveLength(1)
  })
})

describe('a table is budgeted for the indent its section adds', () => {
  it('a table exactly as wide as the terminal falls back to key/value blocks', async () => {
    const store = createMemoryEventStore()
    await store.append(prStream('p', 1), 0, [
      { type: 'PrSubmitRequested', actor: 'human:steven', data: { by: 'human:steven' } },
      {
        type: 'PrInProgress',
        actor: 'conductor',
        data: {
          because: 'submit',
          branch: 'lingtai-team',
          main: 'main',
          prBranch: 'lingtai-team-pr-1',
          frozenSha: HEAD,
          tickets: [],
        },
      },
    ] as never)
    await recordPrNumber(store, 'p', 1)
    const wide = await lines(store)
    const header = wide.findIndex((l) => /STEP +STATE +HEAD/.test(l))
    expect(header).toBeGreaterThan(-1)
    const block = wide.slice(header).filter((l, i, all) => all.slice(0, i).every((x) => x !== ''))
    const tableWidth = Math.max(...block.map((l) => l.length)) - 2
    const exact = await lines(store, tableWidth)
    expect(exact.some((l) => /STEP +STATE +HEAD/.test(l))).toBe(false)
    const roomy = await lines(store, tableWidth + 2)
    expect(roomy.some((l) => /STEP +STATE +HEAD/.test(l))).toBe(true)
  })
})
