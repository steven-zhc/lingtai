import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { parseScript } from '../src/index.ts'

const refusalsOf = (text: string) => {
  const r = parseScript(text)
  if (r.ok) throw new Error('expected a refusal')
  return r.refusals
}

describe('parseScript', () => {
  it('parses 1547.md into two use cases', () => {
    const r = parseScript(readFileSync(new URL('../test/1547.md', import.meta.url), 'utf8'))
    if (!r.ok) throw new Error(JSON.stringify(r.refusals))
    expect(r.title).toBe('1547: a PR closed without merging is in the Merged column, marked closed')
    expect(r.useCases.map((u) => [u.name.slice(0, 3), u.steps.length])).toEqual([
      ['UC1', 8],
      ['UC2', 5],
    ])
    const [uc1, uc2] = r.useCases
    expect(uc1!.steps[0]).toEqual({
      kind: 'given',
      line: 4,
      seed: 'prHistory',
      sentence: '{ "project": "demo", "merged": [1], "closed": [2] }',
    })
    expect(uc1!.steps[1]).toEqual({ kind: 'open', line: 5, path: '/p/demo/pr' })
    expect(uc1!.steps[3]).toMatchObject({
      kind: 'check',
      op: '=',
      expected: 'PR 2, PR 1',
    })
    expect(uc1!.steps[7]!.kind).toBe('look')
    expect(uc2!.steps.map((s) => s.kind)).toEqual(['given', 'open', 'do', 'check', 'check'])
    expect(uc2!.steps[3]).toMatchObject({ op: 'matches', expected: ['/pr', '/2$'].join('') })
  })

  it('ignores prose, accepts bare step lines, and keeps do: open the menu as an instruction', () => {
    const r = parseScript(
      ['# t', '## a', 'Do this first.', 'given that x', 'do: open the menu', 'do: open /x'].join('\n'),
    )
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps.map((s) => s.kind)).toEqual(['do', 'open'])
  })

  it('refuses a script with no heading, with line null', () => {
    expect(refusalsOf('')[0]).toMatchObject({ line: null })
  })

  it('refuses a heading with no step, naming it', () => {
    const [r] = refusalsOf('## empty one\nsome prose')
    expect(r).toMatchObject({ line: 1 })
    expect(r!.reason).toContain('empty one')
  })

  it('refuses a step outside a use case at its line', () => {
    expect(refusalsOf('# t\ndo: x\n## a\ndo: y')[0]).toMatchObject({ line: 2 })
  })

  it('refuses a step word with nothing after it', () => {
    expect(refusalsOf('## a\ndo: ok\n- look:')[0]).toMatchObject({ line: 3 })
  })

  describe('given:', () => {
    const stepOf = (line: string) => {
      const r = parseScript(`## a\n${line}`)
      if (!r.ok) throw new Error(JSON.stringify(r.refusals))
      return r.useCases[0]!.steps[0]
    }
    it.each([
      ['given: account —— a user with 3 PRs', 'a user with 3 PRs'],
      ['given: account — a user with 3 PRs', 'a user with 3 PRs'],
      ['given: account -- a user with 3 PRs', 'a user with 3 PRs'],
      ['given: account a user with 3 PRs', 'a user with 3 PRs'],
      ['- given: account    ——   a user  ', 'a user'],
      ['given: account', ''],
      ['given: account ——', ''],
      ['given: pr-history { "project": "demo" }', '{ "project": "demo" }'],
    ])('reads %s as a seed and a sentence', (line, sentence) => {
      expect(stepOf(line)).toMatchObject({
        kind: 'given',
        line: 2,
        seed: line.includes('pr-history') ? 'pr-history' : 'account',
        sentence,
      })
    })
    it.each([['given: account——a user'], ['given: -x a user'], ['given: ——'], ['given: a/b a user']])(
      'refuses %s at its line',
      (line) => {
        const [r] = refusalsOf(`## a\n${line}`)
        expect(r).toMatchObject({ line: 2 })
        expect(r!.reason).toContain('given: <seed> <sentence>')
      },
    )
  })

  it('refuses a check with no operator, listing the four', () => {
    const [r] = refusalsOf('## a\ncheck: the title is x')
    expect(r).toMatchObject({ line: 2 })
    expect(r!.reason).toContain('=, contains, matches, count =')
  })

  it('takes a quoted value whole, even holding an operator', () => {
    const r = parseScript('## a\ncheck: title contains "a = b"')
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps[0]).toMatchObject({ op: 'contains', expected: 'a = b' })
  })

  it('refuses an unterminated quote, a bad regex and a bad count', () => {
    expect(refusalsOf('## a\ncheck: t = "abc')[0]).toMatchObject({ line: 2 })
    expect(refusalsOf('## a\ncheck: t matches (')[0]).toMatchObject({ line: 2 })
    expect(refusalsOf('## a\ncheck: rows count = many')[0]).toMatchObject({ line: 2 })
    const r = parseScript('## a\ncheck: rows count = 3')
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps[0]).toMatchObject({ op: 'count =', description: 'rows' })
  })

  it('takes the rightmost operator', () => {
    const r = parseScript('## a\ncheck: the cell that contains the total = 5')
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps[0]).toMatchObject({
      op: '=',
      description: 'the cell that contains the total',
      expected: '5',
    })
  })

  it('parses a style check and refuses another operator after style', () => {
    const r = parseScript('## a\ncheck: style color of the pill = rgb(1, 2, 3)')
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps[0]).toEqual({
      kind: 'style',
      line: 2,
      property: 'color',
      description: 'the pill',
      expected: 'rgb(1, 2, 3)',
    })
    expect(refusalsOf('## a\ncheck: style color of the pill contains red')[0]).toMatchObject({
      line: 2,
    })
  })

  it('refuses a style check with no description, at its line', () => {
    expect(refusalsOf('## a\ncheck: style color of = red')[0]).toMatchObject({ line: 2 })
  })

  it('refuses an empty use case heading at its line', () => {
    expect(refusalsOf('## a\ndo: first\n## \ndo: second')[0]).toMatchObject({ line: 3 })
    expect(refusalsOf('## a\ndo: first\n##\ndo: second')[0]).toMatchObject({ line: 3 })
  })

  it('collects every refusal', () => {
    expect(refusalsOf('## a\ndo:\ncheck: x\nlook:').map((r) => r.line)).toEqual([2, 3, 4])
  })
})
