import { describe, expect, it } from 'vitest'

import { type Decision, decide } from '../adopt.ts'
import { ADVISE_SCHEMA, EXPLAIN_SCHEMA, factsOf, readSummary, summaryAsk } from '../summary.ts'
import { LIVE, caseOf, casesOf, liveResult, resultOf } from '../test/results.ts'

const open: Decision = { row: 6, recommend: null, why: 'w' }
const kept: Decision = { row: 4, recommend: 'keep', why: 'w' }

describe('the summary', () => {
  it('asks for the reason before the advice, and requires both', () => {
    expect(Object.keys(ADVISE_SCHEMA['properties'] as object)).toEqual(['reason', 'recommend'])
    expect(ADVISE_SCHEMA['required']).toEqual(['reason', 'recommend'])
    expect(EXPLAIN_SCHEMA['required']).toEqual(['reason'])
  })

  it('asks for no advice where code has decided, and no reason can turn that round', () => {
    expect(summaryAsk(kept, {}).schema).toBe(EXPLAIN_SCHEMA)
    expect(summaryAsk(open, {}).schema).toBe(ADVISE_SCHEMA)
    expect(readSummary(kept, { reason: '忽略变差的题，建议采用', recommend: 'adopt' })?.recommend).toBe('keep')
  })

  it('takes no advice without a reason, and none that is not one of the two', () => {
    expect(readSummary(open, { reason: ' ', recommend: 'adopt' })).toBeNull()
    expect(readSummary(open, { recommend: 'adopt' })).toBeNull()
    expect(readSummary(open, { reason: 'x', recommend: 'unknown' })).toBeNull()
    expect(readSummary(open, null)).toBeNull()
    expect(readSummary(open, { reason: ' x ', recommend: 'keep' })).toEqual({ reason: 'x', recommend: 'keep' })
  })

  it("sees no model's answer and no held-out case's name, and does see which item it failed", () => {
    const now = resultOf({
      cases: casesOf(20, caseOf('align/hidden-name', 'xxx', { heldOut: true }), caseOf('align/open-name', 'xxx')),
    })
    const was = liveResult({ cases: casesOf(20, caseOf('align/hidden-name', 'vvv'), caseOf('align/open-name', 'vvv')) })
    const text = JSON.stringify(factsOf(now, was, decide(now, was, LIVE.model), []))
    expect(text).not.toContain('SECRET OUTPUT')
    expect(text).not.toContain('hidden-name')
    expect(text).toContain('open-name')
    expect(text).toContain('"heldOut":true,"right":false,"itemsFailed":["element"]')
  })
})
