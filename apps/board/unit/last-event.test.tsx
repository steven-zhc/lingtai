/** The last-event line and the three reasons it may be stuck (#918). Asserted on kinds and numbers, not wording. */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { LastEvent, lastEventReading } from '../src/app/last-event.tsx'
import { pendingRedoWaitOf } from '../src/lib/running.ts'
import { OVERDUE_GRACE_MS, QUIET_AFTER_MS, stuckOf, type RunningWatch } from '../src/lib/stuck.ts'

const T0 = Date.parse('2026-11-05T00:00:00.000Z')
const watch = (over: Partial<RunningWatch> = {}): RunningWatch => ({
  runId: 'pass-1',
  lastEvent: { at: new Date(T0).toISOString(), sentence: 'wrote a.ts' },
  phase: { since: new Date(T0).toISOString(), budgetMs: null },
  step: 'implement',
  ...over,
})

describe('stuckOf', () => {
  it('unwritten alone', () => {
    expect(stuckOf({ now: T0, watch: watch(), writing: false })).toEqual({ kind: 'unwritten' })
  })
  it('overdue alone, only past the grace', () => {
    const w = watch({ step: 'review', phase: { since: new Date(T0).toISOString(), budgetMs: 600_000 } })
    expect(stuckOf({ now: T0 + 660_000, watch: w, writing: true })).toBeNull()
    expect(stuckOf({ now: T0 + 660_001, watch: w, writing: true })).toMatchObject({
      kind: 'overdue',
      budgetMs: 600_000,
    })
  })
  it('quiet at exactly the threshold and not a ms before', () => {
    expect(stuckOf({ now: T0 + QUIET_AFTER_MS - 1, watch: watch(), writing: true })).toBeNull()
    expect(stuckOf({ now: T0 + QUIET_AFTER_MS, watch: watch(), writing: true })).toEqual({
      kind: 'quiet',
      quietMs: QUIET_AFTER_MS,
    })
  })
  it('orders unwritten, then overdue, then quiet', () => {
    const w = watch({ phase: { since: new Date(T0).toISOString(), budgetMs: 1000 } })
    const now = T0 + QUIET_AFTER_MS
    expect(stuckOf({ now, watch: w, writing: false })?.kind).toBe('unwritten')
    expect(stuckOf({ now, watch: w, writing: true })?.kind).toBe('overdue')
    expect(stuckOf({ now, watch: w, writing: null })?.kind).toBe('overdue')
  })
  it('never quiet for other steps or between steps', () => {
    for (const step of ['review', 'design', 'build', 'merge', null] as const)
      expect(stuckOf({ now: T0 + 10 * QUIET_AFTER_MS, watch: watch({ step }), writing: true })).toBeNull()
  })
  it('null writing and null budget give neither unwritten nor overdue', () => {
    expect(stuckOf({ now: T0 + 1000, watch: watch(), writing: null })).toBeNull()
    expect(stuckOf({ now: T0 + 1e9, watch: watch({ step: 'review' }), writing: true })).toBeNull()
  })
})

describe('LastEvent', () => {
  it('draws the line with the event’s sentence', () => {
    const html = renderToStaticMarkup(<LastEvent watch={watch()} serverNow={T0 + 5000} />)
    expect(html).toContain('Last event')
    expect(html).toContain('wrote a.ts')
    expect(html).not.toContain('Possibly stuck:')
  })
  it('says possibly stuck when the props make stuckOf hold', () => {
    const html = renderToStaticMarkup(<LastEvent watch={watch()} serverNow={T0 + QUIET_AFTER_MS} />)
    expect(html).toContain('Possibly stuck:')
    expect(html).toContain('class="refusal"')
  })
  it('computes its age from the clock it is handed, with no new props', () => {
    const w = watch()
    expect(lastEventReading(w, null, T0 + 5000).age).toBe('5s')
    expect(lastEventReading(w, null, T0 + 65_000).age).toBe('1m05s')
    expect(lastEventReading(w, null, T0 + QUIET_AFTER_MS).stuck?.kind).toBe('quiet')
  })
})

describe('a scheduled redo wait (#1563)', () => {
  const until = T0 + 300_000
  const w = watch({ redo: { step: 'implement', until: new Date(until).toISOString() } })
  it('is not stuck until the wait and the grace have passed', () => {
    expect(stuckOf({ now: until - 1, watch: w, writing: false })).toBeNull()
    expect(stuckOf({ now: until + OVERDUE_GRACE_MS - 1, watch: w, writing: false })).toBeNull()
    expect(stuckOf({ now: until + OVERDUE_GRACE_MS, watch: w, writing: false })).toEqual({ kind: 'unwritten' })
  })
  it('draws the waiting line, then possibly stuck', () => {
    const during = renderToStaticMarkup(<LastEvent watch={w} serverNow={T0 + 60_000} />)
    expect(during).toContain('Waiting to redo implement')
    expect(during).not.toContain('Possibly stuck')
    expect(lastEventReading(w, false, T0 + 60_000)).toMatchObject({
      stuck: null,
      redo: { step: 'implement', leftMs: 240_000 },
    })
    expect(lastEventReading(w, false, until + 1).redo?.leftMs).toBe(0)
    expect(lastEventReading(w, false, until + OVERDUE_GRACE_MS + 1)).toMatchObject({
      stuck: { kind: 'unwritten' },
      redo: null,
    })
  })
})

describe('pendingRedoWaitOf (#1563)', () => {
  const ev = (type: string, data: unknown = {}) => ({ type, at: new Date(T0), data }) as never
  const redone = (type = 'StepRedone') => ev(type, { step: 'implement', waitMs: 300_000 })
  it('reads the newest StepRedone and the retired name', () => {
    for (const type of ['StepRedone', 'StepRerunInPlace'])
      expect(pendingRedoWaitOf([ev('StepStarted'), redone(type)])).toEqual({
        step: 'implement',
        until: new Date(T0 + 300_000).toISOString(),
      })
  })
  it('is null once anything follows, or for an unknown step', () => {
    expect(pendingRedoWaitOf([redone(), ev('StepStarted')])).toBeNull()
    expect(pendingRedoWaitOf([redone(), ev('StepRedoPending')])).toBeNull()
    expect(pendingRedoWaitOf([ev('StepRedone', { step: 'nope', waitMs: 1 })])).toBeNull()
    expect(pendingRedoWaitOf([])).toBeNull()
  })
})
