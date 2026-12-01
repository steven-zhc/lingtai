import { describe, expect, it } from 'vitest'

import type { Envelope } from '../src/envelope.ts'
import { prAddress, prName, reducePr } from '../src/pr.ts'

const base = { host: null, n: 3, status: 'in-progress', openedWithoutHost: false } as const
const host = { number: 5, nodeId: 'N', url: 'https://x/5' }

describe('prName (ADR 0131 §10)', () => {
  it('a PR opened on the code host is its host number', () => {
    expect(prName({ ...base, host, status: 'in-review' }, 'github')).toBe('PR #5')
  })

  it('the draft is the Next PR, whatever the code host', () => {
    expect(prName({ ...base, status: 'draft' }, 'github')).toBe('Next PR')
    expect(prName({ ...base, status: 'draft' }, 'none')).toBe('Next PR')
  })

  it('a PR submitted and not yet opened on a GitHub project is the PR being submitted', () => {
    for (const status of ['requested', 'in-progress', 'waiting'] as const) {
      expect(prName({ ...base, status }, 'github')).toBe('the PR being submitted')
    }
  })

  it('a project with no code host shows PR n', () => {
    expect(prName({ ...base, status: 'in-progress' }, 'none')).toBe('PR 3')
  })

  it('a PR opened with host none on a project that later gained GitHub stays PR n, even while waiting', () => {
    // `openedWithoutHost` outlives `PrInProgress`, which empties the steps, so a later pass still reads PR 3.
    expect(prName({ ...base, status: 'in-progress', openedWithoutHost: true }, 'github')).toBe('PR 3')
    expect(prName({ ...base, status: 'waiting', openedWithoutHost: true }, 'github')).toBe('PR 3')
  })

  it('a PR that ended before it opened is PR n, never being submitted', () => {
    expect(prName({ ...base, status: 'refused' }, 'github')).toBe('PR 3')
    expect(prName({ ...base, status: 'closed' }, 'github')).toBe('PR 3')
  })
})

describe('a PR opened with host none, read back from the log', () => {
  let seq = 0n
  const ev = (type: string, data: unknown): Envelope =>
    ({ type, data, streamId: 'pr-p-1', seq: ++seq, version: Number(seq), actor: 'conductor' }) as unknown as Envelope
  const inProgress = () =>
    ev('PrInProgress', {
      because: 'submit',
      branch: 'b',
      main: 'main',
      frozenSha: 'f'.repeat(40),
      prBranch: 'b-pr',
      tickets: [],
    })

  it('stays PR n through the next pass through In progress, which empties the steps', () => {
    const opened = reducePr([ev('PrSubmitRequested', { by: 'a' }), inProgress(), ev('PrOpened', { host: 'none' })])
    expect(opened.openedWithoutHost).toBe(true)
    const again = reducePr([
      ev('PrSubmitRequested', { by: 'a' }),
      inProgress(),
      ev('PrOpened', { host: 'none' }),
      ev('PrFixLanded', { ticket: 't', mergeCommit: 'c'.repeat(40) }),
      inProgress(),
    ])
    expect(again.steps).toEqual([])
    expect(again.openedWithoutHost).toBe(true)
    expect(prName({ ...again, n: 3 }, 'github')).toBe('PR 3')
  })
})

describe('prAddress and prName agree (ADR 0131 §10)', () => {
  const cases = [
    { pr: { ...base, host, status: 'in-review' }, codeHost: 'github', name: 'PR #5', address: 5 },
    { pr: { ...base, status: 'draft' }, codeHost: 'none', name: 'Next PR', address: 'next' },
    { pr: { ...base, status: 'requested' }, codeHost: 'github', name: 'the PR being submitted', address: 'next' },
    { pr: { ...base, status: 'in-progress' }, codeHost: 'none', name: 'PR 3', address: 3 },
    { pr: { ...base, status: 'waiting', openedWithoutHost: true }, codeHost: 'github', name: 'PR 3', address: 3 },
    { pr: { ...base, status: 'closed' }, codeHost: 'github', name: 'PR 3', address: 3 },
  ] as const
  it.each(cases)('$name', ({ pr, codeHost, name, address }) => {
    expect(prName(pr, codeHost)).toBe(name)
    expect(prAddress(pr, codeHost)).toBe(address)
  })
})
