import { describe, expect, it } from 'vitest'

import {
  ACT_SYSTEM,
  COUNT_SYSTEM,
  EXTRACT_SYSTEM,
  JUDGE_SYSTEM,
  PLACE_SYSTEM,
  actPrompt,
  countPrompt,
  extractPrompt,
  lookPrompt,
  placePrompt,
} from '../src/run.ts'
import { paramsPrompt } from '../src/seed-loop.ts'

describe('the runner prompts', () => {
  it('act', () => {
    expect(actPrompt({ instruction: 'click it', snapshot: 'SNAP' })).toBe(
      `${ACT_SYSTEM}\n\nInstruction: click it\n\nSnapshot:\nSNAP`,
    )
  })
  it('read, with and without the address', () => {
    expect(extractPrompt({ description: 'the title', snapshot: 'SNAP', address: '/p' })).toBe(
      `${EXTRACT_SYSTEM}\n\nDescribe: the title\n\nPage address: /p\n\nSnapshot:\nSNAP`,
    )
    expect(extractPrompt({ description: 'the title', snapshot: 'SNAP', address: null })).toBe(
      `${EXTRACT_SYSTEM}\n\nDescribe: the title\n\nSnapshot:\nSNAP`,
    )
  })
  it('count', () => {
    expect(countPrompt({ description: 'rows', snapshot: 'SNAP' })).toBe(
      `${COUNT_SYSTEM}\n\nDescribe: rows\n\nSnapshot:\nSNAP`,
    )
  })
  it('place, against an element and against the window', () => {
    expect(placePrompt({ a: 'A', b: 'B', snapshot: 'SNAP' })).toBe(
      `${PLACE_SYSTEM}\n\nDescription A: A\nDescription B: B\n\nSnapshot:\nSNAP`,
    )
    expect(placePrompt({ a: 'A', b: null, snapshot: 'SNAP' })).toBe(
      `${PLACE_SYSTEM}\n\nDescription A: A\n\nSnapshot:\nSNAP`,
    )
  })
  it('look', () => {
    expect(lookPrompt({ question: 'Is it red?', path: '/x.png' })).toBe(
      `${JUDGE_SYSTEM}\n\nQuestion: Is it red?\n\nScreenshot: /x.png`,
    )
  })
})

describe('paramsPrompt', () => {
  const chain = [
    { name: 'a', description: 'D', params: { x: 'the x', y: 'the y' }, optional: ['y'], oneOf: [['x', 'y']] },
    { name: 'b', description: 'E', params: {}, optional: [], oneOf: [] },
  ] as never
  it('is the first ask, and the ask again adds one paragraph', () => {
    const first = paramsPrompt(chain, 'a thing')
    expect(first).toContain('Seed: a — D\n  Params:\n  - x: the x\n  - y (optional): the y\n  One of: x, y')
    expect(first).toContain('Seed: b — E\n  (no params)')
    expect(first.endsWith('\n\nThe sentence: a thing')).toBe(true)
    expect(paramsPrompt(chain, 'a thing', 'two set')).toBe(
      `${first}\n\nYour last answer was refused: two set. Answer again, setting at most one param of each one-of group.`,
    )
  })
  it('with earlier given: lines, one paragraph sits after the seed blocks and before the sentence', () => {
    const first = paramsPrompt(chain, 'a thing')
    const before = [{ seed: 'b', sentence: 'the first thing', params: { a: { x: '1' }, b: {} } }]
    const withBefore = paramsPrompt(chain, 'a thing', undefined, before)
    expect(paramsPrompt(chain, 'a thing', undefined, [])).toBe(first)
    expect(withBefore).toBe(
      first.replace(
        '\n\nThe sentence: a thing',
        `\n\nThese given lines of the same use case ran before this one:\n- b — the first thing\n  a: x="1"\n  b: (none)\nA seed of this chain that one of them made keeps the params it was made with, unless the sentence asks for another one.\n\nThe sentence: a thing`,
      ),
    )
    expect(paramsPrompt(chain, 'a thing', 'two set', before)).toBe(
      `${withBefore}\n\nYour last answer was refused: two set. Answer again, setting at most one param of each one-of group.`,
    )
  })
})
