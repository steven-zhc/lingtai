import { describe, expect, it } from 'vitest'

import { ABILITIES, abilityOf, measured, promptIdOf, type Ability } from '../src/abilities.ts'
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
      expect(a.passed).toBeNull()
    }
    expect(ABILITIES.filter((a) => !a.built).map((a) => a.id)).toEqual(['style'])
    expect(byId('layout').falseAlarms).toBe(1)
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

describe('measured', () => {
  const act = byId('act')
  const passedWith = (a: Ability): Ability => ({
    ...a,
    passed: { prompt: promptIdOf(a), models: a.asks.map((k) => k.model), at: '2026-12-29' },
  })

  it('is never without a pass', () => {
    expect(measured(act)).toBe('never')
  })

  it('is measured where nothing moved', () => {
    expect(measured(passedWith(act))).toBe('measured')
    expect(measured(passedWith(byId('text')))).toBe('measured')
  })

  it('records a pass of an entry that asks nothing with a null prompt id', () => {
    for (const id of ['text', 'open']) {
      const a = byId(id)
      const passed: Ability = { ...a, passed: { prompt: promptIdOf(a), models: [], at: '2026-12-29' } }
      expect(passed.passed!.prompt).toBeNull()
      expect(measured(passed)).toBe('measured')
    }
  })

  it('is changed where the models differ', () => {
    expect(measured(passedWith(act), ['other'])).toBe('changed')
  })

  it('is unknown where a model the entry holds as null was not given, and measured once it is', () => {
    const given = passedWith(byId('given'))
    expect(measured(given)).toBe('unknown')
    const withSeed = { ...given, passed: { ...given.passed!, models: ['seed-model', LOOK_MODEL] } }
    expect(measured(withSeed, ['seed-model'])).toBe('measured')
    expect(measured(withSeed, ['another'])).toBe('changed')
  })

  it('is changed, with another id, where one word of the prompt changed', () => {
    const passed = passedWith(act)
    const edited: Ability = {
      ...passed,
      asks: passed.asks.map((k) => ({ ...k, prompt: k.prompt.replace('Instruction', 'Instructions') })),
    }
    expect(promptIdOf(edited)).not.toBe(promptIdOf(passed))
    expect(promptIdOf(passed)).toMatch(/^[0-9a-f]{12}$/)
    expect(measured(edited)).toBe('changed')
  })

  it('has no prompt id where nothing is asked', () => {
    expect(promptIdOf(byId('open'))).toBeNull()
  })
})
