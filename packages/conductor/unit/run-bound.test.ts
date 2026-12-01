import { describe, expect, it } from 'vitest'

import { runBound } from '../src/ceiling.ts'

describe('runBound (#1579)', () => {
  it('names what stops one run: the wall and the turns', () => {
    expect(runBound({ wall: '2h', turns: 300 })).toBe('up to 2h and 300 turns a run')
  })

  it('names the dollars too when the recipe declared them', () => {
    expect(runBound({ wall: '2h', turns: 300, usd: 5 })).toBe('up to 2h, 300 turns and $5 a run')
  })

  it("says unbounded turns in formatTurns' words, after the run", () => {
    expect(runBound({ wall: '2h', turns: 'unbounded' })).toBe('up to 2h a run, no turn limit')
    expect(runBound({ wall: '2h', turns: 'unbounded', usd: 5 })).toBe('up to 2h and $5 a run, no turn limit')
  })

  it('is never the ticket-level count', () => {
    for (const said of [runBound({ wall: '2h', turns: 300 }), runBound({ wall: '1h', turns: 'unbounded', usd: 1 })]) {
      expect(said).not.toContain('implement runs')
      expect(said).not.toContain('triage')
    }
  })
})
