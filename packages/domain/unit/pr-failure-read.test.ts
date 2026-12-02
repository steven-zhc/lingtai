/** `PrState.failureRead` (#1634): the read of a red head's failing checks, held for that head and for no other. */
import { describe, expect, it } from 'vitest'

import { ciFailureReadTransition, emptyPr, reducePrEvent } from '../src/pr.ts'

const ev = (seq: number, type: string, data: object) =>
  ({ seq, type, data, at: new Date(2026, 11, 1, 0, seq), streamId: 'pr-p-1', actor: 'conductor' }) as never
const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const read = (headSha: string) => ({ headSha, checks: [{ name: 'unit', url: 'u', unread: 'no log for this check' }] })
const started = (seq: number) =>
  ev(seq, 'PrInProgress', { branch: 'b', main: 'm', prBranch: 'pb', frozenSha: A, tickets: [] })

describe('PrState.failureRead', () => {
  it('is the event for the head read, kept through In progress and the same head, null for a new head', () => {
    let s = reducePrEvent(emptyPr, started(1))
    expect(s.failureRead).toBeNull()
    s = reducePrEvent(s, ev(2, 'PrCiFollowing', { headSha: A }))
    s = reducePrEvent(s, ev(3, 'PrCiFailureRead', read(A)))
    expect(s.failureRead).toEqual(read(A))
    // Back through In progress, then the same head is followed again: still read.
    s = reducePrEvent(s, started(4))
    expect(s.failureRead).toEqual(read(A))
    s = reducePrEvent(s, ev(5, 'PrCiFollowing', { headSha: A }))
    expect(s.failureRead).toEqual(read(A))
    s = reducePrEvent(s, ev(6, 'PrCiFollowing', { headSha: B }))
    expect(s.failureRead).toBeNull()
  })

  it('appends once per head: a state that holds the read refuses a second, a new head is owed its own', () => {
    let s = reducePrEvent(emptyPr, started(1))
    s = reducePrEvent(s, ev(2, 'PrCiFollowing', { headSha: A }))
    expect(ciFailureReadTransition(s, read(A))?.type).toBe('PrCiFailureRead')
    expect(ciFailureReadTransition(s, read(B))).toBeNull()
    s = reducePrEvent(s, ev(3, 'PrCiFailureRead', read(A)))
    expect(ciFailureReadTransition(s, read(A))).toBeNull()
    s = reducePrEvent(s, ev(4, 'PrCiFollowing', { headSha: B }))
    expect(ciFailureReadTransition(s, read(B))?.type).toBe('PrCiFailureRead')
  })
})
