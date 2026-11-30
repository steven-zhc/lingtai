import { describe, expect, it } from 'vitest'

import type { Recipe } from '../src/recipe.ts'
import { assigneeTakenFor, effectiveTakeOf } from '../src/settings.ts'

type Take = 'all' | 'mine' | 'unassigned'
const rule = (take: Take) => ({ take, login: 'steven-zhc' }) as never

describe('effectiveTakeOf', () => {
  for (const mode of ['solo', 'team'] as const) {
    for (const tickets of ['db', 'github'] as const) {
      for (const written of [undefined, 'all', 'mine', 'unassigned'] as const) {
        // the old inline expression in assigneeSkip
        const expected = tickets === 'db' ? 'all' : mode === 'team' ? 'mine' : (written ?? 'all')
        it(`${mode} / ${tickets} / ${written ?? 'absent'} is ${expected}`, () => {
          expect(effectiveTakeOf(written === undefined ? undefined : rule(written), { mode, tickets })).toBe(expected)
        })
      }
    }
  }
})

describe('assigneeTakenFor', () => {
  const recipe = (over: object) =>
    ({ mode: 'team', source: { tickets: 'github' }, steps: { claim: [] }, ...over }) as unknown as Recipe

  it('is the login in team mode', () => {
    expect(assigneeTakenFor(recipe({ source: { tickets: 'github', assignee: rule('mine') } }))).toBe('steven-zhc')
  })
  it('is null for take all or unassigned in solo mode, and with no rule', () => {
    for (const take of ['all', 'unassigned'] as const) {
      const r = recipe({ mode: 'solo', source: { tickets: 'github', assignee: rule(take) } })
      expect(assigneeTakenFor(r)).toBeNull()
    }
    expect(assigneeTakenFor(recipe({ mode: 'solo' }))).toBeNull()
  })
  it('prefers a queue declared at claim', () => {
    const queue = { kinds: [], exclude: [], backoff: {}, assignee: { take: 'mine', login: 'someone-else' } }
    const r = recipe({ source: { tickets: 'github', assignee: rule('mine') }, steps: { claim: [{ queue }] } })
    expect(assigneeTakenFor(r)).toBe('someone-else')
  })
})
