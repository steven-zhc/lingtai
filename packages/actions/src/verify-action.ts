/**
 * The `verify:` action: **the ticket's acceptance script, run in a named environment, as a verdict at `build`**
 * (0132, #1648).
 *
 * It reads the script the ticket's own agent wrote (`thePathForThisTicket(verify.scripts, issue)`, in the
 * worktree), parses it, and asks a port to run it in the environment the recipe declares. What comes back is the
 * use cases, read off the results the run left; this file turns them into a verdict.
 *
 * - **Green passes.** Red is `failed`, which at `build` is `BuildRed` and buys a fix round. The evidence is the
 *   fixer's brief (`outputHalf` quotes it whole), so each failed use case names its script line, the step as written,
 *   the model's reason and the screenshot's path.
 * - **A red runs once more, in a fresh environment** (0108 §17). Red twice refuses. Red then green passes, with one
 *   minor finding per use case that was red the first time, which is a filed finding and not a refusal.
 * - **It never throws and never says `did-not-finish`.** At `build` an action that throws is `failed` and a
 *   `did-not-finish` stops the pass with nothing to route, so every failure that is not a judged red is an
 *   *environment failure*: `failed` with `environment` set, which the conductor reads as a person's, with no round.
 *   An abort is the exception: it ends with `Effect.interrupt`, which the pipeline passes through as never a verdict.
 * - **It is not a `run:`.** A refused `run:` is rerun on the base to see whether the base is red too, and a script is
 *   red on the base by design — `baseIsRed` answers *not a run: action in the recipe* for a `verify:`.
 */
import { thePathForThisTicket } from '@lingtai/recipe'
import { parseScript, type UseCase } from '@lingtai/verify'
import { Cause, Effect } from 'effect'

import { type ActionContext, type ActionPort, type ActionResult, type ActionSpent, liftPromise } from './action.ts'

/** One step as the results left it: the line the script has it on, as written, and how it ended. */
export interface VerifyStepRead {
  readonly line: number
  readonly name: string
  readonly status: 'passed' | 'failed' | 'broken' | 'skipped'
  readonly message: string | null
  /** Absolute path of that step's screenshot, where there is one. */
  readonly screenshot: string | null
}

/** One use case, read back from `allure-results/`. */
export interface VerifyUseCaseRead {
  readonly name: string
  readonly line: number
  readonly status: 'passed' | 'failed' | 'broken' | 'skipped'
  readonly message: string | null
  readonly steps: readonly VerifyStepRead[]
}

/** What one run of the port answered. */
export type VerifyRunAnswer =
  /** The script ran and its use cases were read back. */
  | { readonly _tag: 'Read'; readonly useCases: readonly VerifyUseCaseRead[] }
  /** The run was cut off by an abort or a drain: not a verdict. */
  | { readonly _tag: 'Interrupted' }
  /** The environment did not work — it would not start, a step could not be written, a model did not answer. */
  | { readonly _tag: 'EnvironmentFailed'; readonly said: string }

/** The script at a path in the worktree. `unreadable` is any failure but a file that is not there. */
export type VerifyScriptRead =
  | { readonly _tag: 'Text'; readonly text: string }
  | { readonly _tag: 'Absent' }
  | { readonly _tag: 'Unreadable'; readonly said: string }

export interface VerifyRunSpec {
  /** The recipe's `verify.environments` name. */
  readonly environment: string
  readonly useCases: readonly UseCase[]
  readonly scriptPath: string
  /** 1, or 2 for the §17 rerun: the port starts a fresh environment and results directory for each. */
  readonly attempt: 1 | 2
  readonly round: number
  /** One model call, as it is made. The pipeline bills each as `RunSpent{for: Acceptance}`. */
  readonly spent: (at: { useCase: string; line: number }, spent: ActionSpent) => void
  readonly signal?: AbortSignal
}

