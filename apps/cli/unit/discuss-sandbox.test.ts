/**
 * #1614: the pure halves of a discussion's sandbox — the block, what a host that cannot sandbox means per
 * runtime, the `RunSandbox` a round is given, and the line the run log gets. What `answerDiscussion` does with
 * them is `discuss-sandbox-wiring.test.ts`.
 */
import type { PassSandbox } from '@lingtai/conductor'
import { SandboxBlock } from '@lingtai/recipe'
import { mirrorPathFor } from '@lingtai/repo'
import { describe, expect, it } from 'vitest'

import { DISCUSSION_SANDBOX, discussionDecision, discussionSandboxOf, unsandboxedLine } from '../src/discuss.ts'

const sandboxed: PassSandbox = { decision: { kind: 'sandboxed', project_additions: {} as never }, service: undefined }
const cannot: PassSandbox = {
  decision: { kind: 'unsandboxed', reason: 'degraded', why: 'no bwrap' },
  service: undefined,
}
const refused: PassSandbox = {
  decision: { kind: 'refused', why: 'no sandbox service in this process' },
  service: undefined,
}

const at = (runtime: string) => ({
  project: 'p',
  runtime,
  codexNamed: runtime === 'codex',
  worktree: '/chats/c1',
  runId: 'c1:0:0',
  home: '/state',
  hostHome: '/home/u',
})

describe('the discussion sandbox block', () => {
  it('is the built-in block: enabled, not required, with no additions', () => {
    expect(DISCUSSION_SANDBOX).toEqual(SandboxBlock.parse({}))
    expect(DISCUSSION_SANDBOX.enabled).toBe(true)
    expect(DISCUSSION_SANDBOX.required).toBe(false)
    expect(DISCUSSION_SANDBOX.network.allow).toEqual([])
    expect(DISCUSSION_SANDBOX.write).toEqual([])
    expect(DISCUSSION_SANDBOX.deny).toEqual([])
  })
})

describe('discussionSandboxOf', () => {
  it.each(['claude-code', 'codex', 'copilot'])(
    'gives %s the chat directory, and the project mirror as read-only',
    (agent) => {
      const sandbox = discussionSandboxOf(sandboxed, at(agent))!
      expect(sandbox.decision.kind).toBe('sandboxed')
      expect(sandbox.worktree).toBe('/chats/c1')
      expect(sandbox.codexNamed).toBe(agent === 'codex')
      // `read` is what the policy puts on srt's denyWrite, which overrides the mirror's allowWrite: a
      // discussion that follows an instruction in the evidence cannot change a ref or an object.
      expect(sandbox.mirror).toBe(mirrorPathFor('p', '/state'))
      expect(sandbox.read).toContain(sandbox.mirror)
    },
  )

  it('is unwrapped for claude-code where the host cannot, and refused by name for codex and copilot', () => {
    for (const pass of [cannot, refused]) {
      expect(discussionSandboxOf(discussionDecision(pass, 'claude-code'), at('claude-code'))).toBeUndefined()
      for (const agent of ['codex', 'copilot']) {
        const sandbox = discussionSandboxOf(discussionDecision(pass, agent), at(agent))
        expect(sandbox?.decision).toEqual({
          kind: 'refused',
          why: pass === cannot ? 'no bwrap' : 'no sandbox service in this process',
        })
      }
    }
  })
})

describe('discussionDecision', () => {
  it('leaves a sandboxed decision alone', () => {
    expect(discussionDecision(sandboxed, 'copilot')).toBe(sandboxed)
  })

  it('says why a host that cannot sandbox is unsandboxed for claude-code and refused for the others', () => {
    expect(discussionDecision(cannot, 'claude-code').decision).toEqual({
      kind: 'unsandboxed',
      reason: 'degraded',
      why: 'no bwrap',
    })
    expect(discussionDecision(cannot, 'codex').decision).toEqual({ kind: 'refused', why: 'no bwrap' })
    expect(discussionDecision(cannot, 'copilot').decision).toEqual({ kind: 'refused', why: 'no bwrap' })
  })
})

describe('unsandboxedLine', () => {
  it('names the reason, and is absent for a wrapped run', () => {
    expect(unsandboxedLine(discussionDecision(cannot, 'claude-code'))).toBe(
      'discussion runs unsandboxed: no bwrap; tools: none is its boundary',
    )
    expect(unsandboxedLine(sandboxed)).toBeUndefined()
  })
})
