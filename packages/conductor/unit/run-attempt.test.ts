import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  makeVerifyAction,
  rerunId,
  type Action,
  type ActionContext,
  type ActionFinding,
  type ActionResult,
  type VerifyPortDeps,
  type VerifyRunAnswer,
  type VerifyRunSpec,
} from '@lingtai/actions'
import {
  Action as ActionRecord,
  BOUNDS,
  evidenceOfRed,
  flakyOwedOf,
  STEPS,
  type BlockedLine,
  StepOutcome,
  type Envelope,
  type ImplementOutcome,
  type PortFailure,
  type Step,
  StepRedone,
} from '@lingtai/domain'
import { StepMap, type StepAction } from '@lingtai/recipe'
/**
 * The pass, read against the decision rather than against a diff.
 *
 * `run-attempt.ts` is wired to nothing (`#253`), so this file is the whole of what says
 * it works — which is the arrangement the ticket asked for: *a reviewer reads it
 * against the ADR, which is the one reading a cold reviewer is good at.* So each
 * `describe` below is a sentence from
 * [0058](../../../doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md) or
 * [0061](../../../doc/decisions-archive/0061-the-recipe-is-the-pipeline.md), and each
 * `it` is the half of it a test can check.
 *
 * Nothing here leaves the system: the two seams `runAttempt` takes — the ten bodies
 * and how a declared list becomes runnable actions — are both replaced, so no
 * process is spawned, no agent is paid and no person is asked. That is why this
 * is in `unit/` and why the `build` point runs it (0060 §1).
 */
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it } from 'vitest'

import type { Judging } from '../src/attempt-steps.ts'
import { lineRoundResumedAt } from '../src/conduct.ts'
import type { TerminalOutcome } from '../src/end-step.ts'
import {
  NEEDS_INPUT,
  NOT_BUILT_YET,
  NO_DESIGN,
  ATTEMPT,
  REFUSING_STEPS,
  outcomeOf,
  type AttemptEvent,
  type AttemptOptions,
  type AttemptPortOptions,
  type StepBodies,
  type StepBody,
  type StepEnding,
  type StepReached,
  type StepWork,
  attemptPortsFrom,
  runAttemptEffect,
} from '../src/run-attempt.ts'
import { runAttempt } from '../test/promise-faces.ts'

// --------------------------------------------------------------- fixtures ----

const context: ActionContext = { runId: 'pass-1', onSha: 'abc1234def', cwd: '/nowhere', env: {} }

const PASSED: ActionResult = { verdict: 'passed', evidence: 'green', findings: [] }

/** An action that needs nothing and answers what it was told to answer. */
// A `never-ran` names the runtime that met the wall (#1011); these tests are about the ending, not whose it was.
const canned = (name: string, result: Omit<ActionResult, 'runtime'>): Action => ({
  name,
  kind: 'run',
  yields: 'verdict',
  run: async () => ({ ...result, runtime: 'claude-code' }) as ActionResult,
})

/** A fixed sha standing in for a real agent's commit (`#469`). */
const COMMITTED = 'c0ffee0'

/**
 * An `implement`/kept-run action that stands in for a committing agent or a
 * `run:` beside it — `headOf` (`action.ts:333`) only sees a head on a
 * `commit`-yielding action, so a fake meant to represent a real commit must
 * carry both (`#469`). `head: null` is a kept-run that found nothing to
 * commit, same as a real one (`commitResultOf`'s `outcome.head ?? null`).
 */
const committedSomething = (name: string, head: string | null = COMMITTED): Action => ({
  name,
  kind: 'agent',
  yields: 'commit',
  run: async () => ({ ...PASSED, evidence: 'committed', ...(head === null ? {} : { head }) }),
})

/** An agent that ran to the end and declared something that is not `Implemented` (#1250). */
const declaredOutcome = (name: string, declared: ImplementOutcome): Action => ({
  name,
  kind: 'agent',
  yields: 'commit',
  run: async () => ({ verdict: 'did-not-finish', evidence: 'it said so', findings: [], declared }),
})

/**
 * An `admit` action that stands in for the real cut — the real worktree
 * action reports where the tree was cut, which is the base it was handed
 * (`work-action.ts:13-16`), so this echoes the context's `onSha` rather than
 * inventing one (`#469`).
 */
const cutAt = (name: string): Action => ({
  name,
  kind: 'worktree',
  yields: 'worktree',
  run: async (ctx) => ({ ...PASSED, head: ctx.onSha }),
})

/**
 * A `design` action that stands in for the drafting agent — `yields: 'design'`
 * is what `headOf` keys off, and the real agent never sets a head unless the
 * destination is `file:` (`#469`).
 */
const drafted = (name: string, result: ActionResult): Action => ({
  name,
  kind: 'agent',
  yields: 'design',
  run: async () => result,
})

/** A recipe with only the ten steps on it, resolved by the real schema. */
const recipeWith = (steps: Record<string, unknown>): AttemptOptions['recipe'] => ({
  steps: StepMap.parse(steps),
})

/** What a body was handed, which is the contract this file fixes. */
interface Handed {
  step: Step
  actions: readonly string[]
  outcome: TerminalOutcome | null
  reached: readonly StepReached[]
  /** This visit's — the head it is judged against, the round, and the recheck. */
  context: ActionContext
}

/**
 * The ten bodies, each recording the work it was handed and then passing —
 * plus whichever of them a test wants to answer differently.
 *
 * **Every one of them, `proposed` included, simply passes by default** since
 * `#462`: routing is `runAttempt`'s own loop now (`routeProposal`, through
 * `proposed-route.ts`), off `nextOf`'s `Propose` rather than off this body's
 * answer, so `proposed`'s body is only ever called on the spine visit — on
 * the way through, or after a route has already landed the walk back on a
 * step. A test that wants a particular destination chosen declares a
 * `judge:` on `AttemptOptions` instead of overriding this body.
 *
 * `seen` is what makes *a configured step is never skipped* checkable: it is
 * appended to once per visit, in order.
 */
function watching(overrides: Partial<Record<Step, StepBody<Step>>> = {}) {
  const seen: Handed[] = []
  const bodies = Object.fromEntries(
    STEPS.map((step) => [
      step,
      (work: StepWork<Step>): Effect.Effect<StepEnding> =>
        Effect.gen(function* () {
          seen.push({
            step: work.step,
            actions: work.actions.map((a) => a.name),
            outcome: work.outcome,
            reached: work.reached,
            context: work.context,
          })
          const override = overrides[step]
          if (override) return yield* override(work)
          const passed: StepEnding = { ending: 'passed' }
          return passed
        }),
    ]),
  ) as unknown as StepBodies
  return { bodies, seen }
}

/**
 * A `merge:` action that stands in for the lane itself — `kind`/`yields:
 * 'merge'`, same as `createMergeAction` would build. `nextOf` reads a
 * `merge` visit's deciding action by its `yields` alone (`#467`,
 * `attempt-next.ts:84-99`), and throws *merge cleared without an Integrated
 * action* for anything declared at `merge` that answers `canned`'s generic
 * `verdict` shape instead — a check before the lane is realistically
 * `canned`, but the lane answering `PASSED` here is what a real `merge:`
 * strategy succeeding looks like.
 */
const lands = (name: string): Action => ({
  name,
  kind: 'merge',
  yields: 'merge',
  run: async () => PASSED,
})

/**
 * A declared action this file did not fake itself, built the way a real one
 * would answer — a bare `canned(..., PASSED)` would carry no head at `admit`
 * or `implement`, which `headOf` (`action.ts:333`) would misread as the tree
 * never having moved (`#469`), and a bare `canned` at `merge` would misread as
 * `nextOf`'s own impossible case where the recipe actually names the lane
 * (`#467`).
 */
function defaultFor(step: Step, action: StepAction): Action {
  if (step === 'admit') return cutAt(action.name)
  if (step === 'implement') return committedSomething(action.name)
  if (step === 'merge' && 'merge' in action) return lands(action.name)
  return canned(action.name, PASSED)
}

/**
 * What a recipe that declares nothing at `admit` or `implement` still gets in
 * real life — `conduct.ts`'s `defaultsAt` buys the cut and the commit on
 * every pass, same names as `createWorktreeAction` and `createWorkAction`
 * default to, so a `canned`/empty step here would misread as `changedNothing`
 * where a real pass never would (`#469`).
 */
function undeclaredDefault(step: Step): Action[] {
  if (step === 'admit') return [cutAt('cut the branch')]
  if (step === 'implement') return [committedSomething('write the change')]
  return []
}

/** Every action the loop handed the pipeline, by visit. */
function watchingActions(at: Record<string, readonly Action[]> = {}) {
  const ran: { step: Step; actions: readonly string[] }[] = []
  const actionsAt: AttemptOptions['actionsAt'] = (step, actions) => {
    const built = at[step] ?? (actions.length > 0 ? actions.map((a) => defaultFor(step, a)) : undeclaredDefault(step))
    ran.push({ step, actions: built.map((a) => a.name) })
    return built
  }
  return { actionsAt, ran }
}

/** What one action was judged against, which is the half `Handed` cannot see. */
interface Judged {
  step: Step
  onSha: string
  round: number | undefined
  recheck: readonly ActionFinding[]
}

/**
 * One action at every step, recording the context it was run with.
 *
 * `runActionPipeline` hands the context to `Action.run`, so this is the only
 * place a test can read back what the loop actually judged each visit against —
 * and `answering` is told which visit it is at, so a lap can be red and the next
 * green.
 */
function judging(answering: (step: Step, lap: number) => ActionResult = () => PASSED) {
  const judged: Judged[] = []
  const laps = new Map<Step, number>()
  const actionsAt: AttemptOptions['actionsAt'] = (step) => [
    {
      name: 'check',
      // `implement`'s own check is a commit-yielding one, same as a real
      // agent or kept-run there — `headOf` only reads a head off that yield
      // (`#469`), and `answering` is what puts one on the result. `merge`'s is
      // the lane's own yield since `#467`: `nextOf` throws on a `merge` whose
      // deciding action is not `yields: 'merge'` (`attempt-next.ts:111-113`), so
      // a generic `verdict` check here would misreport every lap that reaches
      // `merge` as a crash rather than a landing.
      kind: step === 'implement' ? 'agent' : step === 'merge' ? 'merge' : 'run',
      yields: step === 'implement' ? 'commit' : step === 'merge' ? 'merge' : 'verdict',
      run: async (seenWith) => {
        const lap = laps.get(step) ?? 0
        laps.set(step, lap + 1)
        judged.push({
          step,
          onSha: seenWith.onSha,
          round: seenWith.round,
          recheck: seenWith.recheck ?? [],
        })
        return answering(step, lap)
      },
    },
  ]
  return { actionsAt, judged }
}

const events: () => { emit: AttemptOptions['emit']; seen: AttemptEvent[] } = () => {
  const seen: AttemptEvent[] = []
  return { emit: (event) => void seen.push(event), seen }
}

/** One refusing action, at the one refusing step that takes a `run:` today. */
const installFails = (evidence = 'pnpm install exited 1') => ({
  recipe: recipeWith({ prepared: [{ name: 'install', run: 'pnpm install' }] }),
  at: { prepared: [canned('install', { verdict: 'failed', evidence, findings: [] })] },
})

/**
 * An `implement` body that reports 0058 §3c's question rather than passing.
 *
 * `ending: "asked"` and no `because` since `#296`: the value the workflow branched
 * on is the discriminant now, so a body that spelled the token wrongly does not
 * compile where it used to route to nowhere.
 */
const asked =
  (detail: string): StepBody<Step> =>
  () =>
    Effect.succeed({
      ending: 'asked',
      at: null,
      detail,
    })

// -------------------------------------------------------------- the shape ----

describe('the ten steps are the vocabulary, and here they are data', () => {
  it('is ten, in the order the pass reaches them', () => {
    expect(ATTEMPT.map((s) => s.step)).toEqual([...STEPS])
    expect(ATTEMPT).toHaveLength(10)
  })

  /**
   * 0058 §2: the workflow fixes which steps may refuse, and a plugin may not
   * change it. The list and the rows are derived from one another here, so the
   * failure where they disagree cannot happen.
   */
  it('lets exactly prepared, build, proposed and merge refuse', () => {
    expect(ATTEMPT.filter((s) => s.refuses).map((s) => s.step)).toEqual(['prepared', 'build', 'proposed', 'merge'])
    expect([...REFUSING_STEPS]).toEqual(['prepared', 'build', 'proposed', 'merge'])
  })

  /** 0058 §3: `proposed` is the only step that routes. */
  it('lets proposed alone route', () => {
    expect(ATTEMPT.filter((s) => s.routes).map((s) => s.step)).toEqual(['proposed'])
  })

  /** `end`'s three kinds run for effect and never reach the `Action` interface. */
  it('says end alone runs effects rather than verdicts', () => {
    expect(ATTEMPT.filter((s) => s.plugins === 'effects').map((s) => s.step)).toEqual(['end'])
    expect(ATTEMPT.find((s) => s.step === 'end')?.refuses).toBe(false)
  })
})

// ------------------------------------------------------- an empty step ----

describe('the file may omit a step; the resolved recipe may not', () => {
  /** 0061 §5, and `StepMap`'s defaults are the mechanism that ADR names. */
  it('resolves a recipe that says nothing to ten empty steps', () => {
    const steps = StepMap.parse({})
    expect(Object.keys(steps).sort()).toEqual([...STEPS].sort())
    expect(Object.values(steps)).toEqual(STEPS.map(() => []))
  })

  it('carries on through every one of them, and reports the nine the walk runs', async () => {
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toBeNull()
    expect(result.unanswered).toBe(false)
    expect(result.routes).toEqual([])
    // `claim` ran before this walk started (`claimStep`), so the walk itself
    // is `admit` through `end` — nine entries, not ten.
    expect(result.steps.map((s) => s.step)).toEqual(STEPS.filter((s) => s !== 'claim'))
    expect(result.steps.every((s) => s.ending.ending === 'passed')).toBe(true)
    // Nine times out of ten the loop meets `[]`, and an empty step is a pass.
    expect(seen.map((s) => s.step)).toEqual(STEPS.filter((s) => s !== 'claim'))
    // Nobody declared a `merge:` lane, so nothing actually landed — and `end`
    // says so rather than reading a silent walk-through as a landing
    // (`#463`): this is the one behaviour this ticket changes rather than
    // preserves (the design's own *the last row of the table*).
    expect(result.end).toEqual({ _tag: 'Requeued', cause: { _tag: 'NeverStarted', scope: 'work-item' } })
    expect(outcomeOf(result.end)).toBe('failed')
  })
})

describe('a step that was configured is never skipped', () => {
  /**
   * `#61`'s failure, which is what the ticket's *watch out* is about: four of
   * `end`'s six cells were declarable, drawn, and silently dropped by a
   * `continue`. There is no `continue` past a step in `run-attempt.ts`, and this is
   * what fails if one arrives.
   */
  it('hands every declared action to the step it was declared at', async () => {
    const recipe = recipeWith({
      prepared: [{ name: 'install', run: 'pnpm install' }],
      proposed: [{ name: 'build', run: 'pnpm test' }],
      // The lane, because a written `merge:` must carry one (`#270`) — and
      // it is what a real one looks like: the checks, then the thing that lands.
      merge: [
        { name: 'verify', run: 'pnpm typecheck' },
        { name: 'land it', merge: { strategy: 'merge-commit' } },
      ],
      end: [{ name: 'close it', close: true }],
    })
    const { bodies, seen } = watching()
    const { actionsAt, ran } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(result.stopped).toBeNull()
    // The eight steps `runAttempt` itself hands to `actionsAt` — `claim` ran
    // before this walk started (`claimStep`) — each with what it declared,
    // except `admit` and `implement`: this recipe declares nothing at
    // either, so each gets the fixture's own stand-in for `defaultsAt`'s cut
    // and commit rather than an empty step (`#469`).
    expect(ran).toEqual([
      { step: 'admit', actions: ['cut the branch'] },
      { step: 'prepared', actions: ['install'] },
      { step: 'design', actions: [] },
      { step: 'implement', actions: ['write the change'] },
      { step: 'build', actions: [] },
      { step: 'review', actions: [] },
      { step: 'proposed', actions: ['build'] },
      { step: 'merge', actions: ['verify', 'land it'] },
    ])
    // And `end`'s effects reach `end`'s body, which is the only thing that can
    // carry them out — the loop does not run them as actions.
    expect(seen.at(-1)).toMatchObject({ step: 'end', actions: ['close it'] })
  })

  /**
   * And the action is *run*, not merely built. `runActionPipeline` is what runs
   * it — the loop calls it and does not reimplement it — so the proof is the
   * action's own `run` having been entered, and the three events the pipeline
   * emits for it arriving on the caller's `emit` untouched.
   */
  it('runs the declared action rather than only building it', async () => {
    const recipe = recipeWith({ prepared: [{ name: 'install', run: 'pnpm install' }] })
    const { bodies } = watching()
    let entered = 0
    const { actionsAt } = watchingActions({
      // `admit` and `implement` emptied out too: nothing is declared at
      // either, so each would otherwise get the fixture's stand-in for
      // `defaultsAt`'s default action (`#469`) — this test isolates
      // `install`'s own three.
      admit: [],
      implement: [],
      prepared: [
        {
          name: 'install',
          kind: 'run',
          yields: 'verdict',
          run: async () => {
            entered += 1
            return PASSED
          },
        },
      ],
    })
    const { emit, seen } = events()

    await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(entered).toBe(1)
    // **Only one action ever ran**, which is what this test is about — not
    // how many events that bought. `StepStarted`/`StepEnded` are written once
    // per *step* since #502, whichever steps the walk visits, not once per
    // declared action: the eight steps `admit` through `merge` each write the
    // pair whether or not anything was declared there, so sixteen events say
    // the same thing `entered === 1` does, at a different level.
    expect(seen.filter((e) => e.type === 'StepEnded')).toHaveLength(8)
  })
})

// ------------------------------------------------------------- a refusal ----

describe('four steps may refuse, and the other six may not', () => {
  it('is the type rather than a comment', () => {
    const cannotRefuse: StepBody<'claim'> = () =>
      // @ts-expect-error `claim` is not one of the four (0058 §2), so `refused` is
      // subtracted from what its body may hand back. If this stops being an error,
      // `EndingAt` has stopped saying the thing the type exists to say.
      Effect.succeed({
        ending: 'refused',
        because: 'action-refused',
        at: null,
        detail: 'nope',
      })
    // And one of the four compiles with no cast at all.
    const mayRefuse: StepBody<'prepared'> = () =>
      Effect.succeed({
        ending: 'refused',
        because: 'action-refused',
        at: 'install',
        detail: 'pnpm install exited 1',
      })

    expect(cannotRefuse).toBeTypeOf('function')
    expect(mayRefuse).toBeTypeOf('function')
  })

  /** 0058 §3: and the same type says only `proposed` may route. */
  it('says only proposed may route, in the type too', () => {
    const cannotRoute: StepBody<'merge'> = () =>
      // @ts-expect-error `routed` is `proposed`'s alone, because `waiting` has
      // exactly one way in and it is the router's to choose.
      Effect.succeed({
        ending: 'routed',
        to: 'implement',
        why: 'the base moved',
      })
    const mayRoute: StepBody<'proposed'> = () =>
      Effect.succeed({
        ending: 'routed',
        to: 'implement',
        why: 'the base moved',
      })

    expect(cannotRoute).toBeTypeOf('function')
    expect(mayRoute).toBeTypeOf('function')
  })

  /**
   * The runtime half, because a body read out of `StepBodies[Step]` has been
   * widened to the union and the compiler has stopped looking. It is not
   * downgraded to a refusal anybody acts on: a refusal buys a fix round, holds
   * the item and may reach a person, and none of that may be spent on one
   * nothing meant.
   *
   * The assertion throws, and the loop reports the throw as the step's ending
   * rather than letting it out — because an exception escaping `runAttempt` takes
   * `end` with it, and an item whose pass vanished carries no terminal outcome
   * at all. The words are on `detail`, where a person reads them.
   */
  it("reports a body's refusal at a step that may not refuse, and still reaches end", async () => {
    // `admit`, not `claim`: `claim` runs before this walk starts now (`#463`,
    // `claimStep`), so it is no longer one of the steps `runAttempt` can be
    // handed a misbehaving body for — `admit` makes the same point and stays
    // inside the walk this file is testing.
    const { bodies, seen } = watching({
      admit: () => Effect.succeed({ ending: 'refused', because: 'action-refused', at: null, detail: 'nope' } as never),
    })
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toMatchObject({
      step: 'admit',
      ending: {
        ending: 'did-not-finish',
        because: 'threw',
        detail: expect.stringContaining(
          'the `admit` step refused, and only prepared, build, proposed, merge may refuse',
        ),
      },
    })
    // No fix round bought — and `end` reached, with an outcome for the item.
    expect(seen.at(-1)?.step).toBe('end')
    expect(outcomeOf(result.end)).toBe('blocked')
  })

  /** And the same for a body that tries to route from somewhere else. */
  it("reports a body's route at a step that may not route", async () => {
    const { bodies } = watching({
      merge: () => Effect.succeed({ ending: 'routed', to: 'implement', why: 'the base moved' } as never),
    })
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toMatchObject({
      step: 'merge',
      ending: {
        ending: 'did-not-finish',
        because: 'threw',
        detail: expect.stringContaining(
          'the `merge` step routed the attempt to `implement`, and no body may route any more',
        ),
      },
    })
  })

  /**
   * 0058 §2 from the plugin's side, and the case that makes the check above a
   * body's alone. `actionsAt` is the caller's seam and the pass does no kind
   * check of its own — which is why this test hands one in at `implement` though
   * no plugin declares itself there.
   *
   * A plugin saying no at a step the workflow does not let refuse is an ordinary
   * verdict and not a programming error. Reported as `did-not-finish`, which buys
   * no fix round (0057) on its own — the step's own ending stands either way.
   *
   * **`yields: 'commit'`, not `'verdict'`** (`#467`): 0120 §1's legality table
   * has no `verdict`-yielding action at `implement` at all — `nextOf` throws
   * `a verdict refusal cannot happen at implement` rather than silently
   * misreading one — so a realistic stand-in for *something declared at
   * `implement` refuses* is a failing commit-yielding one instead, same kind
   * `committedSomething` answers with when it succeeds.
   *
   * **Since `#472` this does route**: a `commit`-yielding `NotDone` is
   * `setupRefused`'s to answer regardless of step (it always was, even before
   * this ticket), and `setupRefused` is one of the seven that now proposes
   * rather than waiting directly. `bornAtOrAfterImplement('implement')` is
   * true, so `implement` is on offer beside `restart` — but with no judge
   * declared, nothing is chosen, and the pass rests exactly where it did
   * before: no round bought, same person.
   */
  it("reads a plugin's failed verdict at one of the five as did-not-finish", async () => {
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      implement: [
        {
          name: 'a check of its own',
          kind: 'agent',
          yields: 'commit',
          run: async () => ({ verdict: 'failed', evidence: 'no diff', findings: [] }),
        },
      ],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toEqual({
      step: 'implement',
      ending: {
        ending: 'did-not-finish',
        because: 'action-refused',
        at: 'a check of its own',
        detail: 'no diff',
      },
    })
    // Everything the action said is kept: the router's whole job is reading it.
    expect(result.steps.find((s) => s.step === 'implement')?.results).toHaveLength(1)
    // Routed, but no round was bought for it: nothing chose `implement` off
    // the offer, because no judge is declared.
    expect(result.routes).toMatchObject([{ from: 'implement', to: 'waiting' }])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'SetupRefused', from: 'implement' } },
    })
  })

  /**
   * **And `review` is the sixth, which does not report it at all** — 0058 §3, *a
   * reviewer returns findings with a severity and no verdict*, and `#254`'s *review
   * returns findings and judges nothing*. A cold reviewer finding a blocker returns
   * `failed` exactly as it does at `proposed` today; the **step** passes carrying
   * the findings, and the judgement is made one step later, where there is a round
   * to buy with it.
   *
   * Nothing is dropped and nothing is quiet: the action's own verdict is still on
   * `results`, and it is what a `proposed` reads to know there is a `findings`
   * direction to judge at all.
   */
  it('reads the same verdict at `review` as findings and not a verdict', async () => {
    const finding: ActionFinding = {
      file: 'packages/conductor/src/run-attempt.ts',
      line: 1,
      claim: 'a blocker',
      failureScenario: 'it does the wrong thing',
      severity: 'blocker',
    }
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      review: [
        canned('cold reviewer', { verdict: 'failed', evidence: 'a blocker in run-attempt.ts', findings: [finding] }),
      ],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    const reviewed = result.steps.find((s) => s.step === 'review')
    expect(reviewed?.ending).toEqual({ ending: 'passed' })
    expect(reviewed?.results).toEqual([
      { action: 'cold reviewer', verdict: 'failed', evidence: 'a blocker in run-attempt.ts', findings: [finding] },
    ])
    // Nothing refused, so nothing stopped the pass. `review`'s own `StepFailed`
    // reaches `nextOf` as a `Propose{ReviewFindings}` right there (0120 §2),
    // and the router finds no judge for `findings` (no declared one, no
    // built-in) — `NotAsked`, a `WaitOnPerson` end with `stopped` still null.
    // `merge` is never reached: the route is taken the moment `review`
    // reports, not after a walk through every later step.
    expect(result.stopped).toBeNull()
    expect(result.end._tag).toBe('WaitOnPerson')
    expect(result.steps.map((s) => s.step)).toEqual(STEPS.filter((s) => s !== 'merge' && s !== 'claim'))
  })

  /** And at one of the four the same verdict is a refusal, with all it buys. */
  it('reads the same verdict at one of the four as a refusal', async () => {
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      build: [canned('cold reviewer', { verdict: 'failed', evidence: 'a blocker in run-attempt.ts', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped?.ending).toEqual({
      ending: 'refused',
      because: 'action-refused',
      at: 'cold reviewer',
      detail: 'a blocker in run-attempt.ts',
    })
  })

  /** 0058 §3c: which step, what refused, and a machine-readable reason. */
  it('reports the step, what refused and a reason', async () => {
    const { recipe, at } = installFails()
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions(at)
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(result.stopped).toEqual({
      step: 'prepared',
      ending: {
        ending: 'refused',
        because: 'action-refused',
        at: 'install',
        detail: 'pnpm install exited 1',
      },
    })
    // The step's own body never ran: its plugins ended the step. **Nor does
    // `proposed`'s**, even though the refusal routes since `#472` —
    // `routeProposal` builds the routing visit directly rather than through a
    // second call to `proposed`'s own body, so `seen` (body calls alone)
    // stays `['admit', 'end']` either way — `claim` ran before this walk
    // started.
    expect(seen.map((s) => s.step)).toEqual(['admit', 'end'])
  })

  /**
   * **`prepared`'s own refusal routes, but never to `implement`** (`#472`,
   * 0120 §2's variant table). No agent has run, so there is no diff and no
   * judge could choose *the lines* over *the approach* about one; `onOffer`
   * already said so by leaving `implement` off `prepared`'s own offer
   * (`AFTER_AN_AGENT`, `bornAtOrAfterImplement('prepared')` is false), and
   * `nextOf` answers `Propose` regardless — the routing visit happens, the
   * body never runs for it (`seen` stays untouched), and with no judge
   * declared the pass rests exactly where it did before this ticket.
   */
  it('routes a refusal at prepared, but never offers it `implement`', async () => {
    const { recipe, at } = installFails()
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions(at)
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(result.steps.map((s) => s.step)).toContain('proposed')
    expect(result.routes).toMatchObject([{ from: 'prepared', to: 'waiting' }])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'SetupRefused', from: 'prepared' } },
    })
    expect(seen.some((s) => s.step === 'proposed')).toBe(false)
  })
})

