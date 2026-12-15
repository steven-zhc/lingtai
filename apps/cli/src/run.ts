import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

/**
 * `lingtai run --once <project> --issue <n>` — Phase 1's whole shape.
 *
 * One nominated issue, discovery through merge, with a person watching. It is
 * deliberately not "take the queue": `agent-loop.sh` is still working the same
 * repository on an hourly cycle, and the two must never both claim a ticket.
 * Nominating by number is the safety rule, not a limitation of the plumbing.
 *
 * It takes the queue now, and nomination is no longer the safety rule — the
 * conductor lock is (#93). **This command is a conductor**: it runs the same
 * `runQueue` the daemon's pass does, so it holds the same lock, and a
 * second one is turned away rather than racing for the same ticket. See
 * `conductor-lock.ts`.
 *
 * **And it reads the pause, which the lock does not carry** (#166). The lock is
 * about concurrency — one conductor at a time — and a pause is about consent:
 * `lingtai pause "migrating the database"` with no daemon up left the lock free,
 * and a `lingtai run` from a cron entry took it and dispatched an agent against
 * the database being moved. A pause standing on the log stops this command,
 * daemon or none — before the lock, and again before every ticket after the
 * first. That is this command's rule and not every conductor's: a daemon obeys
 * only the pauses appended after it started (`since`, #159), so a daemon
 * started over a standing pause takes work a `lingtai run` beside it would not.
 * See `heedThePause` below for why this read is not scoped the way the daemon's
 * is.
 */
import type { VerifyMachine } from '@lingtai/actions'
import { createRuntime, type Runtime } from '@lingtai/agent'
import {
  AgentHost,
  currentRecipe,
  ownerlessClientEffect,
  ticketedClientOf,
  attemptCeiling,
  Repo,
  runOnce,
  runQueue,
  tallyTurnEffect,
  ticketsForEffect,
  type TurnClient,
  type RunOnceResult,
  githubLimitPort,
  readAccount,
  servePendingPrs,
} from '@lingtai/conductor'
import {
  ensurePersonalBranch,
  ensurePersonalBranchOnRemote,
  type PersonalBranchPort,
} from '@lingtai/conductor/personal-branch'
import { ratesSettled } from '@lingtai/conductor/rate-snapshot'
import { lockedEffect, makeGuard, readControlEffect } from '@lingtai/daemon'
import { accountWords, type ControlState, type ProjectState } from '@lingtai/domain'
import { allowedResolutions, type WaitReason } from '@lingtai/domain/wait'
import { githubClientAuth, hasGitHubAuth, repoRoot, stateDir } from '@lingtai/env'
import { paint } from '@lingtai/env/colour'
import { eventStore, log as theLog, type EventStore } from '@lingtai/event-store'
import { createGitHubClient, githubRetryLog, type CreateClientOptions, type GitHubClient } from '@lingtai/github'
import { listPrs, readProject } from '@lingtai/project'
import {
  boundsBesides,
  dispatchingSteps,
  isBuiltInJudge,
  ceilingOf,
  limitsFor,
  parseDuration,
  type Recipe,
  type ResolvedRecipe,
} from '@lingtai/recipe'
import type { TokenSource } from '@lingtai/repo'
import { Data, Effect, type Layer } from 'effect'

import { ConductorLock, ConductorLockLive, type ConductorBusy, type LockUnreadable } from './conductor-lock.ts'
import { stillOwed } from './continuing.ts'
import { ceilingPort, type DayCeilingPorts } from './day-ceiling.ts'
import { recovering } from './exit.ts'
import { keyValues, renderNextColon, symbol, type Ink } from './output.ts'
import { livePrPorts } from './pr-ports.ts'
import { Projector, ProjectorLive } from './projector.ts'
import { startRates } from './rates.ts'
import { processSandbox } from './sandbox.ts'
import { releaseSandbox } from './sandbox.ts'
import { flushTracing, startTracing, tracedPorts } from './tracing.ts'
import { verifyMachineFor } from './verify-lane.ts'

/** Lingtai's own checkout — the hook binary and the prompt template. */
const root = repoRoot()

export interface RunOptions {
  project: string
  /**
   * One nominated issue. Undefined takes the queue instead, which is what
   * "consecutive" in Phase 2's exit criterion means: the conductor picked the
   * next one up, not a person typing another number.
   */
  issue?: number
  /** Stop after this many. `--max 2` is the exit criterion. */
  max?: number
  /** False for `--no-merge`: stop after the gates and ask before writing. */
  merge?: boolean
  /** Defaults to the compiled hook in `packages/hook/bin`. */
  hookBinary?: string
  promptPath?: string
  /**
   * The conductor lock's key. The suite passes its own so a test does not fight
   * the operator's daemon; nothing else should set it.
   */
  lockKey?: string
  /** The log the pause is read from. The suite passes a memory store; nothing else should set it. */
  store?: EventStore
  /** The daily ceiling's figure and spend. The suite passes its own; nothing else should set it. */
  dayCeiling?: DayCeilingPorts
}

