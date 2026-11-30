import type { ProjectFilter } from '@lingtai/conductor'
import { describe, expect, it } from 'vitest'

import { holdsAnAttempt, shutdownWaitSentence, wallLimit } from '../src/wall-limit.ts'

const ok = (project: string, turns: unknown): ProjectFilter =>
  ({
    project,
    ok: true,
    limits: {
      refusalFixes: 1,
      conflictResolutions: 1,
      newAttempts: 0,
      turns,
      wall: '1h',
      wallMs: 3_600_000,
      steps: [],
    },
    // `runtime.limits.run` is 1h and `turns`; `limits` above is what `implement` may spend, narrowed in the next test.
    recipe: { runtime: { limits: { run: { wall: '1h', turns } } } },
  }) as unknown as ProjectFilter

describe('wallLimit', () => {
  it('is the short per-run line and never the whole ticket count (#1579)', () => {
    for (const said of [
      wallLimit([]),
      wallLimit([ok('a', 300)]),
      wallLimit([ok('a', 'unbounded'), ok('b', 300)]),
      wallLimit([{ project: 'b', ok: false, problem: 'no recipe' }]),
    ]) {
      expect(said).not.toContain('implement runs a ticket')
      expect(said).toContain(' a run')
    }
    expect(wallLimit([ok('a', 300)])).toBe('up to 1h and 300 turns a run')
  })

  it("says runtime.limits.run, not the narrowed implement step's figures (#1579)", () => {
    const filter = ok('a', 300) as unknown as { limits: Record<string, unknown> }
    filter.limits.wall = '30m'
    filter.limits.turns = 50
    const said = wallLimit([filter as unknown as ProjectFilter])
    expect(said).toBe('up to 1h and 300 turns a run')
    expect(said).not.toContain('30m')
    expect(said).not.toContain('50 turns')
  })

  it('no project registered gives the schema defaults', () => {
    expect(wallLimit([])).toContain('by default')
  })

  it('a recipe with no turn limit does not say the default 300 turns', () => {
    const said = wallLimit([ok('a', 'none')])
    expect(said).not.toContain('300 turns')
    expect(said).not.toContain('by default')
  })

  it('two projects give two clauses, each with its own project', () => {
    const said = wallLimit([ok('a', 'none'), ok('b', 'none')])
    expect(said).toContain('a: ')
    expect(said).toContain('b: ')
  })

  it('an unresolved recipe gives the defaults with its reason, and borrows nothing from the other project', () => {
    const said = wallLimit([ok('a', 'none'), { project: 'b', ok: false, problem: 'no recipe' }])
    expect(said).toContain('b: its recipe could not be read')
    expect(said).toContain('by default')
  })
})

describe('the shutdown sentence (#1579)', () => {
  const limits = 'up to 1h and 300 turns a run'

  it('says no limits when a read that succeeded found nothing in flight', () => {
    const said = shutdownWaitSentence([], limits)
    expect(said).toContain('nothing is in flight')
    expect(said).not.toContain('take as long as')
    expect(said).not.toContain(' a run')
  })

  it('gives the limits when an attempt is in flight', () => {
    const said = shutdownWaitSentence(['lingtai#7'], 'a: up to 1h a run; b: up to 2h a run')
    expect(said).toContain('finishing lingtai#7')
    expect(said).toContain('which can take as long as a: up to 1h a run; b: up to 2h a run')
  })

  it('keeps the limits when the list could not be read, which is not nothing', () => {
    const said = shutdownWaitSentence(null, limits)
    expect(said).toContain('could not be read')
    expect(said).not.toContain('nothing is in flight')
    expect(said).toContain(`take as long as ${limits}`)
    expect(holdsAnAttempt(null)).toBe(true)
    expect(holdsAnAttempt([])).toBe(false)
  })
})
