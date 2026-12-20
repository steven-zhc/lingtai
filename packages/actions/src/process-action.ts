/**
 * The process action: run a command, the exit code is the verdict.
 *
 * This is `verify.sh` unchanged, which is the point — the old loop's build check
 * was the one part of it that worked, and collapsing it into the same primitive
 * as review and approval is what makes the other three cost a configuration line
 * (design.md §2).
 *
 * The execution itself now lives in `command.ts`, because the prepare stage
 * needs the same spawning, the same bounded buffer and the same distinction
 * between a timeout and a refusal — while needing none of this file's meaning.
 * What is left here is exactly the translation from "a command ended" to "a
 * verdict about a commit", which is the part that is genuinely about actions.
 */
import type { Finding, Step } from '@lingtai/domain'
import { parseDuration } from '@lingtai/recipe'
import { Effect } from 'effect'

import { type ActionContext, type ActionPort } from './action.ts'
import { type CommandOutcome, type RunCommandOptions, commandEffect } from './command.ts'

// Re-exported because they were part of this module's surface before the
// extraction, and moving a file should not move someone's import.
export { EVIDENCE_BYTES, EVIDENCE_LINES, tail } from './command.ts'

/** What spawns a command. Absent from a spec, it is `commandEffect`; a test hands one that records its options. */
export type CommandRunner = (options: RunCommandOptions) => Effect.Effect<CommandOutcome>

/**
 * **What a red then green asks** (0108 §17, #1222): the same command ran twice, red then green. The answer is
 * *passed, with these findings* or *red*, and either way the evidence. It has no failure of its own: a read the
 * port could not make is a red that says so.
 */
export interface FlakyAsk {
  readonly step: Step
  readonly action: string
  readonly command: string
  /** The directory the command ran in. */
  readonly cwd?: string
  readonly first: CommandOutcome
  readonly second: CommandOutcome
}
export type FlakyAnswer =
  | { readonly passed: true; readonly evidence: string; readonly findings: readonly Finding[] }
  | { readonly passed: false; readonly evidence: string }
export type FlakyPort = (ask: FlakyAsk) => Effect.Effect<FlakyAnswer>

export interface ProcessActionSpec {
  name: string
  run: string
  /** `15m` by default, per the recipe schema. */
  timeout?: string
  /**
   * **Everything this command's process gets**, resolved from the names the
   * recipe declared beside it
   * ([0037](../../../doc/decisions-archive/0037-an-extension-is-a-command.md) §1).
   *
   * Not `ActionContext.env`, and that is the change: a `run:` action is the
   * extension point that needs nothing declared — a plugin declares a key, its
   * fields and the steps it serves, and today every declaration lives in
   * `PLUGINS`;
   * [0067](../../../doc/decisions-archive/0067-a-plugin-is-a-declaration-and-an-implementation.md)
   * is what lets one come from elsewhere, and it supersedes 0037 §2. Its code is
   * not trusted (0037 §1), and it used to be
   * handed the environment the *agent* was given — so a credential put there
   * for one command reached every command. Required rather than optional so
   * that a caller cannot forget it and get the old behaviour by accident; the
   * empty object is the honest answer for an extension that declared nothing,
   * and it is `runnableEnv`'s job, not this one's, to add the `PATH` a process
   * needs to be a process.
   */
  env: Record<string, string>
  /** The step this command runs at: the key its sandbox boundary is recorded under (#1164). */
  step?: Step
  /**
   * Appends this command's boundary (#1164): every `run:` is *unsandboxed* (0127 §15), so there is no wrap to
   * record it. Run before the child starts.
   */
  recordUnwrapped?: () => Effect.Effect<void>
  /** The runner, as the subscriber's `options.command ?? commandEffect`. */
  command?: CommandRunner
  /**
   * Present, a command that exits non-zero runs once more at once, and a red then green is the port's to judge
   * (#1222). Absent, one run, as before. Only this action reruns: an agent's second run reuses its session id.
   */
  flaky?: FlakyPort
}

export function makeProcessAction(spec: ProcessActionSpec): ActionPort {
  const timeoutLabel = spec.timeout ?? '15m'
  const timeoutMs = parseDuration(timeoutLabel)
  return {
    name: spec.name,
    kind: 'run',
    yields: 'verdict',

    run: (context: ActionContext) =>
      Effect.gen(function* () {
        const base: RunCommandOptions = {
          run: spec.run,
          timeoutMs,
          timeoutLabel,
          cwd: context.cwd,
          // `spec.env`, deliberately, and not `context.env`: the context carries
          // the agent's environment and this is not the agent. See ProcessActionSpec.
          env: spec.env,
          signal: context.signal,
          // The shell is the group leader, so a timeout or an abort reaches what it started (a formatter) too.
          ownGroup: true,
        }
        const spawn = spec.command ?? commandEffect
        // Every invocation records its own boundary, a flaky rerun included: one child, one record.
        const runOnce = (): Effect.Effect<CommandOutcome> =>
          Effect.gen(function* () {
            if (spec.recordUnwrapped !== undefined) yield* spec.recordUnwrapped()
            return yield* spawn(base)
          })
        const outcome = yield* runOnce()
        // The rerun is only for a command that exited non-zero: a timeout, an abort and a failed wrap stay as they were.
        const reran =
          spec.flaky !== undefined &&
          !outcome.ok &&
          !outcome.timedOut &&
          outcome.exitCode !== null &&
          outcome.exitCode !== 0
        if (reran && spec.flaky !== undefined) {
          if (context.signal?.aborted) {
            return { verdict: 'failed' as const, evidence: outcome.evidence, findings: [] }
          }
          const second = yield* runOnce()
          if (!second.ok) {
            return {
              verdict: 'failed' as const,
              evidence: `the first run of \`${spec.run}\` failed too\n${second.evidence}`,
              findings: [],
            }
          }
          const answer = yield* spec.flaky({
            step: spec.step ?? 'build',
            action: spec.name,
            command: spec.run,
            cwd: context.cwd,
            first: outcome,
            second,
          })
          return {
            verdict: answer.passed ? ('passed' as const) : ('failed' as const),
            evidence: answer.evidence,
            findings: answer.passed ? [...answer.findings] : [],
          }
        }

        // A process action finds nothing structured — that is what the agent action is
        // for (#18). Its evidence is the log, which is what someone acting on the
        // card actually needs.
        return {
          verdict: outcome.ok ? ('passed' as const) : ('failed' as const),
          evidence: outcome.evidence,
          findings: [],
        }
      }),
  }
}
