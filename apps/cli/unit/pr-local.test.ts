/**
 * `lingtai pr` for a project whose remote is a path (#1544): the PR in review is a branch in the checkout, so the report
 * prints the two merge commands and no description to paste — and a project on another remote URL still prints the
 * description under *open the pull request by hand*.
 */
import { prStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { EventStore } from '@lingtai/event-store/store'
import { recordPrNumber } from '@lingtai/project/test/pr-numbers'
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { stripColour } from '../src/output.ts'
import { type PrWorld, prReport } from '../src/pr.ts'

const base = {
  mode: 'team',
  branch: { main: 'main', personal: 'lingtai-base' },
  runtime: { agent: 'claude-code', limits: { attempt: { conflictResolutions: 3 } } },
}
const local = { ...base, repo: { remote: '/path/comic-local' }, source: { tickets: 'db' } } as unknown as Recipe
const gitlab = {
  ...base,
  repo: { remote: 'git@gitlab.com:o/p.git' },
  source: { tickets: 'github' },
} as unknown as Recipe
const HEAD = 'f'.repeat(40)

async function inReview(): Promise<EventStore> {
  const store = createMemoryEventStore()
  await store.append(prStream('p', 1), 0, [
    { type: 'PrSubmitRequested', actor: 'human:steven', data: { by: 'human:steven' } },
    {
      type: 'PrInProgress',
      actor: 'conductor',
      data: {
        because: 'submit',
        branch: 'lingtai-base',
        main: 'main',
        prBranch: 'lingtai-base-pr-1',
        frozenSha: HEAD,
        tickets: [{ ticket: '1', mergeCommit: 'c'.repeat(40), title: 'a page' }],
      },
    },
    { type: 'PrOpened', actor: 'conductor', data: { host: 'none', number: null, url: null } },
  ] as never)
  await recordPrNumber(store, 'p', 1)
  return store
}

const world = (store: EventStore, recipe: Recipe, described: string[]): PrWorld => ({
  store,
  recipe: () => Effect.succeed(recipe),
  prFixes: { tasks: () => Effect.succeed([]), claim: () => Effect.succeed({ cutFromPr: null, claimedAt: null }) },
  describe: () => {
    described.push('called')
    return Effect.succeed({ title: 'A title', body: 'The body.' })
  },
  holder: async () => null,
  now: () => 0,
  sleep: async () => {},
})

describe('lingtai pr on a local project’s PR in review', () => {
  it('prints the same two commands the page does, and neither calls nor prints the description', async () => {
    const described: string[] = []
    const report = await Effect.runPromise(prReport('p', world(await inReview(), local, described)))
    const text = report.lines.map(stripColour).join('\n')
    expect(text).toContain('lingtai-base-pr-1 is pushed into /path/comic-local')
    expect(text).toContain('  git -C /path/comic-local switch main')
    expect(text).toContain('  git -C /path/comic-local merge --no-ff lingtai-base-pr-1')
    expect(text).not.toContain('open the pull request by hand')
    expect(text).not.toContain('The body.')
    expect(described).toEqual([])
    expect(JSON.stringify(report.json)).toContain('"description":null')
  })
})

describe('lingtai pr on another remote URL', () => {
  it('still prints the description under “open the pull request by hand”', async () => {
    const described: string[] = []
    const report = await Effect.runPromise(prReport('p', world(await inReview(), gitlab, described)))
    const text = report.lines.map(stripColour).join('\n')
    expect(text).toContain('lingtai-base-pr-1 is pushed; open the pull request by hand with')
    expect(text).toContain('A title')
    expect(text).toContain('The body.')
    expect(text).not.toContain('git -C')
    expect(described).toEqual(['called'])
  })
})
