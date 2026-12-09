/**
 * **A whole pass, against fakes, with no database — and in the gate.**
 *
 * This is the test `#68` said would decide whether the extraction happened. Its
 * own words: *can `conductor` run a whole pass against a fake `repo`, a fake
 * `agent` and a fake `event-store`, with no database — producing the events it
 * wants appended and the calls it wants made, for a test to assert?* It carried
 * that claim about the old engine; it carries it about `conduct.ts` now, and the
 * assertions are unchanged, which is the useful thing about it: **the engine was
 * replaced and the sentences a person reads off the log were not.**
 *
 * What it asserts is the *wiring*, and it is the only test that can. `run-attempt.ts`'s
 * and `attempt-steps.ts`'s tests own every decision the pass makes and own it more
 * sharply, against fake bodies and fake ports; what neither of them can see is
 * the order the four acquisitions release in, that the hook was proved to fail
 * closed before the agent started, that the labels went `working` then `waiting`,
 * or that the merge lane was never reached under `--no-merge`. Those are one
 * caller's, and this is it.
 *
 * Unit by [0060](../../../doc/decisions-archive/0060-the-gate-runs-unit-tests.md) §1: no
 * process, no socket, no network. The fixtures are `test/one-attempt.ts`.
 */
import type { Runtime } from '@lingtai/agent'
import type {
  Action,
  Envelope,
  JudgeReply,
  PayloadOf,
  RouteDecision,
  RouteOffer,
  RunSpent,
  ToAppend,
} from '@lingtai/domain'
import { askedText, cleared, resolveOffer, stepEndedsOf, stepOutcomesOf, waitWords, STEPS } from '@lingtai/domain'
import { JUDGE_ANSWER_JSON_SCHEMA, type WaitReason } from '@lingtai/domain/wait'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { ProjectFiles, recipePath, recipeValue } from '@lingtai/project'
import { seedRecipe } from '@lingtai/project/test/seed-recipe'
import { landingChanges, type RecipeFiles, resolveSource } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { ceilingOf, routedVisit } from '../src/proposed-route.ts'
import {
  DRAFTED,
  HUMAN_BEFORE_THE_LANE,
  JUDGED,
  JUDGED_BY_AN_AGENT,
  JUDGED_BY_A_CHEAP_AGENT,
  TWO_RUNTIMES,
  PROJECT,
  RECIPE,
  cutAtAdmit,
  fakeGitHub,
  landAtMerge,
  fakePorts,
  memoryStore,
  once,
  onceOnTestClock,
  project,
  refusingRuntime,
  runtime,
  streams,
} from '../test/one-attempt.ts'

