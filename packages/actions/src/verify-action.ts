import {
  type AcceptanceNotPassed,
  type BlockedLine,
  blockedWords,
  caseKeysOf,
  evidenceOfRed,
  isBlocked,
  mergeBlocked,
} from '@lingtai/domain'
/**
 * The `verify:` action: **the ticket's acceptance cases, run in a named environment, as a verdict at `build`**
 * (0132, #1648).
 *
 * It reads the cases the ticket's own agent wrote (`thePathForThisTicket(<ticket folder>/cases.md, issue)`, in the
 * worktree), parses it, and asks a port to run it in the environment the recipe declares. What comes back is the
 * use cases, read off the results the run left; this file turns them into a verdict.
 *
 * - **Green passes.** Red is `failed`, which at `build` is `AcceptanceRed` and buys a fix round. The evidence is the
 *   fixer's brief (`outputHalf` quotes it whole), so each failed use case names its line, the step as written,
 *   the model's reason and the screenshot's path.
 * - **A red runs once more, in a fresh environment** (0108 §17). Red twice refuses. Red then green passes **only when
 *   §17's conditions hold**: no use case that was red is in this diff's cases, and each is already named as flaky in
 *   the backlog (`flaky` below). Then it passes with one minor finding per such use case. Cases are the ticket's own
 *   and sits in its diff, so a red the second run did not repeat is, until a person says otherwise, still red — the
 *   first run's evidence is the fixer's brief, and a use case never seen failing before is this diff's.
 * - **It never throws and never says `did-not-finish`.** At `build` an action that throws is `failed` and a
 *   `did-not-finish` stops the pass with nothing to route, so every failure that is not a judged red is an
 *   *environment failure*: `failed` with `environment` set, which the conductor reads as a person's, with no round.
 *   An abort is the exception: it ends with `Effect.interrupt`, which the pipeline passes through as never a verdict.
 * - **It is not a `run:`.** A refused `run:` is rerun on the base to see whether the base is red too, and cases are
 *   red on the base by design — `baseIsRed` answers *not a run: action in the recipe* for a `verify:`.
 */
import { thePathForThisTicket, type VerifyEnvironment } from '@lingtai/recipe'
import { parseSentences, readSteps, resolve, stepsPathOf, type UseCase } from '@lingtai/verify'
import { Cause, Effect } from 'effect'

import { type ActionContext, type ActionPort, type ActionResult, type ActionSpent, liftPromise } from './action.ts'
import { onVerificationPath } from './verification-path.ts'

