import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { subjectOf } from '../src/cases.ts'
import { DEFAULT_VIEWPORT, parseCases } from '../src/index.ts'

const refusalsOf = (text: string) => {
  const r = parseCases(text)
  if (r.ok) throw new Error('expected a refusal')
  return r.refusals
}

describe('a check on the page', () => {
  it.each(['the page = "x"', 'the page matches x', 'the page count = 1', 'this page != "x"'])('refuses %s', (line) => {
    const r = refusalsOf(`## a\n- check: ${line}`)
    expect(r[0]!.reason).toContain('"contains" or "does not contain"')
  })

  it.each(['the page contains "x"', 'the page does not contain "x"'])('parses %s', (line) => {
    expect(parseCases(`## a\n- check: ${line}`).ok).toBe(true)
  })

  it('classifies the subject, the address first', () => {
    expect(subjectOf('the address of the page now open')).toBe('address')
    expect(subjectOf('the URL')).toBe('address')
    expect(subjectOf('the page')).toBe('page')
    expect(subjectOf('The whole page')).toBe('page')
    expect(subjectOf('the page now open')).toBe('page')
    expect(subjectOf('the line of "X"')).toBe('thing')
    expect(subjectOf('the line of "URL"')).toBe('thing')
    expect(subjectOf('the line of "Address"')).toBe('thing')
    expect(subjectOf('the address of this tab')).toBe('address')
    expect(subjectOf('the current URL')).toBe('address')
    expect(subjectOf("the current page's address")).toBe('address')
    expect(subjectOf('the URL in the address bar')).toBe('address')
    expect(subjectOf('the URL of the browser')).toBe('address')
    expect(subjectOf("the URL in the browser's address bar")).toBe('address')
    expect(subjectOf('the address bar')).toBe('address')
    expect(subjectOf('the URL field')).toBe('thing')
    expect(subjectOf('the label showing the URL of the page')).toBe('thing')
    expect(parseCases('## a\n- check: the address of the page now open matches /pr/2$').ok).toBe(true)
  })
})