describe('a refusal reports what the action that refused said', () => {
  /**
   * **The trap this block used to document twice is now refused before any
   * pass runs.** A refusal is reported by looking an action's evidence up by
   * *name*, and nothing made that name unique within a step — so a lookup
   * returned whichever action was declared first, and *refused at `check` —
   * tests green* could be a refusal reporting the wrong action's evidence
   * without anybody noticing. `actionsAt` now refuses two actions of one name
   * within a step when the recipe resolves (0110 §9, `#499`), so the
   * ambiguous recipe this block used to build to prove the point can no
   * longer reach `recipeWith`, let alone `runAttempt`.
   */
  it('refuses a recipe naming the same action twice in one step', () => {
    expect(() =>
      recipeWith({
        proposed: [
          { name: 'check', run: 'pnpm test' },
          { name: 'check', run: 'pnpm typecheck' },
        ],
      }),
    ).toThrow(/already names an action/)
  })
})

// ---------------------------------------------------------- to the router ----

describe('every step that does not pass arrives at proposed', () => {
  /**
   * 0058 §3b's second drawing, and the property it exists for: **`proposed` is
   * the only step that routes, so every loop passes through the workflow check
   * and no loop is unbounded.** A pass that breaks straight to `end` on a
   * refusal cannot buy a fix round at all, and leaves a `proposed` body written
   * later as a router nothing can call.
   */
  it('takes a refusal to the router, carrying its reason', async () => {
    // `build`, not `prepared`: a red build is still one of the seven
    // `nextOf` answers `Propose` for (`#467`) — `prepared`'s own refusal is
    // the one of the seven this ticket takes off the drawing, proved in its
    // own test above rather than here.
    const recipe = recipeWith({ build: [{ name: 'tests', run: 'pnpm test' }] })
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      build: [canned('tests', { verdict: 'failed', evidence: '3 failing', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    // What happened arrived intact (0058 §3c) — the step, what refused, and
    // why — read off `steps` itself, since routing no longer calls
    // `proposed`'s own body to see it (`#462`).
    const build = result.steps.find((s) => s.step === 'build')
    expect(build?.ending).toMatchObject({
      ending: 'refused',
      because: 'action-refused',
      at: 'tests',
      detail: '3 failing',
    })
    expect(build?.results).toEqual([{ action: 'tests', verdict: 'failed', evidence: '3 failing', findings: [] }])
    // `proposed` is visited for the routing, and the visit is in `steps`.
    expect(result.steps.map((s) => s.step)).toEqual([
      'admit',
      'prepared',
      'design',
      'implement',
      'build',
      'proposed',
      'end',
    ])
    // No round to spend (the default ceilings are `NOTHING_SPARE`), so
    // nothing but a person was ever on offer — and no ceiling stood between
    // the route taken and the one candidate the offer excluded (`RouteTaken`,
    // `#271`).
    expect(result.routes).toMatchObject([
      {
        from: 'build',
        chose: 'waiting',
        to: 'waiting',
        why: 'nothing but a person was on offer (`fix-lines` — `refusalFixes` is spent)',
        ceiling: null,
      },
    ])
  })

  /** And `needs-input` arrives too, which is the half that is not a refusal. */
  it('takes a needs-input to the router without buying a round', async () => {
    const { bodies } = watching({
      implement: asked('which of the two `base` values did you mean?'),
    })
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })

    // 0108 §22: nothing is on offer but a person — no judge decides in their place — and no round is bought.
    expect(result.routes).toMatchObject([{ from: 'implement', chose: 'waiting', to: 'waiting', ceiling: null }])
    expect(result.stopped).toMatchObject({
      step: 'implement',
      ending: { ending: 'asked' },
    })
    expect(result.end._tag).toBe('WaitOnPerson')
  })

  /**
   * **And the other half of that sentence, at `design`** — *or that step again
   * with "state your assumption"* (0058 §3c, `#294`).
   *
   * The line above proves the arrival and the person; this proves the round, and
   * it is the half that is worth nothing without the last assertion. A judge that
   * answers `design` buys an agent, and an agent dispatched with no memory of
   * asking reads the same ticket, finds the same gap and asks the same thing: one
   * round spent and a person at the end of it anyway. So the question travels —
   * `sentBackTo` reduces it off this pass's own visits and the pipeline puts it on
   * the context, where `createDraftAction` reads it into the prompt.
   *
   * The asking is an **action** rather than a body, because that is where it comes
   * from: `design`'s body is `{ ending: "passed" }` and always was, and the token
   * is its plugin's.
   */
  it('holds a design question for a person, and never sends it back to `design`', async () => {
    const question = 'the ticket asks for two incompatible things and does not say which wins'
    /** What each `design` dispatch was told about why it is running. */
    const told: (ActionContext['again'] | undefined)[] = []
    let lap = 0
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step !== 'design'
        ? actions.length > 0
          ? actions.map((a) => defaultFor(step, a))
          : undeclaredDefault(step)
        : [
            {
              name: 'draft',
              kind: 'agent',
              yields: 'design',
              run: async (seenWith) => {
                told.push(seenWith.again)
                lap += 1
                return lap === 1
                  ? {
                      verdict: 'did-not-finish',
                      because: NEEDS_INPUT,
                      evidence: question,
                      findings: [],
                    }
                  : {
                      verdict: 'passed',
                      evidence: 'designed on the first reading',
                      findings: [],
                      document: 'assume the first reading',
                    }
              },
            },
          ]
    const { bodies } = watching()
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({ design: [{ name: 'draft', agent: 'claude-code', prompt: 'shape' }] }),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })

    // The question goes to a person and the pass stops there (0108 §22): `design` is never run again on a stated
    // assumption, so the agent never decides in the person's place.
    expect(result.routes).toMatchObject([{ from: 'design', chose: 'waiting', to: 'waiting', ceiling: null }])
    expect(told).toEqual([null])
    expect(result.stopped).toMatchObject({ step: 'design', ending: { ending: 'asked' } })
    expect(result.end._tag).toBe('WaitOnPerson')
  })

  // ------------------------------------------ what crosses design → implement ----

  /**
   * **`#297`, and the decision is *both*** — the document and the locator
   * (0066 §3, and `TheDesign` in `@lingtai/actions` is where the paragraph is).
   *
   * These four are the contract and not the plumbing: no plugin writes a
   * locator yet, so what is asserted here is what the *first* one will meet.
   * The actions are hand-built for exactly that reason — a canned
   * `ActionResult` is the only thing in the tree that can return one today.
   */
  describe("what design's ending carries to implement", () => {
    /**
     * `proposed` passes rather than routing to a person, so the walk is the
     * ordinary one and `implement` is genuinely reached. The default body in
     * `watching` sends every pass to `waiting`, which is right for the router's
     * own tests and says nothing here.
     */
    const THROUGH: StepBody<Step> = () => Effect.succeed({ ending: 'passed' })

    /** A recipe with a drafting agent at `design`, and one more to keep beside it. */
    const declaring = (names: readonly string[]) =>
      recipeWith({
        design: names.map((name) => ({ name, agent: 'claude-code', prompt: 'shape' })),
      })

    /**
     * Runs a pass whose `design` returns `results` and whose `implement` records
     * the design it was handed — which is the only place this is observable,
     * because `ActionContext` is where `runStep` puts it.
     */
    async function handedToImplement(results: readonly ActionResult[]) {
      const seen: (ActionContext['design'] | undefined)[] = []
      const { bodies } = watching({ proposed: THROUGH })
      const { actionsAt } = watchingActions({
        design: results.map((result, i) => drafted(`draft ${i}`, result)),
        implement: [
          {
            name: 'write it',
            kind: 'agent',
            yields: 'commit',
            run: async (context) => {
              seen.push(context.design)
              return { ...PASSED, head: COMMITTED }
            },
          },
        ],
        // A real `merge:` lane, so the pass lands for real rather than
        // reading a silent walk-through as a landing (`#463`).
        merge: [lands('land it')],
      })
      const { emit } = events()
      const result = await runAttempt({
        recipe: declaring(results.map((_, i) => `draft ${i}`)),
        context,
        emit,
        bodies,
        actionsAt,
      })
      return { result, handed: seen[0] }
    }

    /**
     * **Both travel, and this is the whole of the ticket's first question.**
     *
     * The document because 0066 §2 depends on it — a cheaper `implement` is only
     * possible if the job is smaller, and the document is what makes it smaller
     * — and the locator beside it because §3 buys one and a fact dropped one step
     * before the only step that could use it is a fact worth nothing.
     */
    it('hands implement the document and the locator', async () => {
      const { result, handed } = await handedToImplement([
        {
          verdict: 'passed',
          evidence: 'wrote a 2.4 kB design to `doc/design/x.md`',
          findings: [],
          document: '## The shape\n\nSix bodies.',
          locator: 'doc/design/x.md',
        },
      ])

      expect(handed).toEqual({ document: '## The shape\n\nSix bodies.', locator: 'doc/design/x.md' })
      expect(outcomeOf(result.end)).toBe('landed')
    })

    /**
     * **The three facts stay three** (`WroteTheDesign`). Absent is *nothing at
     * this step drafted*, `{ document: "" }` is *the agent answered that this
     * change needs none*, and a locator beside a document is *and here is where
     * it was kept*. The key carries the first distinction and the value the
     * second, which is the rule `ActionResult.document` already had.
     */
    it('keeps drafted-nothing, drafted-empty and drafted-and-kept apart', async () => {
      const ending = async (results: readonly ActionResult[]) =>
        (await handedToImplement(results)).result.steps.find((visit) => visit.step === 'design')?.ending

      // Nothing declared runs nothing, and the ending says so by saying nothing.
      expect(await ending([])).toEqual({ ending: 'passed' })
      expect(await ending([{ verdict: 'passed', evidence: 'none needed', findings: [], document: '' }])).toEqual({
        ending: 'passed',
        design: { document: '' },
      })
      expect(
        await ending([
          { verdict: 'passed', evidence: 'kept it', findings: [], document: 'x', locator: 'doc/design/x.md' },
        ]),
      ).toEqual({ ending: 'passed', design: { document: 'x', locator: 'doc/design/x.md' } })
    })

    /**
     * **A locator is read off the result its document came from, and off no
     * other one.** One action makes both (0066 §3), so a pass that paired the
     * last locator anybody said with the last document anybody wrote would be
     * pointing `implement` at a copy of something else — and it would be this
     * file deciding which document a location belongs to, which is `run-attempt.ts`
     * understanding locators one step before 0066 §4 says it must not.
     */
    it('ignores a locator from an action that wrote no document', async () => {
      const { handed } = await handedToImplement([
        { verdict: 'passed', evidence: 'drafted', findings: [], document: 'the shape', locator: 'doc/design/x.md' },
        { verdict: 'passed', evidence: 'filed a copy', findings: [], locator: 'https://confluence/…/99' },
      ])

      expect(handed).toEqual({ document: 'the shape', locator: 'doc/design/x.md' })
    })

    /**
     * **The ticket's *watch out*, and the answer is that it is not a failure.**
     *
     * A `confluence:` locator and an `implement` that can only read files: the
     * plugin does not recognise the string, works from `document` — which is
     * there either way — and the pass lands. So the two halves are independent
     * by construction, there is nothing for a recipe to pair, and nothing to
     * refuse at resolve time. That is what carrying *both* buys, and the price
     * is on `TheDesign`: two copies of one document and nothing that notices
     * when they differ.
     */
    it('lands when implement cannot read the locator, because it reads the document', async () => {
      const read: string[] = []
      const { bodies } = watching({ proposed: THROUGH })
      const { actionsAt } = watchingActions({
        design: [
          drafted('draft', {
            verdict: 'passed',
            evidence: 'wrote it to the wiki',
            findings: [],
            document: '## The shape',
            locator: 'https://confluence.example/pages/99',
          }),
        ],
        implement: [
          {
            name: 'write it',
            kind: 'agent',
            yields: 'commit',
            run: async (seenWith) => {
              // A file-reading plugin: it knows repository paths and nothing else.
              const locator = seenWith.design?.locator ?? ''
              read.push(locator.startsWith('http') ? (seenWith.design?.document ?? '') : `read ${locator}`)
              return { ...PASSED, head: COMMITTED }
            },
          },
        ],
        // A real `merge:` lane, so the pass lands for real rather than
        // reading a silent walk-through as a landing (`#463`).
        merge: [lands('land it')],
      })
      const { emit } = events()

      const result = await runAttempt({
        recipe: declaring(['draft']),
        context,
        emit,
        bodies,
        actionsAt,
      })

      expect(read).toEqual(['## The shape'])
      expect(result.stopped).toBeNull()
      expect(outcomeOf(result.end)).toBe('landed')
    })

    /**
     * **And nothing behaves differently for a recipe that declares no `design:`**
     * (0065 §4), which is the property the whole of `#297` had to keep: the step
     * runs nothing, its ending carries no key, and `implement` is handed
     * `NO_DESIGN` — one brief with the agent that answered *this change needs
     * none*, because the ticket is what it works from either way (0058 §3).
     */
    it('hands implement NO_DESIGN where no design is declared', async () => {
      const seen: (ActionContext['design'] | undefined)[] = []
      const { bodies } = watching({ proposed: THROUGH })
      const { actionsAt } = watchingActions({
        implement: [
          {
            name: 'write it',
            kind: 'agent',
            yields: 'commit',
            run: async (seenWith) => {
              seen.push(seenWith.design)
              return { ...PASSED, head: COMMITTED }
            },
          },
        ],
        // A real `merge:` lane, so the pass lands for real rather than
        // reading a silent walk-through as a landing (`#463`).
        merge: [lands('land it')],
      })
      const { emit } = events()

      const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

      expect(seen[0]).toEqual(NO_DESIGN)
      expect(seen[0]?.locator).toBeUndefined()
      expect(result.steps.find((visit) => visit.step === 'design')?.ending).toEqual({ ending: 'passed' })
      expect(outcomeOf(result.end)).toBe('landed')
    })
  })

  /**
   * Its plugins are not re-run on the way back. They are verdicts about a diff
   * and the step that arrived did not pass, so there is no new diff to inspect —
   * and a declared `human:` approval must not reach a person once per round.
   */
  it("runs the router without re-running proposed's own inspection", async () => {
    // `build`, not `prepared`: a red build still arrives at `proposed`
    // (`#467`), and this test is about what that arrival does *not* re-run.
    const recipe = recipeWith({
      build: [{ name: 'tests', run: 'pnpm test' }],
      proposed: [{ name: 'sign off', human: 'ship it?' }],
    })
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      build: [canned('tests', { verdict: 'failed', evidence: '3 failing', findings: [] })],
      proposed: [canned('sign off', { verdict: 'needs-approval', evidence: 'ship it?', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    // `build` refused before the spine ever reached `proposed`'s own
    // inspection, so the declared `human:` action was never built and nobody
    // was asked twice.
    expect(ran.map((r) => r.step)).toEqual(['admit', 'prepared', 'design', 'implement', 'build'])
    expect(result.steps.find((s) => s.step === 'proposed')?.results).toEqual([])
    expect(result.end._tag).toBe('WaitOnPerson')
  })

  /**
   * **A `review` whose answer could not be read never runs `proposed`'s own
   * declared `human:`** (`#472`, reversing `#467`'s own rule here). Before
   * this ticket, `review`'s own `AnswerUnreadable` was carried forward as a
   * pending flag (`pendingUnreadableReview`, `db205f85`) so that the walk
   * reached `proposed` as an ordinary spine visit and ran its declared
   * plugins before routing. `nextOf` answers `Propose{AnswerUnreadable}`
   * directly now, exactly as it does for the other six, so `routeProposal`
   * builds the routing visit itself (`#462`) without ever calling `proposed`'s
   * own body — the same shape `build`'s refusal above already had. A sign-off
   * is for something about to land, and nothing is about to land here (see
   * 0120 §2's own note on this reversal); the routed `AnswerUnreadable`
   * still reaches a person, just through the router's own floor rather than
   * the declared gate.
   */
  it("does not run proposed's own declared human: when review's own answer could not be read", async () => {
    const recipe = recipeWith({
      review: [{ name: 'cold review', agent: 'claude-code', prompt: '' }],
      proposed: [{ name: 'sign off', human: 'ship it?' }],
    })
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      review: [canned('cold review', { verdict: 'failed', evidence: 'garbled', findings: [], unreadable: true })],
      // `yields: 'signoff'`, not `canned`'s `'verdict'` — a real `human:`
      // action (`createHumanAction`) is what this stands in for, and
      // `nextOf` reads a `needs-approval` verdict differently by yield
      // (`SignoffRequired` vs. `CheckRefused`, `adapters.ts:215-220`).
      proposed: [
        {
          name: 'sign off',
          kind: 'human',
          yields: 'signoff',
          run: async () => ({ verdict: 'needs-approval', evidence: 'ship it?', findings: [] }),
        },
      ],
    })
    const { emit } = events()

    const result = await walkOnTestClock({ recipe, context, emit, bodies, actionsAt })

    expect(ran.some((r) => r.step === 'proposed')).toBe(false)
    expect(result.steps.find((s) => s.step === 'proposed')?.results).toEqual([])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'AnswerUnreadable' } },
    })
  })

  /**
   * **The ticket's own seven, each checked the same way**: a `proposed:` that
   * declares a `human:` sign-off, no `judge:` for the direction the fall-short
   * routes under, and the assertion that the sign-off is never built — the
   * routing visit `routeProposal` records is never a second call to
   * `proposed`'s own body (`#462`), whatever answered the router.
   */
  it("does not run proposed's own declared human: for a setup refusal", async () => {
    const recipe = recipeWith({
      prepared: [{ name: 'install', run: 'pnpm install' }],
      proposed: [{ name: 'sign off', human: 'ship it?' }],
    })
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      prepared: [canned('install', { verdict: 'failed', evidence: 'pnpm install exited 1', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(ran.some((r) => r.step === 'proposed')).toBe(false)
    expect(result.steps.find((s) => s.step === 'proposed')?.results).toEqual([])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'SetupRefused' } },
    })
  })

  /**
   * **Unlike the others, `proposed` is already on the spine before `merge`
   * refuses** — every pass that gets this far visits it once on the way
   * through, trivially (0120 §3's own note). What this checks is that the
   * routing visit `merge`'s own `CheckRefused` takes afterwards is a second,
   * distinct entry in `result.steps` rather than a second call to the
   * declared `human:` — `ran` still has exactly one `proposed` entry.
   */
  it("does not run proposed's own declared human: a second time for a check before the merge lane", async () => {
    const recipe = recipeWith({
      merge: [
        { name: 'check', run: 'true' },
        { name: 'land the branch', merge: { strategy: 'merge-commit' } },
      ],
      proposed: [{ name: 'sign off', human: 'ship it?' }],
    })
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      merge: [canned('check', { verdict: 'failed', evidence: 'looks risky', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(ran.filter((r) => r.step === 'proposed')).toHaveLength(1)
    expect(result.steps.filter((s) => s.step === 'proposed').map((s) => s.ending.ending)).toEqual(['passed', 'routed'])
    expect(result.steps.filter((s) => s.step === 'proposed').at(-1)?.results).toEqual([])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'CheckRefused' } },
    })
  })

  it("does not run proposed's own declared human: for an implementer that produced nothing", async () => {
    const recipe = recipeWith({ proposed: [{ name: 'sign off', human: 'ship it?' }] })
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      implement: [declaredOutcome('write the change', { _tag: 'AgentFailed', why: 'no outcome' })],
    })
    const { emit } = events()

    // The redos are spent, so the wait stands for a person (an unspent one would redo it by rule).
    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      from: { step: 'implement', waive: undefined, stepRedosSpent: 3 },
    } as unknown as AttemptOptions)

    expect(ran.some((r) => r.step === 'proposed')).toBe(false)
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'AgentCrashed', step: 'implement' },
    })
  })

  /**
   * **`FixerDisagrees` is the one of the seven that needs a round already
   * spent** — a judge declared for `findings` sends the first review's
   * blocker back to `implement`, and the second attempt commits nothing,
   * which is a declared `Disputed` with `round > 0`.
   */
  it("does not run proposed's own declared human: for a fix round that changed nothing", async () => {
    const finding: ActionFinding = {
      file: 'packages/conductor/src/run-attempt.ts',
      line: 1,
      claim: 'a blocker',
      failureScenario: 'it does the wrong thing',
      severity: 'major',
    }
    const recipe = recipeWith({ proposed: [{ name: 'sign off', human: 'ship it?' }] })
    const { bodies } = watching()
    let reviews = 0
    let implements_ = 0
    // Only `review` and `implement` are stubbed for the two-round shape this
    // test needs; every other step — `proposed` included — builds its real
    // declared actions the way `watchingActions` does, so a regression that
    // made `routeProposal` run `proposed`'s body directly would show up here
    // exactly as it would in the other six.
    const ran: { step: Step; actions: readonly string[] }[] = []
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) => {
      const built =
        step === 'review'
          ? [
              canned('cold reviewer', {
                verdict: reviews === 0 ? 'failed' : 'passed',
                evidence: 'read the diff',
                findings: reviews++ === 0 ? [finding] : [],
              }),
            ]
          : step === 'implement'
            ? [
                implements_++ === 0
                  ? committedSomething('write the change', COMMITTED)
                  : declaredOutcome('write the change', { _tag: 'Disputed', findings: [{ index: 1, why: 'no' }] }),
              ]
            : actions.map((a) => defaultFor(step, a))
      ran.push({ step, actions: built.map((a) => a.name) })
      return built
    }
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
      judge: async (on) =>
        on.when === 'findings'
          ? { next: 'implement', named: 'test', why: 'the lines, not the approach' }
          : { noJudge: true },
    })

    expect(ran.some((r) => r.step === 'proposed')).toBe(false)
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'FixerDisagrees' } },
    })
  })

  /** Same shape as the check before it: one ordinary visit, then one routing visit, never two calls to the body. */
  it("does not run proposed's own declared human: a second time for the merge lane's own refusal", async () => {
    const recipe = recipeWith({
      merge: [{ name: 'land the branch', merge: { strategy: 'merge-commit' } }],
      proposed: [{ name: 'sign off', human: 'ship it?' }],
    })
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      merge: [
        {
          name: 'land the branch',
          kind: 'merge',
          yields: 'merge',
          run: async () => ({
            verdict: 'failed',
            evidence: 'main moved under it',
            findings: [],
            because: 'dirty-base',
          }),
        },
      ],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(ran.filter((r) => r.step === 'proposed')).toHaveLength(1)
    expect(result.steps.filter((s) => s.step === 'proposed').map((s) => s.ending.ending)).toEqual(['passed', 'routed'])
    expect(result.steps.filter((s) => s.step === 'proposed').at(-1)?.results).toEqual([])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'MergeRefused', reason: 'dirty-base' } },
    })
  })

  it("does not run proposed's own declared human: for an implementer that ran out of turns", async () => {
    const recipe = recipeWith({ proposed: [{ name: 'sign off', human: 'ship it?' }] })
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      implement: [
        {
          name: 'write the change',
          kind: 'agent',
          yields: 'commit',
          run: async () => ({
            verdict: 'did-not-finish',
            evidence: 'spent all 10 turns with no commit',
            findings: [],
            interrupted: 'out-of-turns',
          }),
        },
      ],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(ran.some((r) => r.step === 'proposed')).toBe(false)
    expect(result.steps.find((s) => s.step === 'proposed')?.results).toEqual([])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'BudgetExhausted', kind: 'out-of-turns' } },
    })
  })

  /**
   * **`proposed`'s own refusal routes to itself now** (`#472`): `verdictRefusedAs`
   * reads a refusal at `proposed` as `CheckRefused` exactly as it does at
   * `merge`, and `CheckRefused` is one of the seven that always proposes, so
   * the spine visit that failed is followed by a second, routing visit to
   * `proposed` — the one place a step's own refusal is also the router's to
   * answer. With no judge declared for `check-refused`, nothing is chosen and
   * the pass rests for a person exactly as the direct `WaitOnPerson` did
   * before this ticket.
   */
  it("routes proposed's own refusal to itself, in a second visit", async () => {
    const recipe = recipeWith({ proposed: [{ name: 'tamper', run: 'true' }] })
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions({
      proposed: [canned('tamper', { verdict: 'failed', evidence: 'a watched path moved', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 3, conflictResolutions: 3, newAttempts: 3, newAttemptsSpent: 0 },
    })

    expect(result.stopped).toMatchObject({ step: 'proposed', ending: { ending: 'refused' } })
    expect(result.routes).toMatchObject([{ from: 'proposed', to: 'waiting' }])
    // Two visits to `proposed`: the spine visit that failed, and the routing
    // visit `routeProposal` takes to answer that same failure.
    expect(result.steps.filter((s) => s.step === 'proposed')).toHaveLength(2)
    expect(result.end._tag).toBe('WaitOnPerson')
    expect(seen.at(-1)?.step).toBe('end')
  })

  /**
   * **`never-ran` still does not arrive** — a quota is about the account
   * rather than the diff, and the only judge worth an agent is itself an
   * agent (0061 §3), so `requeuedNeverStarted` is not one of the seven and
   * never routes. **`needs-approval` does, since `#472`**: the yield is
   * `verdict`, so a `needs-approval` answer still clears as `Completed{refused}`
   * (`verdictResultOf`), `checkRefused` is one of the seven, and a `question
   * already put to a person` reaches a person through the router's own floor
   * now rather than directly — the step's own `held` ending stands either
   * way, so what moves is only whether a `PassRouted` sits beside it.
   */
  it('does not route a never-ran, but does route a question already put to a person', async () => {
    for (const [verdict, ending, routes] of [
      ['never-ran', 'never-ran', false],
      ['needs-approval', 'held', true],
    ] as const) {
      // The lane so the recipe resolves (`#270`); what runs is `watchingActions`'s,
      // and this list is only asked to be a legal one.
      const recipe = recipeWith({
        merge: [
          { name: 'check', run: 'true' },
          { name: 'land it', merge: { strategy: 'merge-commit' } },
        ],
      })
      const { bodies } = watching()
      const { actionsAt } = watchingActions({
        merge: [canned('check', { verdict, evidence: '…', findings: [] })],
      })
      const { emit } = events()

      const result = await runAttempt({
        recipe,
        context,
        emit,
        bodies,
        actionsAt,
        ceilings: { refusalFixes: 3, conflictResolutions: 3, newAttempts: 3, newAttemptsSpent: 0 },
      })

      expect(result.stopped).toMatchObject({ step: 'merge', ending: { ending } })
      expect(result.routes).toEqual(routes ? [expect.objectContaining({ from: 'merge' })] : [])
    }
  })

  /** A crash is not a question, so 0057 §2's *the pass stops* is the rule. */
  it('does not route a step that threw', async () => {
    const { bodies } = watching({
      implement: () =>
        Effect.sync((): never => {
          throw new Error('the agent runtime raised: ECONNRESET')
        }),
    })
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 3, conflictResolutions: 3, newAttempts: 3, newAttemptsSpent: 0 },
    })

    expect(result.stopped).toMatchObject({
      step: 'implement',
      ending: { ending: 'did-not-finish', because: 'threw' },
    })
    expect(result.routes).toEqual([])
  })
})

