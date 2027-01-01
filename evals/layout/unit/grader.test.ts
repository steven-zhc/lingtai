import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { Fault } from '../../define.ts'
import grader, { type Actual, type Expected, refsIn } from '../grader.ts'

const SNAP =
  '- heading "Queue" [level=2] [ref=e1]\n- heading "Queued" [level=2] [ref=e2]\n- img "Logo" [ref=e3]\n- button "Show" [ref=e4]\n- button "Show" [ref=e5]\n- text: img "Other" [ref=e9]'
const expected: Expected = { result: 'fail', a: 'heading "Queued"', b: 'img "Logo"' }
const actual = (named: Actual['named'], result: Actual['result'] = 'fail', snapshot = SNAP): Actual => ({
  named,
  result,
  snapshot,
})
const grade = (a: Actual, e = expected) =>
  Effect.runPromise(Effect.result(grader.grade({ input: { step: '' }, expected: e, actual: a })))
const items = async (a: Actual, e = expected) => {
  const r = await grade(a, e)
  return r._tag === 'Success' ? r.success : r.failure
}

describe('the grade of layout', () => {
  it('passes both items where the elements are the ones wanted and code measured what was expected', async () => {
    expect(await items(actual({ a: 'e2', b: 'e3' }))).toMatchObject([
      { item: 'answer', result: 'pass' },
      { item: 'element', result: 'pass' },
    ])
  })

  it('says which element was wanted and which was given', async () => {
    expect(await items(actual({ a: 'e1', b: 'e3' }))).toMatchObject([
      { item: 'answer', result: 'pass' },
      { item: 'element', result: 'fail', reason: '要的是 `heading "Queued"`，给的是 `heading "Queue"`' },
    ])
    expect(await items(actual({ a: 'e2', b: null }))).toMatchObject([
      {},
      { item: 'element', result: 'fail', reason: '要的是 `img "Logo"`，说找不到' },
    ])
    expect(await items(actual({ a: 'e2', b: 'e77' }))).toMatchObject([
      {},
      { item: 'element', result: 'fail', reason: '要的是 `img "Logo"`，给的是 e77（页面上没有这个编号）' },
    ])
  })

  it('is wrong on a swapped pair, and on one element given for both', async () => {
    expect(await items(actual({ a: 'e3', b: 'e2' }))).toMatchObject([{}, { item: 'element', result: 'fail' }])
    expect(await items(actual({ a: 'e2', b: 'e2' }))).toMatchObject([{}, { item: 'element', result: 'fail' }])
  })

  it('does not judge the element where there is no answer', async () => {
    expect(await items(actual({ unread: 'timeout: no result' }))).toEqual([
      { item: 'answer', result: 'fail', reason: 'timeout: no result' },
      { item: 'element', result: 'not judged', reason: '没有回答，不判' },
    ])
  })

  it('wants a null where the page has no such element', async () => {
    const e: Expected = { result: 'fail', a: 'heading "Queued"', b: null, absent: 'link' }
    expect(await items(actual({ a: 'e2', b: null }), e)).toMatchObject([{}, { item: 'element', result: 'pass' }])
    expect(await items(actual({ a: 'e2', b: 'e3' }), e)).toMatchObject([
      {},
      { item: 'element', result: 'fail', reason: '页面上没有 `link`，却给了 `img "Logo"`' },
    ])
  })

  it('does not look at b where the step is about the window', async () => {
    const e: Expected = { result: 'pass', a: 'img "Logo"' }
    expect(await items(actual({ a: 'e3', b: null }, 'pass'), e)).toMatchObject([
      {},
      { item: 'element', result: 'pass' },
    ])
  })

  it('is a fault, and not a wrong answer, where the elements are right and the measurement is not', async () => {
    const fault = await items(actual({ a: 'e2', b: 'e3' }, 'pass'))
    expect(fault).toBeInstanceOf(Fault)
    expect(fault).toMatchObject({ kind: 'measurement' })
    // A wrong element is the model's, whatever was measured.
    expect(await items(actual({ a: 'e1', b: 'e3' }, 'pass'))).toMatchObject([{}, { item: 'element', result: 'fail' }])
  })

  it('is a fault of the case, by its kind, where the expected result does not fit the page', () => {
    for (const e of [
      { result: 'pass', a: 'link "Nope"' },
      { result: 'pass', a: 'button "Show"' },
      { result: 'pass', a: 'button "Show" #3' },
      { result: 'pass', a: 'img "Logo"', b: 'img "Logo"' },
      { result: 'fail', a: 'img "Logo"', b: null, absent: 'button' },
    ] as const) {
      expect(refsIn(SNAP, e)).toMatchObject({ kind: 'case' })
    }
    expect(refsIn(SNAP, { result: 'pass', a: 'link "Nope"' })).toBeInstanceOf(Fault)
    expect(refsIn(SNAP, { result: 'pass', a: 'button "Show"' })).toBeInstanceOf(Fault)
    expect(refsIn(SNAP, { result: 'pass', a: 'button "Show" #3' })).toBeInstanceOf(Fault)
    expect(refsIn(SNAP, { result: 'pass', a: 'img "Logo"', b: 'img "Logo"' })).toBeInstanceOf(Fault)
    expect(refsIn(SNAP, { result: 'fail', a: 'img "Logo"', b: null, absent: 'button' })).toBeInstanceOf(Fault)
    expect(refsIn(SNAP, { result: 'pass', a: 'button "Show" #2' })).toEqual({ a: 'e5', b: undefined })
  })
})
