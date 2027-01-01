import { describe, expect, it } from 'vitest'

import { ABILITIES, abilityOf, type Ability } from '../src/abilities.ts'
import { parseStep, type Step } from '../src/cases.ts'
import { LOOK_MODEL, STEP_MODEL } from '../src/ports.ts'

const parse = (line: string): Step => {
  const at = line.indexOf(': ')
  const r = parseStep(1, line.slice(0, at), line.slice(at + 2))
  if (!('step' in r)) throw new Error(`${line}: ${r.reason}`)
  return r.step
}

const byId = (id: string): Ability => ABILITIES.find((a) => a.id === id)!

describe('the list of abilities', () => {
  it('has the ten entries, all off', () => {
    expect(ABILITIES.map((a) => a.id).sort()).toEqual(
      ['act', 'appearance', 'count', 'given', 'layout', 'open', 'state', 'style', 'text', 'value'].sort(),
    )
    for (const a of ABILITIES) {
      expect(a.use).toBe('off')
    }
    expect(ABILITIES.filter((a) => !a.built).map((a) => a.id)).toEqual(['style'])
  })

  it('has unique ids, a limit, a slot and both kinds of example on every entry', () => {
    expect(new Set(ABILITIES.map((a) => a.id)).size).toBe(ABILITIES.length)
    for (const a of ABILITIES) {
      expect(a.cannot, a.id).not.toBe('')
      expect(a.slots.length, a.id).toBeGreaterThan(0)
      expect(a.right.length, a.id).toBeGreaterThan(0)
      expect(a.wrong.length, a.id).toBeGreaterThan(0)
      for (const w of a.wrong) expect(w.why, w.example).not.toBe('')
    }
  })

  it('parses every right example and finds it under its own entry', () => {
    for (const a of ABILITIES) {
      for (const line of a.right) expect(abilityOf(parse(line)), line).toBe(a.id)
    }
  })

  it('reads a check as the runner does: the page first', () => {
    const page = { kind: 'check', line: 1, description: 'the page', op: 'count =', expected: '3' } as const
    expect(abilityOf(page)).toBe('text')
    expect(abilityOf({ kind: 'untranslated', line: 1, sentence: 'x' })).toBeNull()
  })

  it('names the step models in full', () => {
    expect(STEP_MODEL).toBe('claude-haiku-5-5')
    expect(LOOK_MODEL).toBe('claude-sonnet-5-6')
  })
})
