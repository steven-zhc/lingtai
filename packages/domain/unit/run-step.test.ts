import { describe, expect, it } from 'vitest'

import type { AttemptState } from '../src/attempt.ts'
import { runStepOf } from '../src/run-step.ts'

const at = (s: string) => new Date(`2026-11-30T00:00:${s}Z`)

const state = (over: Record<string, unknown>) =>
  ({
    openedAt: at('00'),
    askedAt: null,
    laneWaitedAt: null,
    agentStartedAt: at('01'),
    invocation: null,
    lifecycle: { status: 'running' },
    step: null,
    ...over,
  }) as unknown as AttemptState

describe('runStepOf is the step the board words, not the last step started', () => {
  it('is null while the agent phase is live, so a running implement agent reads `running`', () => {
    expect(runStepOf(state({}))).toBeNull()
  })

  it('is the step once the step is the live phase', () => {
    expect(runStepOf(state({ step: { step: 'implement', round: 0, since: at('02') } }))).toBe('implement')
  })

  it('is null for a bought round, whose label is a sentence', () => {
    expect(runStepOf(state({ step: { step: 'implement', round: 1, since: at('02') } }))).toBeNull()
  })

  it('is null before the run opened', () => {
    expect(runStepOf(state({ openedAt: null }))).toBeNull()
  })
})