/** One step as the results left it: the line it is on in the cases, as written, and how it ended. */
export interface VerifyStepRead {
  readonly line: number
  readonly name: string
  readonly status: 'passed' | 'failed' | 'broken' | 'skipped'
  readonly message: string | null
  /** Why the step could not be tested (#2001), as `StepOutcome.notTested` has it. */
  readonly notTested?: string
  /** Absolute path of that step's screenshot, where there is one. */
  readonly screenshot: string | null
  /** Only a `look:` that got as far as an answer (#1649): what the model saw, as `StepOutcome.look` has it. */
  readonly look?: { readonly verdict: 'YES' | 'NO' | 'INVALID'; readonly reason: string; readonly model: string | null }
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
  /** The cases ran and their use cases were read back. */
  | { readonly _tag: 'Read'; readonly useCases: readonly VerifyUseCaseRead[] }
  /** The run was cut off by an abort or a drain: not a verdict. */
  | { readonly _tag: 'Interrupted'; readonly completed?: readonly VerifyUseCaseRead[] }
  /**
   * The project was locked — the day's ceiling, a usage limit, a person's pause — before or between the model calls:
   * the run stopped unfinished, as an agent run stopped by a ceiling is, and judged nothing (0132, #1648).
   */
  | { readonly _tag: 'Locked'; readonly said: string; readonly completed?: readonly VerifyUseCaseRead[] }
  /** The environment did not work — it would not start, a step could not be written, a model did not answer. */
  | { readonly _tag: 'EnvironmentFailed'; readonly said: string; readonly completed?: readonly VerifyUseCaseRead[] }

/** The cases at a path in the worktree. `unreadable` is any failure but a file that is not there. */
export type VerifyCasesRead =
  | { readonly _tag: 'Text'; readonly text: string }
  | { readonly _tag: 'Absent' }
  | { readonly _tag: 'Unreadable'; readonly said: string }

export interface VerifyRunSpec {
  /** The recipe's `verify.environments` name. */
  readonly environment: string
  readonly useCases: readonly UseCase[]
  readonly casesPath: string
  /** 1, or 2 for the §17 rerun: the port starts a fresh environment and results directory for each. */
  readonly attempt: 1 | 2
  readonly round: number
  /**
   * One model call, as it is made. The pipeline appends each as `RunSpent{for: Acceptance}` and the effect
   * completes once it has: **a machine runs it the moment the answer arrives**, since a receipt held until the run
   * ends is lost to a daemon that is killed in a later call.
   */
  readonly spent: (at: { useCase: string; line: number }, spent: ActionSpent) => Effect.Effect<void>
  /** One line for the action's run log, said as it happens (a Chromium download, #1720). Absent where nothing logs. */
  readonly note?: (line: string) => void
  readonly signal?: AbortSignal
}

/**
 * What the machine that runs cases is asked (#1648): the action's own `VerifyRunSpec` and where it happens. The
 * machine is the host's — a browser, a runtime and a process group are not the actions package's — and the conductor
 * hands it the recipe's environment and the worktree the cases are read from.
 */
export interface VerifyMachineRequest extends VerifyRunSpec {
  /** The recipe's definition of `environment`. */
  readonly definition: VerifyEnvironment
  /** The ticket's worktree: the environment's `workdir` is a path in it. */
  readonly worktree: string
  /**
   * The sentence that says the project is locked now — the day's spend ceiling, a usage limit, a person's pause —
   * or null (`lockedEffect`). **Asked before each model call and before each run**, so that a ceiling reached
   * mid-run, by this run or another pass, stops the spending instead of being found at the end. Absent where
   * nothing can lock.
   */
  readonly locked?: () => Effect.Effect<string | null>
  /** `~/.lingtai/runs/<project>/<runId>/verify`: the machine claims one directory in it per run (design 1648 §6). */
  readonly runDir: string
  /**
   * The recipe's `verify.seeds`, a path in the worktree (`verifyOf(recipe).seeds`), and the model that runs a
   * `given:` line (`verify.seedModel`, #1698). Absent: no seed port, and every `given:` is broken.
   */
  readonly seeds?: string
  readonly seedModel?: string
}

/** Runs one cases in one fresh environment, and says what it read back. Never fails: a fault is `EnvironmentFailed`. */
export type VerifyMachine = (request: VerifyMachineRequest) => Effect.Effect<VerifyRunAnswer>

/** What the action needs from the conductor: the worktree's file, and a machine to run the cases on. */
/** What a red then green asks (0108 §17): which use cases were red the first time, in which cases. */
export interface VerifyFlakyAsk {
  readonly casesPath: string
  readonly environment: string
  readonly red: readonly VerifyUseCaseRead[]
}
/** *Let through* with the findings to file, or red and why. A read that could not be made is red, never *not flaky*. */
export type VerifyFlakyAnswer =
  | { readonly passed: true; readonly findings: ReadonlyArray<ActionResult['findings'][number]> }
  | { readonly passed: false; readonly why: string }

export interface VerifyActionDeps {
  readCases(path: string): Promise<VerifyCasesRead>
  run(spec: VerifyRunSpec): Promise<VerifyRunAnswer>
  /**
   * Whether the ticket is labelled `brief` (0132 §8). `null` is *the labels were not read*, and an unknown value
   * is never a pass: with no cases, only a known `brief` passes.
   */
  brief: boolean | null
  /**
   * The reason the acceptance agent gave at `design` for writing no cases (#1676), read only where there is none
   * and the ticket is `brief`. Absent, or `null`: no reason is recorded.
   */
  declinedReason?: () => Promise<string | null>
  /**
   * The cases path of the ticket folder the attempt's own recorded recipe names, placeholder unexpanded (0132 §7:
   * a recipe edited mid-attempt does not move it; #1722: `<folder>/cases.md`). `null`: it cannot be told, and
   * nothing is verified.
   */
  attemptCases: () => Promise<string | null>
  /**
   * The files this attempt's diff changes, or `null` when the read failed (#1858). A change that reaches the
   * verification path is not run by acceptance; **`null` is never a skip**. Absent: nothing is skipped.
   */
  changedFiles?: () => Promise<readonly string[] | null>
  /** The ticket's reference, for the placeholder. */
  issue: string
  /** Answers a red then green. Absent: nothing can say it is not this diff's, so it is red (0108 §17). */
  flaky?: (ask: VerifyFlakyAsk) => Promise<VerifyFlakyAnswer>
}

export interface VerifyPortDeps {
  readCases(path: string): Effect.Effect<VerifyCasesRead>
  run(spec: VerifyRunSpec): Effect.Effect<VerifyRunAnswer>
  brief: boolean | null
  declinedReason?: () => Effect.Effect<string | null>
  attemptCases: () => Effect.Effect<string | null>
  changedFiles?: () => Effect.Effect<readonly string[] | null>
  issue: string
  flaky?: (ask: VerifyFlakyAsk) => Effect.Effect<VerifyFlakyAnswer>
}

export const verifyPortDepsFrom = (deps: VerifyActionDeps): VerifyPortDeps => ({
  readCases: (path) => liftPromise(() => deps.readCases(path)),
  run: (spec) => liftPromise(() => deps.run(spec)),
  get brief() {
    return deps.brief
  },
  ...(deps.declinedReason === undefined ? {} : { declinedReason: () => liftPromise(() => deps.declinedReason!()) }),
  attemptCases: () => liftPromise(() => deps.attemptCases()),
  ...(deps.changedFiles === undefined ? {} : { changedFiles: () => liftPromise(() => deps.changedFiles!()) }),
  issue: deps.issue,
  ...(deps.flaky === undefined ? {} : { flaky: (ask: VerifyFlakyAsk) => liftPromise(() => deps.flaky!(ask)) }),
})

export interface VerifyActionSpec {
  name: string
  /** The recipe's environment name. */
  environment: string
}

const environmentFailure = (said: string): ActionResult => ({
  verdict: 'failed',
  evidence: said,
  findings: [],
  environment: { said },
})

/**
 * Judged nothing and bought nothing: `never-ran` is `NeverStarted`, requeued rather than a person's wait. **Marked
 * `projectLocked`, because the lock is the project's** (a pause, the day's ceiling) and the conductor must not
 * read it as the account's wall and lock every other project on the runtime for the backoff.
 */
const stoppedByLock = (said: string): ActionResult => ({
  verdict: 'never-ran',
  runtime: 'claude-code',
  projectLocked: true,
  evidence: said,
  findings: [],
})

export function makeVerifyAction(spec: VerifyActionSpec, deps: VerifyPortDeps): ActionPort {
  return {
    name: spec.name,
    kind: 'verify',
    yields: 'verdict',

    run(context: ActionContext): Effect.Effect<ActionResult> {
      // The observations the log refused, said in whatever verdict comes: a lost observation is not a red (#1649).
      const lostLooks: string[] = []
      const withLost = (r: ActionResult): ActionResult =>
        lostLooks.length === 0 ? r : { ...r, evidence: [r.evidence, ...lostLooks].join('\n') }
      const body = Effect.gen(function* () {
        // **A change to the verification path is not run by acceptance** (#1858): the daemon's older copy of the runner
        // would judge the new one. A failed read (`null`) runs the cases as before, never a skip.
        const changed = deps.changedFiles === undefined ? null : yield* deps.changedFiles()
        const onPath = changed === null ? [] : onVerificationPath(changed)
        if (onPath.length > 0) {
          const named = yield* deps.attemptCases()
          const placed = named === null ? null : thePathForThisTicket(named, deps.issue)
          const path = placed !== null && 'path' in placed ? placed.path : null
          // The use cases are named best-effort, by a parse alone: the skip never depends on the cases.
          let skipped: VerifyUseCaseRead[] = []
          let said = 'the cases were not read'
          if (path !== null) {
            const read = yield* deps.readCases(path)
            if (read._tag === 'Text') {
              const parsed = parseSentences(read.text)
              if (parsed.ok) {
                skipped = parsed.useCases.map((u) => ({
                  name: u.name,
                  line: u.line,
                  status: 'skipped' as const,
                  message: null,
                  steps: [],
                }))
                said = ''
              } else said = `the cases at ${path} did not parse`
            } else
              said =
                read._tag === 'Absent' ? `no cases were written at ${path}` : `the cases at ${path} could not be read`
          }
          return {
            verdict: 'passed',
            evidence: [
              'acceptance skipped: this change is the verification path',
              ...onPath.map((f) => `- ${f}`),
              ...(said === '' ? [] : [said]),
            ].join('\n'),
            findings: [],
            acceptance: {
              ...notPassed(spec.environment, 'verification-path', path ?? '', null, skipped),
              files: onPath,
            },
          } satisfies ActionResult
        }
        const named = yield* deps.attemptCases()
        if (named === null) {
          return environmentFailure(
            "the attempt's own record of its ticket folder could not be read, so which cases file belongs to it is not known",
          )
        }
        const placed = thePathForThisTicket(named, deps.issue)
        if ('escapes' in placed) {
          return environmentFailure(`the ticket folder does not name a path inside the worktree: ${placed.escapes}`)
        }
        const path = placed.path

        // **A failing step that is a sentence a ticket was filed for is not a red** (#1826, 0108 §25): the line is the tooling's
        // and a person is told in the PR. Each failed use case is split: the blocked failing steps are recorded and the rest
        // is what is judged. A use case that failed with no failing step to name stays red whole, and one whose every
        // failing step is blocked is not red at all. The blocked steps of a use case that is still red are marked `skipped`,
        // so the evidence the judge and the implementer read never offers a line a ticket already holds.
        const splitOf = (useCases: readonly VerifyUseCaseRead[]) => {
          const blocked = context.blocked ?? []
          // Keyed by the use case's place in the run, never its title: two use cases may share one.
          const hits = new Map<number, BlockedLine[]>()
          const keys = caseKeysOf(useCases)
          const red: (VerifyUseCaseRead & { caseKey: string; index: number })[] = []
          for (const [i, u] of useCases.entries()) {
            if (u.status !== 'failed') continue
            const failing = u.steps.filter((st) => st.status === 'failed')
            const named = failing.map((st) =>
              blocked.length === 0
                ? undefined
                : isBlocked(st.name, blocked, {
                    environment: spec.environment,
                    useCase: u.name,
                    caseKey: keys[i]!,
                    stepIndex: u.steps.indexOf(st),
                  }),
            )
            const held = failing.flatMap((st, k) => (named[k] === undefined ? [] : [st]))
            if (failing.length > 0 && held.length === failing.length) {
              hits.set(i, named as BlockedLine[])
              continue
            }
            if (held.length > 0)
              hits.set(
                i,
                named.filter((n): n is BlockedLine => n !== undefined),
              )
            red.push({
              ...u,
              steps: u.steps.map((st) => (held.includes(st) ? { ...st, status: 'skipped' as const } : st)),
              caseKey: keys[i]!,
              index: i,
            })
          }
          return { hits, red }
        }
        const blockedPass = (
          useCases: readonly VerifyUseCaseRead[],
          hits: ReadonlyMap<number, readonly BlockedLine[]>,
        ): ActionResult => {
          const said = [...hits.values()].flat().map((b) => blockedWords(b))
          // #1859: a build told to land says *acceptance not passed* with the dispute and ruling, though every red line is blocked.
          if (deps.brief === true && context.landing !== undefined) {
            return {
              verdict: 'passed',
              evidence: ['acceptance not passed', ...said.map((w) => `- ${w}`)].join('\n'),
              findings: [],
              acceptance: notPassed(
                spec.environment,
                'red',
                path,
                context.landing === '' ? null : context.landing,
                useCases,
                hits,
              ),
            }
          }
          return {
            verdict: 'passed',
            evidence: [
              `acceptance passed with ${said.length === 1 ? 'a line' : 'lines'} blocked by tooling`,
              ...said.map((w) => `- ${w}`),
            ].join('\n'),
            findings: [],
            acceptance: notPassed(spec.environment, 'blocked', path, null, useCases, hits),
          }
        }

        // A `brief` ticket (0132 §8) with no fix round left lands: what would be a red is a pass that says so (#1658).
        // An absent count means some are left, and an unknown mode is `spec`: neither is ever a pass.
        // #1859: or where the router told this build to land (`context.landing`), which is still never a spec ticket's.
        const lands = deps.brief === true && (context.fixRoundsLeft === 0 || context.landing !== undefined)
        const landed = (
          failed: ActionResult,
          useCases: readonly VerifyUseCaseRead[],
          hits: ReadonlyMap<number, readonly BlockedLine[]> = new Map(),
        ): ActionResult =>
          lands
            ? {
                verdict: 'passed',
                evidence: `acceptance not passed\n${failed.evidence}`,
                findings: [],
                // The lines a ticket holds go with it, so the PR lists them beside the red it landed with (#1826).
                acceptance: notPassed(
                  spec.environment,
                  'red',
                  path,
                  context.landing === undefined || context.landing === '' ? null : context.landing,
                  useCases,
                  hits,
                ),
              }
            : failed

        const read = yield* deps.readCases(path)
        if (read._tag === 'Unreadable')
          return environmentFailure(`the cases at ${path} could not be read: ${read.said}`)
        if (read._tag === 'Absent') {
          // An unknown value is never a pass: only a ticket known to be `brief` passes without cases (0132 §8).
          if (deps.brief !== true) {
            return {
              verdict: 'failed',
              evidence: `no cases were written at ${path}`,
              findings: [],
            } satisfies ActionResult
          }
          // Cases at the path means one exists, so this is read only here, from the last `design` step (#1676).
          const reason = deps.declinedReason === undefined ? null : yield* deps.declinedReason()
          return {
            verdict: 'passed',
            evidence: `no acceptance cases: ${reason ?? 'no reason is recorded'} (${path})`,
            findings: [],
            acceptance: notPassed(spec.environment, 'no-cases', path, reason, []),
          } satisfies ActionResult
        }

        const parsed = parseSentences(read.text)
        if (!parsed.ok) {
          const quoted = parsed.refusals
            .map((r) => `${path}${r.line === null ? '' : `:${r.line}`}  ${r.text}  — ${r.reason}`)
            .join('\n')
          return landed(
            {
              verdict: 'failed',
              evidence:
                `${quoted}\n\nThe cases (${path}) are the ticket's and is not to be changed. A step you believe is ` +
                'wrong is answered with `Disputed`, naming its line.',
              findings: [],
            },
            [],
          )
        }

        // The translation beside the cases (0132 §2). Absent is no entries; a file that cannot be read or parsed takes
        // the same branch as cases that do not parse. `build` never translates and never writes.
        const stepsPath = stepsPathOf(path)
        const stepsRead = yield* deps.readCases(stepsPath)
        const steps =
          stepsRead._tag === 'Unreadable'
            ? { ok: false as const, reason: stepsRead.said }
            : readSteps(stepsRead._tag === 'Text' ? stepsRead.text : null)
        if (!steps.ok) {
          return landed(
            {
              verdict: 'failed',
              evidence:
                `${stepsPath}  — unreadable: ${steps.reason}\n\nThe translation (${stepsPath}) is Lingtai's and is not ` +
                'to be changed by the implementer.',
              findings: [],
            },
            [],
          )
        }
        const useCases = resolve(parsed.useCases, steps.entries)

        const spent = (at: { useCase: string; line: number }, receipt: ActionSpent): Effect.Effect<void> =>
          context.spentAt?.(at, receipt) ?? Effect.void
        const runOnce = (attempt: 1 | 2) =>
          deps.run({
            environment: spec.environment,
            useCases,
            casesPath: path,
            attempt,
            round: context.round ?? 0,
            spent,
            ...(context.log === undefined ? {} : { note: (line: string) => context.log?.note('verify', line) }),
            ...(context.signal === undefined ? {} : { signal: context.signal }),
          })

        // Each `look:` the run reached is an observation, appended whatever the verdict is (#1649). A refusal is
        // said in the evidence and never changes the verdict: a lost observation is not a red.
        const looked = (answer: VerifyRunAnswer, attempt: 1 | 2): Effect.Effect<string[]> =>
          Effect.gen(function* () {
            const lost: string[] = []
            if (context.looked === undefined) return lost
            // The use cases that finished before a stop are observations too: their results are written and a
            // stop (a lock, a crashed model, an interrupt) must not take their verdicts with it.
            for (const u of answer._tag === 'Read' ? answer.useCases : (answer.completed ?? [])) {
              for (const s of u.steps) {
                if (s.look === undefined) continue
                const said = yield* context.looked({
                  cases: path,
                  useCase: u.name,
                  line: s.line,
                  step: s.name,
                  verdict: s.look.verdict,
                  reason: s.look.reason,
                  screenshot: s.screenshot,
                  model: s.look.model,
                  attempt,
                })
                if (said !== null) lost.push(said)
              }
            }
            return lost
          })

        const first = yield* runOnce(1)
        lostLooks.push(...(yield* looked(first, 1)))
        if (first._tag === 'Interrupted') return yield* Effect.interrupt
        if (first._tag === 'Locked') return stoppedByLock(first.said)
        if (first._tag === 'EnvironmentFailed') return environmentFailure(first.said)
        // Any use case broken is the environment's, never the diff's: the whole action is an environment failure.
        const brokenOf = (useCases: readonly VerifyUseCaseRead[]) => useCases.filter((u) => u.status === 'broken')
        const brokenFirst = brokenOf(first.useCases)
        if (brokenFirst.length > 0) return environmentFailure(brokenSaid(brokenFirst))
        const splitFirst = splitOf(first.useCases)
        const redFirst = splitFirst.red
        if (redFirst.length === 0) {
          if (splitFirst.hits.size === 0) return passed(spec.environment, path, first.useCases, [])
          // Blocked is decided on the first red: a second run would only repeat a line a ticket already holds.
          return blockedPass(first.useCases, splitFirst.hits)
        }
        // The run a judge asked for as a flake is the third and the last (#1825, 0108 §25): a red is said as it is and
        // goes back to the judge, who is not offered another.
        if (context.acceptanceOnce === true) {
          return landed(
            { verdict: 'failed', evidence: evidenceOfRed(path, redFirst, true, true, spec.environment), findings: [] },
            first.useCases,
            splitFirst.hits,
          )
        }

        // A red is run twice (0108 §17): the whole port again, a fresh environment and a fresh results directory.
        const second = yield* runOnce(2)
        lostLooks.push(...(yield* looked(second, 2)))
        if (second._tag === 'Interrupted') return yield* Effect.interrupt
        if (second._tag === 'Locked') return stoppedByLock(second.said)
        if (second._tag === 'EnvironmentFailed') return environmentFailure(second.said)
        const brokenSecond = brokenOf(second.useCases)
        if (brokenSecond.length > 0) return environmentFailure(brokenSaid(brokenSecond))
        const splitSecond = splitOf(second.useCases)
        const redSecond = splitSecond.red
        // What either run found blocked: a line held by a ticket may fail in one run and pass in the other, and the
        // PR lists every one the attempt met, never only the run whose use cases are shown.
        const hitsOfBoth = mergeHits(splitFirst.hits, splitSecond.hits)
        if (redSecond.length > 0) {
          return landed(
            {
              verdict: 'failed',
              evidence: evidenceOfRed(path, redSecond, true, false, spec.environment),
              findings: [],
            },
            second.useCases,
            hitsOfBoth,
          )
        }
        // A red that is *not tested* on the rerun stands (#2001): the rerun said nothing about the line, so it did not
        // turn green, and nobody is asked whether it is flaky. Matched by the use case's place and the step's, never by title.
        const secondKeys = caseKeysOf(second.useCases)
        for (const r of redFirst) {
          // The same place in the rerun, and only if what stands there is the same case: identical twins share a key.
          const there = secondKeys[r.index] === r.caseKey ? second.useCases[r.index] : undefined
          if (there === undefined) continue
          for (const [k, st] of r.steps.entries()) {
            const again = there.steps[k]
            if (st.status !== 'failed' || again?.notTested === undefined) continue
            return landed(
              {
                verdict: 'failed',
                evidence: [
                  `red, then not tested on the rerun: ${st.name}: ${again.notTested}`,
                  'The first run:',
                  evidenceOfRed(path, redFirst, false, false, spec.environment),
                ].join('\n'),
                findings: [],
              },
              first.useCases,
              hitsOfBoth,
            )
          }
        }
        // Red, then green (0108 §17): the second run being green is the first of two conditions. The other —
        // no red use case's cases are in this diff — is asked of the port, and the answer decides. Without one, or when a read failed, it is red.
        const answer: VerifyFlakyAnswer =
          deps.flaky === undefined
            ? { passed: false, why: 'nothing could say whether it is flaky' }
            : yield* deps.flaky({ casesPath: path, environment: spec.environment, red: redFirst })
        if (!answer.passed) {
          return landed(
            {
              verdict: 'failed',
              evidence: [
                `red then green; not let through because ${answer.why} (0108 §17).`,
                'The first run:',
                evidenceOfRed(path, redFirst, false, false, spec.environment),
              ].join('\n'),
              findings: [],
            },
            first.useCases,
            hitsOfBoth,
          )
        }
        const letThrough = passed(spec.environment, path, second.useCases, answer.findings)
        return hitsOfBoth.size === 0
          ? letThrough
          : {
              ...letThrough,
              acceptance: notPassed(spec.environment, 'blocked', path, null, second.useCases, hitsOfBoth),
            }
      })

      // Never a throw, and never a verdict the action did not judge: whatever is left is an environment failure.
      // An interruption alone passes through, so an abort or a drain is never turned into a refusal.
      return body.pipe(
        Effect.map(withLost),
        Effect.catchCause((cause) =>
          Cause.hasInterrupts(cause)
            ? Effect.failCause(cause)
            : Effect.succeed(
                withLost(
                  environmentFailure(
                    `the acceptance run failed: ${(Cause.squash(cause) as Error)?.message ?? String(Cause.squash(cause))}`,
                  ),
                ),
              ),
        ),
      ) as Effect.Effect<ActionResult>
    },
  }
}

/** The blocked lines of two runs of the same cases, by the use case's place in them: a line is listed once however many runs met it. */
function mergeHits(
  a: ReadonlyMap<number, readonly BlockedLine[]>,
  b: ReadonlyMap<number, readonly BlockedLine[]>,
): Map<number, BlockedLine[]> {
  const out = new Map<number, BlockedLine[]>()
  for (const m of [a, b]) {
    for (const [i, lines] of m) out.set(i, mergeBlocked(out.get(i) ?? [], lines))
  }
  return out
}

function notPassed(
  environment: string,
  why: AcceptanceNotPassed['why'],
  casesPath: string,
  reason: string | null,
  useCases: readonly VerifyUseCaseRead[],
  blocked: ReadonlyMap<number, readonly BlockedLine[]> = new Map(),
): AcceptanceNotPassed {
  return {
    environment,
    why,
    casesPath,
    reason,
    useCases: useCases.map((u, i) => ({
      name: u.name,
      line: u.line,
      status: u.status,
      // The first screenshot a step of it took: the one a reader opens to see it.
      screenshot: u.steps.find((step) => step.screenshot !== null)?.screenshot ?? null,
      ...(blocked.has(i) ? { blocked: [...blocked.get(i)!] } : {}),
      ...untestedOf(u),
    })),
    ...(nothingTested(useCases) ? { nothingTested: true as const } : {}),
  }
}

/** The steps of a use case that could not be tested (#2005), as the record carries them; nothing where all could. */
function untestedOf(u: VerifyUseCaseRead): { untested?: { line: number; step: string; reason: string }[] } {
  const lines = u.steps.flatMap((st) =>
    st.notTested === undefined ? [] : [{ line: st.line, step: st.name, reason: st.notTested }],
  )
  return lines.length === 0 ? {} : { untested: lines }
}

/** Every `check:` of the run was not tested, and there was at least one (#2001, #2005). */
function nothingTested(useCases: readonly VerifyUseCaseRead[]): boolean {
  const checks = useCases.flatMap((u) => u.steps.filter((st) => st.name.startsWith('check:')))
  return checks.length > 0 && checks.every((st) => st.notTested !== undefined)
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
  environment: string,
  path: string,
  useCases: readonly VerifyUseCaseRead[],
  findings: ReadonlyArray<ActionResult['findings'][number]>,
): ActionResult {
  const lines = useCases.flatMap((u) => [
    `${u.status === 'skipped' ? 'skipped' : 'passed'}  ${u.name} (line ${u.line})`,
    ...u.steps.flatMap((st) => (st.notTested === undefined ? [] : [`not tested  ${st.name}: ${st.notTested}`])),
  ])
  const none = nothingTested(useCases)
  const untested = useCases.some((u) => u.steps.some((st) => st.notTested !== undefined))
  return {
    verdict: 'passed',
    evidence: [...(none ? ['nothing could be tested'] : []), `${path}`, ...lines].join('\n'),
    findings: [...findings],
    ...(untested ? { acceptance: notPassed(environment, 'untested', path, null, useCases) } : {}),
  }
}