describe('a granted fix round', () => {
  it('runs one implement call and holds on a red build even when the recipe has spare rounds', async () => {
    let implementations = 0
    const { bodies } = watching()
    const { emit, seen } = events()
    const { actionsAt } = watchingActions({
      implement: [
        {
          ...committedSomething('fix'),
          run: async () => {
            implementations += 1
            return { ...PASSED, head: COMMITTED }
          },
        },
      ],
      build: [canned('check', { verdict: 'failed', evidence: 'still red', findings: [] })],
    })

    const result = await runAttempt({
      recipe: recipeWith({ build: [{ name: 'check', run: 'false' }] }),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 3, conflictResolutions: 3, newAttempts: 0, newAttemptsSpent: 0 },
      from: {
        step: 'implement',
        waive: [],
        roundsSpent: 1,
        grant: { why: 'human grant', asked: null, printed: { step: 'review', detail: 'fix findings' } },
      },
    })

    expect(implementations).toBe(1)
    expect(seen.filter((event) => event.type === 'StepStarted' && event.data.step === 'implement')).toMatchObject([
      { data: { round: 1 } },
    ])
    expect(result.end._tag).toBe('WaitOnPerson')
    expect(result.routes).toMatchObject([{ from: 'build', to: 'waiting' }])
  })

  it("a granted lap whose review refuses says the grant is used, once, not that the recipe's ceilings are spent (#1447)", async () => {
    const { bodies } = watching()
    const { emit } = events()
    const finding: ActionFinding = {
      file: 'packages/conductor/src/run-attempt.ts',
      line: 1,
      claim: 'a blocker',
      failureScenario: 'it does the wrong thing',
      severity: 'major',
    }
    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: watchingActions({
        review: [canned('cold reviewer', { verdict: 'failed', evidence: 'a blocker', findings: [finding] })],
      }).actionsAt,
      ceilings: { refusalFixes: 6, conflictResolutions: 3, newAttempts: 2, newAttemptsSpent: 0 },
      from: {
        step: 'review',
        waive: [],
        roundsSpent: 1,
        grant: { why: 'human grant', asked: null, printed: { step: 'review', detail: 'fix findings' } },
      },
    })

    expect(result.end._tag).toBe('WaitOnPerson')
    const why = result.routes[0]?.why ?? ''
    expect(why).toContain('`fix-lines`, `restart` — the round a person granted is used')
    expect(why.split('the round a person granted is used')).toHaveLength(2)
    expect(why).not.toContain('is spent')
  })

  it("a triage grant after two people's fix rounds still has the recipe's automatic fixes left (#1258)", async () => {
    let implementations = 0
    const { bodies } = watching()
    const { emit } = events()
    const { actionsAt } = watchingActions({
      implement: [
        {
          ...committedSomething('fix'),
          run: async () => {
            implementations += 1
            return { ...PASSED, head: COMMITTED }
          },
        },
      ],
      build: [canned('check', { verdict: 'failed', evidence: 'still red', findings: [] })],
    })

    await runAttempt({
      recipe: recipeWith({ build: [{ name: 'check', run: 'false' }] }),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 3, conflictResolutions: 3, newAttempts: 0, newAttemptsSpent: 0 },
      from: {
        step: 'implement',
        waive: [],
        // Two earlier rounds were a person's, the third is triage's own: one of three automatic fixes spent.
        roundsSpent: 3,
        personRounds: 2,
        byTriage: true,
        grant: { why: 'triage grant', asked: null, printed: { step: 'review', detail: 'fix findings' } },
      },
    })

    // The granted visit, then the fixes the allowance still offers: never held at once as `CeilingReached`.
    expect(implementations).toBeGreaterThan(1)
  })

  it('keeps the granted round cap after an intervening human approval', async () => {
    let implementations = 0
    const { bodies } = watching()
    const { emit } = events()
    const { actionsAt } = watchingActions({
      implement: [
        {
          ...committedSomething('fix'),
          run: async () => {
            implementations += 1
            return { ...PASSED, head: COMMITTED }
          },
        },
      ],
      build: [canned('check', { verdict: 'failed', evidence: 'still red', findings: [] })],
    })

    const result = await runAttempt({
      recipe: recipeWith({ build: [{ name: 'check', run: 'false' }] }),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 3, conflictResolutions: 3, newAttempts: 0, newAttemptsSpent: 0 },
      from: { step: 'build', waive: [], roundsSpent: 1, roundLimit: 1 },
    })

    expect(implementations).toBe(0)
    expect(result.end._tag).toBe('WaitOnPerson')
    expect(result.routes).toMatchObject([{ from: 'build', to: 'waiting' }])
  })

  describe('a review that refuses with a criterion and restarts left (#570)', () => {
    const finding: ActionFinding = {
      file: 'packages/conductor/src/run-attempt.ts',
      line: 1,
      claim: 'a blocker',
      failureScenario: 'it does the wrong thing',
      severity: 'major',
    }
    const refusing = () =>
      watchingActions({
        review: [canned('cold reviewer', { verdict: 'failed', evidence: 'a blocker', findings: [finding] })],
      })
    const ceilings = { refusalFixes: 3, conflictResolutions: 3, newAttempts: 2, newAttemptsSpent: 0 }

    it('ends a granted lap at a person, without asking the judge', async () => {
      let asked = 0
      const { bodies } = watching()
      const { emit } = events()
      const result = await runAttempt({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt: refusing().actionsAt,
        ceilings,
        from: {
          step: 'review',
          waive: [],
          roundsSpent: 1,
          grant: { why: 'human grant', asked: null, printed: { step: 'review', detail: 'fix findings' } },
        },
        judge: async () => {
          asked += 1
          return { next: 'claim', named: 'test', why: 'restart it' }
        },
      })

      expect(asked).toBe(0)
      expect(result.end._tag).toBe('WaitOnPerson')
    })

    it('keeps the recipe restarts on a continuation from an approval without a grant', async () => {
      const { bodies } = watching()
      const { emit } = events()
      const result = await runAttempt({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt: refusing().actionsAt,
        ceilings,
        from: { step: 'review', waive: [], roundsSpent: 1, roundLimit: 1 },
        judge: async () => ({ next: 'claim', named: 'test', why: 'restart it' }),
      })

      expect(result.end).toMatchObject({ _tag: 'Requeued', cause: { _tag: 'NewAttempt' } })
    })

    it('still restarts an ungranted pass with the same proposal', async () => {
      const { bodies } = watching()
      const { emit } = events()
      const result = await runAttempt({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt: refusing().actionsAt,
        ceilings,
        judge: async () => ({ next: 'claim', named: 'test', why: 'restart it' }),
      })

      expect(result.end).toMatchObject({ _tag: 'Requeued', cause: { _tag: 'NewAttempt' } })
    })
  })
})

describe('proposed routes on the way through as well as on the way back', () => {
  /**
   * **`review` refuses with its findings, and the step still ends `passed`**
   * (0120 §2, 0058 §3) — the findings ride on `review`'s `results`, and what
   * routes on them is `nextOf`'s own `Propose{ReviewFindings}`, read by
   * `proposed` on the way through rather than by a second visit to `review`.
   * The judge is the one place a `findings` direction is worth an agent
   * (0061 §3), so it is declared here rather than left to a built-in — there
   * is none for `findings` (`BUILT_IN_FOR`).
   */
  it('sends a change back to implement on the findings of a review that refused', async () => {
    const finding: ActionFinding = {
      file: 'packages/conductor/src/run-attempt.ts',
      line: 1,
      claim: 'a blocker',
      failureScenario: 'it does the wrong thing',
      severity: 'major',
    }
    const { bodies } = watching()
    let reviews = 0
    const actionsAt: AttemptOptions['actionsAt'] = (step) =>
      step === 'review'
        ? [
            canned('cold reviewer', {
              verdict: reviews === 0 ? 'failed' : 'passed',
              evidence: 'read the diff',
              findings: reviews++ === 0 ? [finding] : [],
            }),
          ]
        : step === 'implement'
          ? [committedSomething('write the change')]
          : // A real `merge:` lane, so the pass lands for real rather than
            // reading a silent walk-through as a landing (`#463`).
            step === 'merge'
            ? [lands('land it')]
            : []
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
      judge: async () => ({ next: 'implement', named: 'test', why: 'the lines, not the approach' }),
    })

    // The step ends `passed` both times — a review that refuses still does
    // (0058 §3) — and the pass still bought a round on the first one's
    // findings and then landed.
    expect(result.steps.filter((s) => s.step === 'review').map((s) => s.ending.ending)).toEqual(['passed', 'passed'])
    expect(result.routes).toMatchObject([
      {
        from: 'proposed',
        chose: 'implement',
        to: 'implement',
        why: 'the lines, not the approach',
        ceiling: null,
      },
    ])
    expect(result.stopped).toBeNull()
    expect(result.unanswered).toBe(false)
    expect(outcomeOf(result.end)).toBe('landed')
    expect(result.steps.map((s) => s.step)).toEqual([
      'admit',
      'prepared',
      'design',
      'implement',
      'build',
      'review',
      'proposed',
      // the round it bought on the findings
      'implement',
      'build',
      'review',
      'proposed',
      'merge',
      'end',
    ])
  })

  /** The default body lets it past, which is today's behaviour with no judge. */
  it('lets a change past on the way through when no judge is built', async () => {
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, actionsAt })

    expect(result.routes).toEqual([])
    expect(result.steps.map((s) => s.step)).toEqual(STEPS.filter((s) => s !== 'claim'))
  })
})

describe('a route back into the spine resumes there, and the loop is bounded', () => {
  /** 0058 §3b: back to `implement`, in the same worktree, and on through. */
  it('walks the spine again from where the judge sent it', async () => {
    let refusals = 0
    // Injected through `actionsAt` rather than declared in the recipe, because
    // what this exercises is the caller's seam: `runAttempt` is handed a list and
    // must run it, whoever built it. A recipe *may* declare a `run:` at `build`
    // since `a417908`, and the contract here is the same either way.
    const recipe = recipeWith({})
    const { bodies } = watching()
    const actionsAt: AttemptOptions['actionsAt'] = (step) =>
      step === 'build'
        ? [
            canned(
              'tests',
              // Red the first time, green the second: one round buys the fix.
              refusals++ === 0 ? { verdict: 'failed', evidence: '3 failing', findings: [] } : PASSED,
            ),
          ]
        : step === 'implement'
          ? [committedSomething('write the change')]
          : []
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })

    expect(result.stopped).toBeNull()
    expect(result.unanswered).toBe(false)
    // No judge declared, so the mechanical built-in answers `red` (`BUILT_IN_FOR`).
    // `toMatchObject`, not `toEqual`: `RouteTaken` also carries the offer, the
    // reply and the decision `PassRouted` stores (#502) — this pins the five
    // derived fields this file is about, not the triple a reader replays them from.
    expect(result.routes).toMatchObject([
      {
        from: 'build',
        chose: 'implement',
        to: 'implement',
        why: 'the "same-worktree" judge: a "red" is mechanical — the work is still there and the remedy is to fix it where it stands',
        ceiling: null,
      },
    ])
    expect(result.steps.map((s) => s.step)).toEqual([
      'admit',
      'prepared',
      'design',
      'implement',
      'build',
      // the refusal's route
      'proposed',
      // the round
      'implement',
      'build',
      'review',
      'proposed',
      'merge',
      'end',
    ])
  })

  /**
   * **The bound is structural rather than a guard.** A judge that always says
   * `implement` spends every round and is then offered nothing but a person, so
   * the walk is at most `rounds + 1` laps long — which is the whole reason 0061
   * §3 puts the counting in the workflow and the choosing in the plugin: *a
   * misconfiguration that fails is cheap; one that loops never errors, it only
   * spends.*
   */
  it('stops buying rounds once the ceiling is spent', async () => {
    // Injected through `actionsAt` rather than declared in the recipe, because
    // what this exercises is the caller's seam: `runAttempt` is handed a list and
    // must run it, whoever built it. A recipe *may* declare a `run:` at `build`
    // since `a417908`, and the contract here is the same either way.
    const recipe = recipeWith({})
    // No judge declared — the mechanical built-in for `red` always wants
    // `implement`, and would loop for ever if the ceiling did not stop it.
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      build: [canned('tests', { verdict: 'failed', evidence: '3 failing', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })

    expect(result.routes.map((r) => r.to)).toEqual(['implement', 'implement', 'waiting'])
    expect(result.steps.filter((s) => s.step === 'build')).toHaveLength(3)
    expect(result.end._tag).toBe('WaitOnPerson')
    // The refusal a person is handed is the build's, not the router's.
    expect(result.stopped).toMatchObject({ step: 'build', ending: { ending: 'refused' } })
    expect(outcomeOf(result.end)).toBe('blocked')
  })

  /**
   * **Empty `BuildRed` is `NoCriterion`, the same as an opinion-only
   * `ReviewEmpty`** (0120 §3's appendix) — `offerFor`'s `round` for a
   * `BuildRed` reads `proposal.output.trim() !== ''`, so a refusal that
   * printed nothing buys no round and asks no judge, declared or not. Proved
   * here rather than through `once()`: only `run:` serves `build` and it
   * spawns a process (#461's design, row 3), which is the filesystem and so
   * is integration (0060 §1).
   */
  it('asks no judge for an empty `BuildRed`, which has no criterion to pay for', async () => {
    const recipe = recipeWith({})
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      build: [canned('tests', { verdict: 'failed', evidence: '', findings: [] })],
    })
    const { emit } = events()
    let dispatched = 0

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
      judge: async () => {
        dispatched += 1
        return { noJudge: true }
      },
    })

    expect(dispatched).toBe(0)
    expect(result.routes[0]).toMatchObject({ chose: 'waiting', to: 'waiting', ceiling: null })
    expect(result.end._tag).toBe('WaitOnPerson')
  })

  /**
   * **A restart is a requeue and it ends the pass** (0058 §3b): the item is
   * released, and the queue's next pass orders by kind and then by number as it
   * always does — so the next ticket taken may not be this one. Which is why the
   * loop does not walk back to `claim` itself.
   */
  it('ends the pass when the judge chooses a restart', async () => {
    // Born at `review`, because that is the one direction a restart is ever
    // offered for: *the approach is wrong*, which only `findings` can say
    // (0039 §2) — `offerFor` offers `restart` for `ReviewFindings` alone.
    const finding: ActionFinding = {
      file: 'packages/conductor/src/run-attempt.ts',
      line: 1,
      claim: 'a blocker',
      failureScenario: 'it does the wrong thing',
      severity: 'major',
    }
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      review: [canned('cold reviewer', { verdict: 'failed', evidence: 'a blocker', findings: [finding] })],
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 1, newAttemptsSpent: 0 },
      judge: async () => ({ next: 'claim', named: 'test', why: 'because a test said so' }),
    })

    expect(result.end).toMatchObject({ _tag: 'Requeued', cause: { _tag: 'NewAttempt' } })
    // `toMatchObject`, not `toEqual` — see the sibling pin above.
    expect(result.routes).toMatchObject([
      { from: 'proposed', chose: 'claim', to: 'claim', why: 'because a test said so', ceiling: null },
    ])
    // The loop does not walk back to `claim` itself (that ran before this
    // walk started, and will not run again until the next pass), so `claim`
    // never appears in `steps` at all.
    expect(result.steps.filter((s) => s.step === 'claim')).toHaveLength(0)
    // Released rather than held: `failed` is *put the item back in the queue*.
    expect(outcomeOf(result.end)).toBe('failed')
    expect(result.steps.at(-1)?.step).toBe('end')
  })

  // A restart being on no offer when the item has none left is `offerFor`'s
  // own claim, proved directly against it in `domain/unit/routing.test.ts` —
  // there is no longer a `runAttempt` scenario this duplicates rather than
  // restates.
})

// -------------------------------------------------- continuing an approval ----

/** A `human:`/`watch:`-style action that would hold the pipeline if it ran. */
const asksIfRun = (name: string, calls: string[]): Action => ({
  name,
  kind: 'human',
  yields: 'signoff',
  run: async () => {
    calls.push(name)
    return { verdict: 'needs-approval', evidence: 'ship it?', findings: [] }
  },
})

