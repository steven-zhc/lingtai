import { type CodeHost, type Envelope, type PrState, emptyPr, prAddress, wentBackBeforeClose } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import {
  type Addressed,
  alsoMeantLine,
  closedLines,
  holdersOfHandedBack,
  nextPrLine,
  routeOf,
} from '../src/lib/pr-route.ts'

const host = (number: number) => ({ number, nodeId: `N${number}`, url: `https://github.com/o/p/pull/${number}` })
const pr = (n: number, over: Partial<PrState> = {}): PrState =>
  ({ ...emptyPr, n, status: 'in-review', openedWithoutHost: false, ...over }) as PrState

/** What `prByAddress` answers over these PRs: the host's number first, else `n`; both matching names the other (`alsoN`). */
const addressOf = (typed: string, prs: readonly PrState[]): Addressed => {
  if (typed === 'next') return { kind: 'next' }
  const number = Number(typed)
  const byHost = prs.find((p) => p.host?.number === number)
  const byN = prs.find((p) => p.n === number)
  if (byHost !== undefined) {
    return {
      kind: 'pr',
      n: byHost.n!,
      by: 'host',
      ...(byN !== undefined && byN !== byHost ? { alsoN: byN.n! } : {}),
    }
  }
  return byN === undefined ? { kind: 'none' } : { kind: 'pr', n: byN.n!, by: 'n' }
}

const route = (typed: string, prs: readonly PrState[], codeHost: CodeHost = 'github') =>
  routeOf('comic', typed, addressOf(typed, prs), prs, codeHost)

// Foundry's case: PR 1 is GitHub's #2 (merged), PR 2 is GitHub's #5.
const foundry = [pr(1, { status: 'merged', host: host(2) }), pr(2, { host: host(5) })]

describe('routeOf (ADR 0131 §10)', () => {
  it('a host number renders that PR', () => {
    expect(route('5', foundry)).toMatchObject({ kind: 'render', pr: { n: 2 }, alsoMeant: null, name: 'PR #5' })
  })

  it('an old address by n on a project with a code host redirects to the host number', () => {
    expect(route('1', foundry)).toEqual({ kind: 'redirect', to: '/p/comic/pr/2' })
  })

  it('both match: the host wins and the other PR is named, not redirected to', () => {
    // /pr/2 is PR 1's host number *and* PR 2's n.
    const r = route('2', foundry)
    expect(r).toMatchObject({ kind: 'render', pr: { n: 1 }, alsoMeant: { n: 2 } })
  })

  it('a project with no code host renders by n, with no redirect', () => {
    const prs = [pr(1, { status: 'merged' }), pr(2, { status: 'in-progress' })]
    expect(route('2', prs, 'none')).toMatchObject({ kind: 'render', pr: { n: 2 }, name: 'PR 2' })
  })

  it('a PR opened with host none on a GitHub project is at its n and never redirects to itself', () => {
    const prs = [pr(3, { status: 'waiting', openedWithoutHost: true })]
    expect(route('3', prs)).toMatchObject({ kind: 'render', pr: { n: 3 } })
  })

  it('a PR submitted and not yet opened redirects its n to /pr/next, which shows it', () => {
    const prs = [...foundry, pr(3, { status: 'requested' })]
    expect(route('3', prs)).toEqual({ kind: 'redirect', to: '/p/comic/pr/next' })
    expect(route('next', prs)).toMatchObject({ kind: 'next', submitted: { n: 3 }, name: 'the PR being submitted' })
  })

  it('the next address is the draft when nothing is submitted, and on a project with no code host', () => {
    expect(route('next', foundry)).toMatchObject({ kind: 'next', submitted: null, name: 'Next PR' })
    const none = [pr(1, { status: 'requested' })]
    expect(route('next', none, 'none')).toMatchObject({ kind: 'next', submitted: null, name: 'Next PR' })
  })

  it('an address nothing answers is none', () => {
    expect(route('9', foundry)).toEqual({ kind: 'none' })
  })

  it('no redirect target redirects again', () => {
    const fixtures: [PrState[], CodeHost][] = [
      [foundry, 'github'],
      [[...foundry, pr(3, { status: 'requested' })], 'github'],
      [[pr(1, { status: 'waiting', openedWithoutHost: true }), pr(2, { host: host(1) })], 'github'],
      [[pr(1, { status: 'merged' }), pr(2, { status: 'in-review' })], 'none'],
    ]
    for (const [prs, codeHost] of fixtures) {
      for (const typed of ['next', ...Array.from({ length: 9 }, (_, i) => String(i + 1))]) {
        const first = route(typed, prs, codeHost)
        if (first.kind !== 'redirect') continue
        const segment = first.to.slice(first.to.lastIndexOf('/') + 1)
        expect(['render', 'next']).toContain(route(segment, prs, codeHost).kind)
      }
    }
  })

  it('the address a redirect names is the PR’s own', () => {
    for (const p of foundry) {
      const r = route(String(p.n), foundry)
      if (r.kind === 'redirect') expect(r.to).toBe(`/p/comic/pr/${prAddress(p, 'github')}`)
    }
  })
})