/** What the action needs from the conductor: the worktree's file, and a machine to run the script on. */
export interface VerifyActionDeps {
  readScript(path: string): Promise<VerifyScriptRead>
  run(spec: VerifyRunSpec): Promise<VerifyRunAnswer>
  /**
   * Whether the ticket is labelled `brief` (0132 §8). `null` is *the labels were not read*, and an unknown value
   * is never a pass: with no script, only a known `brief` passes.
   */
  brief: boolean | null
  /** The recipe's `verify.scripts`, with the placeholder unexpanded (`verifyOf(recipe).scripts`). */
  scripts: string
  /** The ticket's reference, for the placeholder. */
  issue: string
}

export interface VerifyPortDeps {
  readScript(path: string): Effect.Effect<VerifyScriptRead>
  run(spec: VerifyRunSpec): Effect.Effect<VerifyRunAnswer>
  brief: boolean | null
  scripts: string
  issue: string
}

export const verifyPortDepsFrom = (deps: VerifyActionDeps): VerifyPortDeps => ({
  readScript: (path) => liftPromise(() => deps.readScript(path)),
  run: (spec) => liftPromise(() => deps.run(spec)),
  get brief() {
    return deps.brief
  },
  scripts: deps.scripts,
  issue: deps.issue,
})

export interface VerifyActionSpec {
  name: string
  /** The recipe's environment name. */
  environment: string
}

const failedAt = (what: string): string => what.replace(/\s+/g, ' ').trim()

/** One block per failed use case, the fixer's brief (`outputHalf` quotes it whole). */
function evidenceOfRed(scriptPath: string, red: readonly VerifyUseCaseRead[], twice: boolean): string {
  const blocks = red.map((useCase) => {
    const failing = useCase.steps.filter((s) => s.status === 'failed' || s.status === 'broken')
    const lines = (failing.length === 0 ? [null] : failing).map((step) => {
      const head =
        step === null
          ? `${scriptPath}:${useCase.line}  ${useCase.name}  — ${useCase.message ?? 'failed'}`
          : `${scriptPath}:${step.line}  ${failedAt(step.name)}  — ${step.message ?? 'failed'}`
      const shot = step?.screenshot ?? null
      return [
        head,
        `  use case: ${useCase.name} (line ${useCase.line})`,
        ...(shot === null ? [] : [`  screenshot: ${shot}`]),
      ].join('\n')
    })
    return lines.join('\n')
  })
  return [
    ...(twice ? ['The script was red on both runs; this is the second.'] : []),
    ...blocks,
    '',
    `The script (${scriptPath}) is the ticket's and is not to be changed. A step you believe is wrong is answered ` +
      'with `Disputed`, naming its line.',
  ].join('\n')
}

const environmentFailure = (said: string): ActionResult => ({
  verdict: 'failed',
  evidence: said,
  findings: [],
  environment: said,
})

