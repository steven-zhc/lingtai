import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { StepRows } from '../src/app/evidence.tsx'
import { fixRoundsLine, fixRoundsOf } from '../src/lib/fix-rounds.ts'

type Commit = { _tag: string; head?: string | null }
const commit = (onSha: string, result: Commit) => ({ plugin: 'agent', yields: 'commit', onSha, result })
const ended = (round: number, ...actions: ReturnType<typeof commit>[]) => ({
  type: 'StepEnded',
  data: { outcome: { step: 'implement', round, actions } },
})
const done = (head: string | null) => ({ _tag: 'Completed', head })
const FULL = (p: string) => `${p}0000000000000000000000000000000`

describe('fixRoundsOf and its line (#1849)', () => {
  it('says nothing for the implement itself, which is round 0', () => {
    expect(fixRoundsOf([ended(0, commit('b', done(FULL('e92ea5d'))))])).toEqual([])
    expect(fixRoundsLine([])).toBeNull()
  })

  it('reads the mock: the newest first, the earlier rounds newest first in parentheses', () => {
    const rounds = fixRoundsOf([
      ended(2, commit('x', done(FULL('881496f')))),
      ended(3, commit('x', done(FULL('eb0dd41')))),
      ended(4, commit('x', done(null))),
      ended(5, commit('x', done(FULL('e92ea5d')))),
      ended(6, commit(FULL('e92ea5d'), done(null))),
    ])
    expect(fixRoundsLine(rounds)).toBe(
      'fix round 6 · committed nothing · head stays e92ea5d   (round 5 left e92ea5d · round 4 committed nothing · round 3 left eb0dd41 · round 2 left 881496f)',
    )
  })

  it('never gives a no-commit round the previous round’s head, and takes head stays from its own action', () => {
    const rounds = fixRoundsOf([
      ended(1, commit('a', done(FULL('1111111')))),
      ended(2, commit(FULL('2222222'), done(null))),
    ])
    expect(rounds[1]).toMatchObject({ head: null, onSha: FULL('2222222') })
    expect(fixRoundsLine(rounds)).toContain('fix round 2 · committed nothing · head stays 2222222')
  })

  it('drops head stays where the action’s onSha is empty', () => {
    expect(fixRoundsLine(fixRoundsOf([ended(1, commit('', done(null)))]))).toBe('fix round 1 · committed nothing')
  })

  it('marks an interrupted round, with and without a head', () => {
    const rounds = fixRoundsOf([
      ended(3, commit('x', { _tag: 'Interrupted', head: FULL('a1b2c3d') })),
      ended(4, commit('x', { _tag: 'Interrupted', head: null })),
      ended(5, commit('x', done(FULL('e92ea5d')))),
    ])
    expect(fixRoundsLine(rounds)).toBe(
      'fix round 5 · left e92ea5d   (round 4 interrupted, committed nothing · round 3 interrupted at a1b2c3d)',
    )
  })

  it('keeps the interrupted marker when a commit action after it was never reached', () => {
    const rounds = fixRoundsOf([
      ended(2, commit('x', { _tag: 'Interrupted', head: FULL('b0b0b0b') }), commit('x', { _tag: 'NotReached' })),
    ])
    expect(rounds[0]).toMatchObject({ head: FULL('b0b0b0b'), interrupted: true })
    expect(fixRoundsLine(rounds)).toBe('fix round 2 · interrupted at b0b0b0b')
  })

  it('leaves a split round with the head of the visit that committed', () => {
    const rounds = fixRoundsOf([ended(2, commit('x', done(FULL('c0de000')))), ended(2, commit('x', done(null)))])
    expect(rounds).toHaveLength(1)
    expect(rounds[0]?.head).toBe(FULL('c0de000'))
    expect(fixRoundsLine(rounds)).toBe('fix round 2 · left c0de000')
  })

  it('is drawn once under the implement row’s summary, and nowhere without a fix round', () => {
    const progress = { steps: [{ step: 'implement', state: 'passed', actions: [] }], planKnown: true } as never
    const verdicts = [{ step: 'implement:agent', state: 'passed', stale: false, evidence: 'x', findings: [] }] as never
    const rounds = fixRoundsOf([ended(1, commit('x', done(FULL('e92ea5d'))))])
    const out = renderToStaticMarkup(<StepRows verdicts={verdicts} progress={progress} fixRounds={rounds} />)
    expect(out).toContain('<p class="facts">fix round 1 · left e92ea5d</p>')
    expect(renderToStaticMarkup(<StepRows verdicts={verdicts} progress={progress} />)).not.toContain('fix round')
  })
})
