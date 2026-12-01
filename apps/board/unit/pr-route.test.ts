import {
  type CodeHost,
  type Envelope,
  type PrState,
  emptyPr,
  prAddress,
  tookTicketsFrom,
  wentBackBeforeClose,
} from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import { type Addressed, type PrReadOf, alsoMeantLine, closedLines, nextPrLine, routeOf } from '../src/lib/pr-route.ts'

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

const reads = (prs: readonly PrState[]): PrReadOf[] => prs.map((p) => ({ n: p.n!, pr: p }))

const route = (typed: string, prs: readonly PrState[], codeHost: CodeHost = 'github', view?: 'n' | 'draft') =>
  routeOf('comic', typed, addressOf(typed, prs), reads(prs), codeHost, view)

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

  it('a PR whose read failed is failed, with its words, never none and never a redirect', () => {
    // GitHub #5 is PR 2, and PR 2 could not be read.
    const prs = foundry
    const failed: PrReadOf[] = [
      { n: 1, pr: prs[0]! },
      { n: 2, error: 'stream down' },
    ]
    expect(routeOf('comic', '5', { kind: 'pr', n: 2, by: 'host' }, failed, 'github')).toEqual({
      kind: 'failed',
      error: 'stream down',
    })
    expect(routeOf('comic', '2', { kind: 'pr', n: 2, by: 'n' }, failed, 'github')).toEqual({
      kind: 'failed',
      error: 'stream down',
    })
  })

  it('an unread PR above every PR read could be the one being submitted, so /pr/next is failed', () => {
    const failed: PrReadOf[] = [
      { n: 1, pr: foundry[0]! },
      { n: 2, error: 'stream down' },
    ]
    expect(routeOf('comic', 'next', { kind: 'next' }, failed, 'github')).toEqual({
      kind: 'failed',
      error: 'stream down',
    })
    // Below a PR that was read it cannot be: that one is the highest not in draft.
    const below: PrReadOf[] = [
      { n: 1, error: 'old' },
      { n: 2, pr: foundry[1]! },
    ]
    expect(routeOf('comic', 'next', { kind: 'next' }, below, 'github')).toMatchObject({ kind: 'next', submitted: null })
  })

  it('a failed read of the PR an address used to mean is said, and the page still renders', () => {
    const failed: PrReadOf[] = [
      { n: 1, pr: foundry[0]! },
      { n: 2, error: 'stream down' },
    ]
    expect(routeOf('comic', '2', { kind: 'pr', n: 1, by: 'host', alsoN: 2 }, failed, 'github')).toMatchObject({
      kind: 'render',
      pr: { n: 1 },
      alsoMeant: null,
      alsoMeantError: 'stream down',
    })
  })

  it('an older no-host PR a host number shadows is reached by its own n, and never redirects', () => {
    const older = pr(2, { status: 'waiting', openedWithoutHost: true })
    const newer = pr(3, { host: host(2) })
    const prs = [older, newer]
    expect(route('2', prs)).toMatchObject({ kind: 'render', pr: { n: 3 }, alsoMeant: { n: 2 } })
    expect(route('2', prs, 'github', 'n')).toMatchObject({ kind: 'render', pr: { n: 2 }, alsoMeant: null })
  })

  it('asking for n where the PR has another address of its own is the redirect, not a render', () => {
    expect(route('1', foundry, 'github', 'n')).toEqual({ kind: 'redirect', to: '/p/comic/pr/2' })
  })

  it('the draft is asked for beside a PR being submitted', () => {
    const prs = [...foundry, pr(3, { status: 'requested' })]
    expect(route('next', prs, 'github', 'draft')).toMatchObject({ kind: 'next', submitted: null, name: 'Next PR' })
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

  it('links the PR its address is shadowed on by asking for its n exactly', () => {
    const shadowed = pr(2, { status: 'waiting', openedWithoutHost: true })
    expect(alsoMeantLine('comic', shadowed, 'github')).toEqual({
      lead: 'This address used to mean',
      link: { name: 'PR 2', href: '/p/comic/pr/2?view=n' },
      tail: '.',
    })
  })

  it('says Next PR beside the PR being submitted, and links it where the plain address is the submission', () => {
    expect(nextPrLine('comic', 3)).toEqual({
      lead: 'Beside it:',
      link: { name: 'Next PR', href: '/p/comic/pr/next?view=draft' },
      tail: ' · 3 tickets gathering',
    })
    expect(nextPrLine('comic', 1).tail).toBe(' · 1 ticket gathering')
    expect(nextPrLine('comic', 0).tail).toBe(' · nothing in it yet')
    expect(nextPrLine('comic', null).tail).toBe(' · its tickets could not be read')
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
  const holder = pr(2, { status: 'draft' })
  const none = { pr: null, unread: null }

  it('links the PR that took the tickets, for a take-back and for a close on the host', () => {
    const back = [...inReview, ev('PrBackRequested', { by: 'a' }), ev('PrClosed', { by: 'a' })]
    expect(closedLines('comic', closed, back, [closed], { pr: holder, unread: null }, 'github')).toEqual([
      {
        lead: 'closed · went back to the draft · its tickets went to',
        link: { name: 'Next PR', href: '/p/comic/pr/next' },
        tail: '',
      },
    ])
    const onHost = [...inReview, ev('PrClosed', { by: 'github' })]
    expect(closedLines('comic', closed, onHost, [closed], { pr: holder, unread: null }, 'github')[0]!.lead).toBe(
      'closed on GitHub · its tickets went to',
    )
  })

  it('links the PR that took them once it has opened as #7, though its draft is long cleared', () => {
    const opened = pr(2, { host: host(7), draft: [] })
    const [line] = closedLines(
      'comic',
      closed,
      [...inReview, ev('PrClosed', {})],
      [closed, opened],
      { pr: opened, unread: null },
      'github',
    )
    expect(line!.link).toEqual({ name: 'PR #7', href: '/p/comic/pr/7' })
  })

  it('links the draft as ?view=draft while a PR being submitted holds /pr/next', () => {
    const submitted = pr(3, { status: 'requested' })
    const [line] = closedLines(
      'comic',
      closed,
      [...inReview, ev('PrClosed', {})],
      [closed, submitted],
      { pr: holder, unread: null },
      'github',
    )
    expect(line!.link).toEqual({ name: 'Next PR', href: '/p/comic/pr/next?view=draft' })
  })

  it('says where it went could not be read, rather than saying nothing', () => {
    const onHost = [...inReview, ev('PrClosed', { by: 'x' })]
    const lines = closedLines('comic', closed, onHost, [closed], { pr: null, unread: 'stream down' }, 'github')
    expect(lines.map((l) => l.lead)).toEqual(['closed on GitHub', 'Where its tickets went could not be read:'])
    expect(lines[1]!.tail).toBe('stream down')
  })

  it('says closed, not closed on GitHub, where there is no code host', () => {
    const onHost = [...inReview, ev('PrClosed', { by: 'x' })]
    expect(closedLines('comic', closed, onHost, [closed], none, 'none')).toEqual([
      { lead: 'closed', link: null, tail: '' },
    ])
  })

  it('a later PR took the tickets when its own stream records one this PR handed back', () => {
    const added = (from: number | null) => ev('PrDraftTicketAdded', { ticket: '#7', mergeCommit: 'c', from })
    expect(tookTicketsFrom(closed, [added(1)])).toBe(true)
    expect(tookTicketsFrom(closed, [added(null), added(2)])).toBe(false)
    expect(tookTicketsFrom(closed, [])).toBe(false)
  })

  it('is nothing for a PR that is not closed', () => {
    expect(closedLines('comic', pr(1), [], [pr(1)], none, 'github')).toEqual([])
  })
})