describe('PassOptions.from: continuing a held run (#465, 0120 §6)', () => {
  it('visits admit and prepared, then jumps straight to merge — design through proposed never run', async () => {
    const recipe = recipeWith({})
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions({ merge: [lands('land it')] })
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      from: { step: 'merge', waive: [] },
    })

    expect(seen.map((s) => s.step)).toEqual(['admit', 'prepared', 'merge', 'end'])
    expect(result.steps.map((s) => s.step)).toEqual(['admit', 'prepared', 'merge', 'end'])
    expect(result.end).toMatchObject({ _tag: 'Landed' })
  })

  it('records the waived action Waived{waitId}, and still runs the other checks declared at merge before the lane', async () => {
    const calls: string[] = []
    const recipe = recipeWith({})
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      merge: [canned('watch:ci', PASSED), asksIfRun('human:land', calls), lands('land it')],
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      from: { step: 'merge', waive: [{ name: 'human:land', waitId: 'wait-1' as never }] },
    })

    expect(calls).toEqual([]) // the signoff action was never called
    const merge = result.steps.find((s) => s.step === 'merge')
    expect(merge?.outcome?.actions.map((a) => ({ name: a.name, tag: a.result._tag }))).toEqual([
      { name: 'watch:ci', tag: 'Completed' },
      { name: 'human:land', tag: 'Waived' },
      { name: 'land it', tag: 'Completed' },
    ])
    expect(merge?.outcome?.actions.find((a) => a.name === 'human:land')?.result).toMatchObject({
      _tag: 'Waived',
      waitId: 'wait-1',
    })
    expect(result.end).toMatchObject({ _tag: 'Landed' })
  })

  /** #1599: a review that kept its verdict through a failed restore leaves a tree the next step must not stand in. */
  describe('after a review whose worktree restore failed (#1599)', () => {
    const walk = async (
      resetToHead: () => Promise<{ head: string } | { failed: string; failure?: PortFailure }>,
      restoreFailure?: PortFailure,
    ): Promise<{ order: string[]; result: Awaited<ReturnType<typeof runAttempt>> }> => {
      const order: string[] = []
      const { bodies } = watching()
      const actionsAt: AttemptOptions['actionsAt'] = (step, actions) => {
        if (step === 'implement')
          return [
            {
              ...committedSomething('write the fix'),
              run: async () => {
                order.push('implement')
                return { ...PASSED, evidence: 'committed', head: COMMITTED }
              },
            },
          ]
        if (step === 'review')
          return [
            canned('cold review', {
              verdict: 'failed',
              evidence: 'a blocker',
              findings: [
                {
                  file: 'a.ts',
                  line: 1,
                  claim: 'a blocker',
                  failureScenario: 'it does the wrong thing',
                  severity: 'blocker',
                },
              ],
              restoreFailed: 'the worktree could not be restored to abc1234 after the review: index.lock exists',
              ...(restoreFailure === undefined ? {} : { restoreFailure }),
            }),
          ]
        return actions.length > 0 ? [canned('check', PASSED)] : []
      }
      const { emit } = events()
      const result = await runAttempt({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt,
        ceilings: { refusalFixes: 1, conflictResolutions: 1, newAttempts: 0, newAttemptsSpent: 0 },
        judge: async () => ({ next: 'implement', named: 'test', why: 'test fix round' }),
        resetToHead: async () => {
          order.push('reset')
          return resetToHead()
        },
      } as unknown as AttemptOptions)
      return { order, result }
    }

    it('resets the worktree before the fix round starts', async () => {
      const { order } = await walk(async () => ({ head: COMMITTED }))
      expect(order.slice(0, 3)).toEqual(['implement', 'reset', 'implement'])
    })

    it('stops as did-not-finish, naming both failures, when the reset fails too — and never runs implement', async () => {
      const { order, result } = await walk(async () => ({ failed: 'git reset refused it' }))
      expect(order).toEqual(['implement', 'reset'])
      expect(result.stopped).toMatchObject({
        step: 'implement',
        ending: {
          ending: 'did-not-finish',
          because: 'worktree-not-restored',
          detail: expect.stringMatching(/index\.lock exists.*git reset refused it/),
        },
      })
    })

    describe('a tree that cannot be put back for a lasting reason (#1690)', () => {
      const lasting: PortFailure = {
        kind: 'lasting',
        retries: 0,
        row: 'the token was revoked',
        repair: 'gh auth login',
      }
      const waitsOnTheEnvironment = (result: Awaited<ReturnType<typeof runAttempt>>) =>
        expect(result.end).toMatchObject({
          _tag: 'WaitOnPerson',
          reason: {
            _tag: 'ProposedEscalated',
            proposal: {
              _tag: 'EnvironmentFailed',
              from: 'implement',
              said: expect.stringContaining('the token was revoked'),
              detail: expect.stringMatching(/index\.lock exists.*git reset refused it/),
              retries: expect.any(Number),
              repair: 'gh auth login',
            },
            because: { _tag: 'NotAsked' },
          },
        })

      it('waits as EnvironmentFailed when the restore failed lastingly', async () => {
        const { result } = await walk(async () => ({ failed: 'git reset refused it' }), lasting)
        waitsOnTheEnvironment(result)
      })

      it('waits as EnvironmentFailed when the restore is unknown after its retry', async () => {
        const { result } = await walk(async () => ({ failed: 'git reset refused it' }), {
          ...lasting,
          kind: 'unknown',
          retries: 1,
        })
        waitsOnTheEnvironment(result)
      })

      it("uses the reset's failure when the restore carried none", async () => {
        const { result } = await walk(async () => ({ failed: 'git reset refused it', failure: lasting }))
        waitsOnTheEnvironment(result)
      })

      it("prefers the restore's failure over the reset's", async () => {
        const { result } = await walk(
          async () => ({
            failed: 'git reset refused it',
            failure: { ...lasting, row: 'something else', repair: 'other' },
          }),
          lasting,
        )
        waitsOnTheEnvironment(result)
      })

      it("uses the reset's lasting failure when the restore's is a spent transient one", async () => {
        const { result } = await walk(async () => ({ failed: 'git reset refused it', failure: lasting }), {
          ...lasting,
          kind: 'transient',
          retries: 3,
        })
        waitsOnTheEnvironment(result)
      })

      it('stays a crash when the failure is a spent transient one, or carries no fields', async () => {
        const spent = await walk(async () => ({ failed: 'git reset refused it' }), {
          ...lasting,
          kind: 'transient',
          retries: 3,
        })
        expect(spent.result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed' } })
        const plain = await walk(async () => ({ failed: 'git reset refused it' }))
        expect(plain.result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed' } })
      })
    })

    it('stops when the reset leaves HEAD somewhere other than the head that was reviewed', async () => {
      const { order, result } = await walk(async () => ({ head: 'f'.repeat(40) }))
      expect(order).toEqual(['implement', 'reset'])
      expect(result.stopped).toMatchObject({
        ending: {
          ending: 'did-not-finish',
          because: 'worktree-not-restored',
          detail: expect.stringContaining('fffffff'),
        },
      })
    })
  })

  it('applies the waiver only to the first visit — a fix round back through the step runs the named action for real', async () => {
    const recipe = recipeWith({})
    const { bodies } = watching()
    const watchCalls: string[] = []
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) => {
      if (step === 'implement') return [committedSomething('write the fix')]
      if (step !== 'merge') return actions.length > 0 ? [canned('check', PASSED)] : []
      return [
        {
          name: 'watch:ci',
          kind: 'watch',
          yields: 'verdict',
          run: async () => {
            watchCalls.push('watch:ci')
            return { ...PASSED, evidence: 'checked' }
          },
        },
        // Refuses every visit, so there is always something for the router
        // to send back to `implement` within the ceiling spent below.
        canned('again', { verdict: 'failed', evidence: 'refused, try again', findings: [] }),
      ]
    }
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 1, conflictResolutions: 1, newAttempts: 0, newAttemptsSpent: 0 },
      from: { step: 'merge', waive: [{ name: 'watch:ci', waitId: 'wait-1' as never }] },
      // `check-refused` has no built-in (`BUILT_IN_FOR`, `judge.ts`) — a
      // declared judge is what sends it to `implement` here, same as a
      // recipe's own `judge:` would.
      judge: async () => ({ next: 'implement', named: 'test', why: 'test fix round' }),
    })

    // Waived on the first visit — never called — and genuinely run on the
    // second, once the fix round sends the walk back through `merge`.
    expect(watchCalls).toEqual(['watch:ci'])
    expect(result.steps.filter((s) => s.step === 'merge')).toHaveLength(2)
    expect(result.steps.filter((s) => s.step === 'merge')[0]?.outcome?.actions[0]?.result._tag).toBe('Waived')
    expect(result.steps.filter((s) => s.step === 'merge')[1]?.outcome?.actions[0]?.result._tag).not.toBe('Waived')
    expect(result.end._tag).toBe('WaitOnPerson')
  })

  /**
   * **The blocker finding itself**: a step whose list holds two actions
   * that each stop the pass clears in one visit once each has its own
   * waiver — `from.waive` carries both, not only the one the latest
   * approval named. Before the fix this was unreachable: `from.waive` held
   * one entry, so only one of the two actions below could ever be skipped
   * on a given lap.
   */
  it('waives two actions at once, each by its own wait — the step that held on both now clears', async () => {
    const calls: string[] = []
    const recipe = recipeWith({})
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      proposed: [asksIfRun('tamper', calls), asksIfRun('approval', calls)],
      merge: [lands('land it')],
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      from: {
        step: 'proposed',
        waive: [
          { name: 'tamper', waitId: 'wait-1' as never },
          { name: 'approval', waitId: 'wait-2' as never },
        ],
      },
    })

    expect(calls).toEqual([]) // neither signoff action ran
    const proposed = result.steps.find((s) => s.step === 'proposed')
    expect(proposed?.outcome?.actions.map((a) => ({ name: a.name, tag: a.result._tag }))).toEqual([
      { name: 'tamper', tag: 'Waived' },
      { name: 'approval', tag: 'Waived' },
    ])
    expect(result.end).toMatchObject({ _tag: 'Landed' })
  })

  /**
   * #1763, 0108 §9: a person siding with a disputing fixer voided every blocker and major of the refusal, so the attempt
   * goes on at `proposed` on the head it already has: `implement` is not dispatched (it would have nothing to change) and
   * `review` does not run again to refuse the same way.
   */
  it('goes on at proposed after every finding was voided, and runs neither implement nor review', async () => {
    const { bodies } = watching()
    const { actionsAt, judged } = judging()
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      from: {
        step: 'proposed',
        waive: [],
        reviewedHead: 'abc1234def',
        reviewedHeadRefused: true,
        reviewedHeadFindings: [],
      },
    })

    const visited = judged.map((j) => j.step)
    expect(visited).toContain('proposed')
    expect(visited).toContain('merge')
    expect(visited).not.toContain('implement')
    expect(visited).not.toContain('review')
    expect(result.steps.map((v) => v.step)).not.toContain('implement')
    expect(result.steps.map((v) => v.step)).not.toContain('review')
    expect(result.end).toMatchObject({ _tag: 'Landed' })
  })
})

// ------------------------------------------- the head, the round, the findings ----

describe('a visit is judged against the head the walk has reached', () => {
  /**
   * **`onSha` is *the commit this verdict is about, and the only thing that
   * makes it stale*** (`ActionContext`), and `stepsOn()`
   * (`packages/domain/src/attempt.ts`) shows a step only where its `onSha` is the
   * item's head. So a pass that judged the base while the agent's commit was the
   * head would pay for `build`, `review` and `proposed` and show none of them —
   * a card with no build and no review, beside a `PassResult` saying all ten
   * steps passed.
   *
   * The loop runs no git and the caller cannot know the value either, because
   * the commit is made in the middle of the walk. So the step that moved the
   * tree says so on its ending, and every visit after it is judged against it.
   */
  it('judges the steps after a commit against the commit, and the ones before against the base', async () => {
    const { bodies, seen } = watching()
    // T4b's `implement`: the agent ran, and this is the head it committed.
    const { actionsAt, judged } = judging((step) => (step === 'implement' ? { ...PASSED, head: 'b2b2b2b' } : PASSED))
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toBeNull()
    expect(judged.map((j) => [j.step, j.onSha])).toEqual([
      // Before the agent, including `implement`'s own plugins: the base is what
      // they are about, because nothing has been written yet.
      ['admit', 'abc1234def'],
      ['prepared', 'abc1234def'],
      ['design', 'abc1234def'],
      ['implement', 'abc1234def'],
      // And after it, the head the agent left — which is what the board reads.
      ['build', 'b2b2b2b'],
      ['review', 'b2b2b2b'],
      ['proposed', 'b2b2b2b'],
      ['merge', 'b2b2b2b'],
    ])
    // The bodies are handed the same context their plugins were run with.
    expect(seen.find((s) => s.step === 'build')?.context.onSha).toBe('b2b2b2b')
    expect(seen.find((s) => s.step === 'design')?.context.onSha).toBe('abc1234def')
  })

  /** A step that moved nothing says nothing, which is eight of the ten. */
  it('leaves the head alone when no step says it moved the tree', async () => {
    const { bodies } = watching()
    const { actionsAt, judged } = judging()
    const { emit } = events()

    await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(judged.every((j) => j.onSha === 'abc1234def')).toBe(true)
  })

  /**
   * And a fix round is the case the whole thing is for: the second agent commits
   * too, so the second `build` and the second `review` are about that commit and
   * not about the one the first round was refused for.
   */
  it('advances the head again on a fix round', async () => {
    const heads = ['b2b2b2b', 'c3c3c3c']
    let commits = 0
    const { bodies } = watching()
    const { actionsAt, judged } = judging((step, lap) => {
      if (step === 'build' && lap === 0) return { verdict: 'failed', evidence: '3 failing', findings: [] }
      if (step === 'implement') return { ...PASSED, head: heads[commits++] ?? '' }
      return PASSED
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })

    expect(result.stopped).toBeNull()
    expect(judged.filter((j) => j.step === 'build').map((j) => j.onSha)).toEqual(['b2b2b2b', 'c3c3c3c'])
    expect(judged.filter((j) => j.step === 'review').map((j) => j.onSha)).toEqual(['c3c3c3c'])
  })

  /**
   * **`headFrom`'s own rule, since `#390`** (`run-attempt.ts:1840`): *the last action
   * result that has a head wins*, which is what lets `implement: [agent, run]`
   * carry two head-producing kinds without a uniqueness rule anywhere else.
   * Nothing before this exercised the function with more than one head-bearing
   * result at a step.
   */
  it("takes the last head among a step's own actions, not the first", async () => {
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions({
      implement: [committedSomething('write the change', 'b2b2b2b'), committedSomething('format', 'c3c3c3c')],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toBeNull()
    expect(result.steps.find((s) => s.step === 'implement')?.ending).toEqual({ ending: 'passed', head: 'c3c3c3c' })
    expect(seen.find((s) => s.step === 'build')?.context.onSha).toBe('c3c3c3c')
  })

  /** And the mirror: a `run:` written *before* the agent answers nothing, so the agent's head stands. */
  it('keeps the only head when a later action in the step answers none', async () => {
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions({
      implement: [committedSomething('write the change', 'b2b2b2b'), committedSomething('format', null)],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toBeNull()
    expect(result.steps.find((s) => s.step === 'implement')?.ending).toEqual({ ending: 'passed', head: 'b2b2b2b' })
    expect(seen.find((s) => s.step === 'build')?.context.onSha).toBe('b2b2b2b')
  })

  /**
   * `run-attempt.ts:1622-1627`'s own rule: *a body that reports a head of its own
   * wins*. Nothing else here conflicts the two, since `#469` made every
   * `implement` action carry its own head — this is the one test where the
   * action and the body disagree, so the spread order at `run-attempt.ts:1717`
   * stays load-bearing rather than coincidentally unreachable.
   */
  it("lets a body's own head win over what its own actions left", async () => {
    const { bodies } = watching({ implement: () => Effect.succeed({ ending: 'passed', head: 'bodyreported' }) })
    const { actionsAt } = watchingActions({ implement: [committedSomething('write the change', 'actionreported')] })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toBeNull()
    expect(result.steps.find((s) => s.step === 'implement')?.ending).toEqual({
      ending: 'passed',
      head: 'bodyreported',
    })
  })
})

describe('a visit is judged in the round the pass is in', () => {
  /**
   * `round` is *which fix round this pipeline is judging — 0 before any fix was
   * bought* (`ActionContext`), and it is the workflow's own count rather than
   * anything a plugin or a caller supplies: the pass is the thing that buys the
   * rounds. A frozen 0 files the second round's actions under the first, so a
   * slow re-review reads as the one that already finished.
   */
  it('counts the rounds it bought, and every lap is judged in its own', async () => {
    const { bodies } = watching()
    const { actionsAt, judged } = judging((step, lap) => {
      if (step === 'build' && lap === 0) return { verdict: 'failed', evidence: '3 failing', findings: [] }
      // Realistic rather than headless — a real `implement` always commits,
      // and this test is about rounds and not about the head (`#469`).
      if (step === 'implement') return { ...PASSED, head: COMMITTED }
      return PASSED
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })

    // `toMatchObject`, not `toEqual` — see the sibling pin above.
    expect(result.routes).toMatchObject([
      {
        from: 'build',
        chose: 'implement',
        to: 'implement',
        why: 'the "same-worktree" judge: a "red" is mechanical — the work is still there and the remedy is to fix it where it stands',
        ceiling: null,
      },
    ])
    expect(judged.map((j) => [j.step, j.round])).toEqual([
      ['admit', 0],
      ['prepared', 0],
      ['design', 0],
      ['implement', 0],
      ['build', 0],
      // the round the refusal bought
      ['implement', 1],
      ['build', 1],
      ['review', 1],
      ['proposed', 1],
      ['merge', 1],
    ])
  })
})

describe('the round a pass buys is bought on something', () => {
  const finding: ActionFinding = {
    file: 'packages/conductor/src/run-attempt.ts',
    line: 1,
    claim: 'the reviewer is never told what it refused last time',
    failureScenario: 'the fix round re-reviews from scratch and the criterion is lost',
    severity: 'major',
  }

  /**
   * 0038 §2, and the acceptance contract this pass exists to keep: **the
   * findings a previous version of this diff was refused for, and that an agent
   * has since been asked to make stop happening.** Each `failureScenario` was
   * written before anybody knew what the fix would be, which is what makes it a
   * criterion the fixer could not author — and a reviewer that is never handed
   * them silently stops applying it.
   *
   * The lap's findings rather than a refusal's, because a route is chosen on
   * both of `proposed`'s visits: here the review **refused** carrying a
   * finding (the step itself still ends `passed`, 0058 §3), and the judge
   * `nextOf`'s own `Propose{ReviewFindings}` reaches bought the round on it,
   * which is the case 0061 §3 calls the one judgement worth an agent.
   */
  it("hands the next round's plugins the findings this one was bought on", async () => {
    const { bodies } = watching()
    const { actionsAt, judged } = judging((step, lap) => {
      if (step === 'review' && lap === 0) return { verdict: 'failed', evidence: 'read the diff', findings: [finding] }
      // Realistic rather than headless — a real `implement` always commits,
      // and this test is about findings and not about the head (`#469`).
      if (step === 'implement') return { ...PASSED, head: COMMITTED }
      return PASSED
    })
    const { emit } = events()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
      judge: async () => ({ next: 'implement', named: 'test', why: 'the lines, not the approach' }),
    })

    expect(result.stopped).toBeNull()
    // The first review was asked about nothing; the second is asked about the
    // scenario the first wrote, by name.
    expect(judged.filter((j) => j.step === 'review').map((j) => j.recheck)).toEqual([[], [finding]])
    // Nothing in the first lap was, because nothing had been refused yet.
    expect(judged.filter((j) => j.round === 0).every((j) => j.recheck.length === 0)).toBe(true)
    // And the agent being asked to fix it is judged with it too.
    expect(judged.find((j) => j.step === 'implement' && j.round === 1)?.recheck).toEqual([finding])
  })

  /**
   * And a refusal's findings are the same story from the other side — a `build`
   * that refused carrying what it found, and the round it bought asked about it.
   */
  it("carries a refusing action's findings into the round it bought", async () => {
    const { bodies } = watching()
    const { actionsAt, judged } = judging((step, lap) => {
      if (step === 'build' && lap === 0) return { verdict: 'failed', evidence: '3 failing', findings: [finding] }
      // Realistic rather than headless — a real `implement` always commits,
      // and this test is about findings and not about the head (`#469`).
      if (step === 'implement') return { ...PASSED, head: COMMITTED }
      return PASSED
    })
    const { emit } = events()

    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })

    expect(judged.filter((j) => j.step === 'build').map((j) => j.recheck)).toEqual([[], [finding]])
  })
})

describe('the cases agent reviews the cases in a round a red verify bought (#1714)', () => {
  /** Runs a pass whose `build` is red once, by `kind`, and answers what ran at `implement` in each round. */
  async function ranAtImplement(kind: 'verify' | 'run', fixer1: 'commits' | 'disputes' | 'never-starts' = 'commits') {
    const calls: string[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async (ctx): Promise<ActionResult> => {
        calls.push(`fixer round ${ctx.round ?? 0}`)
        if ((ctx.round ?? 0) > 0 && fixer1 === 'disputes') {
          return {
            verdict: 'did-not-finish',
            evidence: 'it said so',
            findings: [],
            declared: { _tag: 'Disputed', findings: [{ index: 5, why: 'not in the ticket' }] },
          }
        }
        if ((ctx.round ?? 0) > 0 && fixer1 === 'never-starts') {
          return { verdict: 'never-ran', evidence: 'the account hit its wall', findings: [], runtime: 'claude-code' }
        }
        return { ...PASSED, head: COMMITTED }
      },
    }
    const cases: Action = {
      name: 'the cases',
      kind: 'acceptance',
      yields: 'design',
      run: async (ctx) => (
        calls.push(
          `cases round ${ctx.round ?? 0} verifyRed=${ctx.again?.verifyRed === true}${ctx.disputed === undefined ? '' : ` disputed=${ctx.disputed}`}`,
        ),
        { ...PASSED }
      ),
    }
    let builds = 0
    const check: Action = {
      name: 'the check',
      kind,
      yields: 'verdict',
      run: async () => (builds++ === 0 ? { verdict: 'failed', evidence: 'red', findings: [] } : PASSED),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step, actions) =>
        step === 'implement' ? [fixer, cases] : step === 'build' ? [check] : base(step, actions),
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    })
    return calls
  }

  it('a red verify: runs the fixer and then the cases agent, told it is reviewing', async () => {
    const calls = await ranAtImplement('verify')
    expect(calls.filter((c) => c.endsWith('round 1') || c.startsWith('cases round 1'))).toEqual([
      'fixer round 1',
      'cases round 1 verifyRed=true',
    ])
  })

  it('a fixer that disputes is still followed by the cases agent, handed the objection', async () => {
    const calls = await ranAtImplement('verify', 'disputes')
    expect(calls.filter((c) => c.includes('round 1'))).toEqual([
      'fixer round 1',
      'cases round 1 verifyRed=true disputed=finding 5: not in the ticket',
    ])
  })

  it('a fixer that never started is not followed by the cases agent', async () => {
    const calls = await ranAtImplement('verify', 'never-starts')
    expect(calls.filter((c) => c.startsWith('cases round 1'))).toEqual([])
  })

  it('a red run: check runs the fixer alone', async () => {
    const calls = await ranAtImplement('run')
    expect(calls.filter((c) => c.includes('round 1'))).toEqual(['fixer round 1'])
    // The first run still ran both.
    expect(calls.filter((c) => c.includes('round 0')).sort()).toEqual([
      'cases round 0 verifyRed=false',
      'fixer round 0',
    ])
  })

  /** Resumes a fixing round an account limit cut off, as the continuation hands it over. */
  async function resumed(verifyRed: boolean) {
    const calls: string[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async (ctx) => (calls.push(`fixer round ${ctx.round ?? 0}`), { ...PASSED, head: COMMITTED }),
    }
    const cases: Action = {
      name: 'the cases',
      kind: 'acceptance',
      yields: 'design',
      run: async (ctx) => (calls.push(`cases verifyRed=${ctx.again?.verifyRed === true}`), { ...PASSED }),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer, cases] : base(step, actions),
      from: {
        step: 'implement',
        waive: undefined,
        roundsSpent: 1,
        redo: {
          for: { step: 'implement', name: 'write the change', round: 1 },
          prompt: null,
          accountReruns: 1,
          why: "the account's limit cut it off",
          ...(verifyRed ? { verifyRed: true } : {}),
        },
      },
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    return calls
  }

  it('a fixing round a red verify: bought and an account limit cut off still runs the cases agent when resumed', async () => {
    expect((await resumed(true)).slice(0, 2)).toEqual(['fixer round 1', 'cases verifyRed=true'])
  })

  it('a resumed round that was not bought by a red verify: runs the fixer alone', async () => {
    expect((await resumed(false))[0]).toBe('fixer round 1')
    expect(await resumed(false)).not.toContain('cases verifyRed=true')
  })

  const CASES_COMMIT = 'ca5e5c0'

  /** The first visit of `implement` continuing a person's answer, asked in fix round 1 (#1812). */
  async function answered(cases: boolean, implementToo = false) {
    const calls: string[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async (ctx) => (
        calls.push(
          `fixer again=${ctx.again === null || ctx.again === undefined ? 'null' : 'set'}${implementToo && cases ? ` from=${ctx.redo?.startedAt}` : ''}`,
        ),
        { ...PASSED, head: COMMITTED }
      ),
    }
    const casesAgent: Action = {
      name: 'the cases',
      kind: 'acceptance',
      yields: 'design',
      run: async (ctx) => (
        calls.push(
          `cases again=${ctx.again === null || ctx.again === undefined ? 'null' : 'set'} answered=${ctx.redo?.answered ?? '-'} cases=${ctx.redo?.answeredCases === true}`,
        ),
        { ...PASSED, ...(cases ? { head: CASES_COMMIT } : {}) }
      ),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer, casesAgent] : base(step, actions),
      from: {
        step: 'implement',
        waive: undefined,
        roundsSpent: 1,
        answered: {
          key: '7/wait-1',
          accountReruns: 0,
          // Where the asking step began: the implementer's second visit must not be measured from it.
          startedAt: 'a5c1d00',
          ...(cases ? { cases: true } : {}),
          ...(implementToo ? { implementToo: true } : {}),
        },
      },
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    return calls
  }

  it('an answered continuation of a question asked in a fix round has no `again`, so the cases agent runs beside the fixer', async () => {
    // Pinned (#1812): `again` is null here, so the round filter never drops the cases agent.
    expect((await answered(false)).sort()).toEqual([
      // The implementer is handed the `redo` first, so the cases agent beside it is not told it asked.
      'cases again=null answered=- cases=false',
      'fixer again=null',
    ])
  })

  it('an answer that targets the cases runs the cases agent alone, and no fixer', async () => {
    expect(await answered(true)).toEqual(['cases again=null answered=7/wait-1 cases=true'])
  })

  it('a mixed answer runs the cases agent first and alone, then the implementer alone, never both at once', async () => {
    // The implementer is measured from the cases agent's commit, never from before it: that commit is not its work.
    expect(await answered(true, true)).toEqual([
      'cases again=null answered=7/wait-1 cases=true',
      `fixer again=null from=${CASES_COMMIT}`,
    ])
  })
})

describe('a body can read what the steps before it said', () => {
  /**
   * 0058 §3c gives `proposed` the one job of routing, and what it routes on is
   * `build`'s verdict and `review`'s findings — neither of which is a
   * `StepEnding`, since a review that found a blocker and one that found
   * nothing both end `passed`. `emit` is write-only, so `reached` is the only
   * way the router sees them without reading the log back.
   *
   * The producer here is `prepared`, and it stays `prepared` now that `build`
   * and `review` are open too (`a417908`): what is being checked is the
   * contract, and it did not change when those two `at`
   * keys open.
   */
  it('hands a later step the verdicts and findings of the earlier ones', async () => {
    const finding: ActionFinding = {
      file: 'packages/conductor/src/run-attempt.ts',
      line: 257,
      claim: 'the router has nothing to route on',
      failureScenario: '`proposed` is asked to decide and is handed no verdict',
      severity: 'major',
    }
    const recipe = recipeWith({ prepared: [{ name: 'install', run: 'pnpm install' }] })
    let atProposed: readonly StepReached[] = []
    const { bodies } = watching({
      proposed: (work) =>
        Effect.sync(() => {
          atProposed = work.reached
          return { ending: 'passed' }
        }),
    })
    const { actionsAt } = watchingActions({
      // A finding on a pass, because a minor does not stop the run (#135) — and
      // it is exactly the case a router must be able to see.
      prepared: [canned('install', { verdict: 'passed', evidence: '1200 packages', findings: [finding] })],
    })
    const { emit } = events()

    await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(atProposed.map((s) => s.step)).toEqual(['admit', 'prepared', 'design', 'implement', 'build', 'review'])
    expect(atProposed.find((s) => s.step === 'prepared')?.results).toEqual([
      { action: 'install', verdict: 'passed', evidence: '1200 packages', findings: [finding] },
    ])
    // And a step whose list was empty said nothing, rather than being absent.
    expect(atProposed.find((s) => s.step === 'design')?.results).toEqual([])
  })

  /** The refusing case, which is the one the router most needs to see. */
  it("carries the refusing step's verdicts through to end", async () => {
    const { recipe, at } = installFails('exited 1')
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions(at)
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(result.steps.find((s) => s.step === 'prepared')?.results).toEqual([
      { action: 'install', verdict: 'failed', evidence: 'exited 1', findings: [] },
    ])
    // `end` sees the step that stopped the pass and the routing visit
    // `prepared`'s own refusal takes since `#472` — `SetupRefused` is one of
    // the seven, so it reaches `proposed` before `end` even with no judge
    // declared to answer it.
    expect(seen.at(-1)?.reached.map((s) => s.step)).toEqual(['admit', 'prepared', 'proposed'])
  })
})

