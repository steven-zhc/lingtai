import { describe, expect, it } from 'vitest'

import { BRIEF, TOPUP_BRIEF, prSummaryPrompt } from '../src/pr-summary.ts'
import { ticketFilePrompt } from '../src/ticket-file.ts'

describe('ticketFilePrompt', () => {
  it('is the whole text, with every part read', () => {
    expect(ticketFilePrompt({ title: 'T', body: 'B', design: 'D', stat: 'S' })).toBe(
      [
        'You write the record of one landed ticket. Answer only with JSON of the shape {"summary": string, "domain": string[]}.',
        '`summary`: one or two sentences — what changed and the decision taken. `domain`: a short list of the domain objects the change touched, by name.',
        'Read nothing and run nothing: everything you need is below.',
        '',
        '# Title\nT',
        '# Body\nB',
        '# Design note\nD',
        '# Diff stat\nS',
      ].join('\n'),
    )
  })

  it('says what could not be read, with every optional part absent', () => {
    const text = ticketFilePrompt({ title: null, body: null, design: null, stat: null })
    expect(text.split('\n').slice(4)).toEqual([
      '# Title',
      '(none)',
      '# Body',
      '(none)',
      '# Design note',
      '(there is no note)',
      '# Diff stat',
      '(unreadable)',
    ])
  })
})

describe('prSummaryPrompt', () => {
  const ticket = {
    ticket: '12',
    title: 'Fix it',
    mergeCommit: 'abcdef1234',
    body: { text: '  the body \n' },
    stat: { text: ' a.ts | 2 +-\n' },
  }
  const block = '## #12 — Fix it\nMerge commit: abcdef1234\n\nthe body\n\nDiffstat:\na.ts | 2 +-'

  it('at submit, with conflicts, outside merges and the recipe prompt', () => {
    const text = prSummaryPrompt({
      at: 'submit',
      tickets: [ticket],
      resolutions: [{ mainCommit: '1234567890', head: 'fedcba9876' }] as never,
      outsideMerged: [{ commits: [{ sha: 'aaaaaaaa1', subject: 'S', author: 'A' }], omitted: 2 }] as never,
      summary: null,
      prompt: 'Mine.',
    })
    expect(text).toBe(
      [
        BRIEF,
        '\n# The tickets\n',
        block,
        '\n# Conflicts resolved on this PR\n',
        '- a conflict with main at 1234567 was resolved by the conflict agent (merge fedcba9)',
        '\n# Commits others pushed to the PR branch, merged in\n',
        '- aaaaaaa S (A)\n- … and 2 more',
        '\n',
        'Mine.',
      ].join('\n'),
    )
  })

  it('at pr-fix with nothing optional: no conflicts, no outside merges, no recipe prompt, no current text', () => {
    const text = prSummaryPrompt({
      at: 'pr-fix',
      tickets: [{ ...ticket, body: { text: '' }, stat: { text: '' } }],
      resolutions: [{ mainCommit: '1234567890', head: 'fedcba9876' }] as never,
      outsideMerged: [],
      summary: null,
    })
    expect(text).toBe(
      [
        TOPUP_BRIEF,
        '\n# The current text\n',
        '(none yet)',
        '',
        '\n# What changed since: the tickets that joined\n',
        '## #12 — Fix it\nMerge commit: abcdef1234\n\n(no body)\n\nDiffstat:\n(empty)',
      ].join('\n'),
    )
  })

  it('tells the current text and an unread body and diffstat', () => {
    const text = prSummaryPrompt({
      at: 'pr-fix',
      tickets: [{ ...ticket, body: { unread: 'boom' }, stat: { unread: 'git exited 128' } }],
      resolutions: [],
      outsideMerged: [],
      summary: { title: 'Title', text: 'Text' } as never,
    })
    expect(text).toContain('# The current text\n\n\nTitle\n\nText\n')
    expect(text).toContain('(the body could not be read: boom)')
    expect(text).toContain('(the diffstat could not be read: git exited 128)')
  })
})