/**
 * What `lingtai run` does under a standing pause, as `lingtai pause` and
 * `lingtai doctor` say it. One sentence in one place, and
 * `unit/run-pause.test.ts` holds it against what `run` actually does — `#159`'s
 * second attempt printed a sentence about this command that was false.
 */
export const RUN_UNDER_A_PAUSE =
  'lingtai run takes no ticket while it stands, daemon or none — one already working finishes the ticket in hand and takes no other; lingtai resume lifts it'

/**
 * A refusal, in the error channel rather than as a `return 1` and a log line.
 *
 * [0023](../../../doc/decisions-archive/0023-effect-at-the-boundary.md). There are five
 * of these and each used to be `log(…); return 1` — which works, and which the
 * type system cannot see. As a `Data.TaggedError` the compiler knows this
 * function can refuse and knows the ways, and `Effect.catchTag` below turns
 * each back into the same line and the same exit code, in one place.
 *
 * The gain is not the message. It is that a refusal raised **before** the
 * projector was ever read still closes it, because release is the scope's job
 * and not this function's.
 */
class Refused extends Data.TaggedError('Refused')<{ readonly detail: string }> {}

const refuse = (detail: string) => new Refused({ detail })

/** Somebody paused the conductor, and this command is a conductor. */
class Paused extends Data.TaggedError('Paused')<{
  readonly by: string | null
  readonly reason: string | null
}> {}

/**
 * **Before the lock, and before anything else.** A pause is a person's decision
 * that nothing takes work, so a paused `lingtai run` has no business taking the
 * lock either — and "why did nothing run" is answered by the pause rather than
 * by whoever happened to hold the lock at the time.
 *
 * **The whole stream, not scoped by `since`** as the daemon's read is (`#159`).
 * The daemon scopes its signals to the process they were aimed at, because a
 * daemon lives for days and the next one should not inherit the last one's
 * pause. This command's life starts now: scoped to its own start, it would see
 * no pause ever, which is exactly the state this ticket found. What stands is
 * what `lingtai doctor` and the board report, and that is what it obeys.
 *
 * Not only once. A queue run lives as long as the queue does, so `runQueue`
 * asks `stillPaused` before each ticket after this — the ticket in hand
 * finishes, and the next is not taken.
 */
const heedThePause = (store: EventStore | undefined) =>
  readControlEffect(store).pipe(
    // Not "not paused": a pause that could not be read is not consent.
    recovering((err) => Effect.fail(refuse(`could not read whether the conductor is paused: ${err.message}`))),
    Effect.flatMap((control) =>
      control.paused ? Effect.fail(new Paused({ by: control.by, reason: control.reason })) : Effect.void,
    ),
  )

/** A person paused this project, and this command is its conductor. */
class ProjectLocked extends Data.TaggedError('ProjectLocked')<{ readonly sentence: string }> {}

/** This project's lock, from the guard: the one callback the daemon's gates are handed too. */
const lockedFor = (store: EventStore | undefined, ceiling?: DayCeilingPorts) =>
  lockedEffect(makeGuard({ store: store ?? eventStore, ceiling: ceilingPort(store, ceiling) }))

/**
 * The lock on this project, asked **after** the conductor lock is taken: the
 * guard appends the ceiling's transitions and writes only in the lock holder
 * (0126 §4). A person's pause exits 0 like the conductor's; a read that failed
 * — a pause, or a spend that cannot be trusted — is a refusal, because unknown
 * is not *unlocked*.
 */
const heedTheLock = (
  locked: (project: string) => Effect.Effect<string | null>,
  project: string,
): Effect.Effect<void, Refused | ProjectLocked> =>
  Effect.gen(function* () {
    const sentence = yield* locked(project)
    if (sentence === null) return
    if (sentence.startsWith('could not ')) return yield* Effect.fail(refuse(sentence))
    return yield* Effect.fail(new ProjectLocked({ sentence }))
  })

/** Who paused it and why, in the one form both refusals print. */
const saidPaused = (p: { by: string | null; reason: string | null }) =>
  `paused by ${p.by ?? 'somebody'} — ${p.reason ?? 'no reason given'}`

/**
 * The same read, between tickets — for `runQueue`, which stops on a sentence.
 * The same rule as above, too: a pause that could not be read is not consent,
 * so it stops the pass rather than taking the next ticket unasked.
 */
const pausedSentence = (store: EventStore | undefined): Effect.Effect<string | null, unknown> =>
  readControlEffect(store).pipe(
    Effect.map((control) => (control.paused ? `${saidPaused(control)} — ${RUN_UNDER_A_PAUSE}` : null)),
  )

const stillPaused = (store: EventStore | undefined): Effect.Effect<string | null> =>
  pausedSentence(store).pipe(
    recovering((err) =>
      Effect.succeed(`could not read whether the conductor is paused: ${err.message} — taking no other ticket`),
    ),
  )

