/**
 * `agentRefusal` holds every step that dispatches a runtime to the machine's sign-ins — `agent:`, a runtime `judge:`
 * and, since #1646, `acceptance:`, which is paid for like a drafter.
 */
import { describe, expect, it } from 'vitest'

import { agentRefusal } from '../src/conduct.ts'

const recipeWith = (actions: Record<string, unknown>[]) =>
  ({ recipe: { runtime: { agent: 'claude-code' }, steps: { design: actions } } }) as unknown as Parameters<
    typeof agentRefusal
  >[0]

describe('agentRefusal and an acceptance: at design', () => {
  const acceptance = recipeWith([{ name: 'acceptance', acceptance: 'codex' }])

  it('refuses an acceptance: runtime nothing on this machine is signed in to, before any claim', () => {
    expect(agentRefusal(acceptance, 'claude-code', [])).toMatchObject({
      at: 'step',
      key: 'acceptance',
      sentence: expect.stringContaining('names acceptance codex'),
    })
  })
  it('passes it once that runtime is signed in, and where it is the pass’s own', () => {
    expect(agentRefusal(acceptance, 'claude-code', ['codex'])).toBeNull()
    expect(agentRefusal(recipeWith([{ name: 'a', acceptance: 'claude-code' }]), 'claude-code', [])).toBeNull()
  })
})
