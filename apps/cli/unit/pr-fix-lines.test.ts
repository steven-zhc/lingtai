/**
 * `lingtai pr` names the pr-fix tickets fixing the open PR (#1587), by the rule the board uses: `fixingOf`, in `@lingtai/domain`.
 * The reads are stubbed ports, so no store beyond the PR's own stream is needed.
 */
import { prStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { EventStore } from '@lingtai/event-store/store'
import type { PrFixReads } from '@lingtai/project'
import { recordPrNumber } from '@lingtai/project/test/pr-numbers'
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type PrWorld, prReport } from '../src/pr.ts'

const recipe = {
  mode: 'team',
  branch: { main: 'main', personal: 'lingtai-team' },
  runtime: { agent: 'claude-code', limits: { attempt: { conflictResolutions: 3 } } },
} as unknown as Recipe
const HEAD = 'f'.repeat(40)

interface Row {
  issue: string
  title: string
  state: string
  runId?: string | null
  cutFromPr?: number | null
}

/** Ports over plain rows; `cutFromPr` defaults to PR 1, the PR under test. */
const reads = (rows: Row[], steps: Record<string, string | null> = {}): PrFixReads => ({
  tasks: () => Effect.succeed(rows.map((r) => ({ kind: 'lingtai:pr-fix', ...r, runId: r.runId ?? null }))),
  claim: (_p, issue) =>
    Effect.succeed({
      cutFromPr: rows.find((r) => r.issue === issue)?.cutFromPr ?? 1,
      claimedAt: '2026-11-30T00:00:00.000Z',
    }),
  step: (runId) => Effect.succeed(steps[runId] ?? null),
})

const world = (store: EventStore, prFixes: PrFixReads): PrWorld => ({
  store,
  recipe: () => Effect.succeed(recipe),
  describe: () => Effect.succeed({ title: 'T', body: 'B' }),
  prFixes,
  holder: async () => null,
  now: () => 0,
  sleep: async () => {},
})

const append = async (store: EventStore, events: unknown[]) => {
  const at = (await store.read(prStream('p', 1))).length
  await store.append(prStream('p', 1), at, events as never)
}

/** PR 1 frozen, then `then`. */
async function pr(then: 'in-review' | 'ci-red' | 'merged'): Promise<EventStore> {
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
        tickets: [{ ticket: '1', mergeCommit: 'c'.repeat(40), title: 'a page' }],
      },
    },
  ] as never)
  await recordPrNumber(store, 'p', 1)
  if (then === 'in-review')
    await append(store, [
      {
        type: 'PrOpened',
        actor: 'conductor',
        data: { host: 'github', number: 5, url: 'https://github.com/o/r/pull/5' },
      },
    ])
  if (then === 'ci-red')
    await append(store, [
      {
        type: 'PrWaiting',
        actor: 'conductor',
        data: { step: 'ci', reason: 'ci-red', detail: 'a check failed', headSha: HEAD },
      },
    ])
  if (then === 'merged')
    await append(store, [
      { type: 'PrMerged', actor: 'conductor', data: { how: 'host', headSha: HEAD, mergeSha: 'c'.repeat(40) } },
    ])
  return store
}

const run = (store: EventStore, prFixes: PrFixReads) => Effect.runPromise(prReport('p', world(store, prFixes)))

describe('lingtai pr names the pr-fix tickets fixing the open PR', () => {
  it('a pr-fix waiting on you is `fixing: #3 … · waiting on you`', async () => {
    const report = await run(await pr('in-review'), reads([{ issue: '3', title: 'a fix', state: 'waiting' }]))
    expect(report.lines).toContain('  fixing: #3 a fix · waiting on you')
    expect(report.json.pr).toMatchObject({
      fixing: [{ issue: 3, title: 'a fix', word: 'waiting on you', waitsOnYou: true }],
      fixingUnknown: null,
    })
  })

  it('a running pr-fix carries its step, the lowest issue first', async () => {
    const report = await run(
      await pr('in-review'),
      reads(
        [
          { issue: '7', title: 'later', state: 'queued' },
          { issue: '3', title: 'a fix', state: 'running', runId: 'r1' },
        ],
        { r1: 'implement' },
      ),
    )
    const fixing = report.lines.filter((l) => l.startsWith('  fixing:'))
    expect(fixing).toEqual(['  fixing: #3 a fix · running · implement', '  fixing: #7 later · queued'])
  })

  it('a pr-fix cut from another PR, or an ended one, is not named', async () => {
    const report = await run(
      await pr('in-review'),
      reads([
        { issue: '3', title: 'other', state: 'waiting', cutFromPr: 2 },
        { issue: '4', title: 'done', state: 'landed' },
      ]),
    )
    expect(report.lines.filter((l) => l.includes('fixing:'))).toEqual([])
  })

  it('a PR that waits only because of a pr-fix waiting on you says so on its status line', async () => {
    const report = await run(await pr('ci-red'), reads([{ issue: '3', title: 'a fix', state: 'waiting' }]))
    expect(report.lines).toContain(
      'the PR being submitted: waiting on you — fixing #3 waits on you — lingtai-team-pr-1',
    )
  })

  it('a ci-red PR with a pr-fix that is running keeps the bare wait', async () => {
    const report = await run(await pr('ci-red'), reads([{ issue: '3', title: 'a fix', state: 'running', runId: 'r1' }]))
    expect(report.lines).toContain('the PR being submitted: waiting — lingtai-team-pr-1')
    expect(report.lines).toContain('  fixing: #3 a fix · running')
  })

  it('a failed read prints the could-not-tell line and still prints the rest', async () => {
    const failing: PrFixReads = { ...reads([]), tasks: () => Effect.fail(new Error('task_view is unreadable')) }
    const report = await run(await pr('in-review'), failing)
    expect(report.lines).toContain('  could not tell whether a pr-fix is open: task_view is unreadable')
    expect(report.lines).toContain('PR 1: in-review — lingtai-team-pr-1')
    expect(report.json.pr).toMatchObject({ fixing: [], fixingUnknown: 'task_view is unreadable' })
  })

  it('a merged PR prints none and reads nothing', async () => {
    let asked = 0
    const counting: PrFixReads = {
      ...reads([{ issue: '3', title: 'a fix', state: 'waiting' }]),
      tasks: () => {
        asked++
        return Effect.succeed([])
      },
    }
    const report = await run(await pr('merged'), counting)
    expect(report.lines.filter((l) => l.includes('fixing'))).toEqual([])
    expect(asked).toBe(0)
  })
})
