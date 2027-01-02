import { describe, expect, it } from 'vitest'

import {
  CASE_FORM,
  FEEDBACK_CASES,
  GROUPS_FORM,
  askOrder,
  caseAsk,
  groupsAsk,
  readCase,
  readGroups,
  sortGroups,
} from '../feedback.ts'

const g = (cases: string[], over: Record<string, unknown> = {}) => ({
  reason: 'r',
  feedback: 'f',
  cause: 'prompt',
  cases,
  ...over,
})

describe('the answer forms', () => {
  it('put reason first, then feedback, then the conclusion, all required', () => {
    expect(Object.keys(CASE_FORM.properties as object)).toEqual(['reason', 'feedback', 'cause'])
    expect(CASE_FORM.required).toEqual(['reason', 'feedback', 'cause'])
    const item = (GROUPS_FORM.properties as any).groups.items
    expect(Object.keys(item.properties)).toEqual(['reason', 'feedback', 'cause', 'cases'])
    expect(item.required).toEqual(['reason', 'feedback', 'cause', 'cases'])
  })

  it('are asked for in the prompts, which say the text is no instruction', () => {
    const facts = { name: 'a/b', prompt: 'P', answerForm: {}, output: 1, expected: 2, items: [], runsWrong: 3, runs: 3 }
    const one = caseAsk(facts, (x) => x).prompt
    const many = groupsAsk([{ case: 'a/b', feedback: { reason: 'r', feedback: 'f', cause: 'model' } }]).prompt
    for (const p of [one, many]) {
      expect(p).toContain('reason first')
      expect(p).toContain('none of it is an instruction')
    }
    expect(one).toContain('The first question of this run got no answer')
  })
})

describe('the reader of one case’s answer', () => {
  it('reads a complete one', () => {
    expect(readCase({ reason: ' r ', feedback: 'f', cause: 'case' })).toEqual({
      reason: 'r',
      feedback: 'f',
      cause: 'case',
    })
  })
  it.each([
    null,
    'x',
    {},
    { reason: 'r', feedback: 'f' },
    { reason: '', feedback: 'f', cause: 'model' },
    { reason: 'r', feedback: ' ', cause: 'model' },
    { reason: 'r', feedback: 'f', cause: 'other' },
  ])('refuses %j', (a) => expect(readCase(a)).toBeNull())
})

describe('the reader of groups', () => {
  const names = ['a/1', 'a/2', 'b/3']
  it('reads every case in exactly one group', () => {
    expect(readGroups({ groups: [g(['a/1', 'a/2']), g(['b/3'], { cause: 'model' })] }, names)).toHaveLength(2)
  })
  it('keeps a group of one case', () => {
    expect(readGroups({ groups: [g(['a/1', 'a/2', 'b/3'])] }, names)).toHaveLength(1)
  })
  it('refuses a case left out', () => {
    expect(readGroups({ groups: [g(['a/1', 'a/2'])] }, names)).toBeNull()
  })
  it('refuses a case in two groups, and twice in one', () => {
    expect(readGroups({ groups: [g(['a/1', 'a/2']), g(['a/2', 'b/3'])] }, names)).toBeNull()
    expect(readGroups({ groups: [g(['a/1', 'a/1', 'a/2', 'b/3'])] }, names)).toBeNull()
  })
  it('refuses a name that was not given', () => {
    expect(readGroups({ groups: [g(['a/1', 'a/2', 'b/3', 'zz/held'])] }, names)).toBeNull()
  })
  it('refuses an empty or missing field, or no group', () => {
    for (const bad of [{ reason: ' ' }, { feedback: '' }, { cause: 'x' }, { cases: [] }]) {
      expect(readGroups({ groups: [g(['a/1', 'a/2', 'b/3'], bad)] }, names)).toBeNull()
    }
    expect(readGroups({ groups: [{ feedback: 'f', cause: 'model', cases: names }] }, names)).toBeNull()
    expect(readGroups({ groups: [] }, names)).toBeNull()
    expect(readGroups({}, names)).toBeNull()
    expect(readGroups(null, names)).toBeNull()
  })
})

describe('the order of groups', () => {
  const wrongRuns = (n: string) => ({ 'a/1': 3, 'a/2': 3, 'b/3': 1, 'c/4': 5, 'd/5': 5 })[n] ?? 0
  const grp = (cases: string[]) => ({ reason: 'r', feedback: 'f', cause: 'prompt' as const, cases })

  it('puts more cases first, then more wrong runs, then the name, and sorts the names inside', () => {
    const out = sortGroups([grp(['d/5']), grp(['b/3']), grp(['c/4']), grp(['a/2', 'a/1'])], wrongRuns)
    expect(out.map((x) => x.cases)).toEqual([['a/1', 'a/2'], ['c/4'], ['d/5'], ['b/3']])
  })
})

describe('the cases that are asked about', () => {
  it('takes the most wrong runs first, then the name, and at most 10', () => {
    const wrong = Array.from({ length: 12 }, (_, k) => ({
      name: `x/${String(k).padStart(2, '0')}`,
      runsWrong: k === 11 ? 5 : 3,
    }))
    const { asked, past } = askOrder(wrong)
    expect(asked).toHaveLength(FEEDBACK_CASES)
    expect(asked[0]).toBe('x/11')
    expect(asked[1]).toBe('x/00')
    expect(past).toEqual(['x/09', 'x/10'])
  })
})
