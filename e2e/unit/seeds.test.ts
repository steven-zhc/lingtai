/** The seeds against the memory store: the history a seed states is one the record functions can reach. */
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { listPrs, readDraft } from '@lingtai/project'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { homeOf, seedNames, seeds } from '../env/seed/seeds.ts'

const recipes: string[] = []
const run = (name: string, args: unknown) => {
  const store = createMemoryEventStore()
  const env = { store, recipe: (p: string) => Effect.sync(() => void recipes.push(p)) }
  const seed = seeds[name]!
  return { store, done: Effect.runPromise(seed(args as never, env)) }
}

describe('prHistory', () => {
  it('reads PR 1 merged, PR 2 closed, and PR 2 ticket handed back to the draft', async () => {
    const { store, done } = run('prHistory', { project: 'demo', merged: [1], closed: [2] })
    await done
    const prs = await Effect.runPromise(listPrs('demo', store))
    expect(prs.map((p) => [p.n, p.status])).toEqual([
      [1, 'merged'],
      [2, 'closed'],
      [3, 'draft'],
    ])
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket)).toEqual(['102'])
    expect(recipes).toContain('demo')
  })

  it('keeps every ticket a closed PR handed back when a later PR is closed', async () => {
    const { store, done } = run('prHistory', { project: 'demo', closed: [1, 2] })
    await done
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket).sort()).toEqual(['101', '102'])
  })

  it('accepts a closed PR whose tickets a later merged PR took', async () => {
    const { store, done } = run('prHistory', { project: 'demo', closed: [1], merged: [2] })
    await done
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket)).toEqual([])
  })

  it('fails by name when a record function refuses', async () => {
    const { done } = run('prHistory', { project: 'twice', merged: [1, 1] })
    await expect(done).rejects.toThrow(/prHistory/)
  })
})

describe('the entry', () => {
  it('refuses to run without LINGTAI_HOME', () => {
    expect(homeOf({})).toEqual({ refused: expect.stringContaining('LINGTAI_HOME is not set') })
    expect(homeOf({ LINGTAI_HOME: '' })).toHaveProperty('refused')
    expect(homeOf({ LINGTAI_HOME: '/t/home' })).toBe('/t/home')
  })

  it('lists the seed names e2e/example.md lists', async () => {
    const { readFileSync } = await import('node:fs')
    const text = readFileSync(new URL('../example.md', import.meta.url), 'utf8')
    const listed = [...text.matchAll(/^- `(\w+)`/gm)].map((m) => m[1])
    expect(listed.sort()).toEqual(seedNames().sort())
  })
})
