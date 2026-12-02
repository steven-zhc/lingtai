import { claudeConfigDirFor, type PassSandbox } from '@lingtai/conductor'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { runSandboxOf } from '../src/run-sandbox.ts'

const at = {
  project: 'lingtai',
  runtime: 'claude-code',
  codexNamed: false,
  worktree: '/tmp/triage',
  runId: 'triage-w1:1:0',
  home: '/state',
  hostHome: '/host',
}

const sandboxed = (service?: PassSandbox['service']): PassSandbox => ({
  decision: { kind: 'sandboxed', project_additions: {} } as PassSandbox['decision'],
  service,
})

describe('runSandboxOf (#1630)', () => {
  it('is undefined where the recipe has the sandbox off', () => {
    const off = { decision: { kind: 'unsandboxed' }, service: undefined } as unknown as PassSandbox
    expect(runSandboxOf(off, at)).toBeUndefined()
  })

  it('is undefined for a runtime that cannot be wrapped', () => {
    expect(runSandboxOf(sandboxed(), { ...at, runtime: 'antigravity' })).toBeUndefined()
  })

  it("carries the run's worktree, its own config dir and the hosts' homes", () => {
    const built = runSandboxOf(sandboxed(), at)!
    expect(built.decision.kind).toBe('sandboxed')
    expect(built.worktree).toBe('/tmp/triage')
    expect(built.runDir).toBe(claudeConfigDirFor('/state', 'triage-w1:1:0'))
    expect(built.hostHome).toBe('/host')
    expect(built.operatorClaudeDir).toBe('/host/.claude')
    expect(built.read).toEqual([])
  })

  it('carries a refusal by name', () => {
    const refused = { decision: { kind: 'refused', why: 'no srt' }, service: undefined } as unknown as PassSandbox
    expect(runSandboxOf(refused, at)!.decision).toEqual({ kind: 'refused', why: 'no srt' })
  })

  it('fails to wrap, by name, where there is no service', async () => {
    const built = runSandboxOf(sandboxed(undefined), at)!
    const failure = await Effect.runPromise(Effect.flip(built.wrap({} as never)).pipe(Effect.scoped))
    expect(failure).toEqual({ message: 'no sandbox service in this process' })
  })
})