export function makeVerifyAction(spec: VerifyActionSpec, deps: VerifyPortDeps): ActionPort {
  return {
    name: spec.name,
    kind: 'verify',
    yields: 'verdict',

    run(context: ActionContext): Effect.Effect<ActionResult> {
      const body = Effect.gen(function* () {
        const placed = thePathForThisTicket(deps.scripts, deps.issue)
        if ('escapes' in placed) {
          return environmentFailure(`verify.scripts does not name a path inside the worktree: ${placed.escapes}`)
        }
        const path = placed.path

        const read = yield* deps.readScript(path)
        if (read._tag === 'Unreadable')
          return environmentFailure(`the script at ${path} could not be read: ${read.said}`)
        if (read._tag === 'Absent') {
          // An unknown value is never a pass: only a ticket known to be `brief` passes without a script (0132 §8).
          return deps.brief === true
            ? ({ verdict: 'passed', evidence: `no acceptance script (${path})`, findings: [] } satisfies ActionResult)
            : ({ verdict: 'failed', evidence: `no script was written at ${path}`, findings: [] } satisfies ActionResult)
        }

        const parsed = parseScript(read.text)
        if (!parsed.ok) {
          const quoted = parsed.refusals
            .map((r) => `${path}${r.line === null ? '' : `:${r.line}`}  ${r.text}  — ${r.reason}`)
            .join('\n')
          return {
            verdict: 'failed',
            evidence:
              `${quoted}\n\nThe script (${path}) is the ticket's and is not to be changed. A step you believe is ` +
              'wrong is answered with `Disputed`, naming its line.',
            findings: [],
          } satisfies ActionResult
        }

        const spent = (at: { useCase: string; line: number }, receipt: ActionSpent): void =>
          context.spentAt?.(at, receipt)
        const runOnce = (attempt: 1 | 2) =>
          deps.run({
            environment: spec.environment,
            useCases: parsed.useCases,
            scriptPath: path,
            attempt,
            round: context.round ?? 0,
            spent,
            ...(context.signal === undefined ? {} : { signal: context.signal }),
          })

        const first = yield* runOnce(1)
        if (first._tag === 'Interrupted') return yield* Effect.interrupt
        if (first._tag === 'EnvironmentFailed') return environmentFailure(first.said)
        // Any use case broken is the environment's, never the diff's: the whole action is an environment failure.
        const brokenOf = (useCases: readonly VerifyUseCaseRead[]) => useCases.filter((u) => u.status === 'broken')
        const redOf = (useCases: readonly VerifyUseCaseRead[]) => useCases.filter((u) => u.status === 'failed')
        const brokenFirst = brokenOf(first.useCases)
        if (brokenFirst.length > 0) return environmentFailure(brokenSaid(brokenFirst))
        const redFirst = redOf(first.useCases)
        if (redFirst.length === 0) return passed(path, first.useCases, [])

        // A red is run twice (0108 §17): the whole port again, a fresh environment and a fresh results directory.
        const second = yield* runOnce(2)
        if (second._tag === 'Interrupted') return yield* Effect.interrupt
        if (second._tag === 'EnvironmentFailed') return environmentFailure(second.said)
        const brokenSecond = brokenOf(second.useCases)
        if (brokenSecond.length > 0) return environmentFailure(brokenSaid(brokenSecond))
        const redSecond = redOf(second.useCases)
        if (redSecond.length > 0) {
          return {
            verdict: 'failed',
            evidence: evidenceOfRed(path, redSecond, true),
            findings: [],
          } satisfies ActionResult
        }
        // Red, then green: passes, and the first run's reds are filed rather than lost.
        return passed(path, second.useCases, redFirst)
      })

      // Never a throw, and never a verdict the action did not judge: whatever is left is an environment failure.
      // An interruption alone passes through, so an abort or a drain is never turned into a refusal.
      return body.pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterrupts(cause)
            ? Effect.failCause(cause)
            : Effect.succeed(
                environmentFailure(
                  `the acceptance run failed: ${(Cause.squash(cause) as Error)?.message ?? String(Cause.squash(cause))}`,
                ),
              ),
        ),
      ) as Effect.Effect<ActionResult>
    },
  }
}

function brokenSaid(broken: readonly VerifyUseCaseRead[]): string {
  return broken
    .map((u) => {
      const step = u.steps.find((s) => s.status === 'broken')
      return `${u.name} (line ${u.line}): ${step?.message ?? u.message ?? 'broken'}`
    })
    .join('; ')
}

function passed(
  path: string,
  useCases: readonly VerifyUseCaseRead[],
  flaked: readonly VerifyUseCaseRead[],
): ActionResult {
  const lines = useCases.map((u) => `${u.status === 'skipped' ? 'skipped' : 'passed'}  ${u.name} (line ${u.line})`)
  return {
    verdict: 'passed',
    evidence: [`${path}`, ...lines].join('\n'),
    findings: flaked.map((u) => ({
      file: path,
      line: u.line,
      claim: `the use case "${u.name}" was red on the first run and green on the second`,
      failureScenario: '',
      severity: 'minor' as const,
    })),
  }
}