describe('a step that did not finish is not a step that refused', () => {
  /**
   * 0057: a refusal buys a fix round, holds the item and reaches a person, and
   * this buys none of it — so the two may not arrive in one field for a caller
   * to tell apart by reading a sentence (0031 §1).
   */
  it('keeps did-not-finish apart from a refusal', async () => {
    const recipe = recipeWith({ proposed: [{ name: 'review', run: 'true' }] })
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      proposed: [canned('review', { verdict: 'did-not-finish', evidence: 'the turn budget ran out', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(result.stopped?.ending).toEqual({
      ending: 'did-not-finish',
      // Deliberately not `needs-input`: nobody was asked anything, so there is
      // nothing for the router to route.
      because: 'did-not-finish',
      at: 'review',
      detail: 'the turn budget ran out',
    })
  })

  /** And `never-ran` apart from both: that one stands the conductor down. */
  it('keeps never-ran apart from did-not-finish', async () => {
    const recipe = recipeWith({ proposed: [{ name: 'review', run: 'true' }] })
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      proposed: [
        canned('review', { verdict: 'never-ran', evidence: 'usage limit reached · resets 9pm', findings: [] }),
      ],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(result.stopped?.ending).toEqual({
      ending: 'never-ran',
      runtime: 'claude-code',
      at: 'review',
      detail: 'usage limit reached · resets 9pm',
    })
  })

  /** A person being asked is a third thing again, and it is not a failure. */
  it('keeps a question for a person apart from a refusal', async () => {
    const recipe = recipeWith({ proposed: [{ name: 'sign off', human: 'ship it?' }] })
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      proposed: [canned('sign off', { verdict: 'needs-approval', evidence: 'ship it?', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(result.stopped?.ending).toEqual({ ending: 'held', at: 'sign off', question: 'ship it?' })
  })
})

// ----------------------------------------------------------------- `end` ----

describe('end runs on every ending and cannot refuse', () => {
  it('runs after a step that refused', async () => {
    const { recipe, at } = installFails('exited 1')
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions(at)
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

    expect(seen.at(-1)?.step).toBe('end')
    expect(result.steps.at(-1)?.step).toBe('end')
  })

  it('runs after a step that did not finish, and after one held for a person', async () => {
    for (const verdict of ['did-not-finish', 'needs-approval'] as const) {
      const recipe = recipeWith({ proposed: [{ name: 'review', run: 'true' }] })
      const { bodies, seen } = watching()
      const { actionsAt } = watchingActions({
        proposed: [canned('review', { verdict, evidence: '…', findings: [] })],
      })
      const { emit } = events()

      const result = await runAttempt({ recipe, context, emit, bodies, actionsAt })

      expect(seen.at(-1)?.step).toBe('end')
      expect(result.steps.map((s) => s.step).filter((s) => s === 'end')).toEqual(['end'])
    }
  })

  /**
   * A body that throws rather than returning: T4b's `implement` when the agent
   * runtime raises, `merge`'s when `git push` throws. Nothing else in the pass
   * catches it, so without the loop's own guard the promise rejects with
   * `steps` and `stopped` discarded and `end` never reached — no resolved
   * effects, no terminal outcome, and an item waiting on a run that vanished.
   * `action.ts` guards the same hole one layer down and says why.
   */
  it("runs after a body that threw, and the throw is the step's ending", async () => {
    const { bodies, seen } = watching({
      implement: () =>
        Effect.sync((): never => {
          throw new Error('the agent runtime raised: ECONNRESET')
        }),
    })
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toEqual({
      step: 'implement',
      ending: {
        ending: 'did-not-finish',
        because: 'threw',
        at: null,
        detail: 'the `implement` step threw: the agent runtime raised: ECONNRESET',
      },
    })
    expect(result.steps.map((s) => s.step)).toEqual(['admit', 'prepared', 'design', 'implement', 'end'])
    expect(seen.at(-1)).toMatchObject({ step: 'end', outcome: 'blocked' })
  })

  /** And a list that could not even be built is the same ending, not a crash. */
  it('runs after an actionsAt that threw', async () => {
    const { bodies, seen } = watching()
    const actionsAt: AttemptOptions['actionsAt'] = (step) => {
      if (step === 'prepared') throw new Error('no plugin named `instal`')
      return []
    }
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.stopped).toMatchObject({
      step: 'prepared',
      ending: { ending: 'did-not-finish', because: 'threw' },
    })
    expect(seen.at(-1)?.step).toBe('end')
  })

  /**
   * The one case the loop already reached it. Running it twice would carry out
   * a recipe's effects twice, which is what `resolveEndActions`'s per-outcome
   * dedupe exists to stop one layer down — and it should not need to.
   */
  it('runs once when end itself is the step that did not pass', async () => {
    const { bodies, seen } = watching({
      end: () =>
        Effect.succeed({
          ending: 'did-not-finish',
          because: NEEDS_INPUT,
          at: null,
          detail: 'who owns this?',
        }),
    })
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen.filter((s) => s.step === 'end')).toHaveLength(1)
    expect(result.steps.filter((s) => s.step === 'end')).toHaveLength(1)
    // And it is not taken to the router: `end` runs after the decision.
    expect(result.routes).toEqual([])
  })

  /**
   * **And it is not what stopped the pass.** `end` is reached after a walk that
   * got through — so the merge landed, and its body was handed `landed` and has
   * already resolved its `when: landed` effects, closing the issue and labelling
   * the item. Naming `end` on `stopped` would leave one pass with two readings
   * that disagree: `outcomeOf` would say `blocked`, and a T5 caller appending
   * from it — the mapping this file exports for exactly that — would write
   * `WorkItemBlocked` for an item whose `main` moved, and sit it on *Waiting on
   * you*.
   *
   * How `end` went is not lost; it is `end`'s own entry in `steps`.
   */
  it('does not report itself as where the pass stopped', async () => {
    const { bodies, seen } = watching({
      end: () => Effect.succeed({ ending: 'did-not-finish', because: 'threw', at: null, detail: 'tell.ts: 404' }),
    })
    // A real `merge:` lane, so the pass lands for real rather than reading a
    // silent walk-through as a landing (`#463`).
    const { actionsAt } = watchingActions({ merge: [lands('land it')] })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    // What the body was told and what a caller reads back are one answer.
    expect(seen.at(-1)).toMatchObject({ step: 'end', outcome: 'landed' })
    expect(result.stopped).toBeNull()
    expect(outcomeOf(result.end)).toBe('landed')
    expect(result.steps.at(-1)).toMatchObject({
      step: 'end',
      ending: { ending: 'did-not-finish', because: 'threw', detail: 'tell.ts: 404' },
    })
  })
})

describe('end is told which of the four endings it is running for', () => {
  /**
   * `end` is the one step whose declared effects are filtered by `when:`, and
   * `resolveEndActions(events, end, outcome)` takes that outcome as its third
   * argument. A body handed no value for it can only run every declared cell on
   * every ending — `agent:hold` on an item that landed — or run none of them,
   * which is `#61`'s declared-drawn-never-fired failure.
   *
   * The mapping itself is the conductor's, not this file's invention: every
   * stop that asks a person resolves `blocked` and the merge resolves `landed`
   * (`conduct.ts`'s own three endings), and the wall releases the claim without
   * asking anybody (0031 §3).
   */
  const endSaw = async (steps: Record<string, unknown>, at: Record<string, readonly Action[]> = {}) => {
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions(at)
    const { emit } = events()
    await runAttempt({ recipe: recipeWith(steps), context, emit, bodies, actionsAt })
    return seen.filter((s) => s.step === 'end').at(-1)?.outcome
  }

  const stopping = (verdict: ActionResult['verdict']) => ({
    proposed: [canned('check', { verdict, evidence: '…', findings: [] })],
  })
  const oneAtProposed = { proposed: [{ name: 'check', run: 'true' }] }

  it('says landed when every step passed', async () => {
    // A real `merge:` lane, so the pass lands for real rather than reading a
    // silent walk-through as a landing (`#463`).
    expect(await endSaw({}, { merge: [lands('land it')] })).toBe('landed')
  })

  it('says blocked when a step refused, held for a person, or did not finish', async () => {
    for (const verdict of ['failed', 'needs-approval', 'did-not-finish'] as const) {
      expect(await endSaw(oneAtProposed, stopping(verdict))).toBe('blocked')
    }
  })

  /** The one verdict that asks nobody: the claim is released and the item requeues. */
  it('says failed when the agent never started', async () => {
    expect(await endSaw(oneAtProposed, stopping('never-ran'))).toBe('failed')
  })

  it('tells the other nine nothing, because the outcome is not decided yet', async () => {
    const { bodies, seen } = watching()
    const { actionsAt } = watchingActions()
    const { emit } = events()

    await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen.filter((s) => s.outcome !== null).map((s) => s.step)).toEqual(['end'])
  })

  /** And the rule on its own, since it is the pass's and not a body's (0058 §2b). */
  it("is outcomeOf, and closed is nobody's pass to reach", () => {
    expect(outcomeOf({ _tag: 'Landed', integrated: 'c0ffee' })).toBe('landed')
    expect(
      outcomeOf({
        _tag: 'WaitOnPerson',
        reason: { _tag: 'AgentCrashed', run: { runId: 'pass-1' }, step: 'merge', cause: 'crash', detail: '…' },
      }),
    ).toBe('blocked')
    expect(outcomeOf({ _tag: 'Requeued', cause: { _tag: 'NeverStarted', scope: 'conductor' } })).toBe('failed')
    // A restart releases the item too, for the opposite reason (0040).
    expect(outcomeOf({ _tag: 'Requeued', cause: { _tag: 'NewAttempt', newAttempt: 1 } })).toBe('failed')
  })
})

describe('the ten bodies are empty, and the two that are not silent', () => {
  it('passes every step a recipe left empty', async () => {
    const { actionsAt } = watchingActions()
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, actionsAt })

    expect(result.stopped).toBeNull()
    expect(result.steps.map((s) => s.step)).toEqual(STEPS.filter((s) => s !== 'claim'))
  })

  /**
   * **A pass with no rounds to spend sends every refusal to a person**, which
   * is the correct answer while `rounds` can buy nothing and is what the
   * default `Ceilings` (`NOTHING_SPARE`) therefore gives. It is not the
   * straight break to `end` that leaves a `proposed` written later as a
   * router nothing can call: the refusal reaches `offerFor`, nothing but a
   * person is on offer, and `routes` records that it rested there.
   */
  it('sends a refusal to a person, through the router, with no round to spend', async () => {
    // `build`, not `prepared` (`#467`): a red build still arrives at
    // `proposed`, which is the one thing this test needs from its example.
    const recipe = recipeWith({ build: [{ name: 'tests', run: 'pnpm test' }] })
    const { actionsAt } = watchingActions({
      build: [canned('tests', { verdict: 'failed', evidence: '3 failing', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, actionsAt })

    expect(result.steps.map((s) => s.step)).toEqual([
      'admit',
      'prepared',
      'design',
      'implement',
      'build',
      'proposed',
      'end',
    ])
    expect(result.routes).toMatchObject([{ from: 'build', to: 'waiting' }])
    expect(result.routes[0]?.why).toContain('nothing but a person was on offer')
    expect(result.end._tag).toBe('WaitOnPerson')
    expect(outcomeOf(result.end)).toBe('blocked')
  })

  /**
   * *Configured and did not run* must not look like *empty* (0016 §4). `end`'s
   * effects are resolved by `resolveEndActions` and carried out by `tell.ts`,
   * and this pass wires neither — so a declared `close:` is a loud error rather
   * than a green step, which is the `#61` failure this file opens by naming.
   */
  it('refuses to pass an end step whose effects it cannot carry out', async () => {
    const recipe = recipeWith({ end: [{ name: 'close it', close: true }] })
    // A real `merge:` lane, so the pass lands for real rather than reading a
    // silent walk-through as a landing (`#463`).
    const { actionsAt } = watchingActions({ merge: [lands('land it')] })
    const { emit } = events()

    const result = await runAttempt({ recipe, context, emit, actionsAt })

    // Reported as the step's ending rather than thrown out of the pass, which
    // is the same rule one turn on: a pass that vanished must not look like
    // one that never started. The words are all still there.
    expect(result.steps.at(-1)).toMatchObject({
      step: 'end',
      ending: {
        ending: 'did-not-finish',
        because: 'threw',
        detail: expect.stringContaining(
          'the `end` step has 1 effect(s) declared — "close it" — and this attempt has no body',
        ),
      },
    })
    // And it names the call the body will make, third argument filled in: the
    // outcome is what a body needs to decide whether `close it` fires at all.
    expect(result.steps.at(-1)?.ending).toMatchObject({
      detail: expect.stringContaining('resolveEndActions(events, end, "landed")'),
    })
  })

  it('is the same ten bodies the loop uses by default', () => {
    expect(Object.keys(NOT_BUILT_YET).sort()).toEqual([...STEPS].sort())
  })
})

// ---------------------------------------------------------- one caller ----

describe('the pass has one caller, and it is `conduct.ts`', () => {
  /**
   * **This test was *nothing in the conductor imports it*, and `#256` is the
   * commit that wires it** — so the rule is inverted rather than deleted.
   *
   * What it guarded was the blast radius while the pass was unreachable. What it
   * guards now is the thing that replaced that: the pass has **one** caller, and
   * a second one would be a second engine. The old engine is gone, and the way
   * that stays true is that this fails the day another source file reaches for
   * `runAttempt`.
   *
   * **`attempt-steps.ts` is still allowed to import `run-attempt.ts`**, because it is
   * filling in that file's own contract — and nothing but `conduct.ts` may import
   * either. The pattern is `one-store.test.ts`'s: a rule nobody keeps by reading
   * a comment is a failing test.
   *
   * **An `import type` is not a caller** (`#277`). The rule is about the engine —
   * a second file that can call `runAttempt`, or build the bodies, or reach a port —
   * and a type is none of those: it is erased before anything runs.
   * `judge-agent.ts` builds the prompt a runtime judge is given and reads its
   * answer, so it wants to say *a `Destination`* and *a `Judging`* in its own
   * signatures, and saying them a second time in its own file is the divergence
   * this rule exists to prevent rather than an instance of it. So the match is on
   * a **value** import, which is every import that is not `import type` — and
   * `import { type Ceilings, runAttempt }` is one, because that file can call.
   *
   * **And on a value `export … from`, which is how it can happen without an
   * `import` at all.** Narrowing to the `import` token let
   * `export { runAttempt } from "./run-attempt.ts"` through, and a re-export is worse than
   * a caller: `index.ts` re-exports eighteen modules, so one line there makes the
   * engine public API of `@lingtai/conductor` and every package that depends on it
   * a possible second caller — the exact thing this guards, arriving through the
   * one shape the pattern had stopped reading. `export type { … } from` is erased
   * like `import type` and is allowed for the same reason.
   */
  it.each([
    { module: 'run-attempt.ts', allowed: ['attempt-steps.ts', 'conduct.ts'] },
    // `hold-of.ts` calls `directionOf` (#452) — reading the same direction the
    // router already computed, never a second routing decision, so this is
    // not the second engine the rule above is against. `run-attempt.ts` is allowed
    // since `#462`: `whatArrived` and the `Judging`/`Judged` types are what
    // the shell builds a judge's brief from, off the visit a body reported —
    // reading the arrival, never deciding a second route.
    { module: 'attempt-steps.ts', allowed: ['conduct.ts', 'hold-of.ts', 'run-attempt.ts'] },
  ])('$module is imported only by $allowed', ({ module, allowed }) => {
    const src = fileURLToPath(new URL('../src', import.meta.url))
    // The span is kept inside one statement by refusing to cross the next
    // `import` or `export` token, and **not** by stopping at a `;`: a statement
    // ends at a semicolon or at a newline, and reading only the first made this
    // guard report `judge-agent.ts` as an offender the moment the formatter
    // dropped semicolons (`#367`). Without any bound the lazy span starts at
    // some earlier value import and runs on to this specifier, and every file
    // with any import at all is an offender — which is what the bound is for.
    const reaches = new RegExp(
      `(?:import|export)(?!\\s+type\\b)(?:(?!\\bimport\\b|\\bexport\\b)[\\s\\S])*?["']\\./${module.replace('.', '\\.')}["']`,
    )

    const offenders = readdirSync(src)
      .filter((f) => f.endsWith('.ts') && f !== module && !allowed.includes(f))
      .filter((f) => reaches.test(readFileSync(join(src, f), 'utf8')))
      .sort()

    expect(offenders).toEqual([])

    // The pattern itself, because the scan above is green whenever no file
    // happens to be an offender — which is also true of a pattern that matches
    // nothing. These six say which shapes it reads.
    const spec = `"./${module}"`
    for (const reaching of [
      `import { runAttempt } from ${spec};`,
      `import { type Ceilings, runAttempt } from ${spec};`,
      `export { runAttempt } from ${spec};`,
      `export * from ${spec};`,
    ]) {
      expect(reaches.test(reaching), `should be an offender: ${reaching}`).toBe(true)
    }
    for (const erased of [`import type { Judging } from ${spec};`, `export type { Judged } from ${spec};`]) {
      expect(reaches.test(erased), `should be allowed: ${erased}`).toBe(false)
    }
  })

  /** And the caller is there, which is the other half of *one*. */
  it('is imported by `conduct.ts`', () => {
    const src = fileURLToPath(new URL('../src/conduct.ts', import.meta.url))
    const wiring = readFileSync(src, 'utf8')
    expect(wiring).toMatch(/from ["']\.\/run-attempt\.ts["']/)
    expect(wiring).toMatch(/from ["']\.\/attempt-steps\.ts["']/)
    expect(wiring).toContain('runAttemptEffect({')
  })
})

// ------------------------------------------------ the StepEnded a route names ----

/**
 * #931: `PassRouted`'s offer names the `StepEnded` its proposal came from. The
 * routes are appended in one batch after the walk, so the version is the one
 * `emit` answered at the moment of each `StepEnded`, never a position.
 */
describe('a route names the StepEnded it was taken from', () => {
  /** An `emit` that numbers what it is given, the way a stream does. */
  const numbering = () => {
    const seen: AttemptEvent[] = []
    return { emit: (event: AttemptEvent) => seen.push(event), seen }
  }

  const finding = (claim: string): ActionFinding => ({
    file: 'packages/conductor/src/run-attempt.ts',
    line: 1,
    claim,
    failureScenario: 'it does the wrong thing',
    severity: 'major',
  })

  const endedAction = (seen: readonly AttemptEvent[], version: number, name: string) => {
    const event = seen[version - 1]
    expect(event?.type).toBe('StepEnded')
    const outcome = (event!.data as { outcome: { actions: { name: string; evidence: string; result: unknown }[] } })
      .outcome
    const action = outcome.actions.find((a) => a.name === name)
    expect(action).toBeDefined()
    return action!
  }

  it('names a different StepEnded for each lap, including a review that passed carrying findings', async () => {
    const { bodies } = watching()
    let reviews = 0
    let builds = 0
    const actionsAt: AttemptOptions['actionsAt'] = (step) =>
      step === 'review'
        ? [
            canned('cold reviewer', {
              verdict: 'failed',
              evidence: `read the diff, lap ${reviews}`,
              findings: [finding(`blocker ${reviews++}`)],
            }),
          ]
        : step === 'build'
          ? [
              canned(
                'tests',
                builds++ < 2 ? PASSED : { verdict: 'failed', evidence: 'the third build is red', findings: [] },
              ),
            ]
          : step === 'implement'
            ? [committedSomething('write the change')]
            : []
    const { emit, seen } = numbering()

    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
      judge: async () => ({ next: 'implement', named: 'test', why: 'the lines, not the approach' }),
    })

    expect(result.routes.map((r) => r.offer.proposal._tag)).toEqual(['ReviewFindings', 'ReviewFindings', 'BuildRed'])
    const versions = result.routes.map((r) => r.ended?.version)
    expect(new Set(versions).size).toBe(3)
    for (const route of result.routes) {
      expect(route.ended).not.toBeNull()
      const named = endedAction(seen, route.ended!.version, route.ended!.action)
      const proposal = route.offer.proposal
      if (proposal._tag === 'BuildRed') {
        expect(named.evidence).toEqual(proposal.output)
      } else if (proposal._tag === 'ReviewFindings') {
        expect((named.result as { assessment: { findings: unknown } }).assessment.findings).toEqual(proposal.findings)
      }
    }
    // The first two are reviews that ended `passed`, so `reported` was null for them.
    expect(seen[result.routes[0]!.ended!.version - 1]).toMatchObject({ type: 'StepEnded' })
  })

  it('carries null where the proposal came from no StepEnded', async () => {
    const { bodies } = watching({ design: asked('which one did you mean?') })
    const { actionsAt } = watchingActions()
    const { emit } = numbering()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.routes).toHaveLength(1)
    expect(result.routes[0]!.ended).toBeNull()
  })

  it('carries null when emit does not number what it is given', async () => {
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      build: [canned('tests', { verdict: 'failed', evidence: '3 failing', findings: [] })],
    })
    const { emit } = events()

    const result = await runAttempt({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(result.routes.map((r) => r.ended)).toEqual([null])
  })
})

// ------------------------------------------------- a transient cut-off (#1201) ----

/** Walk to the end on a `TestClock`, so a wait of minutes costs nothing. */
const walkOnTestClock = (options: AttemptOptions) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        runAttemptEffect({
          ...attemptPortsFrom({ resetToHead: async () => ({ head: 'reset-head' }), ...options }),
          ...((h) => (h === undefined ? {} : { headNow: h }))(
            (options as { headNow?: AttemptPortOptions['headNow'] }).headNow,
          ),
        }),
      )
      for (let i = 0; i < 8; i++) yield* TestClock.adjust('20 minutes')
      return yield* Fiber.join(fiber)
    }).pipe(Effect.provide(TestClock.layer())),
  )

const crashed = (detail: string, interrupted: 'crash' | 'timeout' = 'crash'): ActionResult => ({
  verdict: 'did-not-finish',
  evidence: detail,
  findings: [],
  interrupted,
})

describe('a run a transient API error cut off is run again in place (#1201)', () => {
  /** An `implement` that crashes with each detail in turn, then commits. */
  const implementing = (details: readonly string[], interrupted: 'crash' | 'timeout' = 'crash') => {
    const contexts: ActionContext[] = []
    const { actionsAt: base } = watchingActions()
    let lap = 0
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === 'implement'
        ? [
            {
              name: 'write the change',
              kind: 'agent',
              yields: 'commit',
              run: async (seenWith) => {
                contexts.push(seenWith)
                const detail = details[lap++]
                return detail === undefined
                  ? { ...PASSED, head: 'feedface00' }
                  : { ...crashed(detail, interrupted), runtime: 'claude-code' }
              },
            },
          ]
        : base(step, actions)
    return { actionsAt, contexts }
  }

  it('reruns twice with waits of 1 and 5 minutes, and reaches build', async () => {
    const { bodies } = watching()
    const { actionsAt, contexts } = implementing(['crash: API Error: 503 upstream', 'crash: API Error: 502 gateway'])
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    const reruns = seen.filter((e) => e.type === 'StepRedone').map((e) => e.data)
    expect(reruns).toMatchObject([
      { step: 'implement', rerun: 1, waitMs: 60_000 },
      { step: 'implement', rerun: 2, waitMs: 300_000 },
    ])
    expect(result.end).not.toMatchObject({ _tag: 'WaitOnPerson' })
    expect(result.steps.some((s) => s.step === 'build')).toBe(true)
    // the cut-off visits are history and the rerun is told it is one
    expect(contexts.map((c) => c.rerun)).toEqual([undefined, 1, 2])
  })

  it('saves the head before it writes the redo after an unreadable outcome, and for no other redo (#1398)', async () => {
    const run = async (outcome: 'unreadable' | 'crash', save: { failed: string } | null = null) => {
      const { bodies } = watching()
      const { actionsAt: base } = watchingActions()
      let lap = 0
      const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
        step === 'implement'
          ? [
              {
                name: 'write the change',
                kind: 'agent',
                yields: 'commit',
                run: async () =>
                  lap++ > 0
                    ? { ...PASSED, head: 'feedface00' }
                    : outcome === 'crash'
                      ? { ...crashed('crash: API Error: 503 upstream'), runtime: 'claude-code' }
                      : {
                          verdict: 'did-not-finish' as const,
                          evidence: 'it said so',
                          findings: [],
                          declared: { _tag: 'AgentFailed' as const, why: 'no outcome', said: 'all done' },
                        },
              },
            ]
          : base(step, actions)
      const { emit } = events()
      const order: string[] = []
      await walkOnTestClock({
        recipe: recipeWith({}),
        context,
        emit: (event) => {
          if (event.type === 'StepRedone')
            order.push((event.data as { unread?: boolean }).unread ? 'StepRedone:unread' : 'StepRedone')
          return emit(event)
        },
        bodies,
        actionsAt,
        saveHead: async () => {
          order.push('saveHead')
          return save
        },
      })
      return order
    }
    expect(await run('unreadable')).toEqual(['saveHead', 'StepRedone:unread'])
    expect(await run('crash')).toEqual(['StepRedone'])
    // A save that left no head to continue from (a refused push, a refused publication row) writes no StepRedone.
    expect(await run('unreadable', { failed: 'push refused' })).toEqual(['saveHead'])
  })

  it('holds the fourth transient crash of an attempt, counted over the attempt and not the step', async () => {
    const { bodies } = watching()
    const { actionsAt } = implementing(Array.from({ length: 4 }, () => 'API Error: 503'))
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(3)
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed', cause: 'crash' } })
  })

  /** Each step's action yields what the real one does, so the result the catch makes is read by the real cell. */
  const YIELDS_AT = {
    prepared: 'worktree',
    implement: 'commit',
    build: 'verdict',
    review: 'verdict',
    merge: 'merge',
  } as const

  /** Every action at `at` throws `error` (#1585); every other step is the watching default. */
  const throwingAt = (at: keyof typeof YIELDS_AT, error: Error = new Error('port died')) => {
    const { actionsAt: base } = watchingActions()
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === at
        ? [
            {
              name: `the ${at} action`,
              kind: 'run',
              yields: YIELDS_AT[at],
              run: async () => {
                throw error
              },
            },
          ]
        : base(step, actions)
    return actionsAt
  }

  /** What a spent port loop throws (#1595): the failure's four fields on the error. */
  const portError = (kind: 'transient' | 'lasting' | 'unknown', retries: number, repair: string | null) =>
    Object.assign(new Error('HTTP 401'), { kind, row: null, repair, retries })

  it('redoes a review whose action always throws up to stepRedos, then reaches a person, with no fix round (#1585)', async () => {
    const { bodies } = watching()
    const { emit, seen } = events()

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: throwingAt('review'),
    })

    const redone = seen.filter((e) => e.type === 'StepRedone')
    expect(redone).toHaveLength(BOUNDS.stepRedos)
    expect(redone.every((e) => (e.data as { step?: string }).step === 'review')).toBe(true)
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'AgentCrashed', step: 'review', cause: 'crash' },
    })
    // No refusal, so no fix round was bought: `implement` ran once, the first time, and never again.
    const implementStarts = seen.filter(
      (e) => e.type === 'StepStarted' && (e.data as { step?: string }).step === 'implement',
    )
    expect(implementStarts).toHaveLength(1)
  })

  it('a build action that throws is AgentCrashed at build, never a red build (#1585)', async () => {
    const { bodies } = watching()
    const { emit, seen } = events()

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: throwingAt('build'),
    })

    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'AgentCrashed', step: 'build', cause: 'crash' },
    })
    expect(seen.some((e) => e.type === 'StepRedone')).toBe(false)
  })

  describe.each(['prepared', 'implement', 'review', 'merge'] as const)('a port failure thrown at %s (#1689)', (at) => {
    it.each([
      ['lasting', portError('lasting', 0, 'gh auth login')],
      ['unknown after its retry', portError('unknown', 1, null)],
    ])('%s ends the step as EnvironmentFailed, redone nowhere', async (_name, error) => {
      const { bodies } = watching()
      const { emit, seen } = events()

      const result = await walkOnTestClock({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt: throwingAt(at, error),
      })

      expect(result.end).toMatchObject({
        _tag: 'WaitOnPerson',
        reason: {
          _tag: 'ProposedEscalated',
          proposal: {
            _tag: 'EnvironmentFailed',
            from: at,
            detail: 'HTTP 401',
            retries: (error as { retries: number }).retries,
          },
        },
      })
      expect(seen.some((e) => e.type === 'StepRedone')).toBe(false)
    })
  })

  it('a transient port failure with its retries spent stays a crash, redone in place (#1689, 0108 §24)', async () => {
    const { bodies } = watching()
    const { emit, seen } = events()

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: throwingAt('review', portError('transient', 3, null)),
    })

    expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(BOUNDS.stepRedos)
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'AgentCrashed', step: 'review', cause: 'crash' },
    })
  })

  /** Agent steps that crash with each detail in turn (per step), then pass. */
  const crashingAt = (plan: Partial<Record<'implement' | 'review', readonly string[]>>) => {
    const { actionsAt: base } = watchingActions()
    const laps = { implement: 0, review: 0 }
    const dispatched: string[] = []
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === 'implement' || step === 'review'
        ? [
            {
              name: `agent at ${step}`,
              kind: 'agent',
              yields: step === 'implement' ? 'commit' : 'verdict',
              run: async () => {
                dispatched.push(step)
                const detail = plan[step]?.[laps[step]++]
                return detail === undefined
                  ? { ...PASSED, head: 'feedface00' }
                  : { ...crashed(detail), runtime: 'claude-code' }
              },
            },
          ]
        : base(step, actions)
    return { actionsAt, dispatched }
  }

  it('counts over the attempt, not the step: two at implement, then a third and a fourth at review hold', async () => {
    const { bodies } = watching()
    const { actionsAt } = crashingAt({
      implement: ['API Error: 503', 'API Error: 503'],
      review: ['API Error: 502', 'API Error: 502'],
    })
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    const reruns = seen.filter((e) => e.type === 'StepRedone').map((e) => e.data)
    expect(reruns).toMatchObject([
      { step: 'implement', rerun: 1 },
      { step: 'implement', rerun: 2 },
      { step: 'review', rerun: 3 },
    ])
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed', cause: 'crash' } })
  })

  it('waits the whole of each wait before it dispatches the rerun', async () => {
    const { bodies } = watching()
    const { actionsAt, dispatched } = crashingAt({ implement: ['API Error: 503', 'API Error: 503'] })
    const { emit } = events()

    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(
          runAttemptEffect(
            attemptPortsFrom({
              recipe: recipeWith({}),
              context,
              emit,
              bodies,
              actionsAt,
              resetToHead: async () => ({ head: 'reset-head' }),
            }),
          ),
        )
        yield* TestClock.adjust('1 second')
        expect(dispatched).toEqual(['implement'])
        yield* TestClock.adjust('58 seconds')
        expect(dispatched).toEqual(['implement'])
        yield* TestClock.adjust('1 second')
        expect(dispatched).toEqual(['implement', 'implement'])
        yield* TestClock.adjust('299 seconds')
        expect(dispatched).toEqual(['implement', 'implement'])
        yield* TestClock.adjust('1 second')
        expect(dispatched.slice(0, 3)).toEqual(['implement', 'implement', 'implement'])
        for (let i = 0; i < 4; i++) yield* TestClock.adjust('20 minutes')
        yield* Fiber.join(fiber)
      }).pipe(Effect.provide(TestClock.layer())),
    )
  })

  it('never reuses a dispatch id for an account rerun once a landing retry was spent (#1239)', async () => {
    const { bodies } = watching()
    const { actionsAt, contexts } = implementing([])
    const { emit } = events()

    // Before the split a landing retry shared the redo count, so account rerun 1 held suffix 1 + 1 = 2.
    // Rebuilt, the attempt reads stepRedos 0 and landingRetries 1; rerun 2 must not be :rerun:2 again.
    await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      from: {
        step: 'implement',
        waive: undefined,
        landingRetriesSpent: 1,
        redo: {
          for: { step: 'implement', name: 'write the change', round: 0 },
          prompt: null,
          accountReruns: 2,
          why: 'a person asked to redo it',
        },
      },
    } as unknown as AttemptOptions)

    expect(contexts[0]?.rerun).toBe(3)
    expect(contexts[0]?.rerun).not.toBe(2)
  })

  it("redoes the cut-off step whole from the log's startedAt, spending no stepRedos (#1246)", async () => {
    const { bodies } = watching()
    const { actionsAt, contexts } = implementing([])
    const { emit, seen } = events()

    await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      from: {
        step: 'implement',
        waive: undefined,
        stepRedosSpent: 1,
        redo: {
          for: { step: 'implement', name: 'write the change', round: 0 },
          prompt: 'the recorded brief',
          accountReruns: 1,
          why: "the account's limit cut it off",
          startedAt: 'started-at-sha',
        },
      },
    } as unknown as AttemptOptions)

    expect(contexts[0]?.redo).toEqual({
      why: "the account's limit cut it off",
      startedAt: 'started-at-sha',
      head: context.onSha,
    })
    expect(contexts[0]?.recorded).toEqual({ name: 'write the change', prompt: 'the recorded brief' })
    expect(seen.some((e) => e.type === 'StepRedone')).toBe(false)
    const started = seen.find((e) => e.type === 'StepStarted' && (e.data as { step: string }).step === 'implement')
    expect(((started?.data ?? {}) as { startedAt?: string }).startedAt).toBe('started-at-sha')
  })

  it('carries the head a step started at, not the logical head, onto an in-attempt redo (#1246)', async () => {
    const { bodies } = watching()
    const { actionsAt, contexts } = implementing(['API Error: 503'])
    const { emit, seen } = events()

    await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      headNow: () => Effect.succeed('drafted-head'),
    } as unknown as AttemptOptions)

    const starts = seen
      .filter((e) => e.type === 'StepStarted' && (e.data as { step: string }).step === 'implement')
      .map((e) => (e.data as { startedAt?: string }).startedAt)
    expect(starts).toEqual(['drafted-head', 'drafted-head'])
    expect(contexts.at(-1)?.redo?.startedAt).toBe('drafted-head')
  })

  it('writes the head a step arrived at on a fresh StepStarted (#1246)', async () => {
    const { bodies } = watching()
    const { actionsAt } = implementing([])
    const { emit, seen } = events()

    await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      from: { step: 'implement', waive: undefined },
    } as unknown as AttemptOptions)

    const started = seen.find((e) => e.type === 'StepStarted' && (e.data as { step: string }).step === 'implement')
    expect(((started?.data ?? {}) as { startedAt?: string }).startedAt).toBe(context.onSha)
  })

  it('spends what a continuation already spent', async () => {
    const { bodies } = watching()
    const { actionsAt } = implementing(['API Error: 503'])
    const { emit, seen } = events()

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      from: { step: 'implement', waive: undefined, stepRedosSpent: 3 },
    } as unknown as AttemptOptions)

    expect(seen.some((e) => e.type === 'StepRedone')).toBe(false)
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed' } })
  })

  it.each([
    ['the account wall', "You've hit your monthly spend limit · API Error: 503"],
    ['the Codex account wall', "You've hit your usage limit"],
  ])('holds for %s, spending no redo (#1249, 0108 §11)', async (_name, detail) => {
    const { bodies } = watching()
    const { actionsAt } = implementing([detail])
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen.some((e) => e.type === 'StepRedone')).toBe(false)
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed', detail } })
  })

  it.each([
    ['a sentence on no row', 'the model wandered off'],
    ['a bare 403', 'API Error: 403 Forbidden'],
    ['no words at all', ''],
  ])('redoes %s while stepRedos is left, then holds for a person (#1249)', async (_name, detail) => {
    const { bodies } = watching()
    const { actionsAt, contexts } = implementing([detail, detail, detail, detail])
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(contexts).toHaveLength(4)
    expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(3)
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed' } })
  })

  it('stops a redo of a review whose reset left HEAD somewhere other than the reviewed head (#1599)', async () => {
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    let reviews = 0
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === 'review'
        ? [
            {
              name: 'cold review',
              kind: 'agent',
              yields: 'verdict',
              run: async () => {
                reviews += 1
                return {
                  ...crashed('crash: API Error: 503 upstream', 'crash'),
                  runtime: 'claude-code',
                  restoreFailed: 'the worktree could not be restored to abc1234 after the review: index.lock exists',
                }
              },
            },
          ]
        : base(step, actions)
    const { emit } = events()

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      resetToHead: async () => ({ head: 'f'.repeat(40) }),
    } as unknown as AttemptOptions)

    expect(reviews).toBe(1)
    expect(result.stopped).toMatchObject({
      ending: { because: 'redo-not-started', detail: expect.stringMatching(/index\.lock exists.*fffffff/) },
    })
  })

  it('never reruns a timeout, whatever its detail says', async () => {
    const { bodies } = watching()
    const { actionsAt } = implementing(['API Error: 503'], 'timeout')
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen.some((e) => e.type === 'StepRedone')).toBe(false)
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed', cause: 'timeout' } })
  })
})

