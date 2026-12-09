/**
 * `TICKET.md`'s text (#1724). The keys and their values are pinned, never the string: a test on the field order or
 * the prose goes red on every change to either.
 */
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { buildTicketFile, parseTicketFileAnswer, type TicketFacts } from '../src/ticket-file.ts'

const facts: TicketFacts = {
  ticket: 1724,
  title: 'feature(merge): "TICKET.md": the facts # and a summary',
  kind: 'feature',
  mode: 'spec',
  attempts: 3,
  spend: { reported: 1.25, estimated: 0.5, unpriced: 1 },
  files: ['a.ts', 'dir/b.ts'],
  landed: '2026-12-08',
}
const written = { written: true, summary: 'It writes the file.', domain: ['Ticket', 'Merge'] } as const

/** The frontmatter and the body, split the way a reader would. */
const split = (text: string) => {
  const [, front, ...rest] = text.split('---\n')
  return { front: parse(front ?? '') as Record<string, unknown>, body: rest.join('---\n') }
}

describe('the TICKET.md text', () => {
  it("carries every mechanical field and the model's two, whatever the title holds", () => {
    const { front, body } = split(buildTicketFile(facts, written, { design: true, cases: false }))
    expect(front).toEqual({
      ticket: 1724,
      title: facts.title,
      kind: 'feature',
      mode: 'spec',
      attempts: 3,
      spend: { reported: 1.25, estimated: 0.5, unpriced: 1 },
      files: ['a.ts', 'dir/b.ts'],
      landed: '2026-12-08',
      domain: ['Ticket', 'Merge'],
      summary: 'It writes the file.',
    })
    expect(body).toContain('design.md')
    expect(body).not.toContain('cases.md')
  })

  it("leaves the model's fields out and says why where there is no answer", () => {
    const { front, body } = split(
      buildTicketFile(
        { ...facts, kind: null },
        { written: false, why: 'timeout: 120s' },
        { design: false, cases: false },
      ),
    )
    expect(front).not.toHaveProperty('summary')
    expect(front).not.toHaveProperty('domain')
    expect(front['kind']).toBeNull()
    expect(body).toContain('timeout: 120s')
  })

  it('reads an answer inside the schema and refuses any other', () => {
    expect(parseTicketFileAnswer(null, { summary: ' ok ', domain: ['A'] })).toEqual({
      written: true,
      summary: 'ok',
      domain: ['A'],
    })
    expect(parseTicketFileAnswer('{"summary":"s","domain":[]}', undefined)).toMatchObject({ written: true })
    for (const bad of [
      { summary: 's' },
      { summary: 's', domain: [1] },
      { summary: '', domain: [] },
      { summary: 's', domain: [], x: 1 },
      [],
    ]) {
      expect(parseTicketFileAnswer(null, bad).written).toBe(false)
    }
    expect(parseTicketFileAnswer('nope', undefined).written).toBe(false)
    expect(parseTicketFileAnswer(null, undefined).written).toBe(false)
  })
})