describe('parseCases', () => {
  it('parses 1547.md into two use cases', () => {
    const r = parseCases(readFileSync(new URL('../test/1547.md', import.meta.url), 'utf8'))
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
    const r = parseCases(
      ['# t', '## a', 'Do this first.', 'given that x', 'do: open the menu', 'do: open /x'].join('\n'),
    )
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps.map((s) => s.kind)).toEqual(['do', 'open'])
  })

  describe('do: open … at', () => {
    const open = (rest: string) => {
      const r = parseCases(`## a\n- do: open ${rest}`)
      if (!r.ok) throw new Error(`refused: ${r.refusals[0]!.reason}`)
      return r.useCases[0]!.steps[0]
    }
    it('reads W×H, WxH and W alone (height 720)', () => {
      expect(open('/x at 600×800')).toEqual({
        kind: 'open',
        line: 2,
        path: '/x',
        viewport: { width: 600, height: 800 },
      })
      expect(open('/x at 600x800')).toMatchObject({ viewport: { width: 600, height: 800 } })
      expect(open('/x at 1857')).toMatchObject({ viewport: { width: 1857, height: 720 } })
      expect(DEFAULT_VIEWPORT).toEqual({ width: 1280, height: 720 })
      expect(open('/x')).toEqual({ kind: 'open', line: 2, path: '/x' })
    })
    it.each([
      ['at 600px', /<W>×<H>/],
      ['at 0×800', /<W>×<H>/],
      ['in a narrow window', /<W>×<H>/],
      ['and click Save', /<W>×<H>/],
      ['at 600X800', /<W>×<H>/],
      ['at 600 × 800', /<W>×<H>/],
      ['at 100×800', /200–7680/],
      ['at 7681', /200–7680/],
      ['at 800×100', /200–7680/],
    ])('refuses /x %s naming the form', (tail, reason) => {
      const r = refusalsOf(`## a\n- do: open /x ${tail}`)
      expect(r).toHaveLength(1)
      expect(r[0]).toMatchObject({ line: 2 })
      expect(r[0]!.reason).toMatch(reason)
    })
  })

  it('refuses cases with no heading, with line null', () => {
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
      const r = parseCases(`## a\n${line}`)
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
    expect(r!.reason).toContain('=, contains, does not contain, matches, count =')
  })

  it('takes a quoted value whole, even holding an operator', () => {
    const r = parseCases('## a\ncheck: title contains "a = b"')
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps[0]).toMatchObject({ op: 'contains', expected: 'a = b' })
  })

  it('refuses an unterminated quote, a bad regex and a bad count', () => {
    expect(refusalsOf('## a\ncheck: t = "abc')[0]).toMatchObject({ line: 2 })
    expect(refusalsOf('## a\ncheck: t matches (')[0]).toMatchObject({ line: 2 })
    expect(refusalsOf('## a\ncheck: rows count = many')[0]).toMatchObject({ line: 2 })
    const r = parseCases('## a\ncheck: rows count = 3')
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps[0]).toMatchObject({ op: 'count =', description: 'rows' })
  })

  it('takes the rightmost operator', () => {
    const r = parseCases('## a\ncheck: the cell that contains the total = 5')
    if (!r.ok) throw new Error('refused')
    expect(r.useCases[0]!.steps[0]).toMatchObject({
      op: '=',
      description: 'the cell that contains the total',
      expected: '5',
    })
  })

  it('parses a style check and refuses another operator after style', () => {
    const r = parseCases('## a\ncheck: style color of the pill = rgb(1, 2, 3)')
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

describe('check: align and check: same space (#1988)', () => {
  const stepOf = (line: string) => {
    const r = parseCases(`## a\n- check: ${line}`)
    if (!r.ok) throw new Error(r.refusals[0]!.reason)
    return r.useCases[0]!.steps[0]!
  }
  it.each(['left', 'right', 'top', 'bottom', 'center', 'middle'])('parses align %s', (edge) => {
    expect(stepOf(`align ${edge} of the title and the logo in the bar`)).toMatchObject({
      kind: 'align',
      edge,
      a: 'the title',
      b: 'the logo in the bar',
    })
  })
  it('a quoted name that holds and is one label', () => {
    expect(stepOf('align left of "Terms and conditions" and the logo')).toMatchObject({
      a: '"Terms and conditions"',
      b: 'the logo',
    })
  })
  it.each([
    ['align left of the title', 'align takes two elements'],
    ['align left of a and b and c', 'align takes two elements'],
    ['align up of a and b', 'align has no edge "up"'],
    ['align left of  and b', 'align needs both elements'],
  ])('refuses %s, with the form', (line, reason) => {
    const r = parseCases(`## a\n- check: ${line}`)
    if (r.ok) throw new Error('expected a refusal')
    expect(r.refusals[0]!.reason).toContain(reason)
    expect(r.refusals[0]!.reason).toContain('check: align <left|right|top|bottom|center|middle> of <A> and <B>')
  })
  it('parses same space left and right, splitting at the last in', () => {
    expect(stepOf('same space left and right of the logo in the bar in the header')).toMatchObject({
      kind: 'space',
      axis: 'horizontal',
      a: 'the logo in the bar',
      b: 'the header',
    })
  })
  it('parses above and below, and the window in any of its words', () => {
    expect(stepOf('same space above and below of the banner in the page')).toMatchObject({
      axis: 'vertical',
      b: 'the page',
    })
    for (const w of ['the window', 'window', 'The Viewport'])
      expect(stepOf(`same space left and right of the content in ${w}`)).toMatchObject({ b: 'window' })
  })
  it('a quoted in is a label', () => {
    expect(stepOf('same space left and right of "Sign in" in the card')).toMatchObject({
      a: '"Sign in"',
      b: 'the card',
    })
  })
  it.each([
    'same space left and right of the content',
    'same space left of the content in the window',
    'same space left and right of in the window',
    'same space left and right of the content in',
  ])('refuses %s, with the form', (line) => {
    const r = parseCases(`## a\n- check: ${line}`)
    if (r.ok) throw new Error('expected a refusal')
    expect(r.refusals[0]!.reason).toContain('check: same space left and right of <A> in <B>')
  })
  it('an emoji before an unquoted separator does not shift the quote map', () => {
    expect(stepOf('align left of "👨‍👩‍👧‍👦 Family" and "Logo"')).toMatchObject({ a: '"👨‍👩‍👧‍👦 Family"', b: '"Logo"' })
    expect(stepOf('same space left and right of "👨‍👩‍👧‍👦 Family" in "Card"')).toMatchObject({ b: '"Card"' })
  })
  it('an ordinary check is untouched', () => {
    expect(stepOf('the aligned list = "x"')).toMatchObject({ kind: 'check', description: 'the aligned list' })
  })
})
