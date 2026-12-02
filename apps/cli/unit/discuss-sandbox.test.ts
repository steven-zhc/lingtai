import { NO_RUN_LOG, type RunOutcome, type RunRequest, type Runtime } from '@lingtai/agent'
import type { PassSandbox } from '@lingtai/conductor'
/**
 * #1614: every discussion round is sandboxed with the built-in block, and what a host that cannot sandbox
 * means depends on the runtime. Asserted on the `RunRequest` a stand-in runtime receives.
 */
import { SandboxBlock, callFor, DISCUSS_DEFAULTS } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { DISCUSSION_SANDBOX, discussionAsk, discussionDecision } from '../src/discuss.ts'
import { runSandboxOf } from '../src/run-sandbox.ts'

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

const ask = (pass: PassSandbox, agent: string) => {
  const requests: RunRequest[] = []
  const runtime = {
    capabilities: { id: agent, hooks: [], canFailClosed: true, canRewriteToolCall: false },
    run: (request: RunRequest) =>
      Effect.sync((): RunOutcome => {
        requests.push(request)
        return { exitCode: 0, turns: 1, durationMs: 1, costUsd: null, failure: null, text: null, sessionId: '' }
      }),
  } as unknown as Runtime
  const decided = discussionDecision(pass, agent)
  return Effect.runPromise(
    discussionAsk(runtime, {
      runId: () => Effect.succeed('c1:0:0'),
      cwd: '/chats/c1',
      settingsPath: '/chats/c1.settings.json',
      log: NO_RUN_LOG,
      sandbox: (runId) => runSandboxOf(decided, { ...at(agent), runId }),
    })('hello', 0, callFor(DISCUSS_DEFAULTS)),
  ).then(() => requests[0]!)
}

describe('the discussion sandbox', () => {
  it('is the built-in block: enabled, not required, with no additions', () => {
    expect(DISCUSSION_SANDBOX).toEqual(SandboxBlock.parse({}))
    expect(DISCUSSION_SANDBOX.enabled).toBe(true)
    expect(DISCUSSION_SANDBOX.required).toBe(false)
    expect(DISCUSSION_SANDBOX.network.allow).toEqual([])
    expect(DISCUSSION_SANDBOX.write).toEqual([])
    expect(DISCUSSION_SANDBOX.deny).toEqual([])
  })

  it.each(['claude-code', 'codex', 'copilot'])('hands %s a sandboxed request on the chat directory', async (agent) => {
    const request = await ask(sandboxed, agent)
    expect(request.sandbox?.decision.kind).toBe('sandboxed')
    expect(request.sandbox?.worktree).toBe('/chats/c1')
    expect(request.sandbox?.codexNamed).toBe(agent === 'codex')
  })

  it('runs claude-code unwrapped where the host cannot, and says why', async () => {
    const decided = discussionDecision(cannot, 'claude-code')
    expect(decided.decision).toEqual({ kind: 'unsandboxed', reason: 'degraded', why: 'no bwrap' })
    expect((await ask(cannot, 'claude-code')).sandbox).toBeUndefined()
    expect((await ask(refused, 'claude-code')).sandbox).toBeUndefined()
  })

  it.each(['codex', 'copilot'])('refuses %s by name where the host cannot', async (agent) => {
    for (const pass of [cannot, refused]) {
      const request = await ask(pass, agent)
      expect(request.sandbox?.decision.kind).toBe('refused')
    }
    expect(discussionDecision(cannot, agent).decision).toEqual({ kind: 'refused', why: 'no bwrap' })
  })
})
