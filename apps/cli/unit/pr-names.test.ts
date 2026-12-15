/**
 * What a person reads for a PR (ADR 0131 §10, #1589): one name, `prName`'s — `PR #5` once the host has it, `Next PR` for
 * the draft, `the PR being submitted` before it is opened, `PR 3` with no code host — and `--pr` takes the number they see.
 */
import { prStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { EventStore } from '@lingtai/event-store/store'
import { recordPrDraftOpened } from '@lingtai/project'
import { recordPrNumber } from '@lingtai/project/test/pr-numbers'
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { stripColour } from '../src/output.ts'
import { type PrWorld, prReport, prRequestVerdict } from '../src/pr.ts'

const plain = (lines: readonly string[]): string[] => lines.map(stripColour)

const base = {
  mode: 'team',
  branch: { main: 'main', personal: 'lingtai-team' },
  runtime: { agent: 'claude-code', limits: { attempt: { conflictResolutions: 3 } } },
}
const github = base as unknown as Recipe
const noHost = { ...base, repo: { remote: 'git@gitlab.com:o/p.git' } } as unknown as Recipe
const HEAD = 'f'.repeat(40)
const MAIN = 'a'.repeat(40)

const world = (store: EventStore, recipe: Recipe): PrWorld => {
  let now = 0
  return {
    store,
    recipe: () => Effect.succeed(recipe),
    prFixes: { tasks: () => Effect.succeed([]), claim: () => Effect.succeed({ cutFromPr: null, claimedAt: null }) },
    describe: () => Effect.succeed({ title: 'A title', body: 'The body.' }),
    holder: async () => null,
    now: () => now,
    // The clock moves only as a request sleeps, so a wait for a conductor that is not there ends.
    sleep: async (ms) => {
      now += ms
    },
  }
}

/** PR `n`, submitted and frozen. */
async function frozen(store: EventStore, n: number): Promise<void> {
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
        tickets: [{ ticket: '1', mergeCommit: 'c'.repeat(40), title: 'a page' }],
      },
    },
  ] as never)
  await recordPrNumber(store, 'p', n)
}

/** PR `n` is on the host as `number`. */
const hosted = (store: EventStore, n: number, number: number) =>
  Effect.runPromise(
    recordPrDraftOpened(
      'p',
      n,
      { number, nodeId: `N${number}`, url: `https://github.com/o/r/pull/${number}`, found: 'opened' } as never,
      store,
    ),
  )

const append = async (store: EventStore, n: number, events: unknown[]) => {
  const at = (await store.read(prStream('p', n))).length
  await store.append(prStream('p', n), at, events as never)
}

