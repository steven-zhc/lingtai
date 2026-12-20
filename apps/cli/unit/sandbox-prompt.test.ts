/** The sandbox question speaks of agents only: build commands run on the host since #1843 (0127 §15). */
import { SANDBOX_OFF_LINE } from '@lingtai/setup'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { askSandboxMode } from '../src/sandbox-step.ts'

describe('the sandbox wording (#1924)', () => {
  it('the prompt mentions agents and not build commands', async () => {
    const asked: string[] = []
    const world = {
      ask: async (prompt: string) => {
        asked.push(prompt)
        return 'on'
      },
      log: () => {},
    }
    await Effect.runPromise(askSandboxMode(world, { given: null, current: null }))
    expect(asked.join('\n')).toContain('agents')
    expect(asked.join('\n')).not.toContain('build command')
  })

  it('the off line mentions agents and not build commands', () => {
    expect(SANDBOX_OFF_LINE.startsWith('Agents will reach anything your user can')).toBe(true)
    expect(SANDBOX_OFF_LINE).not.toContain('build command')
  })
})