/**
 * What `lingtai run` says before it claims anything — the runtime, whose
 * account it spends on, and what the pass may cost (`#348`).
 *
 * A pure function over the resolved recipe, and not a thing `run` discovers
 * mid-flight: `run()` has no seam to drive to dispatch under the unit half
 * (0060 §1 — `hasGitHubApp`, `loadProject` and `createGitHubClient` all reach
 * outside the process), so this is what a unit test can hold instead. The
 * order it is printed in is asserted straight off `run.ts`'s own source, the
 * way `unit/run-pause.test.ts` already reads `lingtai.ts`'s.
 */
/**
 * What a held run says: the fact, what did not happen, and the one command
 * that moves it on — which depends on what the ticket is waiting for. A wait
 * that offers `Approve` is finished by `approve` and not a re-run, because a
 * re-run starts a new run with a new diff (`approve.ts`); one that asked
 * questions is `answer`; a wait that offers neither — an exhausted budget, an
 * empty result, a sixth person ask recorded as `AskLimit`, or a crash with no
 * standing wait behind it — is read in `status`. A crash that carries a standing
 * wait offers what that wait offers. The wait is the one the ticket recorded.
 */
export function heldLines(
  project: string,
  issue: number | undefined,
  result: { headSha: string; ticketId: string; summary?: { wait?: WaitReason } },
  ink: Ink = paint,
): string[] {
  const wait = result.summary?.wait
  const offered = wait === undefined ? [] : allowedResolutions(wait)
  const next = offered.includes('Approve')
    ? `lingtai approve ${project} --issue ${issue}`
    : offered.includes('AnswerQuestions')
      ? `lingtai answer ${project} --issue ${issue}`
      : `lingtai status ${project}`
  return [
    `${symbol.signal(ink)} held at ${result.headSha.slice(0, 7)} — ${result.ticketId} is waiting on you`,
    'nothing was merged.',
    renderNextColon(next, ink),
  ]
}

export function statedBeforeDispatch(recipe: Recipe, ink: Ink = paint): string[] {
  const runtimes = new Set<string>([recipe.runtime.agent])
  for (const step of dispatchingSteps(recipe)) {
    for (const action of recipe.steps[step]) {
      if ('agent' in action) runtimes.add(action.agent)
      else if ('judge' in action && !isBuiltInJudge(action.judge)) runtimes.add(action.judge)
    }
  }
  const named = [...runtimes]
  const lines = [
    ...keyValues(
      [
        [
          'runtime',
          `${named.join(', ')} — lingtai holds no key of its own, so this attempt spends on whatever account ` +
            `${named.length === 1 ? 'that runtime is' : 'those runtimes are'} signed in to on this machine`,
        ],
      ],
      ink,
    ),
    `an attempt ${attemptCeiling({
      ...ceilingOf(recipe).attempt,
      ...ceilingOf(recipe).ticket,
      ...limitsFor(recipe, 'implement'),
      wallMs: parseDuration(limitsFor(recipe, 'implement').wall),
      // `implement`'s own runs, which is the whole of what the sentence counts
      // ('the cold reviewer's own wall has never been in it', ceiling.ts).
      steps: boundsBesides(recipe, 'implement'),
    })}`,
  ]

  const further = dispatchingSteps(recipe).filter((step) => step !== 'implement')
  const judgeSteps = further.filter((step) =>
    recipe.steps[step].some((action) => 'judge' in action && !isBuiltInJudge(action.judge)),
  )
  const agentSteps = further.filter((step) => !judgeSteps.includes(step))

  if (agentSteps.length > 0) {
    lines.push(`not in that sentence: an agent run at ${agentSteps.join(', ')} — each its own run on the same account`)
  }
  if (judgeSteps.length > 0) {
    lines.push(
      `also not in it: a runtime judge at ${judgeSteps.join(', ')} may run — a further agent run, spent only when it is asked`,
    )
  }
  return lines
}

/**
 * Everything `run()` reaches that a test must not — the App, the log, the
 * network, a conductor's own lock file (`#352`).
 *
 * Following `apps/cli/src/world.ts`'s `Live` pattern: a real implementation a
 * test never has to construct by hand, and a fake that names exactly what the
 * test is asserting on and nothing it has to reach outside the process to
 * build. `run()` had no such seam before this ticket — `unit/run-before-
 * dispatch.test.ts`'s own header says so — because every one of these was
 * called inline.
 *
 * **The three layers are carried already built, not as factories the test
 * would have to call with the right arguments.** `lock` is what
 * `ConductorLockLive(options.lockKey ...)` already returns, `projector` is
 * `ProjectorLive(log)`'s, and `ports` is `PortsLive` itself — `run()`'s own
 * `Effect.provide` calls move onto these fields and decide nothing about
 * their order, which stays `run()`'s (#93's lock-first guarantee is a fact
 * about this file's code, not about what built the layer).
 */
