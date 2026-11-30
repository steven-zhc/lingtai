import { describe, expect, it } from 'vitest'

import type { Recipe } from '../src/recipe.ts'
import { stepsFollowingRuntime } from '../src/runtimes-of.ts'

const recipe = (over: { design?: unknown[]; mode?: 'solo' | 'team'; pr?: unknown; agent?: string }): Recipe =>
  ({
    mode: over.mode ?? 'solo',
    runtime: { agent: over.agent ?? 'codex' },
    discuss: { agent: 'codex' },
    steps: { design: over.design ?? [], implement: [{ agent: 'codex' }] },
    ...(over.pr === undefined ? {} : { pr: over.pr }),
    branch: { main: 'main', personal: 'me/studio' },
  }) as unknown as Recipe

describe('stepsFollowingRuntime (#1554)', () => {
  it('lists nothing in solo, and reads discuss from the recipe', () => {
    expect(stepsFollowingRuntime(recipe({}))).toEqual({ agent: 'codex', steps: [], discuss: 'codex' })
  })
  it('never lists design: an absent design runs nothing, and one with an agent names its own', () => {
    expect(stepsFollowingRuntime(recipe({ mode: 'team' })).steps).toEqual(['PR summary (runs with no tools)'])
    expect(stepsFollowingRuntime(recipe({ design: [{ agent: 'claude-code' }] })).steps).toEqual([])
  })
  it('lists the PR summary in team mode when it runs on runtime.agent', () => {
    const f = stepsFollowingRuntime(recipe({ mode: 'team', design: [{ agent: 'codex' }] }))
    expect(f.steps).toEqual(['PR summary (runs with no tools)'])
  })
  it('leaves out the PR summary when pr.agent names one', () => {
    const f = stepsFollowingRuntime(
      recipe({ mode: 'team', pr: { agent: 'claude-code', limits: {} }, design: [{ agent: 'codex' }] }),
    )
    expect(f.steps).toEqual([])
  })
})
