import { join } from 'node:path'

/**
 * The one place a `RunSandbox` is built for a run outside the pass engine (0127): the PR summary's and a triage's.
 *
 * Pure. The caller makes the decision (`decidePassSandbox` reads the host, which is IO) and this only shapes it, so a
 * unit test can reach it without a host. `undefined` is "run unwrapped" — off by the recipe's choice, or a runtime that
 * cannot be wrapped — and is never what a failure answers.
 */
import type { RunSandbox } from '@lingtai/agent'
import { claudeConfigDirFor, type PassSandbox } from '@lingtai/conductor'
import { invocationDecision } from '@lingtai/recipe'
import { mirrorPathFor } from '@lingtai/repo'
import { Effect } from 'effect'

export interface RunSandboxAt {
  readonly project: string
  readonly runtime: string
  /** Whether the recipe names codex anywhere. */
  readonly codexNamed: boolean
  /** The run's working directory: a chat directory or a checkout. */
  readonly worktree: string
  readonly runId: string
  /** The state directory. */
  readonly home: string
  /** The operator's own home. */
  readonly hostHome: string
}

export const runSandboxOf = (pass: PassSandbox, at: RunSandboxAt): RunSandbox | undefined => {
  const decision = invocationDecision(pass.decision, at.runtime)
  if (decision.kind === 'unsandboxed') return undefined
  const service = pass.service
  return {
    decision:
      decision.kind === 'sandboxed'
        ? { kind: 'sandboxed', project_additions: decision.project_additions }
        : { kind: 'refused', why: decision.why },
    project: at.project,
    mirror: mirrorPathFor(at.project, at.home),
    cache: join(at.home, 'cache', at.project),
    worktree: at.worktree,
    runDir: claudeConfigDirFor(at.home, at.runId),
    operatorClaudeDir: join(at.hostHome, '.claude'),
    hostHome: at.hostHome,
    codexNamed: at.codexNamed,
    read: [],
    wrap: (input) =>
      service === undefined
        ? Effect.fail({ message: 'no sandbox service in this process' })
        : service.wrap(input).pipe(Effect.mapError((e) => ({ message: String(e) }))),
  }
}