export interface RunWorld {
  hasGitHubAuth: () => boolean
  loadProject: (name: string) => Promise<ProjectState | null>
  createGitHubClient: (options: CreateClientOptions) => Promise<GitHubClient>
  /** `currentRecipe` ignores its second argument; kept so a GitHub project is resolved exactly as it is today. */
  currentRecipe: (project: ProjectState, client?: GitHubClient) => Promise<ResolvedRecipe>
  ticketsFor: typeof ticketsForEffect
  readHookBinary: (path: string) => Promise<unknown>
  readPrompt: (path: string) => Promise<string>
  runOnce: typeof runOnce
  runQueue: typeof runQueue
  tallyPass: typeof tallyTurnEffect
  lock: Layer.Layer<ConductorLock, ConductorBusy | LockUnreadable>
  projector: Layer.Layer<Projector>
  ports: Layer.Layer<Repo | AgentHost>
}

/** The real one. `options` and `log` are `run()`'s own, read once to build the three layers. */
export function liveRunWorld(options: RunOptions, log: (line: string) => void): RunWorld {
  return {
    hasGitHubAuth,
    loadProject: readProject,
    createGitHubClient,
    currentRecipe,
    ticketsFor: ticketsForEffect,
    readHookBinary: (path) => readFile(path),
    readPrompt: (path) => readFile(path, 'utf8'),
    runOnce,
    runQueue,
    tallyPass: tallyTurnEffect,
    lock: ConductorLockLive(options.lockKey === undefined ? {} : { key: options.lockKey }),
    projector: ProjectorLive(log),
    ports: tracedPorts,
  }
}

/** What `run()` passes to `runOnce`/`runQueue` beside `prompt`, `recipe` and `issue`/`max`. */
interface CommonPassOptions {
  project: ProjectState
  client: TurnClient
  runtime: Runtime
  token?: TokenSource
  merge?: boolean
  hookBinary: string
  sandbox?: typeof processSandbox
  /** The machine a `verify:` action runs a ticket's cases on (#1648). */
  verify?: VerifyMachine
  promptVersion: string
  log: (line: string) => void
  /** Set only for a project with no owner — `ownerlessClient`'s own remote (`#352`). */
  remote?: string
  /** Makes `branch.personal` when the remote has none (#1358). */
  personalBranch?: PersonalBranchPort
}

