/**
 * `limitsRow` and `turns: unbounded` (#547): a choice is not checked, a
 * promise is, and a number on a runtime that cannot hold it stays red.
 */
import { CLAUDE_CODE_CAPABILITIES, CODEX_CAPABILITIES } from '@lingtai/agent'
import { Recipe } from '@lingtai/recipe'
import { describe, expect, it } from 'vitest'

import { limitsRow, unpricedRow } from '../src/doctor.ts'

const recipe = (agent: string, limits: Record<string, unknown>, steps?: unknown) =>
  Recipe.parse({
    version: 2,
    branch: { main: 'main' },
    source: { kinds: ['bug'] },
    env: { plantAt: '.env.local' },
    runtime: { agent, limits },
    ...(steps === undefined ? {} : { steps }),
  })

describe('limitsRow', () => {
  it('passes codex with turns unbounded and no usd', () => {
    const row = limitsRow('app', recipe('codex', { run: { turns: 'unbounded' } }), CODEX_CAPABILITIES)
    expect(row.status).toBe('ok')
    expect(row.detail).toContain('turns — unbounded')
    expect(row.detail).toContain('wall 2h ← applied by codex')
  })

  it('fails when the runtime applies none of the limits, since nothing bounds a run', () => {
    const row = limitsRow('app', recipe('codex', { run: { turns: 300 } }), { id: 'codex', enforces: [] } as never)
    expect(row.status).toBe('fail')
    expect(row.title).toBe("app's codex ignores a limit its recipe sets")
  })

  it('warns codex on a number, and names unbounded as a way out', () => {
    const row = limitsRow('app', recipe('codex', { run: { turns: 300 } }), CODEX_CAPABILITIES)
    expect(row.status).toBe('warn')
    expect(row.detail).toContain('turns: unbounded')
  })

  it('warns codex when a step promises turns the unbounded ceiling hides', () => {
    const steps = { implement: [{ name: 'write', agent: 'codex', prompt: 'go', limits: { turns: 50 } }] }
    const row = limitsRow('app', recipe('codex', { run: { turns: 'unbounded' } }, steps), CODEX_CAPABILITIES)
    expect(row.status).toBe('warn')
  })

  it('still warns codex with a usd ceiling', () => {
    const row = limitsRow('app', recipe('codex', { run: { turns: 'unbounded', usd: 5 } }), CODEX_CAPABILITIES)
    expect(row.status).toBe('warn')
    expect(row.detail).toContain('usd')
  })

  it('passes claude-code on its enforced number', () => {
    expect(limitsRow('app', recipe('claude-code', { run: { turns: 300 } }), CLAUDE_CODE_CAPABILITIES).status).toBe('ok')
  })
})

describe('unpricedRow', () => {
  it('says copilot runs unpriced, as info, with a turn limit', () => {
    const row = unpricedRow('app', 'copilot', recipe('claude-code', { run: { turns: 300, wall: '2h' } }), [
      'steps.implement.agent',
    ])
    expect(row.name).toBe('runtime: app copilot unpriced')
    expect(row.status).toBe('info')
    expect(row.detail).toBe(
      "copilot's runs report tokens but no cost or model, so the dollar limits do not count them: each run is stopped only by its 300-turn limit and its 2h wall time. Used at steps.implement.agent.",
    )
  })

  it('says copilot has no turn limit when turns are unbounded', () => {
    const row = unpricedRow('app', 'copilot', recipe('claude-code', { run: { turns: 'unbounded', wall: '2h' } }), [
      'steps.implement.agent',
    ])
    expect(row.detail).toBe(
      "copilot's runs report tokens but no cost or model, so the dollar limits do not count them: each run is stopped only by its 2h wall time and has no turn limit. Used at steps.implement.agent.",
    )
  })

  it('says antigravity names its model, so the daily limit counts it and the per-run limit never stops it', () => {
    const row = unpricedRow('app', 'antigravity', recipe('claude-code', { run: { turns: 'unbounded', wall: '2h' } }), [
      'steps.implement.agent',
    ])
    expect(row.detail).toBe(
      "antigravity's runs report tokens but no cost, though they name their model: with a fetched rate row the daily dollar limit counts their spend, but the per-run dollar limit never stops one, so each run is stopped only by its 2h wall time and has no turn limit. Used at steps.implement.agent.",
    )
  })
})