describe('a step redone whole reads a file-brief again (#1245)', () => {
  it('reads the file again, so the redo is briefed with what the file says at the head', async () => {
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    let file = 'the design as first written'
    let reads = 0
    const seen: (string | undefined)[] = []
    let lap = 0
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === 'implement'
        ? [
            {
              name: 'read the design',
              kind: 'file-brief',
              yields: 'nothing',
              run: async () => {
                reads += 1
                return { ...PASSED, document: file, locator: 'doc/design.md' }
              },
            },
            {
              name: 'write the change',
              kind: 'agent',
              yields: 'commit',
              run: async (seenWith) => {
                seen.push(seenWith.design?.document)
                if (lap++ === 0) {
                  file = 'the design as the cut-off run edited it'
                  return { ...crashed('API Error: 503'), runtime: 'claude-code' }
                }
                return { ...PASSED, head: 'feedface00' }
              },
            },
          ]
        : base(step, actions)
    const { emit } = events()

    await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen).toEqual(['the design as first written', 'the design as the cut-off run edited it'])
    expect(reads).toBe(2)
  })
})

describe('a file-brief the crash stopped before it ran still runs on the rerun (#1201)', () => {
  it('reads once and holds for the missing file, as it does without the crash', async () => {
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const make = (crashFirst: boolean) => {
      let reads = 0
      let lap = 0
      const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
        step === 'implement'
          ? [
              {
                name: 'write the change',
                kind: 'agent',
                yields: 'commit',
                run: async () =>
                  crashFirst && lap++ === 0
                    ? { ...crashed('API Error: 503'), runtime: 'claude-code' }
                    : { ...PASSED, head: 'feedface00' },
              },
              {
                name: 'read the design',
                kind: 'file-brief',
                yields: 'nothing',
                run: async () => {
                  reads += 1
                  return { verdict: 'failed', evidence: 'doc/missing.md is not there', findings: [] }
                },
              },
            ]
          : base(step, actions)
      return { actionsAt, reads: () => reads }
    }

    const plain = make(false)
    const withCrash = make(true)
    const a = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit: events().emit,
      bodies,
      actionsAt: plain.actionsAt,
    })
    const b = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit: events().emit,
      bodies,
      actionsAt: withCrash.actionsAt,
    })

    expect(plain.reads()).toBe(1)
    expect(withCrash.reads()).toBe(1)
    expect(b.steps.some((s) => s.step === 'build')).toBe(a.steps.some((s) => s.step === 'build'))
    expect(b.end).toEqual(a.end)
  })
})

describe('a step redone whole runs every action again, from its first (#1245)', () => {
  it('runs a preceding run action again, after the worktree was reset to the head', async () => {
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const tree = new Set<string>()
    let cleans = 0
    let lap = 0
    const editsSeenByAgent: boolean[] = []
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === 'implement'
        ? [
            {
              name: 'clean the tree',
              kind: 'run',
              yields: 'nothing',
              run: async () => {
                cleans += 1
                tree.clear()
                return { ...PASSED, evidence: 'cleaned' }
              },
            },
            {
              name: 'write the change',
              kind: 'agent',
              yields: 'commit',
              run: async () => {
                editsSeenByAgent.push(tree.has('uncommitted.ts'))
                if (lap++ === 0) {
                  tree.add('uncommitted.ts')
                  return { ...crashed('API Error: 503'), runtime: 'claude-code' }
                }
                return { ...PASSED, head: 'feedface00' }
              },
            },
          ]
        : base(step, actions)
    const { emit } = events()

    let resets = 0
    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      resetToHead: async () => {
        resets += 1
        // What the reset does: the cut-off run's uncommitted edits are dropped.
        tree.clear()
        return { head: 'reset-head' }
      },
    })

    expect(resets).toBe(1)
    expect(cleans).toBe(2)
    expect(editsSeenByAgent).toEqual([false, false])
    expect(result.steps.some((s) => s.step === 'build')).toBe(true)
  })
})

// ------------------------------------- a setup a registry refused, an answer unread (#1224) ----

describe('a rule runs a step again in place before any judge (#1224, 0108 §18)', () => {
  const REGISTRY = ' ERR_PNPM_FETCH_503  GET https://registry.npmjs.org/left-pad: Service Unavailable'

  /** `prepared` fails with each output in turn, then passes. */
  const installing = (outputs: readonly string[]) => {
    const contexts: ActionContext[] = []
    const { actionsAt: base } = watchingActions()
    let lap = 0
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === 'prepared'
        ? [
            {
              name: 'install',
              kind: 'run',
              yields: 'verdict',
              run: async (seenWith) => {
                contexts.push(seenWith)
                const output = outputs[lap++]
                return output === undefined
                  ? PASSED
                  : { verdict: 'failed', evidence: output, findings: [], runtime: 'claude-code' }
              },
            },
          ]
        : base(step, actions)
    return { actionsAt, contexts }
  }

  it('reruns prepared after 1 minute on a registry 5xx, counts one retry, and asks no judge', async () => {
    const { bodies } = watching()
    const { actionsAt, contexts } = installing([REGISTRY])
    const { emit, seen } = events()
    let judged = 0
    const judge = () => {
      judged += 1
      return Effect.die('no judge may be asked')
    }

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      judge: judge as never,
    })

    expect(judged).toBe(0)
    expect(seen.filter((e) => e.type === 'StepRedone').map((e) => e.data)).toMatchObject([
      { step: 'prepared', rerun: 1, waitMs: 60_000 },
    ])
    expect(contexts).toHaveLength(2)
    // The whole step again, from its first action: nothing is skipped as already done.
    expect(contexts[1]!.rerun).toBe(1)
    expect(contexts[1]!.redo).toMatchObject({ head: 'reset-head' })
    expect(result.steps.some((s) => s.step === 'implement')).toBe(true)
    expect(result.end).not.toMatchObject({ _tag: 'WaitOnPerson' })
    expect(result.routes).toHaveLength(1)
    expect(result.routes[0]).toMatchObject({ reply: { _tag: 'Selected', candidate: 'rerun-setup' } })
  })

  it('waits the whole minute on the clock before running prepared again', async () => {
    const { bodies } = watching()
    const { actionsAt, contexts } = installing([REGISTRY])
    const { emit } = events()
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(
          runAttemptEffect(
            attemptPortsFrom({
              recipe: recipeWith({}),
              context,
              emit,
              bodies,
              actionsAt,
              resetToHead: async () => ({ head: 'reset-head' }),
            }),
          ),
        )
        yield* TestClock.adjust('59 seconds')
        expect(contexts).toHaveLength(1)
        yield* TestClock.adjust('2 seconds')
        for (let i = 0; i < 4; i++) yield* TestClock.adjust('20 minutes')
        yield* Fiber.join(fiber)
      }).pipe(Effect.provide(TestClock.layer())),
    )
    expect(contexts).toHaveLength(2)
  })

  it('holds for a person on setup output that is on no registry row, as today', async () => {
    const { bodies } = watching()
    const { actionsAt } = installing(['ERR_PNPM_FETCH_404  GET https://registry.npmjs.org/nope: Not Found'])
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen.some((e) => e.type === 'StepRedone')).toBe(false)
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'SetupRefused' } },
    })
  })

  it('gives today’s answer once the attempt has spent its transient retries', async () => {
    const { bodies } = watching()
    const { actionsAt } = installing(Array.from({ length: 4 }, () => REGISTRY))
    const { emit, seen } = events()

    const result = await walkOnTestClock({ recipe: recipeWith({}), context, emit, bodies, actionsAt })

    expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(3)
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { proposal: { _tag: 'SetupRefused' } } })
  })

  describe('an agent whose answer could not be read', () => {
    const unreadable: ActionResult = { verdict: 'failed', evidence: 'garbled', findings: [], unreadable: true }
    const recipe = () => recipeWith({ review: [{ name: 'cold review', agent: 'claude-code', prompt: '' }] })

    /** A reviewer that answers each of `answers` in turn, then passes. */
    const reviewing = (answers: readonly ActionResult[]) => {
      const contexts: ActionContext[] = []
      const { actionsAt: base } = watchingActions()
      let lap = 0
      const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
        step === 'review'
          ? [
              {
                name: 'cold review',
                kind: 'agent',
                yields: 'verdict',
                run: async (seenWith) => {
                  contexts.push(seenWith)
                  return { ...(answers[lap++] ?? PASSED), runtime: 'claude-code' }
                },
              },
            ]
          : base(step, actions)
      return { actionsAt, contexts }
    }

    it('is asked once more as a step redone whole, after the wait, under a new dispatch id, and spends no round', async () => {
      const { bodies } = watching()
      const { actionsAt, contexts } = reviewing([unreadable])
      const { emit, seen } = events()
      let resets = 0

      const result = await walkOnTestClock({
        recipe: recipe(),
        context,
        emit,
        bodies,
        actionsAt,
        resetToHead: async () => {
          resets += 1
          return { head: 'reset-head' }
        },
      })

      expect(resets).toBe(1)
      expect(contexts.map((c) => c.rerun)).toEqual([undefined, 1])
      expect(contexts[1]!.redo).toMatchObject({ head: 'reset-head' })
      const ids = contexts.map((c) => rerunId('pass-1:review:cold review:abc1234', c))
      expect(new Set(ids).size).toBe(2)
      expect(ids[1]).toMatch(/:rerun:1$/)
      expect(seen.filter((e) => e.type === 'StepRedone').map((e) => e.data)).toMatchObject([
        { step: 'review', rerun: 1, waitMs: 60_000 },
      ])
      expect(result.routes).toHaveLength(1)
      expect(result.routes[0]).toMatchObject({ reply: { _tag: 'Selected', candidate: 'ask-again' } })
      expect(result.end).not.toMatchObject({ _tag: 'WaitOnPerson' })
      expect(result.steps.filter((s) => s.step === 'implement')).toHaveLength(1)
    })

    it('is asked again more than once, then goes to a person when stepRedos is spent (#1249)', async () => {
      const { bodies } = watching()
      const { actionsAt, contexts } = reviewing([unreadable, unreadable, unreadable, unreadable])
      const { emit, seen } = events()

      const result = await walkOnTestClock({ recipe: recipe(), context, emit, bodies, actionsAt })

      expect(contexts).toHaveLength(4)
      expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(3)
      expect(result.end).toMatchObject({
        _tag: 'WaitOnPerson',
        reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'AnswerUnreadable', from: 'review' } },
      })
    })

    it('spends one count for an ask-again and a crash alike (#1249)', async () => {
      const { bodies } = watching()
      const { actionsAt, contexts } = reviewing([
        unreadable,
        crashed('crash: API Error: 503 upstream'),
        unreadable,
        unreadable,
      ])
      const { emit, seen } = events()

      const result = await walkOnTestClock({ recipe: recipe(), context, emit, bodies, actionsAt })

      expect(contexts).toHaveLength(4)
      expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(3)
      expect(result.end).toMatchObject({
        _tag: 'WaitOnPerson',
        reason: { proposal: { _tag: 'AnswerUnreadable', from: 'review' } },
      })
    })

    it('gives today’s offer once the transient retries are spent', async () => {
      const { bodies } = watching()
      const { actionsAt: reviewer, contexts } = reviewing([unreadable])
      // Three transient crashes at `implement` spend the attempt's whole count first.
      let crashes = 0
      const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
        step === 'implement'
          ? [
              {
                name: 'write the change',
                kind: 'agent',
                yields: 'commit',
                run: async () =>
                  crashes++ < 3
                    ? { ...crashed('crash: API Error: 503 upstream'), runtime: 'claude-code' }
                    : { ...PASSED, head: 'feedface00' },
              },
            ]
          : reviewer(step, actions)
      const { emit, seen } = events()

      const result = await walkOnTestClock({ recipe: recipe(), context, emit, bodies, actionsAt })

      expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(3)
      expect(contexts).toHaveLength(1)
      expect(result.end).toMatchObject({
        _tag: 'WaitOnPerson',
        reason: { proposal: { _tag: 'AnswerUnreadable' } },
      })
    })
  })
})

// ------------------------------------------- a step redone whole, from the head (#1245) ----