describe('lingtai pr names a PR as the person sees it', () => {
  it('an open GitHub PR is PR #5 with the URL under it, and the json keeps n and adds name and host', async () => {
    const store = createMemoryEventStore()
    await frozen(store, 1)
    await hosted(store, 1, 5)
    await append(store, 1, [
      {
        type: 'PrOpened',
        actor: 'conductor',
        data: { host: 'github', number: 5, url: 'https://github.com/o/r/pull/5' },
      },
    ])
    const report = await Effect.runPromise(prReport('p', world(store, github)))
    expect(plain(report.lines)).toContain('PR #5')
    expect(plain(report.lines)).toContain('  status  in-review')
    expect(plain(report.lines)).toContain('  branch  lingtai-team-pr-1')
    expect(plain(report.lines)).toContain('  url     https://github.com/o/r/pull/5')
    expect(report.lines.join('\n')).not.toContain('pull request #')
    expect(report.json.pr).toMatchObject({ n: 1, name: 'PR #5', host: { number: 5 } })
  })

  it('a merged PR is PR #2: merged, with no second number', async () => {
    const store = createMemoryEventStore()
    await frozen(store, 1)
    await hosted(store, 1, 2)
    await append(store, 1, [
      { type: 'PrMerged', actor: 'conductor', data: { how: 'host', headSha: HEAD, mergeSha: 'c'.repeat(40) } },
    ])
    const report = await Effect.runPromise(prReport('p', world(store, github)))
    const line = plain(report.lines).find((l) => l.startsWith('  PR #2'))
    expect(line).toMatch(/^ {2}PR #2 {2}merged as the host reports {2}\S/)
    expect(plain(report.lines)).toContain('Earlier PRs')
    expect(report.lines.join('\n')).not.toContain('pull request #')
    expect(report.json.ended).toMatchObject({ n: 1, name: 'PR #2', host: { number: 2 } })
  })

  it('the draft is Next PR', async () => {
    const report = await Effect.runPromise(prReport('p', world(createMemoryEventStore(), github)))
    expect(plain(report.lines).slice(0, 3)).toEqual(['p', '', 'Next PR'])
    expect(plain(report.lines)[3]).toBe('  nothing has landed on lingtai-team that a PR does not hold')
  })

  it('a submitted PR the host has not opened is the PR being submitted', async () => {
    const store = createMemoryEventStore()
    await frozen(store, 1)
    const report = await Effect.runPromise(prReport('p', world(store, github)))
    expect(plain(report.lines)).toContain('the PR being submitted')
    expect(plain(report.lines)).toContain('  status  in-progress')
    expect(report.json.pr).toMatchObject({ n: 1, name: 'the PR being submitted', host: null })
  })

  it('a project with no code host says PR 1, and never a #', async () => {
    const store = createMemoryEventStore()
    await frozen(store, 1)
    await append(store, 1, [{ type: 'PrOpened', actor: 'conductor', data: { host: 'none', number: null, url: null } }])
    const report = await Effect.runPromise(prReport('p', world(store, noHost)))
    expect(plain(report.lines)).toContain('PR 1')
    expect(plain(report.lines).filter((l) => l.startsWith('PR #'))).toEqual([])
  })
})

describe('--pr takes the number the person sees', () => {
  /** PR 1 is #2 on the host and merged with its catch-up waiting; PR 2 is #5 and open. */
  async function two(): Promise<EventStore> {
    const store = createMemoryEventStore()
    await frozen(store, 1)
    await hosted(store, 1, 2)
    await append(store, 1, [
      { type: 'PrMerged', actor: 'conductor', data: { how: 'host', headSha: HEAD, mergeSha: 'c'.repeat(40) } },
      { type: 'PrCatchUpFailed', actor: 'conductor', data: { mainSha: MAIN, why: 'conflict', detail: 'x' } },
    ])
    await frozen(store, 2)
    await hosted(store, 2, 5)
    return store
  }
  const ask = (store: EventStore, recipe: Recipe, target: number) =>
    Effect.runPromise(prRequestVerdict('retry', 'p', 'human:steven', world(store, recipe), 10, target))

  it('the host number finds the PR', async () => {
    const answered = await ask(await two(), github, 5)
    expect(answered.verdict.subject).toBe('p PR #5')
  })

  it('an n that is no host number still finds its PR, so an old script keeps working', async () => {
    const store = createMemoryEventStore()
    await frozen(store, 1)
    await hosted(store, 1, 5)
    const answered = await ask(store, github, 1)
    expect(answered.verdict.subject).toBe('p PR #5')
    expect(answered.verdict.detail).not.toContain('used to mean')
  })

  it('a number that is both a host number and an n goes to the host, and says what it used to mean, once', async () => {
    const answered = await ask(await two(), github, 2)
    expect(answered.verdict.subject).toBe('p PR #2')
    expect(answered.verdict.detail.match(/used to mean/g)).toHaveLength(1)
    expect(answered.verdict.detail).toContain('`--pr 2` used to mean PR #5')
    expect(answered.verdict.extra).toMatchObject({ alsoMeant: { n: 2, name: 'PR #5' } })
  })

  it('a number that matches nothing is refused by name', async () => {
    const answered = await ask(await two(), github, 9)
    expect(answered.code).toBe(1)
    expect(answered.verdict.detail).toBe('p has no PR #9')
  })

  it('with no code host the number is n, and there is no # anywhere', async () => {
    const store = createMemoryEventStore()
    await frozen(store, 3)
    const answered = await ask(store, noHost, 3)
    expect(answered.verdict.subject).toBe('p PR 3')
    expect((await ask(store, noHost, 9)).verdict.detail).toBe('p has no PR 9')
  })
})
