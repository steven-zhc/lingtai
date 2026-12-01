import { describe, expect, it } from 'vitest'

import { prName } from '../src/pr.ts'

const base = { host: null, n: 3, status: 'in-progress', steps: [] } as const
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
    const opened = { ...base, status: 'waiting', steps: [{ step: 'open' }] } as unknown as Parameters<typeof prName>[0]
    expect(prName(opened, 'github')).toBe('PR 3')
  })

  it('a PR that ended before it opened is PR n, never being submitted', () => {
    expect(prName({ ...base, status: 'refused' }, 'github')).toBe('PR 3')
    expect(prName({ ...base, status: 'closed' }, 'github')).toBe('PR 3')
  })
})