describe('the conductor runs a whole pass, with no world to run in', () => {
  /**
   * **`--no-merge` holds, and it holds as the `human:` action it always was**
   * (#20).
   *
   * There is no flag read anywhere near the merge lane any more: `conduct.ts`
   * appends a `createHumanAction` named `no-merge` after `merge`'s declared list,
   * the pipeline emits the `ApprovalRequested` a `needs-approval` verdict asks
   * for, `endingOf` reads it as `held`, and `outcomeOf` says `blocked`. So the
   * assertion that the integrator was never reached is an assertion about the
   * *pass*, not about a branch somebody remembered to write.
   */
  it('holds at the merge, appends what it decided, and takes the worktree down', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const lines: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub(said),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
        log: (line) => lines.push(line),
      },
      fakePorts(did, store),
    )

    // Say what it actually did before asserting, so a refusal names its stage
    // rather than reading as `false`.
    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)
    // And it names the step that held it, which is the merge point — the thing a
    // person is being asked about.
    if (result.ok !== 'held') throw new Error(`landed, and this run asked not to merge`)
    expect(result.step).toBe('merge')

    // The decision, as the log records it.
    const events = await store.read(`ticket-${PROJECT}-7`)
    const item = events.map((e) => e.type)
    expect(item).toContain('TicketClaimed')
    expect(item).toContain('WaitStarted')
    // Told GitHub inline, and recorded that it did (0022 — no outbox).
    expect(item.filter((t) => t === 'IssueUpdated').length).toBeGreaterThan(0)

    /**
     * **The good hold carries the move it recommends** (#83).
     *
     * `--no-merge` is a `human:` action injected after `merge`'s declared list
     * since `#256` (#20), so the ordinary self-hosted ending — every step
     * passed, the operator asked it not to merge — now stops at `merge` with
     * `PassResult.stoppedAt` set rather than null. A recommendation gated on
     * *nothing stopped it* is therefore a recommendation this case never gets,
     * and `standing.tsx` draws no move for the one hold that most obviously has
     * one. A step only holds once every step before it passed, and `merge` is
     * the last before `end`, so the sentence is arithmetic here. The wait's
     * reason is `SignoffRequired` straight off `WaitStarted` — one of 0118's
     * tags that never arrives wrapped in a `ProposedEscalated` (#502) — so
     * `waitWords` reads it directly rather than through `Hold`.
     */
    const asked = waitWords((events.find((e) => e.type === 'WaitStarted')!.data as { reason: WaitReason }).reason)
    expect(asked.needs).toBe('judgement')
    expect(asked.diagnosis?.recommendation?.action).toBe('approve')
    expect(asked.diagnosis?.recommendation?.why).toContain('every step passed')

    // `working` at the claim, `waiting` once a person is the thing being waited
    // on — and in that order, which is the whole of `#71`. `bug` survives both,
    // because a whole-set write takes the union with somebody else's labels.
    const labelWrites = said.filter((line) => line.startsWith('labels #7'))
    expect(labelWrites).toEqual(['labels #7 bug,lingtai:working', 'labels #7 bug,lingtai:waiting'])

    /**
     * **Every one of the ten ran, and `end` ran last** — asserted, rather than
     * claimed and then not looked at.
     *
     * The headline used to sit over `toContain` checks for six event types, and
     * every one of them survives a step being dropped: delete `design` from
     * `STEPS`, have `runAttempt` `continue` past a visit, let `stepsResolved`
     * record five points, and `RunStarted`/`StepsResolved`/`RunFinished` are all
     * still there. That is `#61`'s own shape — declared, recorded, drawn, never
     * fired — wearing the name of the test that would have caught it.
     *
     * What does catch it is the line `conduct.ts` prints from `pass.steps`,
     * which is one entry per *visit the loop actually made* and is the only
     * caller-side view of the walk. The step names in it, in order, have to be
     * `STEPS` minus `claim` — the nine `runAttempt` itself walks, `claim` having
     * run before it (`#463`) — so that nothing keeps a list of its own, and
     * `end` has to be the last of them, because `runAttempt` runs it after the
     * walk on every ending.
     */
    const walked = lines.find((line) => line.startsWith('attempt: '))
    expect(walked, `no pass line among:\n${lines.join('\n')}`).toBeDefined()
    const visits = walked!.slice('attempt: '.length).split(' ')
    expect(visits.map((v) => v.split('=')[0])).toEqual(STEPS.filter((s) => s !== 'claim'))
    expect(visits.at(-1)).toBe('end=skipped')
    // A step whose default action ran still reads passed.
    expect(visits).toContain('implement=passed')
    // And the one that did not pass is the merge point, which is where the
    // injected `no-merge` action asked for a person.
    expect(visits).toContain('merge=held')

    // The plan the log records agrees with the walk: ten points, same order, so
    // *declared* and *ran* cannot drift apart unnoticed.
    const resolved = (await store.read(result.runId)).find((e) => e.type === 'StepsResolved')!
    expect((resolved.data as { steps: { step: string }[] }).steps.map((p) => p.step)).toEqual([...STEPS])

    const runEvents = await store.read(result.runId)
    const run = runEvents.map((e) => e.type)
    expect(run).toContain('RunStarted')
    expect(run).toContain('StepsResolved')
    expect(run).toContain('RunFinished')
    expect(run).toContain('RunProducedDiff')
    expect(run).toContain('RunProposedCompletion')
    // The hold, asked for by the action rather than by the caller: `conduct.ts`
    // appends one only where nothing held, and here the `no-merge` action did.
    // `ApprovalRequested` is gone (#502) with no event of its own — the same
    // fact now lives on `merge`'s own `StepEnded`, whose `no-merge` signoff
    // action carries the question that asked for a person.
    const mergeEnded = runEvents.find(
      (e) => e.type === 'StepEnded' && (e.data as { outcome: { step: string } }).outcome.step === 'merge',
    )
    expect(mergeEnded).toBeDefined()
    const noMerge = (
      mergeEnded!.data as { outcome: { actions: { name: string; result: unknown }[] } }
    ).outcome.actions.find((a) => a.name === 'no-merge')
    expect(noMerge?.result).toMatchObject({ _tag: 'Completed', requested: { question: expect.any(String) } })

    // The worktree is gone, and the integrator was never reached.
    expect(did).toContain(`provision ${result.runId}`)
    expect(did).toContain(`remove ${result.runId}`)
    expect(did).not.toContain('integrate')

    // The hook was wired and proved to fail closed before the agent started.
    //
    // **`lastIndexOf` since `#265`.** There are two `git rev-parse` calls around
    // the dispatch now rather than one after it: `firstDispatch` reads the head
    // the agent *found* before it wires anything, so that the receipt 0057 §2 asks
    // for is measured against that rather than against the base — which a `design:`
    // agent may have committed over. The first is that baseline and is deliberately
    // earlier than the smoke test; the ones after it are the receipt and the push,
    // and those are what this ordering is about.
    expect(did.indexOf('smokeTest')).toBeLessThan(did.lastIndexOf('git rev-parse'))
    /**
     * **And the step agents' settings were asked of the host, not written here.**
     *
     * `writeUnhookedSettings` `mkdir -p`s and writes under the `home` it is
     * handed, so while `conduct.ts` called it directly every pass that reached
     * this line wrote a real file into `/tmp/fake-home` — from the unit half,
     * which is integration by 0060 §1 and a directory per run nothing ever
     * removes. A direct call appears nowhere in `did`, which is the whole of
     * why this assertion is the one that would have caught it.
     */
    expect(did).toContain('unhookedSettings review')
    // The socket was closed, by the scope and not by a `finally`, and before the
    // worktree it outlived — releases run in the reverse of acquisition.
    expect(did.indexOf('close')).toBeLessThan(did.indexOf(`remove ${result.runId}`))

    /**
     * **The log outlives the worktree, and a run that did not land keeps it.**
     *
     * Both halves of 0034 §2 and §4, and the ordering is `conduct.ts`'s two
     * finalizers rather than an arrangement: the log is acquired first and
     * released last, so whether the run landed is a fact by the time the fate is
     * decided. This one held at the merge for a person — nothing landed, so
     * nothing is deleted.
     */
    expect(did).toContain(`runLog /tmp/fake-home/runs/${PROJECT}/${result.runId}.log`)
    expect(did.indexOf(`remove ${result.runId}`)).toBeLessThan(did.indexOf('runLog keep'))
    expect(did).not.toContain('runLog delete')
    // And the hook socket's live view reached it.
    expect(did).toContain('note run finished: 3 turns, $0.42')
  })

  /**
   * **`RunSpent` carries what the runtime reported it billed** (#316, 0110
   * §3) — `RunFinished.usage`/`.costUsd` are gone (#502, 0110 §9: spend has
   * one source now), so `conduct.ts` forwarding `RunOutcome.usage` lands on
   * `RunSpent.usage` instead, which is required rather than optional
   * (events.ts's own doc on `RunSpent`).
   */
  it("carries a run's own usage onto RunSpent", async () => {
    const store = memoryStore()
    const metered: Runtime = {
      ...runtime,
      run: () =>
        Effect.succeed({
          exitCode: 0,
          turns: 3,
          durationMs: 1234,
          costUsd: 0.42,
          failure: null,
          text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
          sessionId: 'sess-1',
          usage: [{ model: 'claude-sonnet-5', tokens: { fresh: 100, output: 20 } }],
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub([]),
        runtime: metered,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts([], store),
    )

    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)
    const run = await store.read(result.runId)
    const spent = run.find((e) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Action')!
    expect((spent.data as RunSpent).usage).toEqual([{ model: 'claude-sonnet-5', tokens: { fresh: 100, output: 20 } }])
  })

  /** The ordinary stub reports no usage, and `RunSpent.usage` is `[]` rather than absent or `0` — it is required, never optional. */
  it('writes an empty usage array on RunSpent when the runtime reported none', async () => {
    const store = memoryStore()

    const result = await once(
      {
        project,
        client: fakeGitHub([]),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts([], store),
    )

    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)
    const run = await store.read(result.runId)
    const spent = run.find((e) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Action')!
    expect((spent.data as RunSpent).usage).toEqual([])
  })

  /**
   * **A person the recipe declared holds the merge, with no `--no-merge`
   * anywhere** — `#58`, and the claim `CLAUDE.md` rests on when it says this
   * repository merges its own work unattended *by configuration rather than by a
   * gap*.
   *
   * It was pinned by the old engine's own integration test — *holds at a human
   * action at the merge point, with no --no-merge anywhere* — which `#256`
   * deleted along with the engine it tested. The flag is a `createHumanAction` injected into
   * `merge`'s list now (#20), so **a test that passes `merge: false`
   * cannot make this claim at all**: it exercises the injected action and says
   * nothing about the declared one. That is exactly how `#58` stayed hidden for
   * four days — every test held its run with the flag, and the daemon does not
   * pass it.
   *
   * So the recipe is the only thing asking, `merges` is `true` on the fake so a
   * pipeline that let this past would really call the lane, and the assertion is
   * that it was never called.
   *
   * **The step the recipe writes it at is `proposed` since `#270`, and that is the
   * same claim rather than a weaker one.** `humanPlugin.at` lost `merge` with that
   * ticket: 0058 §3b gives the step three ways out and only `proposed` may send one
   * to a person, and once the landing is an action in `merge`'s own list an
   * approval written beside it is asked about a merge already made. `proposed` is
   * on the spine — every pass that got past `review` arrives there — so a hold
   * there is reached by the daemon, unprompted, one step before anything lands.
   * What is asserted is unchanged: `integrate` was never called and no
   * `TicketLanded` is on the item's stream.
   */
  it('holds at a person the recipe declared before the lane, with no --no-merge anywhere', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub(said, HUMAN_BEFORE_THE_LANE),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        // No `merge: false`. The recipe is the only thing asking.
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)
    if (result.ok !== 'held') throw new Error('it merged, and a person had been declared before the lane')
    expect(result.step).toBe('proposed')
    // **Nothing reached the base branch.** That is the entire ticket.
    expect(did).not.toContain('integrate')
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).not.toContain('TicketLanded')

    // A real pipeline and not a special case: the action the recipe named is what
    // asked, bound to the head the steps judged. `ApprovalRequested` is gone
    // (#502) — the same fact is `proposed`'s own `StepEnded`, carrying the
    // `approval` signoff action that asked.
    const [, run] = [...store.streams].find(([id]) => id.startsWith('pass-'))!
    const asked = run.filter(
      (e) => e.type === 'StepEnded' && (e.data as { outcome: { step: string } }).outcome.step === 'proposed',
    )
    expect(asked).toHaveLength(1)
    const approval = (
      asked[0]!.data as { outcome: { actions: { name: string; onSha: string; result: unknown }[] } }
    ).outcome.actions.find((a) => a.name === 'approval')
    expect(approval).toMatchObject({
      onSha: result.headSha,
      result: { _tag: 'Completed', requested: { question: expect.any(String) } },
    })
  })

  /**
   * **#399's pin: what the setup's `--land hold` writes actually holds a
   * pass, and not only that it resolves.**
   *
   * `landingChanges` is the pure half of the write — `apps/cli/src/landing.ts`
   * calls it too, and asserts flag → file there. This asserts file → held: the
   * change set is applied with `setRecipe` on `Map`-backed files, exactly as
   * `apps/cli/unit/landing.test.ts` does, and the written text is handed to
   * `fakeGitHub` and run for real. The two tests import the same builder so
   * this is the same claim as `#58`'s, carried to the new seam rather than
   * assumed of it.
   */
  it('holds at a person the setup answered "hold", with no flag anywhere', async () => {
    const recipeHome = '/tmp/fake-home-answers'
    const path = recipePath(PROJECT, recipeHome)
    const files: RecipeFiles = {
      read: async (p) => (p === path ? RECIPE : null),
      replace: async () => {},
    }
    // Raw where the file writes `steps.proposed` itself, resolved where it
    // does not — the same contract `askLanding` relies on
    // (`apps/cli/src/landing.ts`) so this pins the claim it actually makes.
    const rawProposed = await Effect.runPromise(
      recipeValue(PROJECT, ['steps', 'proposed'], { home: recipeHome, store: createMemoryEventStore() }).pipe(
        Effect.provideService(ProjectFiles, files),
      ),
    )
    const resolvedProposed = resolveSource(RECIPE, path, path).recipe.steps.proposed
    const changes = landingChanges({ land: 'hold' }, Array.isArray(rawProposed) ? rawProposed : resolvedProposed)
    const result = await Effect.runPromise(seedRecipe(PROJECT, changes, { home: recipeHome, files }))
    expect(result.written).toBe(true)

    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []

    const run = await once(
      {
        project,
        client: fakeGitHub(said, result.text),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    if (run.ok === false) throw new Error(`stopped at ${run.stage}: ${run.detail}`)
    if (run.ok !== 'held') throw new Error('it merged, and the setup had answered hold')
    expect(run.step).toBe('proposed')
    // **Nothing reached the base branch.**
    expect(did).not.toContain('integrate')
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).not.toContain('TicketLanded')
  })

  /**
   * **The inverse: `--land <branch>` removes a hold the setup had written,
   * and the pass lands.**
   *
   * `HUMAN_BEFORE_THE_LANE` is the fixture `#58`'s own test holds at — a
   * `human:` at `proposed` with no flag anywhere. `landingChanges` reads its
   * `steps.proposed` back, builds the change that strips the `human:` entry
   * and sets `repo.base`, and the pass that follows lands exactly as
   * `RECIPE`'s own landing case does.
   */
  it('lands once the setup answers a branch, removing the hold it had written', async () => {
    const recipeHome = '/tmp/fake-home-answers-2'
    const path = recipePath(PROJECT, recipeHome)
    let current = HUMAN_BEFORE_THE_LANE
    const files: RecipeFiles = {
      read: async (p) => (p === path ? current : null),
      replace: async (p, text) => {
        if (p !== path) throw new Error(`unexpected write to ${p}`)
        current = text
      },
    }
    // Raw where the file writes `steps.proposed` itself, resolved where it
    // does not — the same contract `askLanding` relies on
    // (`apps/cli/src/landing.ts`) so this pins the claim it actually makes.
    const rawProposed = await Effect.runPromise(
      recipeValue(PROJECT, ['steps', 'proposed'], { home: recipeHome, store: createMemoryEventStore() }).pipe(
        Effect.provideService(ProjectFiles, files),
      ),
    )
    const resolvedProposed = resolveSource(current, path, path).recipe.steps.proposed
    const changes = landingChanges({ land: 'main' }, Array.isArray(rawProposed) ? rawProposed : resolvedProposed)
    const result = await Effect.runPromise(seedRecipe(PROJECT, changes, { home: recipeHome, files }))
    expect(result.written).toBe(true)
    expect(result.text).not.toContain('human:')

    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []

    const run = await once(
      {
        project,
        client: fakeGitHub(said, result.text),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    if (run.ok === false) throw new Error(`stopped at ${run.stage}: ${run.detail}`)
    expect(run.ok).toBe(true)
    expect(did).toContain('integrate')
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).toContain('TicketLanded')
    // A solo project has no draft: the landing writes the ticket's stream only (ADR 0131 §1).
    expect(await store.head(`pr-${PROJECT}-1`)).toBe(0)
  })

  /**
   * **Landed → delete**, which is the other half of the rule and the expensive
   * one to get wrong.
   *
   * `#84` cost $26.53 and, once landed, what it was thinking is gone. That is
   * accepted rather than regretted (0034 §4): the diff is on the branch and the
   * events are on the log, so an agent's account of a run that *worked* has the
   * least marginal value of anything here. What the rule buys is that no timer,
   * no sweeper and no retention period is needed.
   */
  it('deletes the log of a run that landed, and keeps nothing else to sweep', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub(said),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)
    expect(result.ok).toBe(true)
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).toContain('TicketLanded')
    // **A landed item carries no `lingtai:` label at all** — `labelsFor("landed")`
    // is `[]`, so the last whole-set write is somebody else's labels and nothing
    // of Lingtai's. Being on `main` is not a state Lingtai is waiting on, and the
    // label that said so is removed rather than replaced.
    expect(said.filter((line) => line.startsWith('labels #7')).at(-1)).toBe('labels #7 bug')

    // The decision is taken *after* the integrator, which is the whole reason the
    // log's scope is wider than the worktree's: at the moment the worktree goes,
    // whether the run landed is not yet a fact about the world.
    expect(did.indexOf('integrate')).toBeLessThan(did.indexOf('runLog delete'))
    expect(did).not.toContain('runLog keep')
    // And the merge lane was reached by the `merge` step, which means every step
    // before it passed — the sequence, asserted from outside it.
    expect(did.indexOf(`provision ${result.runId}`)).toBeLessThan(did.indexOf('integrate'))
  })

  /**
   * Which step a `StepEnded` is about, so a fixture can refuse one append and
   * not every one.
   */
  const stepEndedFor = (event: ToAppend): string =>
    event.type === 'StepEnded' ? (event.data as { outcome: { step: string } }).outcome.step : ''

  /**
   * **A named action off the one row a step's visit now writes** (#502) — the
   * replacement for `StepStarted`/`StepPassed`/`StepAsked`/`StepDidNotFinish`,
   * all gone, which used to carry one row per action. `StepEnded.outcome.actions`
   * is the whole of a step's account now, so this reads it back by the action's
   * own `name`, the way `events.find((e) => e.type === 'StepPassed' && ...)`
   * used to. `cleared()` (`@lingtai/domain`) is `StepPassed`/`StepFailed`'s
   * replacement too — true for the result that used to earn `StepPassed`, false
   * for the one that earned `StepAsked`/`StepDidNotFinish`.
   */
  const actionAt = (events: readonly ToAppend[], step: string, name: string): Action | undefined =>
    (
      events.find((e) => e.type === 'StepEnded' && (e.data as { outcome: { step: string } }).outcome.step === step)
        ?.data as { outcome: { actions: Action[] } } | undefined
    )?.outcome.actions.find((a) => a.name === name)

  /**
   * The question an action asked a person, or `null` where it did not —
   * `ApprovalRequested`'s replacement (#502, gone with no event of its own):
   * a `signoff` that ran and set `requested`, a `commit` that ran and set
   * `question`, or a `design` agent that answered `Asked`.
   */
  const askedBy = (action: Action): string | null => {
    if (action.yields === 'signoff' && action.result._tag === 'Completed')
      return action.result.requested?.question ?? null
    if (action.yields === 'commit' && action.result._tag === 'Completed') return action.result.question
    if (action.yields === 'design' && action.result._tag === 'Asked') return action.result.question
    return null
  }

  /**
   * **`{chose, to, why, ceiling}`, replayed off `PassRouted`'s own
   * `{offer, reply, decision}`** (0120 §3, §5) — `conduct.ts` no longer
   * stores these four derived fields on the event itself (they still exist
   * on `RouteTaken`, for the pass's own internal reading), so a reader of the
   * log rebuilds them the same way `events.ts`'s own doc on `PassRouted` says
   * to: `routedVisit`/`ceilingOf` (`../src/proposed-route.ts`), the same
   * functions `run-attempt.ts`'s `routeProposal` calls to build them the first time.
   */
  const routeFacts = (data: { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }) => {
    const routed = routedVisit(data.offer, data.reply, data.decision)
    const chose = routed.chose ?? routed.to
    return { chose, to: routed.to, why: routed.why, ceiling: ceilingOf(chose, data.offer) }
  }

  /**
   * **A store that refused an append is not a step's verdict about the change.**
   *
   * `appendNow` says a store that will not append is a defect and that the
   * handler at the bottom is where defects are answered for, and that was true
   * of every append the old engine made. The swap to `run-attempt.ts` quietly made it
   * false for the ones made from inside the walk: `runAttempt`'s own loop does not
   * wrap `emit`, so the rejection propagates straight out of it — unhandled —
   * into `Effect.catchAllDefect`'s own door. `merge` is not in
   * `ARRIVE_AT_THE_ROUTER`, `outcomeOf` reads `blocked`, and a dropped Postgres
   * connection — the disconnect CLAUDE.md documents against `#157` — came back
   * as an item parked on *Waiting on you* with a diagnosis naming a step that
   * did its work, the verdict it was recording lost.
   *
   * So the item goes back to the queue instead: the queue takes it again after
   * the backoff and nobody is asked to acknowledge a database blip. The append
   * in reach of this fixture is `proposed`'s own `StepEnded` — once per-action
   * events existed (`StepRequested`) this fixture named the `approval` action
   * directly; now the whole step's outcome is one row, so naming the step is
   * the same precision `#269` asked for (`StepRequested` and `StepPassed` are
   * gone entirely, #502).
   *
   * The sibling this test used to have — refusing `claim`'s own take, before
   * `claimTicket` appends — has no append left to refuse: `queue-action.ts`'s
   * `run()` only calls `deps.take`, and `emit` fires only where `result.spent`
   * is set (`action.ts:749`), which a queue action never is. `claim` and `end`
   * are outside `runAttempt`'s loop and get no `StepStarted`/`StepEnded` of their
   * own either, so there is nothing `emit`-shaped before `claimTicket`'s
   * append any more — `#269`'s *different case* is gone with the event it
   * needed.
   */
  it('releases the item when the store refused an append the pass made, rather than holding a person', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const refusing: typeof store = {
      ...store,
      append: async (streamId: string, expected: number, events: readonly ToAppend[]) => {
        if (events.some((e) => stepEndedFor(e) === 'proposed')) {
          throw new Error('terminating connection due to administrator command')
        }
        return store.append(streamId, expected, events) as Promise<Envelope[]>
      },
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, HUMAN_BEFORE_THE_LANE),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store: refusing,
      },
      fakePorts(did, refusing, true),
    )

    // The defect channel, and not a step's ending believed.
    expect(result).toMatchObject({ ok: false, stage: 'unexpected' })
    expect((result as { detail: string }).detail).toContain('terminating connection')

    const types = (await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)
    expect(types).toContain('TicketReleased')
    // Nobody is waiting on a person over a database blip.
    expect(types).not.toContain('WaitStarted')
    // And the issue says so: `lingtai:working` is off it again, which is what a
    // whole-set write of `labelsFor("queued")` — no label of Lingtai's — leaves.
    expect(said.filter((line) => line.startsWith('labels #7'))).toEqual([
      'labels #7 bug,lingtai:working',
      'labels #7 bug',
    ])
  })
  /**
   * **A refused `appendNow` is reported as the store's refusal, and not as a step
   * that threw** (#1081). The claim's own take goes through `claimTicket`, which
   * answers a refusal as `claim-unconfirmed`; the first `appendNow` a pass makes
   * is `RunStarted`, inside `implement`. `appendNow` remembers the refusal in
   * `unappended` before it propagates, so the pass re-raises it with its own line.
   */
  it('reports a store that refused an append as that, once, and not as the step having thrown', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const logged: string[] = []
    let refused = 0
    const refusing: typeof store = {
      ...store,
      append: async (streamId: string, expected: number, events: readonly ToAppend[]) => {
        if (refused === 0 && events.some((e) => e.type === 'RunStarted')) {
          refused += 1
          throw new Error('terminating connection due to administrator command')
        }
        return store.append(streamId, expected, events) as Promise<Envelope[]>
      },
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, HUMAN_BEFORE_THE_LANE),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store: refusing,
        log: (line: string) => logged.push(line),
      },
      fakePorts(did, refusing, true),
    )

    expect(refused).toBe(1)
    expect(result).toMatchObject({ ok: false, stage: 'unexpected' })
    expect(logged.some((line) => line.startsWith('the store refused an append during the attempt'))).toBe(true)
    const runStreams = (await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)
    expect(runStreams).not.toContain('WaitStarted')
  })

  /**
   * **The sibling this test used to have is deleted, not adapted** (`#269`'s
   * *"appends nothing to an item it never claimed, when the take's own row was
   * refused"*).
   *
   * It pinned a `StepRequested` the queue action's own append wrote, *before*
   * `claimTicket`'s append — the ordering a dropped connection there needed
   * to matter. Both halves of that ordering are gone with `#502`: per-action
   * events (`StepRequested` and the rest) no longer exist, `queue-action.ts`'s
   * `run()` calls only `deps.take` and never sets `result.spent`, so `emit`
   * never fires for it at all, and `claim` gets no `StepStarted`/`StepEnded`
   * either — `run-attempt.ts`'s loop never visits it (`claimStep` runs outside the
   * loop). So there is no append left anywhere before `claimTicket`'s own,
   * and the one case this test could still ask about — `claimTicket`'s own
   * append refused — is a different claim already pinned elsewhere, by
   * `because: 'claim-unconfirmed'` reaching `conduct.ts`'s own `mayHold`
   * handling (`queue-action.ts`'s own doc on `TakeAnswer`): that throw is
   * caught inside `take` itself and never reaches the defect channel this
   * file's sibling above is about, so restating it here would assert a
   * different ending than the one this test's name promised.
   */

  /**
   * **And the route's own row is the one append that must never cost the ending
   * it describes** (`#271`).
   *
   * It is the opposite rule to the one above, for the opposite kind of append.
   * A verdict lost is a pass whose report is a lie, so it is raised; a route lost
   * is an explanation missing from a pass that happened, and on a landing it is
   * the **only** store write between `runAttempt` returning and the atomic
   * `TicketLanded` + `endPlan` — `publishWhatIsCommitted` is skipped when the
   * change went in. Raised there, a dropped connection on a purely informational
   * row would release an item whose branch is already on `main`, leave `end`'s
   * plan unresolved, tell GitHub nothing, and hand the ticket to a second pass
   * that reworks a merged change.
   *
   * So the row is appended with `appendAt` and its refusal is said rather than
   * raised — `noteRefs`' rule, *the account never costs the thing it is an
   * account of* — and this is the test that a route nobody can read back is all
   * that is lost. The pass routes because the lane refuses `verify-failed` once,
   * which is the mechanical round `BUILT_IN_FOR` answers, and lands on the round
   * it bought.
   */
  it('lands though the store refused the row that says why it bought a round', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const refusing: typeof store = {
      ...store,
      append: async (streamId: string, expected: number, events: readonly ToAppend[]) => {
        if (events.some((e) => e.type === 'ProposalRouted')) {
          throw new Error('terminating connection due to administrator command')
        }
        return store.append(streamId, expected, events) as Promise<Envelope[]>
      },
    }

    const ports = fakePorts(did, refusing, true)
    /** The lane refuses once — the one reason a round is bought for — and then merges. */
    let lane = 0
    ports.repo.integrate = () =>
      Effect.sync(() => {
        did.push('integrate')
        lane += 1
        return lane === 1
          ? ({ ok: false, reason: 'verify-failed', detail: 'the base moved under it' } as never)
          : ({ ok: true, mergeCommit: 'c'.repeat(40) } as never)
      })
    // And the agent the round buys commits something, or the pass stops at
    // `implement` with nothing to merge and never reaches the lane again: the
    // fixture's `rev-parse` answers one sha for ever, and a round that left the
    // head where it was is a round with no diff in it (`fix round 1: no commit`).
    const git = ports.repo.git
    ports.repo.git = (args, o) => (args[0] === 'rev-parse' && lane > 0 ? Effect.succeed('d'.repeat(40)) : git(args, o))

    const result = await once(
      {
        project,
        client: fakeGitHub(said),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store: refusing,
      },
      ports,
    )

    // The change went in, which is the whole assertion: the ending survived the
    // refusal of the row about it.
    // Say what it actually did first, as the hold above does, so a stop names its
    // step rather than reading as a mismatched object.
    if (result.ok !== true) throw new Error(`did not land: ${JSON.stringify(result)}`)
    expect(result).toMatchObject({ ok: true, mergeCommit: 'c'.repeat(40) })
    expect(lane).toBe(2)

    const item = (await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)
    expect(item).toContain('TicketLanded')
    expect(item).not.toContain('TicketReleased')

    // The row is not on the run's stream, and the run log says so in the words a
    // person reading a trace gets — which is all that was lost.
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    expect(run.map((e) => e.type)).not.toContain('ProposalRouted')
    expect(
      did.some((line) => line.startsWith('note route merge \u2192 implement:') && line.includes('same-worktree')),
    ).toBe(true)
    expect(did.some((line) => line.startsWith('note route the 1 route(s) were not appended'))).toBe(true)
  })

  /**
   * **A fix round's own final message, clipped to the same bound
   * `claude-code.ts` clips a crash's `detail` to** (`#453`).
   *
   * `FixApplied` is gone (#502) with no event of its own: `conduct.ts`'s own
   * `fixRound` still clips the fixer's text to 500 chars (`FIX_SAID_MAX_CHARS`),
   * but that string now reaches the log only through a round that *declines* —
   * `return { stopped: fixSaid, ... }` — because a round that commits reports
   * `evidence: "committed <sha>"` instead (`work-action.ts:156`) and carries
   * none of the agent's own words at all. So the fixture below is not the one
   * this test used to run (a round that committed and then a lane that landed
   * on the second try): it is the fixer disagreeing, which is the one path
   * left that still puts a long answer on the log for the clip to matter on.
   */
  it('records what the fixing agent said last, clipped to 500 chars', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const longSaid = 'the fixer explains everything it changed and why it believes the build is green now. '.repeat(10)

    const fixerRuntime: Runtime = {
      ...runtime,
      run: (request) =>
        request.runId.includes(':fix:')
          ? Effect.succeed({
              exitCode: 0,
              turns: 2,
              durationMs: 900,
              costUsd: 0.1,
              failure: null,
              text: longSaid,
              sessionId: 'sess-fix',
            })
          : runtime.run(request),
    }

    const ports = fakePorts(did, store, true)
    let lane = 0
    ports.repo.integrate = () =>
      Effect.sync(() => {
        did.push('integrate')
        lane += 1
        return { ok: false, reason: 'verify-failed', detail: 'the base moved under it' } as never
      })
    // No override of `rev-parse`: the fix round's own `HEAD` stays where the
    // first dispatch left it, so `committed` reads `false` and the round
    // declines — the fixer's long answer is what lands on `evidence` then.

    const result = await once(
      {
        project,
        client: fakeGitHub(said),
        runtime: fixerRuntime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      ports,
    )

    if (result.ok !== 'held') throw new Error(`did not hold: ${JSON.stringify(result)}`)
    expect(lane).toBe(1)

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const fixEnded = run.find(
      (e) =>
        e.type === 'StepEnded' &&
        (e.data as { outcome: { step: string; round: number } }).outcome.step === 'implement' &&
        (e.data as { outcome: { step: string; round: number } }).outcome.round === 1,
    )
    if (fixEnded === undefined) throw new Error('no StepEnded for the fix round on the run stream')
    const fixAction = (fixEnded.data as { outcome: { actions: Action[] } }).outcome.actions.find(
      (a) => a.name === 'write the change',
    )
    if (fixAction === undefined) throw new Error('no "write the change" action on the fix round')

    expect(fixAction.evidence).toHaveLength(500)
    expect(longSaid.startsWith(fixAction.evidence)).toBe(true)
  })

  /**
   * **A fix round that commits and then hits its own ceiling keeps the rest of
   * its dirty tree too** (`#468`). The round above proves a clean fix gets
   * published normally; this one points the same fixer at a failure after it
   * commits — `out-of-turns`, mid-edit — so `committed` is true but `stoppedBy`
   * must not be cleared the way a clean round clears it: a fixer that commits
   * half a fix and is cut off before finishing is not a round `interrupted`
   * stands for nothing about.
   *
   * `JUDGED` buys its one round from the cold reviewer's own findings — the
   * same findings every time, so the reviewer refuses again on the fix
   * round's own commit and the round is spent with nothing left to buy
   * another, which is what ends this pass held rather than landed.
   * `keepUncommittedWork` only runs from the publish the finalizer calls on
   * an ending that did not land, never on one that did.
   */
  it('keeps a fix round’s own dirty tree when it commits and then hits the ceiling', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []

    // Set the moment the fix dispatch itself runs, so the git port below can
    // tell "before the fix round" (the implementer's own commit, `tree.at`'s
    // usual logic) from "after" (the fix round's own commit) without a lane
    // counter — there is no merge lane in this fixture to count.
    let fixRan = false
    const fixerRuntime: Runtime = {
      ...runtime,
      run: (request) =>
        Effect.gen(function* () {
          if (request.runId.includes(':fix:')) {
            fixRan = true
            return {
              exitCode: 1,
              turns: 60,
              durationMs: 900,
              costUsd: 5,
              failure: { kind: 'out-of-turns', detail: '60 turns, and the recipe allows 60' },
              text: null,
              sessionId: 'sess-fix',
            }
          }
          return yield* request.runId.includes(':review:') ? refusingRuntime.run(request) : runtime.run(request)
        }),
    }

    const ports = fakePorts(did, store, true)
    const git = ports.repo.git
    ports.repo.git = (args, o) => {
      if (args[0] === 'rev-parse' && fixRan) return Effect.succeed('d'.repeat(40))
      if (args[0] === 'status') return Effect.succeed(fixRan ? ' M src/leftover.ts\n' : '')
      return git(args, o)
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED),
        runtime: fixerRuntime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      ports,
    )

    expect(result.ok, JSON.stringify(result)).toBe('held')

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    // **Still reachable before this fix** (`#468`): a commit clears
    // `interrupted` on its own, but not a failure that still ended the
    // round, so `keepUncommittedWork` never ran and this row never existed.
    const kept = run.find((e) => e.type === 'RunKeptUncommitted')
    if (kept === undefined) throw new Error('no RunKeptUncommitted on the run stream')
    expect(kept.data).toMatchObject({ stoppedBy: 'out-of-turns' })
  })

  /**
   * **The cut is a plugin's, and the three shapes a recipe can be in cut the same
   * tree** (`#268`, [0065](../../../doc/decisions-archive/0065-the-default-is-a-plugin.md)
   * §2–4).
   *
   * This is the wiring `attempt-steps.test.ts` cannot see: `defaultsAt` is
   * `conduct.ts`'s and so is the `cut` that every one of the three reaches. The
   * three rows are the migration, in order — what a recipe says today (`admit:
   * []`, in both recipes on this machine), what a recipe that never mentioned the
   * step says, and the block `#268` tells a person to paste.
   *
   * **`[]` and an omitted key are the same at this seam and both cut**, which is
   * the safe direction and the reason the paste is optional: 0065 §2's *`[]` runs
   * nothing* needs a refusal on the file's own bytes before it can mean anything,
   * and until then a diff that read `[]` as *cut nothing* would have stopped every
   * pass on this machine at the first step that needs a tree.
   */
  it.each([
    { what: '`admit: []`, as both recipes on this machine have it', steps: cutAtAdmit('[]') },
    { what: 'no `admit:` key at all', steps: RECIPE },
    {
      what: 'the `worktree:` block a person pastes',
      steps: cutAtAdmit('\n    - name: cut the branch\n      worktree: { submodules: false }'),
    },
  ])('cuts from origin/main with $what', async ({ steps }) => {
    const store = memoryStore()
    const did: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub([], steps),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    expect(did).toContain('cut from origin/main')
    expect(did.filter((line) => line.startsWith('cut from'))).toHaveLength(1)
    expect(did).toContain(`provision ${result.runId}`)
  })

  /**
   * **A hold composes and a default substitutes, and at `merge` the order is what
   * that means** (0065 §3, `#270`).
   *
   * `--no-merge` and a pending repair are `human:` actions `conduct.ts` appends
   * (#20), and while the landing happened in `merge`'s *body* they could go at the
   * end of the list: the body ran after the whole pipeline, so a hold anywhere in
   * it stopped the merge. Since the lane is an action, appending after it would
   * merge the branch and *then* ask a person whether to — `#58` reached by the
   * refactor that was supposed to make `#58` impossible.
   *
   * `heldBeforeTheLane` is the placement, and **the lane a person wrote out is the
   * case that makes it necessary**: `merge: [land the branch]` plus `--no-merge`
   * would, under an append, run the lane and then ask. So the hold is inserted
   * ahead of whatever has `kind === "merge"`, found by kind rather than by position,
   * and the assertion is that `integrate` was never reached at all.
   *
   * The other branch — no lane in the list — is what `alsoHeldAtMerge` falls back to
   * appending for, and since `#270` only a recipe that declares a *check* at
   * `merge:` and nothing that lands can be in that shape. Such a recipe does not
   * merge either way (§2: a default substitutes), so the append cannot put a hold
   * after a landing there.
   */
  it('asks before a lane the recipe declared itself, under --no-merge', async () => {
    const store = memoryStore()
    const did: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub([], landAtMerge('\n    - name: land the branch\n      merge: { strategy: merge-commit }')),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        // The recipe lands, and the flag says not this time.
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      // `true`, so a pipeline that let the hold past would really call the lane.
      fakePorts(did, store, true),
    )

    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)
    if (result.ok !== 'held') throw new Error('it merged, and --no-merge had been passed')
    expect(result.step).toBe('merge')
    // **The whole of it**: the declared lane is in the list, the injected hold is
    // ahead of it, and nothing reached the base branch.
    expect(did).not.toContain('integrate')
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).not.toContain('TicketLanded')

    // `ApprovalRequested` is gone (#502) — the same fact is `merge`'s own
    // `StepEnded`, and `askedBy` reads which of its actions actually asked.
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const mergeActions = (
      run.find((e) => e.type === 'StepEnded' && (e.data as { outcome: { step: string } }).outcome.step === 'merge')!
        .data as { outcome: { actions: Action[] } }
    ).outcome.actions
    const asked = mergeActions.filter((a) => askedBy(a) !== null)
    expect(asked.map((a) => a.name)).toEqual(['no-merge'])
  })

  /**
   * **The lane is a plugin's, and the three shapes a recipe can be in land the same
   * branch** (`#270`, [0065](../../../doc/decisions-archive/0065-the-default-is-a-plugin.md)
   * §2–3, §6).
   *
   * `cuts from origin/main with $what`'s sibling one step from the end, and the more
   * expensive of the two to get wrong: 0065 §6 names this repository's own
   * `merge: []` as the migration trap, because under the substitution rule the same
   * three characters could mean *do not merge* and the failure would be silent — a
   * board showing a step that ran nothing and a branch that never landed.
   *
   * So the three rows are the migration in order — what both recipes on this
   * machine say today, what a recipe that never mentioned the step says, and the
   * block `#270` tells a person to paste — and every one of them reaches
   * `integrate` and records the landing.
   */
  it.each([
    { what: '`merge: []`, as both recipes on this machine have it', steps: landAtMerge('[]') },
    { what: 'no `merge:` key at all', steps: RECIPE },
    {
      what: 'the `merge:` block a person pastes',
      steps: landAtMerge('\n    - name: land the branch\n      merge: { strategy: merge-commit }'),
    },
  ])('lands onto main with $what', async ({ steps }) => {
    const store = memoryStore()
    const did: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub([], steps),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    if (result.ok !== true) throw new Error(`did not land: ${JSON.stringify(result)}`)
    // Once, and by the lane: two `integrate` calls would be 0065 §7's half-migrated
    // step, which at this one is the branch on `main` twice.
    expect(did.filter((line) => line === 'integrate')).toHaveLength(1)
    expect(result.mergeCommit).toBe('c'.repeat(40))
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).toContain('TicketLanded')
  })

  /**
   * **A declared `merge:` produces a verdict**, which is `#268`'s first major
   * finding asserted for the second plugin to be wired (0065 §5).
   *
   * A declaration recorded in `StepsResolved` as planned and then producing nothing
   * is the `never-ran` mark the board reserves for Lingtai's own bug (0016 §4). The
   * step runs what is declared there, so the pair below is the whole proof: the
   * lane was planned, and it ran.
   */
  it('records a declared `merge:` as planned and then passes it', async () => {
    const store = memoryStore()
    const did: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub([], landAtMerge('\n    - name: land the branch\n      merge: { strategy: merge-commit }')),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    if (result.ok !== true) throw new Error(`did not land: ${JSON.stringify(result)}`)
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const planned = run.find((event) => event.type === 'StepsResolved')
    expect(JSON.stringify(planned?.data)).toContain('land the branch')
    // `StepStarted`/`StepPassed` are gone (#502) — the step having run at all
    // is `StepStarted{step:'merge'}`, and the lane's own verdict is `cleared()`
    // on its action inside `merge`'s one `StepEnded`.
    expect(run.some((e) => e.type === 'StepStarted' && (e.data as { step: string }).step === 'merge')).toBe(true)
    const landed = actionAt(run, 'merge', 'land the branch')
    expect(landed).toBeDefined()
    expect(cleared(landed!)).toBe(true)
  })

  /**
   * **A throwing `onPass` costs nothing the ending needs** (`#466`).
   *
   * `onPass` runs in the one gap `conduct.ts`'s own comment names — *between
   * `runAttempt` returning and the ending being written* — and nothing in its
   * type stops a caller's callback from throwing. Before this, that throw
   * escaped uncaught, became a defect `Effect.catchAllDefect` answers by
   * releasing the item and reporting `stage: 'unexpected'`, and lost every
   * event the ending writes below it for a pass that had, in fact, landed.
   */
  it('still lands when `onPass` throws', async () => {
    const store = memoryStore()
    const did: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub([], landAtMerge('\n    - name: land the branch\n      merge: { strategy: merge-commit }')),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
        onPass: () => {
          throw new Error('a broken observer')
        },
      },
      fakePorts(did, store, true),
    )

    if (result.ok !== true) throw new Error(`did not land: ${JSON.stringify(result)}`)
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).toContain('TicketLanded')
  })

  /**
   * **A declared `design:` produces a verdict too**, and it is the first step whose
   * default is nothing (`#265`, 0065 §4).
   *
   * The same claim as the case above and worth making again here, because `design`
   * is the one opening where *declared and never run* could not be caught by the
   * step doing nothing: an unconfigured `design` runs nothing and passes, which is
   * exactly what a resolved-but-unwired declaration looks like from outside. So the
   * pair is the proof — the drafting action is in `StepsResolved` as planned, and it
   * produced a verdict of its own — and the run log line is the third thing,
   * because it is the only evidence in `did` that a *runtime* was dispatched rather
   * than a cell drawn on the board (0016 §4, and `#61`).
   *
   * **And the document is on the verdict *and* in the implementer's prompt.**
   * `evidence` is what a person reads off the card; the string the next agent works
   * from travels on the step's ending (`attempt-steps.ts`'s `designOn`) and into
   * `renderPrompt`. The second half is the one that had nothing asserting it and
   * nothing doing it: `Brief.design` existed from the day the brief did and the
   * dispatch never read it, which is an agent run a recipe pays for and no reader
   * sees — `#61`'s silence with the money spent before it.
   */
  it('drafts at `design` when the recipe declares one, and hands it to the implementer', async () => {
    const store = memoryStore()
    const did: string[] = []
    /** Every prompt dispatched, so the implementer's can be read back. */
    const prompts: { runId: string; prompt: string }[] = []
    const drafting: Runtime = {
      ...runtime,
      run: (request) =>
        Effect.sync(() => {
          prompts.push({ runId: request.runId, prompt: request.prompt })
          return {
            exitCode: 0,
            turns: 3,
            durationMs: 1234,
            costUsd: 0.42,
            failure: null,
            // The document at `design`, and the implementer's decline message
            // everywhere else — one runtime, as `runOnce` has (`one-attempt.ts`).
            text: request.runId.includes(':design:')
              ? 'Put it in `packages/recipe`, beside `whyNoKindAt`.'
              : 'done\n```outcome\n{"outcome": "Implemented"}\n```',
            sessionId: 'sess-1',
          }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub([], DRAFTED),
        runtime: drafting,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    if (result.ok !== true) throw new Error(`did not land: ${JSON.stringify(result)}`)
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const planned = run.find((event) => event.type === 'StepsResolved')
    expect(JSON.stringify(planned?.data)).toContain('draft')
    // `StepPassed` is gone (#502) — the action's own row is `design`'s one
    // `StepEnded`, read back by name.
    const passed = actionAt(run, 'design', 'draft')
    expect(passed).toBeDefined()
    expect(cleared(passed!)).toBe(true)
    // The document, and a person's sentence about what it cost beside it.
    expect(passed!.evidence).toContain('beside `whyNoKindAt`')

    /**
     * **And the implementer was handed it**, which is the half nothing did before.
     *
     * Told apart by the run id, as the runtime above is: the drafting dispatch runs
     * under `<runId>:design:<name>` so its session cannot be the implementer's, so
     * the run's own id is the implementing one.
     */
    const implementing = prompts.find((each) => each.runId === result.runId)
    expect(implementing, `no dispatch under ${result.runId}: ${JSON.stringify(prompts)}`).toBeDefined()
    expect(implementing!.prompt).toContain('## The design, written for this run before any code')
    expect(implementing!.prompt).toContain('beside `whyNoKindAt`')
    // The ticket is still what was asked for, which is what the block says it is.
    expect(implementing!.prompt).toContain('the ticket is what was asked for')
    // A runtime was dispatched, under an id of its own so the session cannot be
    // the implementer's (`createDraftAction`) — and the run log says so under the
    // pipeline's own `<step>:<action>` tag.
    expect(did.some((line) => line.startsWith('note design:draft') && line.includes('drafting for #7'))).toBe(true)
    // And the implementer still ran and still left the receipt, which is the half
    // 0065 §7 is about: the step before it does not stand in for one.
    expect(run.map((e) => e.type)).toContain('RunProposedCompletion')
  })

  /**
   * **A design agent can ask, and the question reaches a person** (`#294`,
   * 0058 §3c).
   *
   * The clause was decided, drawn and routed for and nothing could produce the
   * token: `ARRIVE_AT_THE_ROUTER` carries `design`, `goesToTheRouter` admits a
   * question, `the-attempt.py` draws the fan — and `createDraftAction` had three
   * branches, none of which set it. So a design agent that found the ticket
   * unanswerable wrote its doubts into the document and handed them to the
   * implementer, which is the one reader that cannot answer them.
   *
   * **This is the whole path and not the action's branch**, which is what makes it
   * worth a pass: the answer is parsed, the pipeline reads `NEEDS_INPUT` and
   * answers `askedAt`, `endingOf` reports `asked` and `StepAsked` is on the log,
   * the loop lets it past `goesToTheRouter`, `directionOf` calls it a
   * `needs-input`, `BUILT_IN_FOR` has no built-in for one, and `DRAFTED` declares
   * no `judge:` — so a person is the floor `#253` set, and what they are handed is
   * the question.
   *
   * **`StepAsked` and not `StepDidNotFinish`** (`#296`). The two shared an event
   * until the ending split, so the one row on this stream that says *a person is
   * being asked something* read *did not finish* — the same sentence a crashed
   * reviewer writes.
   *
   * **Asserted on `events` and never on the run log** (0034): a run log is a trace
   * kept only while something is owed an explanation, and a question a person has
   * to answer outlives it.
   */
  it("carries a design agent's question to a person when nothing at `proposed` answers it", async () => {
    const store = memoryStore()
    const did: string[] = []
    const questions = [
      {
        id: 'q1',
        text: 'The ticket asks for a hold at `merge:` and says nothing may hold there. Which wins?',
        answers: [
          { id: 'a', text: 'the hold goes at `proposed:`' },
          { id: 'b', text: 'nothing holds' },
        ],
        recommended: 'a',
      },
    ]
    const asked = askedText({ questions })
    /** Answers a question at `design` and a document nowhere — `design` is all `DRAFTED` declares. */
    const asking: Runtime = {
      ...runtime,
      run: (request) =>
        Effect.succeed(
          request.runId.includes(':design:')
            ? {
                exitCode: 0,
                turns: 2,
                durationMs: 1234,
                costUsd: 0.21,
                failure: null,
                text: '```question\n' + JSON.stringify(questions) + '\n```',
                sessionId: 'sess-design',
              }
            : {
                exitCode: 0,
                turns: 3,
                durationMs: 1234,
                costUsd: 0.42,
                failure: null,
                text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
                sessionId: 'sess-1',
              },
        ),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub([], DRAFTED),
        runtime: asking,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    // The step that stopped it is `design` and not the router: what a person reads
    // is the step that did not pass, and where it was sent is `routes` (`take`).
    expect(result).toMatchObject({ ok: 'held', step: 'design' })

    // `StepAsked` is gone (#502) — the action's own row is `design`'s one
    // `StepEnded`, and the question is read off its own result rather than off
    // a second event the split used to need.
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const draft = actionAt(run, 'design', 'draft')
    expect(draft).toBeDefined()
    expect(draft!.result).toMatchObject({ _tag: 'Asked', question: asked })
    // And the tag a crash would carry (`Interrupted`/`NotDone`/`AnswerUnreadable`)
    // is not this one — the whole of what `StepAsked`/`StepDidNotFinish`'s split
    // bought a reader is now one field on the same row rather than a second event.
    expect(draft!.result._tag).toBe('Asked')

    // **And a person has it.** `WaitStarted` is what the card reads, and
    // `raw` is the arriving step's own detail — the question, whole.
    const waitStarted = (await store.read(`ticket-${PROJECT}-7`)).find((e) => e.type === 'WaitStarted')!.data as {
      reason: WaitReason
    }
    const blocked = waitWords(waitStarted.reason)
    expect(blocked.diagnosis?.raw).toBe(asked)
    expect(blocked.line).toContain(asked)
    // **And what it needs is a judgement, not an acknowledgement** (the fix
    // round). `describeWait` reads this field to choose the chip, and
    // an acknowledgement is the wrong reading of a step that did not fail and is
    // waiting for an answer.
    expect(blocked.needs).toBe('judgement')

    // Nothing was written and nothing landed: a question costs the pass and no
    // round, which is the half 0058 §3b calls *arriving at the router and refusing
    // are different things*.
    expect(run.map((e) => e.type)).not.toContain('RunProposedCompletion')
    expect(did).not.toContain('integrate')
  })

  /**
   * **A commit made before `implement` is not `implement`'s receipt** (`#265`, 0057
   * §2).
   *
   * `firstDispatch` read *the agent committed something* as `HEAD !== tree.baseSha`,
   * which is the same commit only while `implement` is the first step that can
   * write one. `agentPlugin` serves `design` now: the drafting agent runs in this
   * same worktree, unhooked and writable, and the prompt asking it not to commit is
   * the only thing between it and one — a prompt, not a guard.
   *
   * Left as it was, the pass below would have **passed** `implement`: `HEAD` is past
   * the base, so the receipt check skips, `RunProposedCompletion` names the commit
   * the implementer did not make, `build` and `review` run green on a branch holding
   * a design note, and with `merge: []` on this machine nothing holds it. The
   * fixture is that pass — a tree already past the base at `implement`, and an
   * implementer that commits nothing — and what it must produce is the stop.
   */
  it("does not read a commit made before `implement` as the implementer's receipt", async () => {
    const store = memoryStore()
    const did: string[] = []

    const result = await once(
      {
        project,
        client: fakeGitHub([], DRAFTED),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      // `provision` cuts at `a`*40 and the tree is at `d`*40 when `implement`
      // starts: the step before it committed. The implementer does not.
      fakePorts(did, store, true, { at: 'd'.repeat(40), implementerCommits: false }),
    )

    // The drafting step is the one that ran and passed — the setup this is about,
    // not a pass that failed earlier for some other reason. `StepPassed` is gone
    // (#502) — `cleared()` on the `draft` action off `design`'s `StepEnded` reads
    // the same fact.
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const drafted = actionAt(run, 'design', 'draft')
    expect(drafted).toBeDefined()
    expect(cleared(drafted!)).toBe(true)

    // And `implement` stops, because *this* agent left no receipt. Held rather
    // than released: 0057 §2's class buys no round and asks a person, and there is
    // nothing about the account here for the conductor to stand down over.
    expect(result).toMatchObject({ ok: 'held', step: 'implement' })
    const blockedHold2 = (await store.read(`ticket-${PROJECT}-7`)).find((e) => e.type === 'WaitStarted')!.data as {
      reason: WaitReason
    }
    const blocked = waitWords(blockedHold2.reason)
    expect(blocked.needs).toBe('acknowledgement')
    expect(blocked.diagnosis?.raw).toContain('head did not move')
    // The claim that would have been false: nothing proposes the drafting agent's
    // commit as this run's completion, and nothing lands.
    expect(run.map((e) => e.type)).not.toContain('RunProposedCompletion')
    expect(did).not.toContain('integrate')
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).not.toContain('TicketLanded')
  })

  /**
   * **A run a transient API error cut off is run again in place** (0108 §12, #1201): the same brief, a
   * dispatch id of its own each time (Claude Code's session id derives from it, and a reused one is refused),
   * and a receipt measured from where the *first* run found the tree.
   */
  it('reruns a cut-off implementer under a new dispatch id, and does not call its commit nothing', async () => {
    const store = memoryStore()
    const did: string[] = []
    const ids: string[] = []
    const prompts: string[] = []
    let crashes = 2
    const flaky: Runtime = {
      ...runtime,
      run: (request) => {
        if (['review', 'fix', 'design', 'ticket-file'].some((k) => request.runId.includes(`:${k}:`)))
          return runtime.run(request)
        ids.push(request.runId)
        prompts.push(request.prompt)
        if (crashes-- > 0) {
          return Effect.succeed({
            exitCode: 1,
            turns: 1,
            durationMs: 500,
            costUsd: 0.1,
            failure: { kind: 'crash' as const, detail: 'API Error: 503 {"type":"error"}' },
            text: null,
            sessionId: 'sess-cut',
          })
        }
        return runtime.run(request)
      },
    }

    const result = await onceOnTestClock(
      {
        project,
        client: fakeGitHub([], DRAFTED),
        runtime: flaky,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      // The first `wire` commits, as the real agent's work would: the rerun's `rev-parse` then answers a head
      // that is already past where the first run found the tree.
      fakePorts(did, store, true),
    )

    expect(result.ok, JSON.stringify(result)).not.toBe('held')
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
    expect(ids[1]).toBe(`${ids[0]}:rerun:1`)
    expect(ids[2]).toBe(`${ids[0]}:rerun:2`)
    // The same brief, and one paragraph more, after its opening lines: the step was redone whole from the head
    // (#1245), and the paragraph comes before anything long (#1404).
    const redoPara = /This step was interrupted [^\n]*Carry on, and do not redo what is committed\.\n\n/
    expect(prompts[1]!.replace(redoPara, '')).toBe(prompts[0]!)
    expect(prompts[1]!).toMatch(/\([^)]*API Error: 503[^)]*\); it began at \S+ and is committed to \S+/)
    expect(prompts[2]!.replace(redoPara, '')).toBe(prompts[0]!)

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const reruns = run.filter((e) => e.type === 'StepRedone').map((e) => e.data as PayloadOf<'StepRedone'>)
    expect(reruns.map((r) => [r.step, r.rerun, r.waitMs])).toEqual([
      ['implement', 1, 60_000],
      ['implement', 2, 300_000],
    ])
    // Each cut-off run keeps its own failure, and the cut-off is not read as "committed nothing".
    expect(run.filter((e) => e.type === 'RunFailed')).toHaveLength(2)
    expect(run.map((e) => e.type)).toContain('RunProposedCompletion')
  })

  it('does not hand a later implementer the cut-off agent’s start: it holds as produced no commits', async () => {
    const store = memoryStore()
    const did: string[] = []
    const ids: string[] = []
    const two = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  implement:
    - name: agent A
      agent: claude-code
      prompt: do the first half
    - name: agent B
      agent: claude-code
      prompt: do the second half
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`
    const flaky: Runtime = {
      ...runtime,
      run: (request) => {
        if (['review', 'fix', 'design'].some((k) => request.runId.includes(`:${k}:`))) return runtime.run(request)
        ids.push(request.runId)
        // A commits (the fake tree moves at its `wire`), is cut off, and its rerun commits nothing more.
        return ids.length === 1
          ? Effect.succeed({
              exitCode: 1,
              turns: 1,
              durationMs: 500,
              costUsd: 0.1,
              failure: { kind: 'crash' as const, detail: 'API Error: 503 {"type":"error"}' },
              text: null,
              sessionId: 'sess-cut',
            })
          : Effect.succeed({
              exitCode: 0,
              turns: 1,
              durationMs: 10,
              costUsd: 0.1,
              failure: null,
              // A's rerun and B both say they are done (#1250); only A's moved the head.
              text: 'done\n```outcome\n{"outcome": "Implemented"}\n```',
              sessionId: 'sess-fix',
            })
      },
    }

    const result = await onceOnTestClock(
      {
        project,
        client: fakeGitHub([], two),
        runtime: flaky,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    // A, A's rerun, then B: the step is redone whole, so B is dispatched under the redo's suffix too.
    expect(ids.slice(0, 3)).toHaveLength(3)
    expect(ids[1]).toBe(`${ids[0]}:rerun:1`)
    // B declared it was done and moved nothing, so it is `AgentFailed` and the step is redone by rule
    // until `stepRedos` is spent (#1250), and then holds; A's commit is not recorded as B's.
    expect(result.ok).toBe('held')
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    expect(run.filter((e) => e.type === 'StepRedone')).toHaveLength(3)
    // A is the one that moved, once per time the step ran it to the end: three redos, three.
    expect(run.filter((e) => e.type === 'RunProposedCompletion')).toHaveLength(3)
  })

  it('reruns a cut-off fix round with the prompt it was cut off with, and the redo paragraph', async () => {
    const store = memoryStore()
    const did: string[] = []
    const fixes: { id: string; prompt: string }[] = []
    const fixerRuntime: Runtime = {
      ...runtime,
      run: (request) => {
        if (request.runId.includes(':review:')) return refusingRuntime.run(request)
        if (!request.runId.includes(':fix:')) return runtime.run(request)
        fixes.push({ id: request.runId, prompt: request.prompt })
        return fixes.length === 1
          ? Effect.succeed({
              exitCode: 1,
              turns: 1,
              durationMs: 500,
              costUsd: 0.1,
              failure: { kind: 'crash' as const, detail: 'Repeated 529 Overloaded errors' },
              text: null,
              sessionId: 'sess-cut',
            })
          : Effect.succeed({
              exitCode: 0,
              turns: 1,
              durationMs: 10,
              costUsd: 0.1,
              failure: null,
              // The rerun objects, by declaring it (#1250): it commits nothing and is not redone.
              text: '```outcome\n{"outcome": "Disputed", "findings": [{"index": 1, "why": "not this diff"}]}\n```',
              sessionId: 'sess-fix',
            })
      },
    }

    await onceOnTestClock(
      {
        project,
        client: fakeGitHub([], JUDGED),
        runtime: fixerRuntime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, true),
    )

    expect(fixes.length).toBeGreaterThanOrEqual(2)
    expect(fixes[1]!.id).toBe(`${fixes[0]!.id}:rerun:1`)
    // The same fix brief, and the paragraph a redone step opens with (#1245, #1404).
    const redoPara = /This step was interrupted [^\n]*Carry on, and do not redo what is committed\.\n\n/
    expect(fixes[1]!.prompt.replace(redoPara, '')).toBe(fixes[0]!.prompt)
    expect(fixes[1]!.prompt).toContain('This step was interrupted')
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    expect(run.filter((e) => e.type === 'StepRedone')).toHaveLength(1)
  })

  /**
   * **A declared `worktree:` produces a verdict, which is `#268`'s first major
   * finding closed** (0065 §5).
   *
   * It used to be recorded in `StepsResolved` as planned and then produce nothing
   * at all: no `StepStarted`, no `StepPassed`, no waiver. So a landed item had a
   * point the log said was configured and never ran, and the board drew it
   * `never-ran` — hatched in the fail colour, titled *configured and did not run,
   * which is Lingtai's bug* (0016 §4). That mark is reserved for Lingtai's own bug
   * and would have been permanently on, on every landed run, for every operator
   * who followed this ticket's own instructions.
   *
   * The step runs what is declared there now, so the verdict exists by
   * construction. `admit:cut the branch` is the key `task_view` and the board both
   * use, and the pair below is the whole proof: it was planned, and it ran.
   */
  it('records a declared `worktree:` as planned and then passes it', async () => {
    const store = memoryStore()
    const did: string[] = []

    await once(
      {
        project,
        client: fakeGitHub([], cutAtAdmit('\n    - name: cut the branch\n      worktree: { submodules: true }')),
        runtime,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    // The declaration is what reached the cut, submodules included — the value
    // `repo.submodules: false` two blocks up no longer answers for it.
    expect(did).toContain('cut from origin/main with submodules')

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const planned = run.find((event) => event.type === 'StepsResolved')
    expect(JSON.stringify(planned?.data)).toContain('cut the branch')
    // `StepStarted`/`StepPassed` are gone (#502) — the step having run at all is
    // `StepStarted{step:'admit'}`, and the action's own verdict is `cleared()`
    // on its row inside `admit`'s one `StepEnded`.
    expect(run.some((e) => e.type === 'StepStarted' && (e.data as { step: string }).step === 'admit')).toBe(true)
    const cut = actionAt(run, 'admit', 'cut the branch')
    expect(cut).toBeDefined()
    expect(cleared(cut!)).toBe(true)
  })

  /**
   * **The judge the recipe declared is asked, and the round it asks for is
   * bought** (`#274`).
   *
   * This is the only test that can say the *wiring* holds, which is this file's
   * whole subject: `conduct.ts`'s `ports.judge` is
   * `judgeDeclaredAt(recipe.steps.proposed, on.when) ?? { noJudge: true }`, and
   * everything either side of that line is asserted elsewhere — the lookup in
   * `judge.test.ts`, what the body does with the answer in `attempt-steps.test.ts`.
   * Neither of them can see whether the conductor hands the recipe's own
   * `proposed:` list to it, and a port that answered `noJudge` for ever would pass
   * both: `findings` has no built-in, so the pass would park at `waiting` exactly
   * as `#267` and `#263` did with `rounds: 3` unspent.
   *
   * So what is asserted is the round: **two agents implemented, one review
   * refused each of them, and the route that joins them names the line of the
   * recipe that chose.** The second refusal has no round left and reaches a
   * person, which is the ceiling still bounding a declared judge (0064 §7).
   */
  it("buys the round a declared judge asked for, from the recipe's own `proposed:`", async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const ports = fakePorts(did, store)

    /** How many times each of the two agents ran, told apart by the run id. */
    const ran = { implement: 0, review: 0 }
    const counting: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          const reviewing = request.runId.includes(':review:')
          ran[reviewing ? 'review' : 'implement'] += 1
          return yield* refusingRuntime.run(request)
        }),
    }
    // The round's agent has to commit something, or the pass stops at `implement`
    // with nothing to review: the fixture answers one sha for ever, and a round
    // that left the head where it was is a round with no diff in it.
    const git = ports.repo.git
    ports.repo.git = (args, o) =>
      args[0] === 'rev-parse' && ran.review > 0 ? Effect.succeed('d'.repeat(40)) : git(args, o)

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED),
        runtime: counting,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      ports,
    )

    // The round was bought: a second implementing agent ran, and a second review
    // read what it wrote.
    expect(ran).toEqual({ implement: 2, review: 2 })

    // And the route says who chose, by the name of the entry in the recipe —
    // the line a person edits, not the built-in a person would have to grep
    // for. `from`/`to`/`chose`/`why`/`ceiling` are not stored on the event any
    // more (#502, 0120 §3/§5) — `PassRouted` keeps `{offer, reply, decision}`
    // alone, and `routeFacts` replays the rest. `from` is not replayable (it
    // is bookkeeping `RouteTaken` keeps, not part of the decision), but it is
    // `'proposed'` on every route this fixture takes — the review-passed-
    // with-findings arrival — so the `to`-only check below carries the same
    // claim the arrow string used to.
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed.map((row) => row.to)).toEqual(['implement', 'waiting'])
    // What is written is a `ProposalRouted` (#932): the review-refused route
    // carries no findings of its own, and names the `StepEnded` that holds them.
    const stored = run.filter((e) => e.type === 'ProposalRouted').map((e) => e.data as PayloadOf<'ProposalRouted'>)
    expect(stored[0]!.offer.proposal._tag).toBe('ReviewFindings')
    expect('findings' in stored[0]!.offer.proposal).toBe(false)
    expect(stored[0]!.offer.ended).not.toBeNull()
    const resolved = resolveOffer(stored[0]!.offer, stepEndedsOf(run))
    expect(resolved._tag).toBe('Resolved')
    if (resolved._tag === 'Resolved' && resolved.offer.proposal._tag === 'ReviewFindings') {
      expect(resolved.offer.proposal.findings.length).toBeGreaterThan(0)
    }
    expect(routed[0]!.why).toContain('"the lines, until the rounds are spent" judge')
    expect(routed[0]!.why).toContain('the recipe declares `judge: same-worktree`')
    expect(routed[0]!.ceiling).toBeNull()
    // The second arrival wanted the same round and there was none: with
    // `implement` off the offer, nothing but a person is left on it, and no
    // judge is asked a second time either, declared or not (`#462`'s own
    // rule) — a declared judge is bounded by the workflow's numbers and never
    // above them (0064 §7).
    expect(routed[1]).toMatchObject({ chose: 'waiting', to: 'waiting', ceiling: null })

    // So the pass rests with a person at the router, and the item says so.
    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
    expect((await store.read(`ticket-${PROJECT}-7`)).map((e) => e.type)).toContain('WaitStarted')

    // The built-in spends nothing and appends nothing (`#495`): only a
    // runtime judge starts a process, and `judge: same-worktree` is a name
    // the router applies rather than a dispatch.
    expect(run.some((e) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Judge')).toBe(false)
  })

  /**
   * **And a declared *runtime* judge is dispatched, twice on one pass** (`#277`).
   *
   * The case above is the built-in, where `ports.judge` answers a name and
   * nothing is spent. This is the other half of the same line, and it is the only
   * test that can see it: `judgeDeclaredAt` answering a `runtime` is asserted in
   * `judge.test.ts` and what the body does with a `next` is asserted in
   * `attempt-steps.test.ts`, and neither can say whether the conductor actually
   * dispatches one.
   *
   * **The session id is the thing this fixture exists for.** Two rounds means two
   * arrivals at `findings` on one pass, and a session id built from the direction
   * alone would be the same string both times — which Claude Code refuses by name
   * (*Session ID … is already in use*), for one second, with the round spent and
   * the question never read. That is `#195` exactly, and the crash was its lucky
   * outcome: a runtime that *resumed* instead would answer the second arrival
   * with the first one's context, which is a judge asked whether it still agrees
   * with itself.
   *
   * **And the third arrival is not bought at all.** With both rounds spent and no
   * restart, `waiting` is the only step on offer, and paying a model to pick the
   * only item on a list has judged nothing.
   */
  it('dispatches a runtime judge, with a session of its own each time it is asked', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const ports = fakePorts(did, store)

    const ran: string[] = []
    const judging: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          ran.push(request.runId)
          if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
          // The judge reads the findings and answers in the pass's own vocabulary;
          // `implement` is *the lines*, which is the round the arrival can pay for.
          return {
            ...(yield* refusingRuntime.run(request)),
            text: '```json\n{"cause": {"_tag": "FixableLines", "fixes": []}, "summary": "the seam is right, two of its lines are wrong"}\n```',
          }
        }),
    }
    // **A different head per round**, or the second one is a round with no diff
    // in it: `conduct.ts` only continues the loop where the fixing agent
    // committed, and the fixture answers one sha for ever. The judgements are
    // what count the rounds here, because each is asked before the round it buys.
    const git = ports.repo.git
    ports.repo.git = (args, o) => {
      const rounds = ran.filter((id) => id.includes(':judge:')).length
      return args[0] === 'rev-parse' && rounds > 0 ? Effect.succeed(`${'d'.repeat(39)}${rounds}`) : git(args, o)
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      ports,
    )

    // Asked twice — once per arrival that had something to choose between — and
    // never with the same session, which is the whole of the case.
    const asked = ran.filter((id) => id.includes(':judge:'))
    expect(asked).toHaveLength(2)
    expect(new Set(asked).size).toBe(2)
    for (const id of asked) expect(id).toContain(':judge:findings:')

    // The round each answer asked for was bought: three agents implemented and
    // three reviews read what they wrote.
    expect(ran.filter((id) => id.includes(':review:'))).toHaveLength(3)

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed.map((row) => row.to)).toEqual(['implement', 'implement', 'waiting'])
    // The judge's own words are on the card, with what they cost beside them —
    // `PassRouted.why` is still the record of the decision; what it spent is
    // on `RunSpent` beside it now, rather than only in this sentence (`#495`).
    expect(routed[0]!.why).toContain('two of its lines are wrong')
    expect(routed[0]!.why).toContain('5 turns')
    // And the third was never asked: nothing was on offer to choose between.
    expect(routed[2]!.why).toContain('nothing but a person was on offer')
    expect(routed[2]!.ceiling).toBeNull()

    // One `RunSpent` per judge dispatch (`#495`) — never a third, since the
    // third arrival was never asked — each landing before the `PassRouted`
    // it fed, with the fake's own runtime id and the figures
    // `refusingRuntime.run` reported, and no tokens since it reported none.
    const byType = run.map((e, i) => ({ i, e }))
    const judgeSpent = byType
      .filter(({ e }) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Judge')
      .map(({ i, e }) => ({ i, data: e.data as RunSpent }))
    expect(judgeSpent).toHaveLength(2)
    for (const { data } of judgeSpent) {
      expect(data).toMatchObject({
        for: { _tag: 'Judge', when: 'findings' },
        runtime: 'claude-code',
        turns: 5,
        durationMs: 2_000,
        costUsd: 1.25,
        usage: [],
      })
    }
    const passRoutedAt = byType.filter(({ e }) => e.type === 'ProposalRouted').map(({ i }) => i)
    expect(judgeSpent[0]!.i).toBeLessThan(passRoutedAt[0]!)
    expect(judgeSpent[1]!.i).toBeLessThan(passRoutedAt[1]!)

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **The findings judge is run under `JUDGE_ANSWER_JSON_SCHEMA` where the runtime enforces a schema, and under none
   * where it does not** (#1671) — the prompt keeps its written shape either way.
   */
  it.each([
    { accepts: true, schema: true },
    { accepts: false, schema: false },
  ])(
    'runs the findings judge with a schema only where the runtime accepts one: $accepts',
    async ({ accepts, schema }) => {
      const store = memoryStore()
      const did: string[] = []
      const said: string[] = []
      const ports = fakePorts(did, store)

      const ran: string[] = []
      const sent: unknown[] = []
      const judging: typeof refusingRuntime = {
        ...refusingRuntime,
        capabilities: { ...refusingRuntime.capabilities, acceptsOutputSchema: accepts },
        run: (request) =>
          Effect.gen(function* () {
            ran.push(request.runId)
            if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
            sent.push('outputSchema' in request ? request.outputSchema : undefined)
            return {
              ...(yield* refusingRuntime.run(request)),
              text: '{"cause": {"_tag": "FixableLines", "fixes": []}, "summary": "two lines are wrong"}',
            }
          }),
      }
      const git = ports.repo.git
      ports.repo.git = (args, o) => {
        const rounds = ran.filter((id) => id.includes(':judge:')).length
        return args[0] === 'rev-parse' && rounds > 0 ? Effect.succeed(`${'d'.repeat(39)}${rounds}`) : git(args, o)
      }

      await once(
        {
          project,
          client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
          runtime: judging,
          issue: 7,
          hookBinary: '/tmp/fake/lingtai-hook',
          prompt: 'fix {{issue}}',
          merge: false,
          home: '/tmp/fake-home',
          store,
        },
        ports,
      )

      expect(sent.length).toBeGreaterThan(0)
      for (const outputSchema of sent) {
        if (schema) expect(outputSchema).toBe(JUDGE_ANSWER_JSON_SCHEMA)
        else expect(outputSchema).toBeUndefined()
      }
    },
  )

  /**
   * **A judge that answers something the offer did not contain still gets its
   * `RunSpent`** (`#495`). `JUDGED_BY_AN_AGENT`'s `restarts: 0` leaves
   * `restart` on the offer's `unavailable` list rather than off it (a ceiling
   * reached, not a candidate never built), so naming it is a destination
   * `decideRoute` reads as `CandidateUnavailable` — the refusal `judged`
   * already writes — and not as a choice. The judge still ran a process and
   * got an answer back, so what it cost is recorded same as any other.
   */
  it('appends `RunSpent` once when the judge answers a destination the ceilings had already excluded', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const ran: string[] = []
    const judging: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          ran.push(request.runId)
          if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
          return {
            ...(yield* refusingRuntime.run(request)),
            text: '```json\n{"cause": {"_tag": "WrongApproach", "why": "restart it instead"}, "summary": "restart it instead"}\n```',
          }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    expect(ran.filter((id) => id.includes(':judge:'))).toHaveLength(1)

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const judgeSpent = run.filter((e) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Judge')
    expect(judgeSpent).toHaveLength(1)
    expect(judgeSpent[0]!.data).toMatchObject({ for: { _tag: 'Judge', when: 'findings' }, runtime: 'claude-code' })

    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed).toHaveLength(1)
    expect(routed[0]!.to).toBe('waiting')
    expect(routed[0]!.why).toContain('`newAttempts` is spent')

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **A judge that crashes instead of answering still gets its `RunSpent`**
   * (`#495`) — the process started, ran, and reported a failure rather than
   * throwing, so `askTheAgent`'s `outcome` is a real `RunOutcome` and not the
   * one the `.catch` makes up. That is `held`'s branch (`conduct.ts`), and the
   * pass stops at `proposed` for a person exactly as it does today.
   */
  it('appends `RunSpent` once when the judge fails rather than answering', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const ran: string[] = []
    const judging: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          ran.push(request.runId)
          if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
          return {
            ...(yield* refusingRuntime.run(request)),
            failure: { kind: 'crash', detail: 'the sandbox died' },
            text: null,
          }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    expect(ran.filter((id) => id.includes(':judge:'))).toHaveLength(1)

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const judgeSpent = run.filter((e) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Judge')
    expect(judgeSpent).toHaveLength(1)
    expect(judgeSpent[0]!.data).toMatchObject({ for: { _tag: 'Judge', when: 'findings' }, runtime: 'claude-code' })

    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed).toHaveLength(1)
    expect(routed[0]!.to).toBe('waiting')
    expect(routed[0]!.why).toContain('did not answer')

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **A judge whose answer will not read as a destination still gets its
   * `RunSpent`** (`#495`) — `chosenIn` returning `null` is not the same as
   * the process never answering: it ran, it billed, and what it said just was
   * not a choice (`judge-agent.ts`'s own doc on `chosenIn`).
   */
  it('appends `RunSpent` for each of the two runs when the judge answers something unreadable twice', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const ran: string[] = []
    const judging: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          ran.push(request.runId)
          if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
          return {
            ...(yield* refusingRuntime.run(request)),
            text: 'implement looks right to me, no json here',
          }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    // Asked once more (#1674), and never a third time.
    const judgeRuns = ran.filter((id) => id.includes(':judge:'))
    expect(judgeRuns).toHaveLength(2)
    expect(judgeRuns[1]).toBe(`${judgeRuns[0]}:reask`)

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const judgeSpent = run.filter((e) => e.type === 'RunSpent' && (e.data as RunSpent).for._tag === 'Judge')
    expect(judgeSpent).toHaveLength(2)
    expect(judgeSpent[0]!.data).toMatchObject({ for: { _tag: 'Judge', when: 'findings' }, runtime: 'claude-code' })

    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed).toHaveLength(1)
    expect(routed[0]!.to).toBe('waiting')
    expect(routed[0]!.why).toContain('could not be read')
    expect(routed[0]!.why).toContain('asked again')

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **Only `HandToPerson` on offer, so no judge is asked at all — not even a
   * declared one** (the ticket's own *Watch out*, and this is the *Done when*
   * it names). `rounds: 0` and `restarts: 0` from the very first arrival, so
   * `implement` and `claim` are both off the offer before anything is asked:
   * `offer.available.length < 2` is checked before `judge` is ever called, and
   * that holds whether the recipe names a runtime or nothing at all.
   */
  it('dispatches no judge when only `HandToPerson` is on offer, declared or not', async () => {
    const NOTHING_TO_SPEND = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  review:
    - name: cold reviewer
      agent: claude-code
      prompt: look for races
  proposed:
    - name: the lines or the approach
      judge: claude-code
      when: findings
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 0, conflictResolutions: 0 }, ticket: { newAttempts: 0 } }
`
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const ran: string[] = []
    const judging: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          ran.push(request.runId)
          return yield* refusingRuntime.run(request)
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, NOTHING_TO_SPEND),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    expect(ran.filter((id) => id.includes(':judge:'))).toEqual([])

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed).toHaveLength(1)
    expect(routed[0]).toMatchObject({ chose: 'waiting', to: 'waiting', ceiling: null })
    expect(routed[0]!.why).toContain('nothing but a person was on offer')

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **`ReviewEmpty` has no paid candidate either** (0120 §3's appendix): a
   * blocker finding with a blank `failureScenario` is an opinion and not a
   * criterion (`fix.ts:375`'s `actionable`), so `fix-lines` and `restart` are
   * both `NoCriterion` from the first arrival — even with `rounds: 2` unspent
   * and an agent judge declared (`JUDGED_BY_AN_AGENT`), nothing is asked and
   * the hold is `Routed{when: 'findings'}`, the same shape an unrouted
   * `ReviewFindings` judgement gets.
   */
  it('asks no judge for a `ReviewEmpty` refusal, which has no criterion to pay for', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const ran: string[] = []
    const opinion = JSON.stringify({
      findings: [
        { file: 'src/fix.ts', line: 12, severity: 'blocker', claim: 'a hunch about the shape', failureScenario: '  ' },
      ],
    })
    const emptyReview: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          ran.push(request.runId)
          if (!request.runId.includes(':review:')) return yield* refusingRuntime.run(request)
          return { ...(yield* refusingRuntime.run(request)), text: opinion }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
        runtime: emptyReview,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    expect(ran.filter((id) => id.includes(':judge:'))).toEqual([])

    // `Hold.Routed{when:'findings'}` is gone with `Hold` itself (#502) — the
    // same fact is `WaitStarted.reason` landing on `ProposedEscalated` with
    // the un-actionable `ReviewEmpty` proposal still attached, never routed
    // anywhere a round could be bought.
    const item = await store.read(`ticket-${PROJECT}-7`)
    const blocked = item.find((e) => e.type === 'WaitStarted')!
    expect((blocked.data as { reason: WaitReason }).reason).toMatchObject({
      _tag: 'ProposedEscalated',
      proposal: { _tag: 'ReviewEmpty' },
    })

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **`UnknownCandidate`**: the judge answers a destination no candidate maps
   * to at all. `build` is a real `Destination` the pass can route other visits
   * to (`merge`'s own, pre-`#460`), but `fix-lines` for a `ReviewFindings` is a
   * `FixRound{to: 'implement'}` by construction, so nothing in the offer,
   * available or excluded, answers to it — `decideRoute` reads that as
   * `UnknownCandidate`, and `PassRouted.chose` still names what the judge
   * said, for the card.
   */
  it('refuses a judge that answers a cause it may not, as UnreadableReply naming the cause', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const judging: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
          return {
            ...(yield* refusingRuntime.run(request)),
            text: '```json\n{"cause": {"_tag": "SetupBroken", "what": "x", "repair": "y"}, "summary": "go fix it where it actually broke"}\n```',
          }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed[0]).toMatchObject({ chose: 'waiting', to: 'waiting' })

    // `Hold.Routed{when:'findings'}` is gone with `Hold` itself (#502) — the
    // same fact is `WaitStarted.reason` landing on `ProposedEscalated`, with
    // `because` carrying the judge's unmapped candidate.
    const item = await store.read(`ticket-${PROJECT}-7`)
    const blocked = item.find((e) => e.type === 'WaitStarted')!
    expect((blocked.data as { reason: WaitReason }).reason).toMatchObject({
      _tag: 'ProposedEscalated',
      proposal: { _tag: 'ReviewFindings' },
      because: { _tag: 'UnreadableReply', raw: expect.stringContaining('SetupBroken') },
    })

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **`CandidateUnavailable`**: restarts spent, rounds left, and the judge
   * answers `claim` anyway. `JUDGED_BY_AN_AGENT`'s own ceilings (`rounds: 2,
   * newAttempts: 0`) mean `restart` is excluded on the very first arrival, so a
   * judge choosing it is refused the same way a spent `rounds` would be —
   * `chose` still names the destination (`claim`), and `ceiling` names what
   * took it off the offer.
   */
  it('hands a WrongApproach to a person naming newAttempts when restarts are spent', async () => {
    const store = memoryStore()
    const did: string[] = []
    const said: string[] = []
    const judging: typeof refusingRuntime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
          return {
            ...(yield* refusingRuntime.run(request)),
            text: '```json\n{"cause": {"_tag": "WrongApproach", "why": "start over from a clean worktree"}, "summary": "start over from a clean worktree"}\n```',
          }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub(said, JUDGED_BY_AN_AGENT),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )

    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed[0]).toMatchObject({ chose: 'waiting', to: 'waiting' })
    expect(routed[0]!.why).toContain('`newAttempts` is spent')
    const stored = run.find((e) => e.type === 'ProposalRouted')!.data as { reply: JudgeReply }
    expect(stored.reply).toMatchObject({
      _tag: 'Selected',
      candidate: 'hand-to-person',
      cause: { _tag: 'WrongApproach' },
    })

    expect(result).toMatchObject({ ok: 'held', step: 'proposed' })
  })

  /**
   * **Two runtimes in one pass** — the claim `#314` exists to be testable by,
   * and the one thing a single working runtime could not show
   * ([0070](../../../doc/decisions-archive/0070-a-dispatch-is-one-shape-and-the-ceiling-is-stated-once.md)
   * §7).
   *
   * `runtime.agent: claude-code` writes the change; `review`'s own `agent: codex`
   * reads it, bounded by a `limits:` of its own and asked for a model of its own.
   * Until this ticket that recipe was **refused before the claim** — the honest
   * answer while per-step dispatch was a placeholder — so the assertion that the
   * pass gets past `stage: "recipe"` at all is half of what is being proved.
   *
   * Three things are asserted and each is a different failure:
   *
   * - **who ran what.** The reviewer is `codex` and the implementer is not, which
   *   is the whole feature; a `runtimeFor` that answered the default would pass
   *   every other assertion here.
   * - **`RunStarted.runtime` is the implementer's.** That field answers *which
   *   runtime wrote this*, and a pass whose review runs elsewhere must not
   *   relabel the run.
   * - **the bound is the entry's.** `limits: { turns: 4 }` narrows the ceiling's
   *   10 for that one call and leaves the implementer at 10 — the substitution
   *   `spendFor` makes, field by field, so a `turns` without a `wall` keeps the
   *   pass's wall.
   */
  it("dispatches the runtime a step named, with that step's own model and bound", async () => {
    const store = memoryStore()
    const did: string[] = []
    const asked: { id: string; model: string | undefined; turns: number | undefined }[] = []
    const recording = (id: 'claude-code' | 'codex'): Runtime => ({
      capabilities: { ...runtime.capabilities, id },
      run: (request) =>
        Effect.gen(function* () {
          asked.push({ id, model: request.model, turns: request.limits.turns })
          return yield* runtime.run(request)
        }),
    })
    const claude = recording('claude-code')
    const codex = recording('codex')

    const result = await once(
      {
        project,
        client: fakeGitHub([], TWO_RUNTIMES),
        runtime: claude,
        // The factory, and the whole of what a second runtime costs a caller.
        // Production hands `createRuntime`; this hands a fake that records.
        runtimeFor: () => codex,
        // `codex` is named at a step, so the pass asks what this machine has.
        // Answered rather than probed: a probe is a process (0060 §1).
        signedIn: async () => ['codex'],
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )
    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)

    // The implementer ran on the pass's own runtime at the ceiling's turns; the
    // reviewer ran on the one its line named, at its own.
    // The reviewer's unreadable answer is asked again by rule while `stepRedos` is left (#1224, #1249), on the same runtime.
    expect(asked).toEqual([
      { id: 'claude-code', model: undefined, turns: 10 },
      ...Array(4).fill({ id: 'codex', model: 'gpt-5-codex', turns: 4 }),
    ])

    // And the log says which runtime wrote the change, which is still the first.
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const started = run.find((e) => e.type === 'RunStarted')!.data as { runtime: string }
    expect(started.runtime).toBe('claude-code')
  })

  /**
   * **A `judge:` names a model, and the dispatch uses it** — the measurement
   * 0070 §2 is built on: on `#300` the judgement answered in one turn for $0.42
   * beside an `implement` of 150 turns and $22.56, and it was the cheap call with
   * no way to ask for a cheap model.
   *
   * The model is asserted twice on purpose. Once on the request, which is the
   * feature; and once on `PassRouted.why`, which is the *record* — a judge has no
   * event of its own by decision (*what it cost is in the sentence*), so a model
   * the sentence does not carry is a saving nobody can prove afterwards.
   */
  it('buys a judgement from the model the judge: named, and says which', async () => {
    const store = memoryStore()
    const did: string[] = []
    const models: (string | undefined)[] = []
    const judging: Runtime = {
      ...refusingRuntime,
      run: (request) =>
        Effect.gen(function* () {
          if (!request.runId.includes(':judge:')) return yield* refusingRuntime.run(request)
          models.push(request.model)
          return { ...(yield* refusingRuntime.run(request)), text: 'implement — the lines are fixable' }
        }),
    }

    const result = await once(
      {
        project,
        client: fakeGitHub([], JUDGED_BY_A_CHEAP_AGENT),
        runtime: judging,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store),
    )
    if (result.ok === false) throw new Error(`stopped at ${result.stage}: ${result.detail}`)

    // The unreadable answer was asked for once more (#1674), of the same model.
    expect(models).toEqual(['haiku', 'haiku'])
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const routed = run
      .filter((e) => e.type === 'ProposalRouted')
      .map((e) => routeFacts(e.data as { offer: RouteOffer; reply: JudgeReply; decision: RouteDecision }))
    expect(routed[0]!.why).toContain('claude-code (haiku)')
  })
  /**
   * **A round that committed partial work and declared `Disputed` moves the walk's head** (#1250).
   * The next round is compared against *its own* start, never an earlier round's: a fixer that
   * moves nothing and says `Implemented` is `AgentFailed` and redone, not advanced to `build`.
   */
  it('measures a fix round from the head the last round left, so an unmoved Implemented is AgentFailed', async () => {
    const store = memoryStore()
    const did: string[] = []
    const tree = { at: 'a'.repeat(40), implementerCommits: true }
    const H2 = 'c'.repeat(40)
    const recipe = JUDGED.replace(
      '      when: findings\n',
      '      when: findings\n    - name: the fixer disputed\n      judge: claude-code\n      when: fixer-disagrees\n',
    ).replace('refusalFixes: 1', 'refusalFixes: 3')
    let fixes = 0
    const fixerThenJudge: Runtime = {
      ...refusingRuntime,
      run: (request) => {
        if (request.runId.includes(':judge:')) {
          return Effect.succeed({
            exitCode: 0,
            turns: 1,
            durationMs: 10,
            costUsd: 0.1,
            failure: null,
            text: '{"next": "implement", "why": "the objection does not hold"}',
            sessionId: 'sess-judge',
          })
        }
        if (!request.runId.includes(':fix:')) return refusingRuntime.run(request)
        fixes += 1
        // Round 1 commits partial work (H2) and disputes; every later round moves nothing and says it is done.
        // Each round is wired now, and the fake's `wire` moves the tree to its implementer's commit, so a
        // round that moves nothing sets the head back to where the last one left it.
        tree.at = H2
        return Effect.succeed({
          exitCode: 0,
          turns: 1,
          durationMs: 10,
          costUsd: 0.1,
          failure: null,
          text:
            fixes === 1
              ? '```outcome\n{"outcome": "Disputed", "findings": [{"index": 1, "why": "not this diff"}]}\n```'
              : 'done\n```outcome\n{"outcome": "Implemented"}\n```',
          sessionId: 'sess-fix',
        })
      },
    }

    await onceOnTestClock(
      {
        project,
        client: fakeGitHub([], recipe),
        runtime: fixerThenJudge,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts(did, store, false, tree),
    )

    // Every fix round is wired and smoke-tested as the first dispatch is (#1346).
    expect(did.filter((d) => d === 'wire')).toHaveLength(fixes + 1)
    expect(did.filter((d) => d === 'smokeTest')).toHaveLength(fixes + 1)
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    const implementEnds = stepOutcomesOf(run as never).filter((o) => o.step === 'implement' && o.round > 0)
    expect(implementEnds[0]!.actions[0]!.result).toMatchObject({ head: H2, outcome: { _tag: 'Disputed' } })
    // The round after the overruled dispute started at H2 and left it there: not `Implemented`.
    expect(implementEnds[1]!.actions[0]!.result).toMatchObject({ outcome: { _tag: 'AgentFailed' } })
    expect(run.filter((e) => e.type === 'StepRedone').length).toBeGreaterThan(0)
  })
})

describe("a landing's TICKET.md (#1724)", () => {
  /** A pass that lands, its model call answered by `answer`, and what `integrate` was handed. */
  const landing = async (
    answer: (request: { runId: string }) => Record<string, unknown>,
    refuse?: (events: readonly ToAppend[]) => boolean,
  ) => {
    const store = memoryStore()
    const did: string[] = []
    const refusing: typeof store = {
      ...store,
      append: async (streamId: string, expected: number, events: readonly ToAppend[]) => {
        if (refuse?.(events)) throw new Error('terminating connection due to administrator command')
        return store.append(streamId, expected, events) as Promise<Envelope[]>
      },
    }
    const calls: Array<{ noTools?: boolean }> = []
    const asked: Runtime = {
      ...runtime,
      run: (request) =>
        request.runId.includes(':ticket-file:')
          ? (calls.push(request),
            Effect.succeed({
              exitCode: 0,
              turns: 1,
              durationMs: 10,
              costUsd: 0.01,
              failure: null,
              text: null,
              sessionId: 'sess-ticket-file',
              ...answer(request),
            } as never))
          : runtime.run(request),
    }
    const ports = fakePorts(did, refusing, true)
    let handed: { headSha: string; ticketFile?: { path: string; content: string } } | undefined
    ports.repo.integrate = (o) =>
      Effect.sync(() => {
        did.push('integrate')
        handed = o as never
        return { ok: true, mergeCommit: 'c'.repeat(40) } as never
      })
    const settingsAsked: Array<{ label: string; denyTools?: readonly string[] }> = []
    const innerSettings = ports.agent.unhookedSettings
    ports.agent.unhookedSettings = (o) => {
      settingsAsked.push(o)
      return innerSettings(o)
    }
    const git: string[][] = []
    const inner = ports.repo.git
    ports.repo.git = (args, o) => {
      git.push(args)
      return inner(args, o)
    }
    const result = await once(
      {
        project,
        client: fakeGitHub([]),
        runtime: asked,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: true,
        home: '/tmp/fake-home',
        store: refusing,
      },
      ports,
    )
    return { result, did, handed: () => handed, git, store, settingsAsked, calls }
  }
  const frontOf = (content: string) => parse(content.split('---\n')[1] ?? '') as Record<string, unknown>

  it('is handed to the lane with every mechanical field, and nothing is committed to the attempt branch', async () => {
    const { result, handed, git } = await landing(() => ({ structured: { summary: 'It lands.', domain: ['Ticket'] } }))
    expect(result.ok).toBe(true)
    const file = handed()!.ticketFile!
    expect(file.path).toBe('tickets/7/TICKET.md')
    const front = frontOf(file.content)
    expect(Object.keys(front)).toEqual(
      expect.arrayContaining([
        'ticket',
        'title',
        'kind',
        'mode',
        'attempts',
        'spend',
        'files',
        'landed',
        'domain',
        'summary',
      ]),
    )
    expect(front).toMatchObject({ ticket: 7, mode: 'spec', attempts: 1, domain: ['Ticket'], summary: 'It lands.' })
    expect(front['spend']).toEqual({
      reported: expect.any(Number),
      estimated: expect.any(Number),
      unpriced: expect.any(Number),
    })
    expect(front['landed']).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    // What lands is what the steps judged: nothing here adds or commits to the attempt's worktree.
    expect(git.filter((a) => ['add', 'commit', 'update-index', 'hash-object'].includes(a[0] ?? ''))).toEqual([])
  })

  it('asks for settings that deny every tool, since a prompt that says "read nothing" restricts nothing', async () => {
    const { settingsAsked } = await landing(() => ({ structured: { summary: 'It lands.', domain: [] } }))
    const asked = settingsAsked.find((o) => o.label === 'ticket-file')
    expect(asked?.denyTools).toEqual(expect.arrayContaining(['Bash', 'Edit', 'Write', 'NotebookEdit', 'Task']))
  })

  it('runs the call with no tool and no MCP server at all, which a deny list of names cannot give', async () => {
    const { calls } = await landing(() => ({ structured: { summary: 'It lands.', domain: [] } }))
    expect(calls).toHaveLength(1)
    expect(calls[0]?.noTools).toBe(true)
  })

  it('lands with the mechanical fields only, and a line saying why, when the call fails', async () => {
    const { result, handed } = await landing(() => ({
      exitCode: null,
      failure: { kind: 'timeout', detail: 'killed after 120s' },
    }))
    expect(result.ok).toBe(true)
    const file = handed()!.ticketFile!
    const front = frontOf(file.content)
    expect(front).toMatchObject({ ticket: 7, mode: 'spec' })
    expect(front).not.toHaveProperty('summary')
    expect(front).not.toHaveProperty('domain')
    expect(file.content).toContain('timeout')
  })

  it('lands with the mechanical fields only when the answer is outside the schema', async () => {
    const { result, handed } = await landing(() => ({ structured: { summary: 3 } }))
    expect(result.ok).toBe(true)
    expect(frontOf(handed()!.ticketFile!.content)).not.toHaveProperty('summary')
  })

  it('lands nothing when the call was paid for and its receipt could not be appended', async () => {
    const { result, did } = await landing(
      () => ({ structured: { summary: 'It lands.', domain: [] } }),
      (events) =>
        events.some((e) => e.type === 'RunSpent' && (e.data as { for: { _tag: string } }).for._tag === 'TicketFile'),
    )
    expect(did).not.toContain('integrate')
    expect(result.ok).not.toBe(true)
  })
})
