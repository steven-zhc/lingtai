/** An open PR that conflicts with `main` (#1768): owed In progress again once per `main` commit. */
import { describe, expect, it } from 'vitest'

import type { Envelope } from '../src/envelope.ts'
import {
  emptyPr,
  mainConflictRestartTransition,
  mainConflictedTransition,
  reducePrEvent,
  type PrState,
} from '../src/pr.ts'

const head = 'a'.repeat(40)
const main1 = '1'.repeat(40)
const main2 = '2'.repeat(40)

const inReview: PrState = {
  ...emptyPr,
  status: 'in-review',
  n: 1,
  branch: 'feature',
  main: 'main',
  prBranch: 'feature-pr-1',
  frozenSha: head,
  target: head,
  lastPushed: head,
  tickets: [{ ticket: '10', mergeCommit: head, title: 'ten' }],
}
const event = (type: string, data: unknown): Envelope =>
  ({ type, data, streamId: 'pr-p-1', version: 5, seq: 9n, at: new Date(0) }) as unknown as Envelope
const conflict = (mainCommit: string) => ({ mainCommit, head, paths: ['a.ts'] })

describe('PrMainConflicted', () => {
  it('is appended for an open PR, and not for one that is not open or has not begun', () => {
    expect(mainConflictedTransition(inReview, conflict(main1))).toMatchObject({ type: 'PrMainConflicted' })
    for (const status of ['merged', 'closed', 'refused', 'requested', 'draft'] as const) {
      expect(mainConflictedTransition({ ...inReview, status }, conflict(main1))).toBeNull()
    }
  })

  it('is written once per main commit: owed or waiting on that commit appends nothing, a newer one does', () => {
    const owed = reducePrEvent(inReview, event('PrMainConflicted', conflict(main1)))
    expect(owed.syncOwed).toBe(main1)
    expect(mainConflictedTransition(owed, conflict(main1))).toBeNull()
    const waiting = {
      ...inReview,
      status: 'waiting' as const,
      wait: {
        step: 'sync',
        reason: 'sync-conflict' as const,
        detail: '',
        headSha: head,
        conflict: {
          merging: 'main' as const,
          commit: main1,
          paths: [],
          ours: [],
          theirs: [],
          roundsUsed: 2,
          last: null,
        },
      },
    }
    expect(mainConflictedTransition(waiting, conflict(main1))).toBeNull()
    expect(mainConflictedTransition(waiting, conflict(main2))).not.toBeNull()
  })

  it('is answered by In progress because main-conflict, on the head last pushed, which clears the debt', () => {
    const owed = reducePrEvent(inReview, event('PrMainConflicted', conflict(main1)))
    const restart = mainConflictRestartTransition(owed)
    expect(restart).toMatchObject({ type: 'PrInProgress', data: { because: 'main-conflict', frozenSha: head } })
    const again = reducePrEvent(owed, event('PrInProgress', restart!.data))
    expect(again).toMatchObject({ status: 'in-progress', syncOwed: null, steps: [] })
    expect(mainConflictRestartTransition(again)).toBeNull()
    expect(mainConflictRestartTransition(inReview)).toBeNull()
  })

  it('rejects a main commit a sync already resolved, and records one on a live head ahead of the target', () => {
    const newer = 'c'.repeat(40)
    const walking = reducePrEvent(inReview, event('BranchSynced', { mainCommit: main1, head: newer, how: 'resolved' }))
    expect(walking.target).toBe(newer)
    expect(mainConflictedTransition(walking, conflict(main1))).toBeNull()
    // Pushed, and in review on the resolved head: a delayed observation of the main commit that sync resolved.
    const pushed = { ...walking, status: 'in-review' as const, lastPushed: newer }
    expect(mainConflictedTransition(pushed, conflict(main1))).toBeNull()
    expect(mainConflictedTransition(pushed, { ...conflict(main2), head: newer })).not.toBeNull()
    // Others pushed a descendant of the recorded target: the live head conflicts, and it is recorded.
    expect(mainConflictedTransition(inReview, { ...conflict(main2), head: 'd'.repeat(40) })).not.toBeNull()
    // A restart that cleared the debt does not take the same commit again once it is resolved.
    const restarted = reducePrEvent(pushed, event('PrInProgress', { ...pushed, because: 'restart', frozenSha: newer }))
    expect(mainConflictedTransition(restarted, { ...conflict(main1), head: newer })).toBeNull()
  })

  it('a sync recorded after the conflict answers it: the restart is not taken and the resolved target stands', () => {
    const owed = reducePrEvent(inReview, event('PrMainConflicted', conflict(main1)))
    const synced = reducePrEvent(
      owed,
      event('BranchSynced', { mainCommit: main1, head: 'c'.repeat(40), how: 'resolved' }),
    )
    expect(synced.syncOwed).toBeNull()
    expect(mainConflictRestartTransition(synced)).toBeNull()
    expect(synced.target).toBe('c'.repeat(40))
  })
})
