import type { ProjectFilter } from '@lingtai/conductor'
import { describe, expect, it } from 'vitest'

import { wallLimit } from '../src/wall-limit.ts'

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
  }) as unknown as ProjectFilter

describe('wallLimit', () => {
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