describe('a step redone whole is reset to the head first, then run from its first action (#1245)', () => {
  const STEPS = [
    ['design', 'design'],
    ['implement', 'commit'],
    ['review', 'verdict'],
  ] as const

  /** A `run:` then an `agent:` at one step; the agent crashes with each detail in turn, then passes. */
  const runThenAgent = (at: 'design' | 'implement' | 'review', details: readonly string[]) => {
    const { actionsAt: base } = watchingActions()
    const log: string[] = []
    const contexts: ActionContext[] = []
    let lap = 0
    const yields = STEPS.find(([step]) => step === at)![1]
    const actionsAt: AttemptOptions['actionsAt'] = (step, actions) =>
      step === at
        ? [
            {
              name: 'prepare the tree',
              kind: 'run',
              yields: 'nothing',
              run: async () => {
                log.push('run')
                return PASSED
              },
            },
            {
              name: 'the agent',
              kind: 'agent',
              yields,
              run: async (seenWith) => {
                log.push('agent')
                contexts.push(seenWith)
                const detail = details[lap++]
                return detail === undefined
                  ? { ...PASSED, ...(at === 'implement' ? { head: 'feedface00' } : {}), runtime: 'claude-code' }
                  : { ...crashed(detail), runtime: 'claude-code' }
              },
            },
          ]
        : base(step, actions)
    return { actionsAt, log, contexts }
  }

  it.each(STEPS)('%s: a transient crash is followed by a reset, then every action again from the first', async (at) => {
    const { bodies } = watching()
    const { actionsAt, log, contexts } = runThenAgent(at, ['API Error: 503'])
    const { emit, seen } = events()
    const resets: string[] = []

    await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      resetToHead: async () => {
        resets.push('reset')
        log.push('reset')
        return { head: 'reset-head' }
      },
    })

    expect(resets).toHaveLength(1)
    expect(log.slice(0, 5)).toEqual(['run', 'agent', 'reset', 'run', 'agent'])
    expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(1)
    // Every agent of a redone step is under the redo's suffix, and the first one is handed the paragraph.
    expect(contexts.map((c) => c.rerun)).toEqual([undefined, 1])
    expect(contexts[0]!.redo).toBeUndefined()
    expect(contexts[1]!.redo).toMatchObject({ why: 'a transient API error: API Error: 503', head: 'reset-head' })
  })

  it('appends StepRedone before the wait, and resets only after it', async () => {
    const { bodies } = watching()
    const { actionsAt, log } = runThenAgent('implement', ['API Error: 503'])
    const dispatched = {
      get agents() {
        return log.filter((entry) => entry === 'agent')
      },
    }
    const { emit, seen } = events()
    let resets = 0

    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(
          runAttemptEffect(
            attemptPortsFrom({
              recipe: recipeWith({}),
              context,
              emit,
              bodies,
              actionsAt,
              resetToHead: async () => {
                resets += 1
                return { head: 'reset-head' }
              },
            }),
          ),
        )
        yield* TestClock.adjust('1 second')
        expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(1)
        expect(resets).toBe(0)
        yield* TestClock.adjust('58 seconds')
        expect(resets).toBe(0)
        yield* TestClock.adjust('2 seconds')
        expect(resets).toBe(1)
        for (let i = 0; i < 4; i++) yield* TestClock.adjust('20 minutes')
        yield* Fiber.join(fiber)
      }).pipe(Effect.provide(TestClock.layer())),
    )
    expect(dispatched.agents).toEqual(['agent', 'agent'])
  })

  it('goes to a person, as before, once the attempt has spent its redos: nothing is waited, reset or run', async () => {
    const { bodies } = watching()
    const { actionsAt, log } = runThenAgent('implement', ['API Error: 503'])
    const dispatched = {
      get agents() {
        return log.filter((entry) => entry === 'agent')
      },
    }
    const { emit, seen } = events()
    let resets = 0

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      from: { step: 'implement', waive: undefined, stepRedosSpent: 3 },
      resetToHead: async () => {
        resets += 1
        return { head: 'reset-head' }
      },
    } as unknown as AttemptOptions)

    expect(resets).toBe(0)
    expect(dispatched.agents).toEqual(['agent'])
    expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(0)
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'AgentCrashed' } })
  })

  it('never dispatches an agent into a tree it could not reset: it ends at a person with git’s words', async () => {
    const { bodies } = watching()
    const { actionsAt, log } = runThenAgent('implement', ['API Error: 503'])
    const dispatched = {
      get agents() {
        return log.filter((entry) => entry === 'agent')
      },
    }
    const { emit, seen } = events()

    const result = await walkOnTestClock({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      resetToHead: async () => ({ failed: 'git reset refused it: index.lock exists' }),
    })

    expect(dispatched.agents).toEqual(['agent'])
    // The redo was spent before anything was waited for, and the log says no dispatch followed.
    expect(seen.filter((e) => e.type === 'StepRedone')).toHaveLength(1)
    expect(result.stopped).toMatchObject({
      step: 'implement',
      ending: { ending: 'did-not-finish', detail: expect.stringContaining('git reset refused it: index.lock exists') },
    })
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'AgentCrashed', detail: expect.stringContaining('index.lock exists') },
    })
  })

  it('stands a conflict round’s merge up again after the reset, which aborted it', async () => {
    const { bodies } = watching()
    const { actionsAt } = runThenAgent('implement', ['API Error: 503'])
    const { emit } = events()
    const order: string[] = []
    const baseSha = 'b'.repeat(40)

    const ports = {
      ...attemptPortsFrom({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt,
        from: { step: 'implement', waive: undefined, conflict: { baseSha, paths: ['a.ts'] } },
        resetToHead: async () => {
          order.push('reset')
          return { head: 'reset-head' }
        },
      } as unknown as AttemptOptions),
      mergeForConflict: (sha: string) =>
        Effect.sync(() => {
          order.push(`merge ${sha === baseSha}`)
          return { conflicted: { paths: ['a.ts'], fromSha: 'f'.repeat(40) } }
        }),
    }
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runAttemptEffect(ports))
        for (let i = 0; i < 8; i++) yield* TestClock.adjust('20 minutes')
        return yield* Fiber.join(fiber)
      }).pipe(Effect.provide(TestClock.layer())),
    )

    expect(order).toEqual(['merge true', 'reset', 'merge true'])
  })

  it('does not merge the base in again when the fixer had already committed the merge', async () => {
    const { bodies } = watching()
    const { actionsAt } = runThenAgent('implement', ['API Error: 503'])
    const { emit } = events()
    const order: string[] = []
    const baseSha = 'b'.repeat(40)
    const ports = {
      ...attemptPortsFrom({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt,
        from: { step: 'implement', waive: undefined, conflict: { baseSha, paths: ['a.ts'] } },
        resetToHead: async () => {
          order.push('reset')
          return { head: 'reset-head' }
        },
      } as unknown as AttemptOptions),
      mergeForConflict: () =>
        Effect.sync(() => {
          order.push('merge')
          return { conflicted: { paths: ['a.ts'], fromSha: 'f'.repeat(40) } }
        }),
      mergeAlreadyIn: (sha: string) => Effect.sync(() => order.push(`in ${sha === baseSha}`) > 0 && true),
    }
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(runAttemptEffect(ports))
        for (let i = 0; i < 8; i++) yield* TestClock.adjust('20 minutes')
        return yield* Fiber.join(fiber)
      }).pipe(Effect.provide(TestClock.layer())),
    )

    expect(order).toEqual(['merge', 'reset', 'in true'])
  })
})

describe('an implementer that found the work already on the base (#1251, 0108 §21)', () => {
  const BASE = 'b45e000'
  const items = [
    { item: 'the importer takes the lock', evidence: 'src/importer.ts:12' },
    { item: 'a test pins it', evidence: 'unit/importer.test.ts:30' },
  ]
  /** An implementer that changed nothing and declared `AlreadyDone`, carrying what `conduct.ts` adds. */
  const alreadyDone = (): Action => ({
    name: 'write the change',
    kind: 'agent',
    yields: 'commit',
    run: async () => ({
      verdict: 'passed',
      evidence: 'nothing to change',
      findings: [],
      declared: { _tag: 'AlreadyDone', items, baseSha: BASE, bodyVersion: 4 },
    }),
  })
  const reviewing = (answer: (ctx: ActionContext) => ActionResult, seen: ActionContext[]): Action => ({
    name: 'cold reviewer',
    kind: 'agent',
    yields: 'verdict',
    run: async (ctx) => {
      seen.push(ctx)
      return answer(ctx)
    },
  })
  const ceilings = { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 }
  const recipe = recipeWith({ review: [{ name: 'cold reviewer', agent: 'claude-code', prompt: 'look' }] })

  it('runs review on the evidence at the base — build is not visited — and a person confirms a ticket with no split', async () => {
    const seen: ActionContext[] = []
    const { bodies } = watching()
    const { actionsAt, ran } = watchingActions({
      implement: [alreadyDone()],
      review: [reviewing(() => PASSED, seen)],
    })
    const { emit } = events()
    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt, ceilings })

    // The agent was dispatched, once, and handed the evidence and the base — not a diff.
    expect(seen).toHaveLength(1)
    expect(seen[0]!.alreadyDone).toEqual({ baseSha: BASE, items })
    expect(ran.map((r) => r.step)).not.toContain('build')
    expect(ran.map((r) => r.step)).not.toContain('merge')
    expect(result.routes.map((r) => r.reply)).toMatchObject([{ _tag: 'Selected', candidate: 'check-done' }])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'SatisfiedUnconfirmed', baseSha: BASE, bodyVersion: 4, items },
    })
    expect(outcomeOf(result.end)).toBe('blocked')
  })

  it('ends a split parent satisfied at once, naming the base, the body version and each item', async () => {
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      implement: [alreadyDone()],
      review: [reviewing(() => PASSED, [])],
    })
    const { emit } = events()
    const result = await runAttempt({ recipe, context, emit, bodies, actionsAt, ceilings, splitParent: true })

    expect(result.end).toEqual({ _tag: 'Satisfied', baseSha: BASE, bodyVersion: 4, items })
    expect(outcomeOf(result.end)).toBe('satisfied')
  })

  it('asks a person where no reviewer answered, rather than calling an unread claim satisfied', async () => {
    const { bodies } = watching()
    const { actionsAt } = watchingActions({ implement: [alreadyDone()], review: [] })
    const { emit } = events()
    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt,
      ceilings,
      splitParent: true,
    })

    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'AlreadyDone' } },
    })
  })

  it('answers an unmet item as fixRefusal by rule — no judge is dispatched, even one declared at findings — and review is ordinary after it', async () => {
    const seen: ActionContext[] = []
    const unmet: ActionFinding = {
      file: 'src/importer.ts',
      line: 12,
      claim: 'the lock is not taken at the base',
      failureScenario: 'a test pins it',
      severity: 'major',
    }
    let implementations = 0
    const { bodies } = watching()
    const { actionsAt } = watchingActions({})
    const at: AttemptOptions['actionsAt'] = (step, actions) =>
      step === 'implement'
        ? [implementations++ === 0 ? alreadyDone() : committedSomething('write the change', COMMITTED)]
        : step === 'review'
          ? [
              reviewing(
                (ctx) =>
                  ctx.alreadyDone === undefined
                    ? PASSED
                    : { verdict: 'failed', evidence: 'one item unmet', findings: [unmet] },
                seen,
              ),
            ]
          : actionsAt(step, actions)
    const { emit } = events()
    let judged = 0
    const result = await runAttempt({
      recipe: recipeWith({ review: [{ name: 'cold reviewer', agent: 'claude-code', prompt: 'look' }], proposed: [] }),
      context,
      emit,
      bodies,
      actionsAt: at,
      ceilings,
      judge: async () => {
        judged += 1
        return { next: 'implement', named: 'test', why: 'asked' }
      },
    })

    expect(judged).toBe(0)
    expect(result.routes.map((r) => r.reply)).toMatchObject([
      { _tag: 'Selected', candidate: 'check-done' },
      { _tag: 'Selected', candidate: 'fix-lines' },
    ])
    expect(result.routes[1]!.offer.proposal).toMatchObject({
      _tag: 'ReviewFindings',
      findings: [{ failureScenario: 'a test pins it' }],
    })
    // Implement again on the head, then an ordinary review: the check is over.
    expect(implementations).toBe(2)
    expect(seen.map((c) => c.alreadyDone !== undefined)).toEqual([true, false])
    expect(seen[1]!.recheck).toEqual([unmet])
  })
  it("with no fix round left, a refused check is a person's — never a judge declared at findings", async () => {
    const unmet: ActionFinding = {
      file: 'src/importer.ts',
      line: 12,
      claim: 'the lock is not taken at the base',
      failureScenario: 'a test pins it',
      severity: 'major',
    }
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      implement: [alreadyDone()],
      review: [reviewing(() => ({ verdict: 'failed', evidence: 'unmet', findings: [unmet] }), [])],
    })
    const { emit } = events()
    let judged = 0
    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings: { ...ceilings, refusalFixes: 0, newAttempts: 1 },
      judge: async () => {
        judged += 1
        return { next: 'implement', named: 'test', why: 'asked' }
      },
    })
    expect(judged).toBe(0)
    expect(result.end._tag).toBe('WaitOnPerson')
  })

  it('a continuation that resumes the review keeps check mode, so an empty diff is not passed unread', async () => {
    const seen: ActionContext[] = []
    const { bodies } = watching()
    const { actionsAt } = watchingActions({ review: [reviewing(() => PASSED, seen)] })
    const { emit } = events()
    const result = await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings,
      splitParent: true,
      from: { step: 'review', alreadyDone: { baseSha: BASE, bodyVersion: 4, items } } as never,
    })
    expect(seen[0]!.alreadyDone).toEqual({ baseSha: BASE, items })
    expect(result.end).toMatchObject({ _tag: 'Satisfied', baseSha: BASE })
  })

  it('a continuation that resumes at implement (a granted fix) is not a check', async () => {
    const seen: ActionContext[] = []
    const { bodies } = watching()
    const { actionsAt } = watchingActions({
      implement: [committedSomething('write the change', COMMITTED)],
      review: [reviewing(() => PASSED, seen)],
    })
    const { emit } = events()
    await runAttempt({
      recipe,
      context,
      emit,
      bodies,
      actionsAt,
      ceilings,
      from: { step: 'implement', alreadyDone: { baseSha: BASE, bodyVersion: 4, items } } as never,
    })
    expect(seen[0]!.alreadyDone).toBeUndefined()
  })
})

// ------------------------------------------------- a rerun that carries its green checks (#1919) ----

describe('a rerun a judge bought carries the run checks that passed on the same head (#1919)', () => {
  const RED = evidenceOfRed(
    'cases/1.md',
    [
      {
        name: 'A closed PR',
        line: 10,
        message: null,
        steps: [
          {
            line: 12,
            name: 'check: the column is Merged',
            status: 'failed',
            message: 'it said Open',
            screenshot: null,
          },
        ],
      },
    ],
    true,
  )
  /** The head `implement` leaves, which is the one every `build` visit is on. */
  const S = COMMITTED
  const answer = (cause: 'flaky' | 'code' | 'tooling') =>
    ({
      line: 12,
      cause,
      why: 'why 12',
      ...(cause === 'tooling'
        ? {
            blocked: {
              line: 12,
              sentence: 'sentence 12',
              useCase: 'uc',
              caseKey: 'kuc',
              stepIndex: 0,
              environment: 'web',
              part: 'seed',
              quote: 'refused',
              ticket: '1830',
              url: null,
              lingtaiIssue: false,
            },
          }
        : {}),
    }) as const

  /** `build: [test, acceptance]`: `test` always green, `acceptance` red once; the reset leaves `resetHead`. */
  async function walk(cause: 'flaky' | 'code' | 'tooling', resetHead: string) {
    const ran: string[] = []
    const test: Action = {
      name: 'test',
      kind: 'run',
      yields: 'verdict',
      run: async () => (ran.push('test'), { verdict: 'passed', evidence: 'npm test exited 0', findings: [] }),
    }
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async () => ({ ...PASSED, head: COMMITTED }),
    }
    let reds = 0
    const acceptance: Action = {
      name: 'acceptance',
      kind: 'verify',
      yields: 'verdict',
      run: async () => (
        ran.push('acceptance'),
        reds++ < 1 ? { verdict: 'failed', evidence: RED, findings: [] } : PASSED
      ),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit, seen } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer] : step === 'build' ? [test, acceptance] : base(step, actions),
      headNow: async () => S,
      resetToHead: async () => ({ head: resetHead }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async () => ({ lines: [answer(cause)], named: 'test', why: 'judged' }),
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    const builds = seen
      .filter((e) => e.type === 'StepEnded')
      .map(
        (e) =>
          e.data as {
            outcome: {
              step: string
              actions: { name: string; onSha: string; evidence: string; result: { _tag: string } }[]
            }
          },
      )
      .filter((d) => d.outcome.step === 'build')
      .map((d) => d.outcome.actions)
    return { ran, builds, seen }
  }

  it.each(['flaky', 'tooling'] as const)(
    'a %s ruling reruns only the verify: action; test is recorded as passed, carried from its sha',
    async (cause) => {
      const { ran, builds } = await walk(cause, S)
      expect(ran).toEqual(['test', 'acceptance', 'acceptance'])
      expect(builds).toHaveLength(2)
      expect(builds[1]!.map((a) => a.name)).toEqual(['test', 'acceptance'])
      expect(builds[1]![0]).toMatchObject({ onSha: S, result: { _tag: 'Completed' } })
      expect(builds[1]![0]!.evidence).toMatch(new RegExp(`^carried from ${S} — `))
      expect(builds[0]![0]!.evidence).not.toContain('carried')
    },
  )

  it('a head that moved after the reset carries nothing: test runs again', async () => {
    const { ran, builds } = await walk('flaky', 'somewhere-else')
    expect(ran).toEqual(['test', 'acceptance', 'test', 'acceptance'])
    expect(builds[1]![0]!.evidence).not.toContain('carried')
  })

  it('a recovered rerun carries test and hands verify the one run it was bought as (acceptanceOnce)', async () => {
    const ran: string[] = []
    let once: boolean | undefined
    const test: Action = {
      name: 'test',
      kind: 'run',
      yields: 'verdict',
      run: async () => (ran.push('test'), PASSED),
    }
    const acceptance: Action = {
      name: 'acceptance',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (ran.push('acceptance'), (once = ctx.acceptanceOnce), PASSED),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit, seen } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'build' ? [test, acceptance] : base(step, actions),
      headNow: async () => S,
      from: {
        step: 'build',
        waive: [],
        roundsSpent: 1,
        roundLimit: 1,
        carried: [{ name: 'test', evidence: 'npm test exited 0', fromSha: context.onSha }],
      },
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    expect(ran).toEqual(['acceptance'])
    expect(once).toBe(true)
    expect(seen.length).toBeGreaterThan(0)
  })

  it('a fix round for a code line is a new build, and every check runs again', async () => {
    const { ran, builds } = await walk('code', S)
    expect(ran.filter((r) => r === 'test').length).toBeGreaterThanOrEqual(2)
    expect(builds.flat().some((a) => a.evidence.startsWith('carried from'))).toBe(false)
  })
})

// ------------------------------------------------- a red acceptance a judge read by line (#1825) ----

