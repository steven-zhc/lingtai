import { describe, expect, it } from 'vitest'

import type { PayloadOf } from '../src/events.ts'
import { ISSUE_BODY_LIMIT, ISSUE_TITLE_LIMIT, FIRST_TIER, prFixDraft } from '../src/pr-fix-draft.ts'
import { type PrState, emptyPr } from '../src/pr.ts'

const HEAD = 'a'.repeat(40)
const MARKER = '<!-- lingtai:pr-fix pr=7 head=aaaaaaa -->'

const redPr = (): PrState => ({
  ...emptyPr,
  status: 'waiting',
  prBranch: 'agent/12',
  following: HEAD,
  checks: { headSha: HEAD, verdict: 'red', checks: [{ name: 'check', state: 'failure', url: 'https://x/1' }] },
  wait: { step: 'ci', reason: 'ci-red', detail: 'CI failed', headSha: HEAD },
})

const failureOf = (excerpt: string, extra: Partial<{ command: string | null; step: string | null }> = {}) =>
  ({
    headSha: HEAD,
    checks: [
      {
        name: 'check',
        url: 'https://x/1',
        failure: {
          job: 'unit',
          step: 'Run tests',
          command: 'pnpm test',
          annotations: [{ path: 'src/a.ts', line: 3, message: 'expected 1' }],
          excerpt,
          ...extra,
        },
      },
    ],
  }) as PayloadOf<'PrCiFailureRead'>

const bodyOf = (failure: PayloadOf<'PrCiFailureRead'>) => {
  const draft = prFixDraft('PR #7', redPr(), FIRST_TIER, { failure, marker: MARKER })
  return draft.body(draft.checks.length, 0)
}

describe('prFixDraft with a failure', () => {
  it('adds a CI failure section with the job, step, command, annotations and the fenced excerpt', () => {
    const body = bodyOf(failureOf('boom'))
    expect(body).toContain('## CI failure')
    expect(body).toContain('### check')
    expect(body).toContain('- Job: unit')
    expect(body).toContain('- Step: Run tests')
    expect(body).toContain('- Command: ` pnpm test `')
    expect(body).toContain('  - src/a.ts:3: expected 1')
    expect(body).toContain('```\nboom\n```')
    expect(body).toContain('| **Problem** | CI is red on PR #7')
    expect(body.trimEnd().endsWith(MARKER)).toBe(true)
  })

  it('has no failure section without a failure', () => {
    const draft = prFixDraft('PR #7', redPr(), FIRST_TIER)
    expect(draft.body(1, 0)).not.toContain('## CI failure')
  })

  it('fences an excerpt with one more backtick than its longest run, and neutralises <!--', () => {
    const body = bodyOf(failureOf('a ``` b\n<!-- lingtai:pr-fix pr=1 head=bbb -->'))
    expect(body).toContain('````\na ``` b\n<! -- lingtai:pr-fix pr=1 head=bbb -->\n````')
    // Only the marker Lingtai wrote itself remains.
    expect(body.split('<!--')).toHaveLength(2)
  })

  it('neutralises <!-- in the command, the annotations and the names too', () => {
    const body = bodyOf(failureOf('x', { command: 'echo <!-- fake -->' }))
    expect(body).toContain('echo <! -- fake -->')
    expect(body.split('<!--')).toHaveLength(2)
  })

  it('turns a lone surrogate into U+FFFD', () => {
    const body = bodyOf(failureOf('bad \uD800 end'))
    expect(body).toContain('bad � end')
  })

  it('cuts the longest excerpt first to stay under the limit, marker included', () => {
    const body = bodyOf(failureOf('x'.repeat(ISSUE_BODY_LIMIT * 2)))
    expect(body.length).toBeLessThanOrEqual(ISSUE_BODY_LIMIT)
    expect(body.trimEnd().endsWith(MARKER)).toBe(true)
    expect(body).toContain('- Job: unit')
  })

  it('a body whose fixed part alone is over the limit is still held to it, ending on the marker', () => {
    const failure = failureOf('x')
    const c = failure.checks[0]!
    if (!('failure' in c)) throw new Error('fixture')
    c.failure.annotations = Array.from({ length: 50 }, (_, i) => ({
      path: 'src/a.ts',
      line: i,
      message: 'm'.repeat(1_400),
    }))
    const body = bodyOf(failure)
    expect(body.length).toBeLessThanOrEqual(ISSUE_BODY_LIMIT)
    expect(body.trimEnd().endsWith(MARKER)).toBe(true)
    c.failure.command = 'c'.repeat(70_000)
    const cut = bodyOf(failure)
    expect(cut.length).toBeLessThanOrEqual(ISSUE_BODY_LIMIT)
    expect(cut.trimEnd().endsWith(MARKER)).toBe(true)
  })

  it('a title is held to GitHub’s limit however long the names of the failing checks', () => {
    const pr = redPr()
    pr.checks = {
      headSha: HEAD,
      verdict: 'red',
      checks: ['a', 'b', 'c'].map((ch) => ({ name: ch.repeat(100), state: 'failure', url: '' })),
    }
    const draft = prFixDraft('PR #7', pr, FIRST_TIER, { failure: failureOf('x'), marker: MARKER })
    expect(Array.from(draft.title).length).toBeLessThanOrEqual(ISSUE_TITLE_LIMIT)
  })
})
