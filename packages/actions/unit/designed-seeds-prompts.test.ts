import { describe, expect, it } from 'vitest'

import { buildDesignPrompt, buildReviewPrompt } from '../src/agent-action.ts'

const spec = { name: 'design', prompt: '' }
const ISSUE = { ref: '7', title: 'a ticket about a seed', body: 'the body' }

describe('the design prompt, seeds (#1828)', () => {
  it('asks for the frontmatter list by bare directory name, and says it is never empty', () => {
    const prompt = buildDesignPrompt(spec, ISSUE, { dir: 'e2e/seeds', named: [] })
    expect(prompt).toContain('`e2e/seeds`')
    expect(prompt).toContain('seeds: [pr-history, ticket]')
    expect(prompt).toContain('bare directory name')
    expect(prompt).toContain('the frontmatter alone is a complete answer')
    expect(prompt).toContain('A ticket that changes no seed has no such block.')
  })
  it('still asks for the list when the seeds directory could not be read', () => {
    const prompt = buildDesignPrompt(spec, ISSUE, { unreadable: true })
    expect(prompt).toContain('could not be read')
    expect(prompt).toContain('seeds: [<dir>')
  })
  it('adds nothing without a verify block', () => {
    expect(buildDesignPrompt(spec, ISSUE)).not.toContain('seeds:')
    expect(buildDesignPrompt(spec, ISSUE, null)).toBe(buildDesignPrompt(spec, ISSUE))
  })
})

describe('the review prompt, seeds (#1828)', () => {
  const review = (seeds: Parameters<typeof buildReviewPrompt>[8]) =>
    buildReviewPrompt({ name: 'review', prompt: '' }, ISSUE, 'D', 10_000, [], '', undefined, undefined, seeds)
  it('names the list and says an uncalled-for seed change is blocking', () => {
    const prompt = review({ dir: 'e2e/seeds', named: ['pr-history', 'ticket'] })
    expect(prompt).toContain('The design named these seeds under `e2e/seeds`')
    expect(prompt).toContain('`pr-history`, `ticket`')
    expect(prompt).toContain('does not call for is a blocking finding')
  })
  it('says any seed change is uncalled-for when the design named none', () => {
    expect(review({ dir: 'e2e/seeds', named: [] })).toContain('The design named no seed under `e2e/seeds`')
  })
  it('says the list could not be read, and does not claim the design named none', () => {
    const prompt = review({ unreadable: true })
    expect(prompt).toContain('could not be read')
    expect(prompt).not.toContain('The design named no seed')
  })
  it('says nothing without seeds', () => {
    expect(review(null)).not.toContain('The design named')
    expect(review(undefined)).toBe(review(null))
  })
})