describe('a red acceptance a judge read by line goes to its owners (#1825)', () => {
  const RED = evidenceOfRed(
    'cases/1.md',
    [
      {
        name: 'A closed PR',
        line: 10,
        message: null,
        steps: [
          {
            line: 12,
            name: 'check: the column is Merged',
            status: 'failed',
            message: 'it said Open',
            screenshot: null,
          },
          { line: 15, name: 'look: the pill is muted', status: 'failed', message: 'it was red', screenshot: null },
        ],
      },
    ],
    true,
  )
  const AFTER_CASES = 'ca5e5c0'
  type LineAnswer = {
    line: number
    cause: 'code' | 'cases' | 'tooling' | 'flaky'
    why: string
    blocked?: BlockedLine
  }

  /** A pass whose `build` is red by its `verify:` for the first `reds` runs; each judge answer comes off `answers`. */
  async function walk(answers: LineAnswer[][], reds = 1) {
    const calls: string[] = []
    const asked: Judging[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async (ctx) => (
        calls.push(
          `fixer round ${ctx.round ?? 0} on=${ctx.onSha === AFTER_CASES ? 'after-cases' : 'start'} sees=${[12, 15].filter((n) => ctx.again?.printed?.detail.includes(`:${n}  `)).join(',')}`,
        ),
        { ...PASSED, head: COMMITTED }
      ),
    }
    const cases: Action = {
      name: 'the cases',
      kind: 'acceptance',
      yields: 'design',
      run: async (ctx) => (
        calls.push(
          `cases round ${ctx.round ?? 0} verifyRed=${ctx.again?.verifyRed === true} sees=${[12, 15].filter((n) => ctx.again?.printed?.detail.includes(`:${n}  `)).join(',')}`,
        ),
        ctx.round === 0 ? { ...PASSED } : { ...PASSED, head: AFTER_CASES }
      ),
    }
    let builds = 0
    const blockedAt: (readonly BlockedLine[] | undefined)[] = []
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (
        calls.push('build'),
        blockedAt.push(ctx.blocked),
        builds++ < reds ? { verdict: 'failed', evidence: RED, findings: [] } : PASSED
      ),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit, seen } = events()
    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer, cases] : step === 'build' ? [check] : base(step, actions),
      headNow: async () => AFTER_CASES,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async (on: Judging) => (
        asked.push(on),
        { lines: answers[asked.length - 1] ?? answers.at(-1)!, named: 'test', why: 'judged' }
      ),
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    return { calls, asked, seen, result, blockedAt }
  }
  const at = (n: number, cause: LineAnswer['cause']): LineAnswer => ({ line: n, cause, why: `why ${n}` })
  const round1 = (calls: string[]) => calls.filter((c) => c.includes('round 1'))
  const blockedBy = (n: number): LineAnswer => ({
    ...at(n, 'tooling'),
    blocked: {
      line: n,
      sentence: `sentence ${n}`,
      useCase: 'uc',
      caseKey: 'kuc',
      stepIndex: 0,
      environment: 'web',
      part: 'seed',
      quote: 'refused',
      ticket: '1830',
      url: null,
      lingtaiIssue: false,
    },
  })

  it('every line blocked runs the build again with the blocked lines on its context, as the one run, and no agent (#1826)', async () => {
    const { calls, blockedAt, result } = await walk([[blockedBy(12), blockedBy(15)]])
    expect(calls.filter((c) => c === 'build')).toHaveLength(2)
    expect(calls.filter((c) => c.includes('round 1'))).toEqual([])
    expect(blockedAt[0]).toBeUndefined()
    expect(blockedAt[1]?.map((b) => b.sentence)).toEqual(['sentence 12', 'sentence 15'])
    expect(result.routes[0]).toMatchObject({ reply: { candidate: 'rerun-blocked' } })
  })

  it('a flaky run already spent by an earlier answer does not stop a later answer whose every line is blocked (#1826)', async () => {
    // code + flaky: the fix round's own build is the flaky run, so `casesReruns` is spent; the red that remains is tooling's
    const { calls, result, blockedAt } = await walk([[at(12, 'code'), at(15, 'flaky')], [blockedBy(12)]], 2)
    expect(calls.filter((c) => c === 'build')).toHaveLength(3)
    expect(result.routes.map((r) => (r.reply as { candidate?: string }).candidate)).toEqual([
      'fix-lines',
      'rerun-blocked',
    ])
    expect(blockedAt[2]?.map((b) => b.sentence)).toEqual(['sentence 12'])
  })

  it('a continuation is handed the blocked lines its stream holds, and its first build passes them (#1826)', async () => {
    const seen: (readonly BlockedLine[] | undefined)[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async () => ({ ...PASSED, head: COMMITTED }),
    }
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (seen.push(ctx.blocked), PASSED),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer] : step === 'build' ? [check] : base(step, actions),
      headNow: async () => AFTER_CASES,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async () => ({ lines: [at(12, 'code')], named: 'test', why: 'judged' }),
      from: {
        step: 'implement',
        waive: undefined,
        roundsSpent: 1,
        casesRerunsSpent: 1,
        blockedLines: [blockedBy(15).blocked!],
        redo: {
          for: { step: 'implement', name: 'write the change', round: 1 },
          prompt: null,
          accountReruns: 1,
          why: "the account's limit cut it off",
          lineRound: { role: 'code', lines: [at(12, 'code'), blockedBy(15)], output: RED },
        },
      },
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    expect(seen[0]?.map((b) => b.sentence)).toEqual(['sentence 15'])
  })

  it("a blocked line beside a code line is left out of the implementer's brief and stays blocked for the next build (#1826)", async () => {
    const { calls, blockedAt } = await walk([[at(12, 'code'), blockedBy(15)]])
    expect(round1(calls)).toEqual(['fixer round 1 on=start sees=12'])
    expect(blockedAt[1]?.map((b) => b.sentence)).toEqual(['sentence 15'])
  })

  it('code lines alone run the implementer, told those lines, and never the cases agent', async () => {
    const { calls } = await walk([[at(12, 'code'), at(15, 'code')]])
    expect(round1(calls)).toEqual(['fixer round 1 on=start sees=12,15'])
  })

  it('cases lines alone run the cases agent alone, reviewing, and no implementer', async () => {
    const { calls } = await walk([[at(12, 'cases'), at(15, 'cases')]])
    expect(round1(calls)).toEqual(['cases round 1 verifyRed=true sees=12,15'])
  })

  it('both run the cases agent first and then the implementer, each on its own lines, in one round', async () => {
    const { calls, result } = await walk([[at(12, 'cases'), at(15, 'code')]])
    expect(round1(calls)).toEqual(['cases round 1 verifyRed=true sees=12', 'fixer round 1 on=after-cases sees=15'])
    // One round for the pair: a single fix route, and the build ran again after both.
    expect(result.routes.filter((r) => r.chose === 'implement')).toHaveLength(1)
    expect(calls.at(-1)).toBe('build')
  })

  it('a flaky line beside a code line is left to the next build, and the implementer is told only the code line', async () => {
    const { calls } = await walk([[at(12, 'flaky'), at(15, 'code')]])
    expect(round1(calls)).toEqual(['fixer round 1 on=start sees=15'])
  })

  it('all flaky runs the build again with no agent and no round spent, and says why', async () => {
    const { calls, seen, result } = await walk([[at(12, 'flaky'), at(15, 'flaky')]])
    expect(calls.filter((c) => c === 'build')).toHaveLength(2)
    expect(calls.filter((c) => c.includes('round 1'))).toEqual([])
    const redone = seen.filter((e) => e.type === 'StepRedone')
    expect(redone).toHaveLength(1)
    expect(redone[0]!.data).toMatchObject({ step: 'build', cause: 'acceptance-flaky' })
    expect(result.routes[0]).toMatchObject({ chose: 'build', reply: { candidate: 'rerun-cases' } })
  })

  it("every visit of a split round records its owner and the judge's whole answer on its StepStarted", async () => {
    const { seen } = await walk([[at(12, 'cases'), at(15, 'code')]])
    const rounds = seen
      .filter((e) => e.type === 'StepStarted')
      .map((e) => e.data as { step: string; lineRound?: { role: string; lines: unknown[] } })
      .filter((d) => d.step === 'implement' && d.lineRound !== undefined)
    expect(rounds.map((d) => d.lineRound!.role)).toEqual(['cases', 'code'])
    expect(rounds[0]!.lineRound!.lines).toHaveLength(2)
  })

  it('the run a judge asked for as a flake is handed the one-run flag, and only that run', async () => {
    const seenOnce: (boolean | undefined)[] = []
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (
        seenOnce.push(ctx.acceptanceOnce),
        seenOnce.length < 3 ? { verdict: 'failed', evidence: RED, findings: [] } : PASSED
      ),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'build' ? [check] : base(step, actions),
      headNow: async () => AFTER_CASES,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async () => ({ lines: [at(12, 'flaky'), at(15, 'flaky')], named: 'test', why: 'judged' }),
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    expect(seenOnce[0]).toBeUndefined()
    expect(seenOnce[1]).toBe(true)
  })

  /** A split round a stop cut off, continued as `lineRoundOf` hands it over: the cut-off visit is `role`'s. */
  async function resumedRound(role: 'code' | 'cases', lines: LineAnswer[]) {
    const calls: string[] = []
    const sees = (ctx: ActionContext) =>
      [12, 15].filter((n) => ctx.again?.printed?.detail.includes(`:${n}  `)).join(',')
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async (ctx) => (calls.push(`fixer sees=${sees(ctx)}`), { ...PASSED, head: COMMITTED }),
    }
    const cases: Action = {
      name: 'the cases',
      kind: 'acceptance',
      yields: 'design',
      run: async (ctx) => (calls.push(`cases sees=${sees(ctx)}`), { ...PASSED, head: AFTER_CASES }),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer, cases] : base(step, actions),
      headNow: async () => AFTER_CASES,
      from: {
        step: 'implement',
        waive: undefined,
        roundsSpent: 1,
        redo: {
          for: { step: 'implement', name: 'write the change', round: 1 },
          prompt: null,
          accountReruns: 1,
          why: "the account's limit cut it off",
          ...(role === 'cases' ? { verifyRed: true } : {}),
          lineRound: { role, lines, output: RED },
        },
      },
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    return calls.slice(0, 2)
  }

  it('a cases-only round an account limit cut off is resumed with the cases agent alone, and no implementer', async () => {
    const calls = await resumedRound('cases', [at(12, 'cases'), at(15, 'cases')])
    expect(calls[0]).toBe('cases sees=12,15')
    expect(calls).not.toContain('fixer sees=12,15')
    expect(calls.filter((c) => c.startsWith('fixer'))).toEqual([])
  })

  it('a mixed round cut off in the cases agent keeps its order: the cases agent, then the implementer on its own line', async () => {
    expect(await resumedRound('cases', [at(12, 'cases'), at(15, 'code')])).toEqual(['cases sees=12', 'fixer sees=15'])
  })

  it('a mixed round cut off in the implementer resumes the implementer alone, on the code lines', async () => {
    const calls = await resumedRound('code', [at(12, 'cases'), at(15, 'code')])
    expect(calls[0]).toBe('fixer sees=15')
    expect(calls.filter((c) => c.startsWith('cases'))).toEqual([])
  })

  it('a split round with a flaky line that a stop cut off is resumed with its build still the one run (#1825)', async () => {
    const onces: (boolean | undefined)[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async () => ({ ...PASSED, head: COMMITTED }),
    }
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (onces.push(ctx.acceptanceOnce), { verdict: 'failed', evidence: RED, findings: [] }),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer] : step === 'build' ? [check] : base(step, actions),
      headNow: async () => AFTER_CASES,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async () => ({ lines: [at(12, 'tooling'), at(15, 'tooling')], named: 'test', why: 'judged' }),
      from: {
        step: 'implement',
        waive: undefined,
        roundsSpent: 1,
        casesRerunsSpent: 1,
        redo: {
          for: { step: 'implement', name: 'write the change', round: 1 },
          prompt: null,
          accountReruns: 1,
          why: "the account's limit cut it off",
          lineRound: { role: 'code', lines: [at(12, 'flaky'), at(15, 'code')], output: RED },
        },
      },
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    expect(onces[0]).toBe(true)
  })

  it('a split round with a flaky line whose fixer asked a question is continued with its build still the one run (#1825)', async () => {
    const onces: (boolean | undefined)[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async () => ({ ...PASSED, head: COMMITTED }),
    }
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (onces.push(ctx.acceptanceOnce), { verdict: 'failed', evidence: RED, findings: [] }),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer] : step === 'build' ? [check] : base(step, actions),
      headNow: async () => AFTER_CASES,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async () => ({ lines: [at(12, 'tooling'), at(15, 'tooling')], named: 'test', why: 'judged' }),
      from: {
        step: 'implement',
        waive: undefined,
        roundsSpent: 1,
        casesRerunsSpent: 1,
        flakyOwed: true,
        answered: { key: 'T/w1', accountReruns: 0 },
      },
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    expect(onces[0]).toBe(true)
  })

  /**
   * The whole sequence of #1830 as the real verification ladder sees it: acceptance red twice, the judge answered
   * `flaky`, the fixer asked a question and was answered (a visit with no `lineRound`), then a stop and a resume. What
   * the resume is handed is read off that log by the same two reads `conduct.ts` makes at its sites, and the build that
   * follows is `makeVerifyAction` itself over a machine that is always red and counts its environments.
   */
  describe('an answered fixer visit that a stop then resumes keeps the flaky line its one run (#1830)', () => {
    const lines = [at(12, 'flaky'), at(15, 'code')]
    const visit = (lineRound?: unknown): Envelope =>
      ({
        type: 'StepStarted',
        data: { runId: 'r', step: 'implement', round: 1, ...(lineRound ? { lineRound } : {}) },
      }) as unknown as Envelope
    const refused = {
      type: 'StepEnded',
      data: {
        runId: 'r',
        outcome: StepOutcome.parse({
          step: 'build',
          round: 0,
          actions: [
            ActionRecord.parse({
              plugin: 'verify',
              name: 'acceptance',
              onSha: 'sha',
              evidence: RED,
              yields: 'verdict',
              result: { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } },
            }),
          ],
        }),
      },
    } as unknown as Envelope
    // [the refused build, the split visit with a flaky line, the visit the answer began: it carries no `lineRound`]
    const log = [refused, visit({ role: 'code', lines }), visit()]

    const red: VerifyRunAnswer = {
      _tag: 'Read',
      useCases: [
        {
          name: 'a',
          line: 3,
          status: 'failed',
          message: null,
          steps: [{ line: 4, name: 'open the board', status: 'failed', message: 'it was shut', screenshot: null }],
        },
      ],
    }

    async function resumed(why: string, restored: boolean) {
      const ran: VerifyRunSpec[] = []
      const asked: { offering: Judging['offering']; ran: number }[] = []
      const deps: VerifyPortDeps = {
        readCases: (path) =>
          Effect.succeed(
            path.endsWith('cases.steps.json')
              ? { _tag: 'Absent' }
              : { _tag: 'Text', text: '# t\n\n## a\n- open the board\n' },
          ),
        run: (spec) => (ran.push(spec), Effect.succeed(red)),
        brief: false,
        attemptCases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
        issue: '1830',
        flaky: () => Effect.succeed({ passed: true, findings: [] }),
      }
      const verify = makeVerifyAction({ name: 'verify', environment: 'web' }, deps)
      const check: Action = {
        name: 'the check',
        kind: 'verify',
        yields: 'verdict',
        run: (ctx) => Effect.runPromise(verify.run(ctx)),
      }
      const fixer: Action = {
        name: 'write the change',
        kind: 'agent',
        yields: 'commit',
        run: async () => ({ ...PASSED, head: COMMITTED }),
      }
      const { bodies } = watching()
      const { actionsAt: base } = watchingActions()
      const { emit } = events()
      await runAttempt({
        recipe: recipeWith({}),
        context,
        emit,
        bodies,
        actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
          step === 'implement' ? [fixer] : step === 'build' ? [check] : base(step, actions),
        headNow: async () => AFTER_CASES,
        resetToHead: async () => ({ head: 'reset-head' }),
        stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
        judge: async (on: Judging) => (
          asked.push({ offering: on.offering, ran: ran.length }),
          { lines: [at(12, 'code'), at(15, 'code')], named: 'test', why: 'judged' }
        ),
        from: {
          step: 'implement',
          waive: undefined,
          roundsSpent: 1,
          casesRerunsSpent: 1,
          ...(restored && flakyOwedOf(log) ? { flakyOwed: true as const } : {}),
          redo: {
            for: { step: 'implement', name: 'write the change', round: 1 },
            prompt: null,
            accountReruns: 1,
            why,
            // What the release and RedoStep read: nothing, for the visit the answer began has no `lineRound`.
            ...lineRoundResumedAt('implement', log, 'r'),
          },
        },
        ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
      } as unknown as AttemptOptions)
      return asked
    }

    it.each([
      ["the account's limit cut it off", 'account release'],
      ['a person asked to redo it', 'RedoStep'],
    ])(
      'resumed by %s the third red goes back to the judge, with one environment and no `flaky` on offer (%s)',
      async (why) => {
        const asked = await resumed(why, true)
        expect(asked[0]!.ran).toBe(1)
        expect(asked[0]!.offering).not.toContain('build')
      },
    )

    it('resumed with nothing restored it is the ladder again, two environments: what the bug did', async () => {
      const asked = await resumed("the account's limit cut it off", false)
      expect(asked[0]!.ran).toBe(2)
    })
  })

  it('a second red after the rerun is asked again without `flaky` on offer', async () => {
    const { asked, calls } = await walk(
      [
        [at(12, 'flaky'), at(15, 'flaky')],
        [at(12, 'code'), at(15, 'code')],
      ],
      2,
    )
    expect(asked).toHaveLength(2)
    expect(asked[0]!.offering).toContain('build')
    expect(asked[1]!.offering).not.toContain('build')
    expect(round1(calls)).toEqual(['fixer round 1 on=start sees=12,15'])
  })

  it("a flaky line beside a code line makes the round's build the one run, and a red after it is asked without `flaky`", async () => {
    const onces: (boolean | undefined)[] = []
    const asked: Judging[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async () => ({ ...PASSED, head: COMMITTED }),
    }
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (onces.push(ctx.acceptanceOnce), { verdict: 'failed', evidence: RED, findings: [] }),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer] : step === 'build' ? [check] : base(step, actions),
      headNow: async () => AFTER_CASES,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async (on: Judging) => (
        asked.push(on),
        {
          lines: asked.length === 1 ? [at(12, 'flaky'), at(15, 'code')] : [at(12, 'tooling'), at(15, 'tooling')],
          named: 'test',
          why: 'judged',
        }
      ),
      ceilings: { refusalFixes: 2, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    expect(onces[0]).toBeUndefined()
    expect(onces[1]).toBe(true)
    expect(asked).toHaveLength(2)
    expect(asked[0]!.offering).toContain('build')
    expect(asked[1]!.offering).not.toContain('build')
  })
})

describe('a second ruling answers every failed line, and what it files is blocked (#1827)', () => {
  const RED2 = evidenceOfRed(
    'cases/1.md',
    [
      {
        name: 'A closed PR',
        line: 10,
        message: null,
        steps: [
          {
            line: 12,
            name: 'check: the column is Merged',
            status: 'failed',
            message: 'it said Open',
            screenshot: null,
          },
          { line: 15, name: 'look: the pill is muted', status: 'failed', message: 'it was red', screenshot: null },
        ],
      },
    ],
    true,
  )
  type Answer = {
    line: number
    cause: 'code' | 'cases' | 'tooling' | 'flaky'
    why: string
    blocked?: BlockedLine
  }
  const at = (n: number, cause: Answer['cause']): Answer => ({ line: n, cause, why: `why ${n}` })
  const filed = (n: number): Answer => ({
    ...at(n, 'tooling'),
    blocked: {
      line: n,
      sentence: `sentence ${n}`,
      useCase: 'A closed PR',
      caseKey: 'kuc',
      stepIndex: 0,
      environment: 'web',
      part: 'seed',
      quote: 'refused',
      ticket: '1830',
      url: null,
      lingtaiIssue: false,
    },
  })

  /** The cases agent disputes its first visit and changes its second; the implementer disputes the lines it is told to. */
  async function walk(answers: Answer[][], implementerDisputes: number[]) {
    const asked: Judging[] = []
    const blockedAt: (readonly BlockedLine[] | undefined)[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async (ctx) =>
        implementerDisputes.length > 0 && (ctx.round ?? 0) > 0
          ? {
              verdict: 'did-not-finish',
              evidence: 'it said so',
              findings: [],
              declared: {
                _tag: 'Disputed',
                findings: implementerDisputes.map((index) => ({ index, why: 'not mine' })),
              },
            }
          : { ...PASSED, head: COMMITTED },
    }
    const cases: Action = {
      name: 'the cases',
      kind: 'acceptance',
      yields: 'design',
      run: async (ctx) =>
        ctx.round === 0
          ? { ...PASSED }
          : {
              ...PASSED,
              reviewed: {
                round: ctx.round ?? 1,
                answer:
                  ctx.round === 1
                    ? { _tag: 'stand', why: 'the ticket says Merged', disputed: true }
                    : { _tag: 'change', edits: [] },
              },
            },
    }
    let builds = 0
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (
        blockedAt.push(ctx.blocked),
        builds++ < 1 ? { verdict: 'failed', evidence: RED2, findings: [] } : PASSED
      ),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit } = events()
    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer, cases] : step === 'build' ? [check] : base(step, actions),
      headNow: async () => COMMITTED,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      judge: async (on: Judging) => (
        asked.push(on),
        { lines: answers[asked.length - 1] ?? answers.at(-1)!, named: 'test', why: 'judged' }
      ),
      ceilings: { refusalFixes: 6, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    return { asked, result, blockedAt }
  }

  it('the second ruling re-rules both lines, so a later dispute of the other one is a person, not a third ruling', async () => {
    // A is the cases', B the code's. The cases agent disputes A; the judge rules on both again; the cases agent then
    // changes A and the implementer disputes B alone. B was ruled twice, though nobody disputed it before.
    const { asked, result } = await walk([[at(12, 'cases'), at(15, 'code')]], [15])
    expect(asked.map((on) => on.when)).toEqual(['acceptance-red', 'cases-disagrees'])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: {
        _tag: 'ProposedEscalated',
        proposal: { _tag: 'ImplementerDisagrees', lines: [{ line: 15 }] },
      },
    })
  })

  it('a line the implementer does not name is not disputed: only its own is on the proposal', async () => {
    const { result } = await walk([[at(12, 'code'), at(15, 'code')]], [15])
    expect(result.end).toMatchObject({
      reason: { proposal: { _tag: 'ImplementerDisagrees', lines: [{ line: 15 }] } },
    })
    const lines = (result.end as { reason?: { proposal?: { lines?: unknown[] } } }).reason?.proposal?.lines
    expect(lines).toHaveLength(1)
  })

  it('a line the second ruling files as tooling is blocked in the live build, as the reducer holds it', async () => {
    const { asked, blockedAt } = await walk(
      [
        [at(12, 'cases'), at(15, 'code')],
        [filed(12), at(15, 'code')],
      ],
      [],
    )
    expect(asked.map((on) => on.when)).toEqual(['acceptance-red', 'cases-disagrees'])
    expect(blockedAt[0]).toBeUndefined()
    expect(blockedAt[1]?.map((b) => b.sentence)).toEqual(['sentence 12'])
  })
})

// ------------------------------------------ an agent disputing a line a judge gave it (#1827) ----

describe('an agent that disputes the line a judge gave it is ruled on once more, and then a person decides (#1827)', () => {
  const RED = evidenceOfRed(
    'cases/1.md',
    [
      {
        name: 'A closed PR',
        line: 10,
        message: null,
        steps: [
          {
            line: 12,
            name: 'check: the column is Merged',
            status: 'failed',
            message: 'it said Open',
            screenshot: null,
          },
        ],
      },
    ],
    true,
  )
  type LineAnswer = { line: number; cause: 'code' | 'cases' | 'tooling' | 'flaky'; why: string }
  const at = (n: number, cause: LineAnswer['cause']): LineAnswer => ({ line: n, cause, why: `why ${n}` })
  const SENTENCE = 'check: the column is Merged'

  /** The pass: a red `verify:` once, the judge's answers in order, and each agent's visits as the test says. */
  async function walk(
    answers: LineAnswer[][],
    who: { cases?: 'stand' | 'change'; fixer: 'dispute' | 'fix'; brief?: boolean | null },
  ) {
    const calls: string[] = []
    const landings: (string | undefined)[] = []
    const asked: Judging[] = []
    const fixer: Action = {
      name: 'write the change',
      kind: 'agent',
      yields: 'commit',
      run: async (ctx) => {
        calls.push(`fixer round ${ctx.round ?? 0} ${who.fixer}`)
        // The first dispatch, before anything is red, writes the change as it is asked.
        return who.fixer === 'dispute' && (ctx.round ?? 0) > 0
          ? {
              verdict: 'did-not-finish',
              evidence: 'it said so',
              findings: [],
              declared: { _tag: 'Disputed', findings: [{ index: 12, why: 'the page is not mine to change' }] },
            }
          : { ...PASSED, head: COMMITTED }
      },
    }
    const cases: Action = {
      name: 'the cases',
      kind: 'acceptance',
      yields: 'design',
      run: async (ctx) => {
        calls.push(`cases round ${ctx.round ?? 0}`)
        return ctx.round === 0 || who.cases === undefined
          ? { ...PASSED }
          : {
              ...PASSED,
              reviewed: {
                round: ctx.round ?? 1,
                answer: { _tag: 'stand', why: 'the ticket says Merged', disputed: true },
              },
            }
      },
    }
    let builds = 0
    const check: Action = {
      name: 'the check',
      kind: 'verify',
      yields: 'verdict',
      run: async (ctx) => (
        calls.push('build'),
        landings.push(ctx.landing),
        builds++ < 1 ? { verdict: 'failed', evidence: RED, findings: [] } : PASSED
      ),
    }
    const { bodies } = watching()
    const { actionsAt: base } = watchingActions()
    const { emit, seen } = events()
    const result = await runAttempt({
      recipe: recipeWith({}),
      context,
      emit,
      bodies,
      actionsAt: (step: Step, actions: Parameters<typeof base>[1]) =>
        step === 'implement' ? [fixer, cases] : step === 'build' ? [check] : base(step, actions),
      headNow: async () => COMMITTED,
      resetToHead: async () => ({ head: 'reset-head' }),
      stepRedoWaits: ['0 millis', '0 millis', '0 millis'],
      ...(who.brief === undefined ? {} : { brief: () => who.brief ?? null }),
      judge: async (on: Judging) => (
        asked.push(on),
        { lines: answers[asked.length - 1] ?? answers.at(-1)!, named: 'test', why: 'judged' }
      ),
      ceilings: { refusalFixes: 3, conflictResolutions: 2, newAttempts: 0, newAttemptsSpent: 0 },
    } as unknown as AttemptOptions)
    return { calls, asked, seen, result, landings }
  }

  it('the implementer disputes, the judge keeps `code` and the implementer disputes again: a person, and one ruling paid', async () => {
    const { calls, asked, result } = await walk([[at(12, 'code')], [at(12, 'code')]], { fixer: 'dispute' })
    // The first judge at `acceptance-red`; the re-ruling is the one after it, and nothing is asked a third time.
    expect(asked.map((on) => on.when)).toEqual(['acceptance-red', 'implementer-disagrees'])
    expect(calls.filter((c) => c.startsWith('fixer') && !c.includes('round 0'))).toEqual([
      'fixer round 1 dispute',
      'fixer round 2 dispute',
    ])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: {
        _tag: 'ProposedEscalated',
        proposal: {
          _tag: 'ImplementerDisagrees',
          lines: [{ line: 12, cause: 'code', sentence: SENTENCE }],
          objection: 'line 12: the page is not mine to change',
        },
      },
    })
    // The second ruling saw the first one and the objection, beside every failed line.
    const second = asked[1]!
    expect(second.dispute).toMatchObject({
      by: 'implementer',
      lines: [{ line: 12, cause: 'code', why: 'why 12' }],
      objection: 'line 12: the page is not mine to change',
    })
    // Nothing in the offer a re-ruling is given holds the build run again: `flaky` is not on the table.
    expect(second.offering).not.toContain('build')
    // Neither dispute was routed past a person after the second.
    expect(result.routes.filter((r) => r.offer.proposal._tag === 'ImplementerDisagrees')).toHaveLength(2)
  })

  it('a brief ticket whose last dispute leaves only a person lands as not passed instead, and no judge is paid for it (#1859)', async () => {
    const { asked, seen, result, landings } = await walk([[at(12, 'code')], [at(12, 'code')]], {
      fixer: 'dispute',
      brief: true,
    })
    expect(asked.map((on) => on.when)).toEqual(['acceptance-red', 'implementer-disagrees'])
    expect(result.end).not.toMatchObject({ _tag: 'WaitOnPerson' })
    const landing = seen.filter((e) => e.type === 'StepRedone' && e.data.cause === 'acceptance-landing')
    expect(landing).toHaveLength(1)
    expect(landing[0]!.data).toMatchObject({ step: 'build' })
    expect(landing[0]!.data).toMatchObject({
      landing: expect.stringContaining('implementer disputed: line 12: the page is not mine to change'),
    })
    // The row is one the log's schema takes: a landing spends no step redo, and `rerun` is still a positive count.
    expect(StepRedone.safeParse(landing[0]!.data).success).toBe(true)
    // The ruling is the judge's own cause and reason, not the router's sentence about who was on offer.
    expect(landing[0]!.data).toMatchObject({ landing: expect.stringContaining('ruling: line 12 is code') })
    expect((landing[0]!.data as { landing?: string }).landing).not.toContain('nothing but a person was on offer')
    // The build after the landing is the one told to land; the ones before it were not.
    expect(landings.at(-1)).toContain('implementer disputed')
    expect(landings[0]).toBeUndefined()
  })

  it.each([
    ['spec', false],
    ['an unknown mode', null],
  ])('%s still stops at the same dispute, with the same words as before (#1859)', async (_name, brief) => {
    const { result, seen } = await walk([[at(12, 'code')], [at(12, 'code')]], { fixer: 'dispute', brief })
    expect(result.end).toMatchObject({ _tag: 'WaitOnPerson', reason: { _tag: 'ProposedEscalated' } })
    expect(seen.filter((e) => e.type === 'StepRedone' && e.data.cause === 'acceptance-landing')).toHaveLength(0)
  })

  it('the cases agent disputes, the judge moves the line to `code` and the implementer disputes: a person, with no third ruling', async () => {
    const { calls, asked, result } = await walk([[at(12, 'cases')], [at(12, 'code')]], {
      cases: 'stand',
      fixer: 'dispute',
    })
    expect(asked.map((on) => on.when)).toEqual(['acceptance-red', 'cases-disagrees'])
    expect(asked[1]!.dispute).toMatchObject({ by: 'cases-agent', objection: 'the ticket says Merged' })
    // The cases agent's visit, then the re-ruled line's implementer; the build never ran again in between.
    expect(calls.filter((c) => c.includes('round 1') || c.includes('round 2'))).toEqual([
      'cases round 1',
      'fixer round 2 dispute',
    ])
    expect(result.end).toMatchObject({
      _tag: 'WaitOnPerson',
      reason: { _tag: 'ProposedEscalated', proposal: { _tag: 'ImplementerDisagrees' } },
    })
  })

  it('a dispute ends the round at that visit: the owed visits are dropped and build does not run', async () => {
    const { calls } = await walk([[at(12, 'cases')]], { cases: 'stand', fixer: 'fix' })
    expect(calls.filter((c) => c === 'build')).toHaveLength(1)
  })

  it('a stand that is no agent objecting (the cases were not disputed) goes on to build as before', async () => {
    const { calls, asked } = await walk([[at(12, 'cases')]], { fixer: 'fix' })
    expect(asked.map((on) => on.when)).toEqual(['acceptance-red'])
    expect(calls.at(-1)).toBe('build')
  })
})