export function run(
  options: RunOptions,
  log: (line: string) => void = console.log,
  world: RunWorld = liveRunWorld(options, log),
): Effect.Effect<number> {
  const startedAt = new Date()
  const locked = lockedFor(options.store, { startedAt, ...options.dayCeiling })
  const servePrs = servePendingPrs(livePrPorts(options.store ?? eventStore, log, locked), [options.project])
  /** Whether a PR of this project is waiting to be served; a failed read says no, and the next conductor serves it. */
  const prOwed = listPrs(options.project, options.store ?? eventStore).pipe(
    Effect.map((prs) => prs.some((pr) => pr.status === 'requested' || pr.status === 'in-progress')),
    Effect.orElseSucceed(() => false),
  )
  const program = Effect.gen(function* () {
    /**
     * **First, before anything is read and long before anything is claimed** —
     * the pause aside, which is asked before this scope is entered at all.
     *
     * `lingtai run` is a conductor — it takes the queue through the same
     * `runQueue` the daemon's pass does — and there was nothing stopping two of
     * them from claiming the same ticket (#93). This is the exclusion, and it is
     * ahead of every refusal below rather than tucked in beside the claim,
     * because everything below is work a second conductor would be doing
     * concurrently: reading the projects, minting an installation token, asking
     * GitHub what is runnable.
     *
     * It is one statement on one connection, which is why it can go here and the
     * projector — which creates tables and replays to the head — cannot.
     */
    yield* ConductorLock
    yield* startRates()

    const project = yield* Effect.tryPromise({
      try: () => world.loadProject(options.project),
      // Reading the project list is reading the log, and a log this command
      // cannot read is a refusal like any other rather than a stack trace.
      catch: (err) => refuse(`could not read the projects: ${(err as Error).message}`),
    })
    if (!project) {
      return yield* refuse(`no project named "${options.project}" — run lingtai add <owner>/<repo> first`)
    }

    /**
     * **No App, no client, for a project with no owner** (`#352`) — one
     * registered from a local directory (`lingtai add --local`) rather than
     * `lingtai add <owner>/<repo>`. `client` stays `null` on that path and
     * `work` below builds the pass a `db`-ticketed, remote-pushed project
     * needs instead of a `GitHubClient`'s.
     *
     * The App refusal moved below `loadProject` to get here: it used to run
     * first and unconditionally, so `lingtai run <owner-less project>` never
     * got far enough to find out it did not need an App at all.
     */
    let client: GitHubClient | null = null
    if (project.owner !== null) {
      if (!world.hasGitHubAuth()) {
        return yield* refuse(
          'no GitHub App configured — write github: in ~/.lingtai/config.yml (the /setup/github-app page on the board writes it), see doc/decisions/0114-a-github-app-not-a-token.md',
        )
      }
      // Bound now: a property narrowing does not survive into the closure below.
      const owner = project.owner
      // A standing GitHub limit is heeded before the client's first request (0126 §5): building
      // it looks up the installation, which is a call GitHub would answer with the same limit.
      const github = yield* readAccount(options.store ?? eventStore, 'github').pipe(
        // A read that failed says nothing about the lock, so it is not "no lock": no client is built.
        Effect.catch((e) => refuse(`could not read the GitHub account's limit: ${String(e)}`)),
      )
      if (github.limit !== null && github.limit.until.getTime() > Date.now()) {
        const { name, limit } = accountWords('github')
        return yield* Effect.fail(
          new ProjectLocked({ sentence: `${name}'s ${limit} stands until ${github.limit.until.toISOString()}` }),
        )
      }
      client = yield* Effect.tryPromise({
        try: () =>
          world.createGitHubClient({
            auth: githubClientAuth(),
            owner,
            repo: options.project,
            onRateLimited: githubLimitPort(options.store ?? eventStore, log, { wait: false }),
            retry: githubRetryLog(log),
          }),
        // `NotInstalledError` says what to do about it, and every other failure
        // here is the App or the network. Either way a person reads one line.
        catch: (err) => refuse((err as Error).message),
      })
    }

    const hookBinary = options.hookBinary ?? resolve(root, 'packages/hook/bin/lingtai-hook')
    yield* Effect.tryPromise({
      try: () => world.readHookBinary(hookBinary),
      // The hook is a compiled artefact and is not committed. It refuses nothing
      // now (ADR 0016 §6) but carries every event a run produces, so a run
      // without it is a run that records nothing — which must not start. There is
      // no flag to skip this any more: there is nothing left to skip.
      catch: () => refuse(`no lingtai-hook binary at ${hookBinary} — run: pnpm --filter @lingtai/hook build`),
    })

    const promptPath = options.promptPath ?? resolve(root, 'prompts/ticket.md')
    const prompt = yield* Effect.tryPromise({
      try: () => world.readPrompt(promptPath),
      catch: () => refuse(`no prompt at ${promptPath}`),
    })

    /**
     * The work, with the world provided **around it and not around the
     * refusals above**.
     *
     * There is no conversion left inside it. `runQueue` and `runOnce` are
     * `Effect`s that ask for `Repo` and `AgentHost` themselves
     * ([0026](../../../doc/decisions-archive/0026-the-conversion-past-the-seam.md));
     * this used to be eleven lines of description wrapped around one
     * `Effect.promise` call that turned "provided" straight back into
     * "passed", so the guarantee below stopped one frame in.
     *
     * A `Layer` is built when it is provided, so providing the projector to the
     * whole program would acquire it before the first refusal could be raised —
     * and `lingtai run no-such-project` would open a Postgres connection to say
     * a project does not exist. It did, briefly, while this was being written.
     * `Scope` guarantees release, not that acquisition was wanted; where the
     * scope *starts* is still a decision, and this is it.
     */
    const work = Effect.gen(function* () {
      // Asked for, not threaded through — and the release is the scope's, which
      // is the whole of why `run()` no longer has to remember it on four paths.
      const projector = yield* Projector
      // A PR a person asked for is served by whoever conducts (0130 §5): with no daemon, this command is it. Before
      // the project's lock is heeded and in both branches, since the freeze spends nothing and is served under a pause.
      // **Only on a projector that caught up**: the draft reads `task_view`, so a stale one would freeze a PR naming
      // fewer tickets than its commit holds. The request stays owed and the next conductor serves it.
      if (projector.following) yield* servePrs
      else log('a PR is not served: the board did not catch up, so the draft cannot be read')
      // The first the guard is asked: it appends the ceiling's transitions, and
      // only the lock's holder may (0126 §4). After the projector is up, so a
      // `spend` that trails the log is caught up rather than refused forever.
      yield* heedTheLock(locked, options.project)

      /**
       * The recipe, **resolved before `common` and in both branches** (`#313`).
       *
       * It was resolved below, inside the queue branch only — the `--issue`
       * branch never resolved it at all, because `runOnce` does that itself. Both
       * need it here now, because naming the runtime is reading a field off it.
       *
       * Resolving it twice costs one `readFile`: `currentRecipe`'s own docstring
       * is that *"No request is made and nothing is read from the repository"*.
       * The alternative — inverting `RunOnceOptions.runtime` into a factory the
       * conductor calls after resolving — would change a port every test that
       * supplies a fake runtime passes through, to save that one read.
       */
      const resolved = yield* Effect.tryPromise({
        try: () => world.currentRecipe(project, client ?? undefined),
        catch: () => refuse(`could not read ${options.project}'s recipe — run lingtai doctor`),
      })
      if (resolved.recipe.triage !== undefined) {
        log('triage: is declared; waits from this run are triaged when a daemon next starts')
      }

      let common: CommonPassOptions
      // The listing before an attempt is a look (0126 §2): through the client that fails, never waits.
      let discovery: TurnClient | undefined
      if (client === null) {
        /**
         * **An owner-less project names its own remote and its own ticket
         * source, and both are refused by name before anything is printed**
         * (`#352`) — the same place a GitHub project's App refusal would have
         * come. `ownerlessClient` is `projectFilter`'s own check (`#354`)
         * followed by the same assembly this file used to do inline (`#355`):
         * calling it here rather than keeping a second copy of the wording
         * and the shape is what stops the two disagreeing about whether this
         * project will take work (#76).
         */
        const { client: ownerless, remote } = yield* ownerlessClientEffect(
          project,
          resolved.recipe,
          world.ticketsFor,
        ).pipe(
          // `client` is never read here: `ownerlessClient`'s own refusal
          // already requires `source.tickets: db`, `ticketsFor`'s only
          // branch that does not pass its third argument straight through.
          Effect.mapError((err) => refuse(err.message)),
        )

        // Before anything is claimed: the runtime, whose account it spends on,
        // and what the pass may cost (`#348`) — read off the recipe `resolved`
        // just above, and printed once per `lingtai run` rather than per pass.
        for (const line of statedBeforeDispatch(resolved.recipe)) log(line)

        common = {
          project,
          // `ticketedClientOf` is not used: it spreads a `GitHubClient`, and
          // there isn't one on this path. The refs go to `git` against
          // `remote` rather than GitHub, with no token (0062 §4, `tell.ts`'s
          // "a channel that silently cannot delete").
          client: ownerless,
          runtime: createRuntime(resolved.recipe.runtime.agent),
          // Not a function that resolves to `undefined` — no token at all, so
          // `git()` plants no `GIT_CONFIG_*` and this machine's own git
          // credentials answer for the push.
          merge: options.merge,
          hookBinary,
          sandbox: processSandbox,
          verify: verifyMachineFor(options.project, locked),
          promptVersion: `ticket@${prompt.length}`,
          log,
          remote,
          personalBranch: ensurePersonalBranchOnRemote({ remote, project: options.project, home: stateDir() }),
        }
      } else {
        // Bound here, not read off the outer `let`: a closure below must not
        // rely on a narrowing a `let` does not carry into it.
        // The pass's client (0126 §2): it waits out the lock. Passed to `ticketsFor` too —
        // `ticketedClientOf` overwrites the ticket verbs unless `tickets === client` — and the
        // recipe read above keeps the look's `client`, which fails on the first rate limit.
        const owned = client.withRateLimited(githubLimitPort(options.store ?? eventStore, log, { wait: true }))

        for (const line of statedBeforeDispatch(resolved.recipe)) log(line)

        // Where this project's tickets actually live — the client itself for
        // `github`, `dbTickets` for `db` (`ticketsFor`, `#382`). `ticketedClientOf`
        // reduces that choice back into one object so `runOnce` and `runQueue`
        // keep taking one client; the refs, `fileAt`, the branch and the token
        // still go to GitHub either way.
        const tickets = yield* world
          .ticketsFor(project, resolved.recipe, owned)
          .pipe(Effect.mapError((err) => refuse((err as Error).message)))

        const lookTickets = yield* world
          .ticketsFor(project, resolved.recipe, client)
          .pipe(Effect.mapError((err) => refuse((err as Error).message)))
        discovery = ticketedClientOf(client, lookTickets)

        common = {
          project,
          client: ticketedClientOf(owned, tickets),
          // The runtime the recipe named, not the one this file used to hardcode.
          runtime: createRuntime(resolved.recipe.runtime.agent),
          // Both managed repositories are private. Without this every git command in
          // the run is an anonymous one, and the clone fails before anything else
          // gets a chance to. Passed as the client's token *function*, not a string:
          // an installation token lasts an hour and a run's wall limit is two.
          token: () => owned.token(),
          merge: options.merge,
          hookBinary,
          sandbox: processSandbox,
          verify: verifyMachineFor(options.project, locked),
          promptVersion: `ticket@${prompt.length}`,
          log,
          // A team project's `branch.personal` the remote has none of is made at `branch.main`'s tip (#1358).
          personalBranch: (branch, from) =>
            ensurePersonalBranch(
              {
                branchExists: (n) => Effect.tryPromise(() => owned.branchExists(n)),
                refSha: (n) => Effect.tryPromise(() => owned.refSha(n)),
                createBranch: (n, sha) => Effect.tryPromise(() => owned.createBranch(n, sha)),
              },
              branch,
              from,
            ),
        }
      }

      // ---- continuing what a person approved ---------------------------------
      // Read fresh each time: an approval made while the queue ran is on the
      // stream by the second look. A failed read is a refusal, not an empty list.
      const owedRows = readControlEffect(options.store).pipe(
        Effect.map((control) => control.continuing),
        recovering((err) => Effect.fail(refuse(`could not read the approvals owed a continuation: ${err.message}`))),
      )
      const isOwed = (row: ControlState['continuing'][number]) =>
        stillOwed(options.store ?? eventStore, options.project, row, {
          // No writer: a short command reads snapshots and never writes them (0124 §5).
          snapshots: options.store === undefined ? theLog.snapshots : undefined,
        }).pipe(
          recovering((err) =>
            Effect.fail(
              refuse(`could not read #${row.issue} to see whether it is owed a continuation: ${err.message}`),
            ),
          ),
        )
      /**
       * Every live `ContinueRequested` row for this project, in order, each
       * continued by `runOnce` with `continuing: { runId }` (#747). The control
       * stream is read whole and fresh on every call, as `heedThePause` reads
       * it: an approval made before this command started is the row it exists
       * for. The liveness rule is `stillOwed`'s alone, and a read that fails is
       * a refusal, never an empty list.
       *
       * Stops at `limit` runs, or at the first sentence `stillPaused` gives —
       * asked before each continuation, as `runQueue` asks it before each item.
       */
      const continueApproved = (limit: number | undefined) =>
        Effect.gen(function* () {
          const ran: RunOnceResult[] = []
          if (limit !== undefined && limit <= 0) return { ran, stopped: null as string | null }
          const rows = (yield* owedRows).filter((c) => c.project === options.project)
          for (const row of rows) {
            if (limit !== undefined && ran.length >= limit) break
            // Liveness first: it is an asynchronous read, and the pause answers below
            // must be a fact about the moment right before the start, not before it.
            if (!(yield* isOwed(row))) continue
            // A pause that cannot be read is a refusal here, not a stop: the approval
            // is still owed and a clean exit would say nothing was wrong.
            const sentence = yield* pausedSentence(options.store).pipe(
              recovering((err) =>
                Effect.fail(refuse(`could not read whether the conductor is paused: ${err.message}`)),
              ),
            )
            if (sentence !== null) {
              log(sentence)
              return { ran, stopped: sentence }
            }
            const lock = yield* locked(options.project)
            if (lock !== null && lock.startsWith('could not ')) return yield* Effect.fail(refuse(lock))
            if (lock !== null) {
              log(lock)
              return { ran, stopped: lock }
            }
            log(`continuing #${row.issue} — asked for by ${row.by}`)
            const result = yield* world.runOnce({
              ...common,
              prompt,
              issue: Number(row.issue),
              continuing: { runId: row.runId },
            })
            if (result.ok === false && result.stage === 'claim') {
              log(`continuation of #${row.issue} declined at claim — ${result.detail}`)
              continue
            }
            // Any other refusal names itself: `runOnce` returns its explanation
            // without logging it, and the tally only counts it.
            if (result.ok === false) log(`${symbol.fail()} #${row.issue} stopped at ${result.stage}: ${result.detail}`)
            ran.push(result)
          }
          return { ran, stopped: null as string | null }
        })

      // ---- the queue ---------------------------------------------------------
      if (options.issue === undefined) {
        // The recipe is `resolved` above now, from the project's *state* and the
        // base recorded at `lingtai add` — not its name.
        //
        // What a person approved comes first (#747): `approve` appends a request
        // and whoever holds the conductor lock continues the run, and this
        // command holds it. Each continuation is one run against `--max`.
        const first = yield* continueApproved(options.max)
        const left = options.max === undefined ? undefined : options.max - first.ran.length
        const queued =
          first.stopped !== null || left === 0
            ? null
            : yield* world.runQueue({
                ...common,
                ...(discovery ? { discovery } : {}),
                prompt,
                // Asked rather than stored: a project that reorders its kinds, or adds
                // an exclusion, must not need a projection rebuild.
                recipe: resolved.recipe,
                ...(left === undefined ? {} : { max: left }),
                paused: stillPaused(options.store),
                locked,
              })
        // An approval made while the queue ran is the next conductor's unless the
        // queue ended on its own: a bound or a pause stops this command too.
        const again =
          queued !== null && queued.stopped !== 'max' && queued.stopped !== 'paused'
            ? yield* continueApproved(left === undefined ? undefined : left - queued.ran.length)
            : { ran: [] as RunOnceResult[], stopped: null as string | null }
        const outcome = {
          ran: [...first.ran, ...(queued?.ran ?? []), ...again.ran],
          stopped: again.stopped !== null ? 'paused' : (queued?.stopped ?? (first.stopped !== null ? 'paused' : 'max')),
        }

        // Read back, not counted up. An item this pass held and somebody approved
        // while the pass carried on has landed, and the log says so — see
        // `tallyTurn`. Counting the merges this process performed printed
        // `0 landed` over a merge that had happened, and exited 1 on the count.
        const { landed, held, stopped } = yield* world
          .tallyPass(outcome.ran)
          .pipe(
            Effect.mapError((err) =>
              refuse(`the attempt ran, but its summary could not be read back: ${(err as Error).message}`),
            ),
          )
        log(
          `${stopped === 0 ? symbol.pass() : symbol.fail()} ${outcome.ran.length} run(s): ${landed} landed, ${held} held, ${stopped} stopped (${outcome.stopped})`,
        )
        // Exit 0 unless something actually went wrong. An empty queue is not a
        // failure, neither is a bounded run reaching its bound, and neither is an
        // item waiting on a person.
        return stopped > 0 ? 1 : 0
      }

      // ---- one nominated issue -----------------------------------------------
      // Approved and owed a continuation: continue that run rather than start one.
      let continuing: { runId: string } | undefined
      for (const row of (yield* owedRows).filter(
        (c) => c.project === options.project && c.issue === String(options.issue),
      )) {
        if (yield* isOwed(row)) {
          continuing = { runId: row.runId }
          break
        }
      }
      // Asked after the approval reads, right before the start: a pause recorded
      // while they were pending must not be started over.
      const lock = yield* locked(options.project)
      if (lock !== null && lock.startsWith('could not ')) return yield* Effect.fail(refuse(lock))
      if (lock !== null) {
        log(lock)
        log('nothing was taken: this project is locked')
        return 0
      }
      const result = yield* world.runOnce({
        ...common,
        issue: options.issue,
        ...(continuing === undefined ? {} : { continuing }),
        // The raw template. `runOnce` fetches the ticket and fills it in — it is
        // the only place that has the title and the body.
        prompt,
      })

      if (result.ok === true) {
        log(
          `${symbol.pass()} ${result.satisfied === true ? 'already satisfied on' : 'landed'} ${result.mergeCommit.slice(0, 7)} — ${result.ticketId}`,
        )
        return 0
      }
      if (result.ok === 'held') {
        // Exit 0: holding is what was asked for, and a non-zero code here would
        // teach a person to ignore it.
        for (const line of heldLines(options.project, options.issue, result)) log(line)
        return 0
      }
      // Every stage that can refuse names itself, so "why did nothing happen" has
      // an answer at the shell as well as on the board.
      log(`${symbol.fail()} stopped at ${result.stage}: ${result.detail}`)
      return 1
    })

    return yield* work.pipe(Effect.provide(world.projector), Effect.provide(world.ports))
  })

  // The edge, once. Everything above is a description; this is where it runs,
  // and where a `Refused` becomes the line and the exit code it always was.
  const edge = heedThePause(options.store).pipe(
    Effect.andThen(Effect.scoped(program.pipe(Effect.ensuring(ratesSettled), Effect.provide(world.lock)))),
    // Exit 0, as for the lock below: nothing went wrong, a person decided
    // this. Who and why, because a pause nobody remembers is the one this
    // line is for.
    Effect.catchTag('Paused', (p) =>
      // A person's Submit is still served under a pause (0130 §5): it spends nothing, and the lock is taken for it —
      // only when one is owed, so a pause with nothing to serve still never reaches the lock.
      prOwed.pipe(
        Effect.flatMap((owed) =>
          owed
            ? Effect.scoped(
                // The draft reads `task_view`, so the projector catches it up first, as on the unpaused path.
                Effect.gen(function* () {
                  const projector = yield* Projector
                  if (projector.following) yield* servePrs
                  else log('a PR is not served: the board did not catch up, so the draft cannot be read')
                }).pipe(Effect.provide(world.projector), Effect.provide(world.ports), Effect.provide(world.lock)),
              )
            : Effect.void,
        ),
        Effect.map(() => {
          log(saidPaused(p))
          log(`nothing was taken: ${RUN_UNDER_A_PAUSE}`)
          return 0
        }),
      ),
    ),
    Effect.catchTag('ProjectLocked', (l) =>
      Effect.sync(() => {
        log(l.sentence)
        log('nothing was taken: this project is locked')
        return 0
      }),
    ),
    Effect.catchTag('Refused', (r) =>
      Effect.sync(() => {
        log(`${symbol.fail()} ${r.detail}`)
        return 1
      }),
    ),
    // Exit 0. Typing this while the daemon is up is a reasonable thing to do,
    // and answering it with an error would teach people to ignore errors —
    // `lingtai daemon` has said so since it grew the lock.
    Effect.catchTag('ConductorBusy', (busy) =>
      Effect.sync(() => {
        log(`another conductor holds the lock${busy.holder ? ` (${busy.holder})` : ''} — nothing to do`)
        return 0
      }),
    ),
    // Not a busy signal: the log could not be reached at all. One line and a
    // non-zero code, the same shape as every other refusal.
    Effect.catchTag('LockUnreadable', (err) =>
      Effect.sync(() => {
        log(`${symbol.fail()} could not reach the log to take the conductor lock: ${err.detail}`)
        return 1
      }),
    ),
  )
  return Effect.gen(function* () {
    yield* startTracing()
    const code = yield* edge
    yield* flushTracing
    yield* releaseSandbox
    return code
  })
}