describe('the lines under the header', () => {
  it('names the PR an address used to mean, linked at its own address', () => {
    expect(alsoMeantLine('comic', foundry[1]!, 'github')).toEqual({
      lead: 'This address used to mean',
      link: { name: 'PR #5', href: '/p/comic/pr/5' },
      tail: '.',
    })
  })

  it('names it without a link when its own address is shadowed by another PR’s host number', () => {
    const shadowed = pr(2, { status: 'waiting', openedWithoutHost: true })
    const line = alsoMeantLine('comic', shadowed, 'github')
    expect(line.link).toBeNull()
    expect(line.tail).toContain('PR 2')
  })

  it('says Next PR as a plain line beside the PR being submitted', () => {
    expect(nextPrLine(3).lead).toBe('Next PR · 3 tickets gathering')
    expect(nextPrLine(1).lead).toBe('Next PR · 1 ticket gathering')
    expect(nextPrLine(0).lead).toBe('Next PR · nothing in it yet')
    expect(nextPrLine(null).lead).toBe('Next PR · its tickets could not be read')
    expect(nextPrLine(2).link).toBeNull()
  })
})

describe('the closed page', () => {
  let seq = 0n
  const ev = (type: string, data: unknown = {}): Envelope =>
    ({ type, data, streamId: 'pr-comic-1', seq: ++seq, version: Number(seq), actor: 'x' }) as unknown as Envelope
  const inReview = [
    ev('PrSubmitRequested', { by: 'a' }),
    ev('PrInProgress', {
      because: 'submit',
      branch: 'b',
      main: 'main',
      frozenSha: 'f'.repeat(40),
      prBranch: 'b-pr',
      tickets: [],
    }),
    ev('PrOpened', { host: 'none' }),
  ]

  it('a take-back before the close is read from the reducer’s own pending', () => {
    expect(wentBackBeforeClose([...inReview, ev('PrBackRequested', { by: 'a' }), ev('PrClosed', { by: 'a' })])).toBe(
      true,
    )
  })

  it('a close with no take-back before it is a close on the host', () => {
    expect(wentBackBeforeClose([...inReview, ev('PrClosed', { by: 'github' })])).toBe(false)
    expect(wentBackBeforeClose(inReview)).toBe(false)
  })

  const closed = pr(1, { status: 'closed' })
  const holder = pr(2, { status: 'draft', draft: [{ ticket: '#7', mergeCommit: 'c', from: 1 }] as never })

  it('links the PR that took the tickets, for a take-back and for a close on the host', () => {
    const back = [...inReview, ev('PrBackRequested', { by: 'a' }), ev('PrClosed', { by: 'a' })]
    expect(closedLines('comic', closed, back, [closed, holder], 'github')).toEqual([
      {
        lead: 'closed · went back to the draft · its tickets went to',
        link: { name: 'Next PR', href: '/p/comic/pr/next' },
        tail: '',
      },
    ])
    const onHost = [...inReview, ev('PrClosed', { by: 'github' })]
    expect(closedLines('comic', closed, onHost, [closed, holder], 'github')[0]!.lead).toBe(
      'closed on GitHub · its tickets went to',
    )
  })

  it('says closed, not closed on GitHub, where there is no code host', () => {
    const onHost = [...inReview, ev('PrClosed', { by: 'x' })]
    expect(closedLines('comic', closed, onHost, [closed], 'none')).toEqual([{ lead: 'closed', link: null, tail: '' }])
  })

  it('links only PRs after this one that hold a ticket it handed back', () => {
    const earlier = pr(0, { draft: [{ ticket: '#7', mergeCommit: 'c', from: 1 }] as never })
    const unrelated = pr(3, { draft: [{ ticket: '#8', mergeCommit: 'c', from: 2 }] as never })
    expect(holdersOfHandedBack(closed, [earlier, closed, holder, unrelated]).map((p) => p.n)).toEqual([2])
  })

  it('is nothing for a PR that is not closed', () => {
    expect(closedLines('comic', pr(1), [], [pr(1)], 'github')).toEqual([])
  })
})
