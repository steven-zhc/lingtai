/**
 * One pass of the conductor, for the daemon to call.
 *
 * A pass is: ask GitHub what is runnable, write it into `task_view`, and take
 * **one** item. One rather than draining, because the completion event that
 * item produces is what triggers the next pass — so the loop advances by
 * itself, and an operator's pause (#45) can take effect between items instead
 * of only after a whole queue has been worked.
 *
 * That is the awaited mode, and the default. Where a daily ceiling is set and
 * `runtime.concurrency` asks for more (0122 §1), a pass is detached instead: it
 * fills the free slots, hands each started pass to `slots.started` and returns
 * while they are still running, so awaiting it is no barrier on the items.
 *
 * This lives in the CLI and not in `@lingtai/daemon` on purpose. The daemon
 * hosts a loop and knows nothing about GitHub clients, runtimes or prompts;
 * assembling those is what this application already does for `lingtai run`, and
 * giving the daemon package those dependencies would make it the thing it is
 * supposed to be hosting.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import type { VerifyMachine } from '@lingtai/actions'
import { createRuntime, type Runtime } from '@lingtai/agent'
import {
  currentRecipe,
  declinedBeforeWork,
  ownerlessClientEffect,
  passOverForRedBase,
  ticketedClientOf,
  runOnce,
  runQueue,
  landedFor,
  linksOfClient,
  runnableNowEffect,
  selectRunnable,
  ticketsForEffect,
  type TurnClient,
  type RunOnceResult,
  type ScheduleResult,
  type Slots,
  githubLimitPort,
} from '@lingtai/conductor'
import {
  ensurePersonalBranch,
  ensurePersonalBranchOnRemote,
  type PersonalBranchPort,
} from '@lingtai/conductor/personal-branch'
import { readControlEffect } from '@lingtai/daemon'
import { type ControlState, type ProjectState, turnTransition } from '@lingtai/domain'
import { narrowTokens, type Usage } from '@lingtai/domain/spend'
import { waitMoves } from '@lingtai/domain/wait'
import { githubClientAuth, hasGitHubAuth, machineDayCeiling, repoRoot, stateDir } from '@lingtai/env'
import { type EventStore, eventStore, log as theLog } from '@lingtai/event-store'
import type { SnapshotWriter } from '@lingtai/event-store/snapshot-writer'
import { createGitHubClient, githubRetryLog, type CreateClientOptions, type GitHubClient } from '@lingtai/github'
import { loadProjectsEffect, recordTurn } from '@lingtai/project'
import type { Recipe, ResolvedRecipe } from '@lingtai/recipe'
import {
  NO_CEILING_REASON,
  attemptsAtOnce,
  branchOf,
  concurrencyOf,
  kindsOf,
  modeOf,
  queueOf,
  selectionOf,
} from '@lingtai/recipe/settings'
import type { TokenSource } from '@lingtai/repo'
import { Effect } from 'effect'

import { stillOwed } from './continuing.ts'
import { recovering } from './exit.ts'
import { symbol } from './output.ts'
import { processSandbox } from './sandbox.ts'
import { tracedPorts } from './tracing.ts'
import { verifyMachineFor } from './verify-lane.ts'
import { waitCommand } from './wait-command.ts'

/** Lingtai's own checkout — the hook binary and the prompt template. */
const root = repoRoot()

export interface ConductOptions {
  /** False holds every item at the merge instead of landing it. */
  merge?: boolean
  /** The daemon's snapshot writer, offered the once-per-pass control read (0124 §5). */
  controlWriter?: Pick<SnapshotWriter, 'offer'>
  hookBinary?: string
  promptPath?: string
  /** How many items one pass may take. One, so completion drives the loop. */
  max?: number
  /** The daemon's in-flight set and where a started pass is handed (0122); absent, every pass is awaited. */
  slots?: Pick<TurnSlots, 'set' | 'started'>
  /**
   * The commit this process was loaded from, read once at its start and never
   * per pass — the checkout is exactly what moves under loaded modules. Carried
   * on a `ProjectRefused`, so the log can tell a broken recipe from a process
   * too old for a good one (#148).
   */
  codeSha?: string | null
  /** Where a turn-wide refusal is recorded and the control stream read. Absent, the default log; injectable so a test needs no database. */
  store?: EventStore
  /** The registered projects. Absent, the log's own; injectable so a test names them. */
  projects?: Effect.Effect<readonly ProjectState[]>
  /** Whether a GitHub App is configured. Absent, the environment's answer; injectable so a test needs neither. */
  githubApp?: boolean
  /** What a project's look reads from the world. Absent, the live one. */
  world?: ConductWorld
  /**
   * Whether the conductor is paused *now*, as a sentence, or null — asked
   * before each project and before each ticket, not once for the pass (#210).
   *
   * The control read below is once per pass, and a pass walks every registered
   * project: a run that meets an account-wide wall appends the conductor's own
   * pause (0031 §3), and without this the next project was claimed in the same
   * pass, straight into the same wall. Scoped by the caller to what was
   * appended while it runs (#159), which is why it is handed in.
   */
  paused?: Effect.Effect<string | null>
  /**
   * Whether *this project* is locked now, as a sentence, or null (0126) —
   * built from the daemon's guard and asked at every gate that starts work,
   * after `paused`. A sentence skips this project and no other.
   */
  locked?: (project: string) => Effect.Effect<string | null>
  log?: (line: string) => void
  /**
   * The sink for a person (#766): the `taking` line, one line per ending, and the
   * failures and refusals. `log` is the trace. Absent, nothing new is said and
   * those failures stay on `log`, as they were.
   */
  tell?: (line: string) => void
  /** More than one project is registered, so a person's line names its project. */
  many?: boolean
  /** The resolved recipe each project's pass actually used. */
  onRecipe?: (project: string, recipe: Recipe) => void
}

export interface TurnOutcome {
  /** Projects looked at. */
  projects: number
  /** Items run across all of them. */
  ran: number
  /** Projects that could not be looked at, and why. */
  refused: { project: string; detail: string }[]
}

/**
 * What one project's share of a pass reaches outside the process:
 * `createGitHubClient`, `currentRecipe`, `ticketsFor`, `selectRunnable`
 * (which reads `task_view`), `runOnce` and `runQueue` (`#355`).
 *
 * `conductProjects` was already a seam (`conduct-pause.test.ts`), but `work` —
 * what each project's share of a pass does — was a closure inside
 * `conductorTurn` with no way to drive it under the unit half. `ConductWorld`
 * is that seam, following `apps/cli/src/run.ts`'s `RunWorld`/`liveRunWorld`.
 */
export interface ConductWorld {
  createGitHubClient: (options: CreateClientOptions) => Promise<GitHubClient>
  currentRecipe: (project: ProjectState, client?: GitHubClient, base?: string) => Promise<ResolvedRecipe>
  ticketsFor: typeof ticketsForEffect
  selectRunnable: typeof selectRunnable
  runOnce: typeof runOnce
  runQueue: typeof runQueue
}

/** The real one. */
export function liveConductWorld(): ConductWorld {
  return { createGitHubClient, currentRecipe, ticketsFor: ticketsForEffect, selectRunnable, runOnce, runQueue }
}

/**
 * What a look needs to keep several passes of a project in flight (0122): the
 * installation's in-flight set, and where a started pass is handed so a drain
 * waits for it. `ceilingSet` is whether a daily ceiling is configured — while
 * none is, the installation runs one pass in all and a look awaits its pass.
 */
export interface TurnSlots {
  set: Slots
  started: (pass: Promise<boolean | void>) => void
  ceilingSet: boolean
  /**
   * Whether any project of this pass asks for more than one slot — worked out before
   * the walk, so whether a look awaits its pass never depends on the order the
   * projects are visited in.
   */
  anyMany?: boolean
}

/** Continuations a detached look launched and the claim declined, by project, issue and run, and when. */
const declinedContinuations = new Map<string, number>()
const DECLINED_BACKOFF_MS = 5 * 60_000

/** What `conductWork` needs beside `ConductWorld` — everything a pass already read once. */
export interface ConductWorkOptions {
  hookBinary: string
  prompt: string
  /** The control stream, read once for the whole pass (#210). */
  control: ControlState
  outcome: TurnOutcome
  max?: number
  merge?: boolean
  paused?: Effect.Effect<string | null>
  locked?: (project: string) => Effect.Effect<string | null>
  /** Absent, every pass is awaited, as it always was. */
  slots?: TurnSlots
  log: (line: string) => void
  /** See `ConductOptions.tell`. */
  tell?: (line: string) => void
  many?: boolean
  onRecipe?: (project: string, recipe: Recipe) => void
  /**
   * Read fresh to settle whether a `control.continuing` row is still live
   * (`#465`, below) — never to decide what to run with, which `common`
   * already carries. Injectable so a test does not need a real store.
   */
  store?: EventStore
  /** The daemon's snapshot writer, handed on to every ticket read of the pass (0124 §5, #876). */
  snapshotWriter?: Pick<SnapshotWriter, 'offer'>
}

/** What a run hands `runOnce`/`runQueue` beside `prompt`, `recipe` and `issue`/`max`. */
interface CommonPassOptions {
  project: ProjectState
  client: TurnClient
  runtime: Runtime
  token?: TokenSource
  merge?: boolean
  hookBinary: string
  /** The process's one sandbox service, built on first ask (#1150). */
  sandbox?: typeof processSandbox
  /** The machine a `verify:` action runs a ticket's script on (#1648). */
  verify?: VerifyMachine
  prompt: string
  promptVersion: string
  log: (line: string) => void
  /** Set only for a project with no owner — `ownerlessClient`'s own remote (`#352`, `#355`). */
  remote?: string
  /** Makes `branch.personal` when the remote has none (#1358). */
  personalBranch?: PersonalBranchPort
  snapshotWriter?: Pick<SnapshotWriter, 'offer'>
}

/**
 * One project's share of a pass — asking what it offers, and taking either
 * what was asked for by name or the top of its queue.
 *
 * **Branches on `project.owner`, before anything is built** (`#355`). A
 * project with no owner has no App to check and no `GitHubClient` to build:
 * `ownerlessClient` is `apps/cli/src/run.ts`'s own assembly, called with
 * `world.ticketsFor` as its seam so a test needs no `processTicketSqlEffect()`.
 * Everything from `runnableNow` on is shared — what differs is only how
 * `common` was built.
 */
export function conductWork(
  options: ConductWorkOptions,
  world: ConductWorld = liveConductWorld(),
): (project: ProjectState, where: Where) => Effect.Effect<'looked' | 'looked-away'> {
  const store = options.store ?? eventStore
  // The default log's snapshots belong to the default store; a store passed in has none of its own.
  const stillOwedSnapshots = options.store === undefined ? theLog.snapshots : undefined
  return (project, where) =>
    Effect.gen(function* () {
      // Taken here, inside the look's own fiber: a pass detached below is started with it, so it
      // carries this fiber's tracer and parent span without being a child the look's end interrupts.
      const services = yield* Effect.context()
      const name = project.project!
      // Failures and sentences a person needs go to `tell`; absent, where they always went.
      const say = options.tell ?? options.log
      const tellEnding = (result: RunOnceResult): void => {
        const line = options.tell ? endingLine(result, { project: name, prefixed: options.many === true }) : null
        if (line !== null) options.tell!(line)
      }
      const tellTaking = (ref: string, title: string): void =>
        options.tell?.(takingLine(ref, title, options.many === true ? name : undefined))

      // `max: 0` means "look at the project and take nothing". Returned here
      // rather than through `runQueue({ max: 0 })` because a nominated issue
      // would otherwise still jump the queue and run. Nothing was read, so it
      // says nothing about whether the project would be refused.
      if (options.max === 0) return 'looked-away' as const

      let common: CommonPassOptions
      let discovery: CommonPassOptions['client']
      let resolved: ResolvedRecipe

      if (project.owner === null) {
        // A local registration always records `base` (`first-project.ts`). If it
        // did not, the fallback is the recipe's own `branch.main` — never
        // `client.defaultBranch()`, which there is no client to ask.
        where.ref = project.base
        resolved = yield* Effect.promise(() => world.currentRecipe(project, undefined, where.ref ?? undefined))
        options.onRecipe?.(name, resolved.recipe)
        if (where.ref === null) where.ref = branchOf(resolved.recipe)

        // Both before `where.looked()`: a refusal here — no `source.tickets:
        // db`, no `repo.remote`, a `TicketSourceConflict` — is recorded as a
        // `ProjectRefused` rather than a mid-run failure (#148).
        const { client, remote } = yield* ownerlessClientEffect(project, resolved.recipe, world.ticketsFor).pipe(
          Effect.orDie,
        )
        yield* where.looked

        common = {
          project,
          client,
          runtime: createRuntime(resolved.recipe.runtime.agent),
          hookBinary: options.hookBinary,
          sandbox: processSandbox,
          verify: verifyMachineFor(name, options.locked),
          prompt: options.prompt,
          promptVersion: `ticket@${options.prompt.length}`,
          remote,
          personalBranch: ensurePersonalBranchOnRemote({
            remote,
            project: name,
            home: stateDir(),
          }),
          ...(options.merge === undefined ? {} : { merge: options.merge }),
          ...(options.snapshotWriter ? { snapshotWriter: options.snapshotWriter } : {}),
          log: options.log,
        }
        discovery = common.client
      } else {
        const owner = project.owner
        const client = yield* Effect.promise(() =>
          world.createGitHubClient({
            auth: githubClientAuth(),
            owner,
            repo: name,
            onRateLimited: githubLimitPort(store, options.log, { wait: false }),
            retry: githubRetryLog(options.log),
          }),
        )
        where.ref = project.base ?? (yield* Effect.promise(() => client.defaultBranch()))
        const ref = where.ref
        resolved = yield* Effect.promise(() => world.currentRecipe(project, client, ref))
        options.onRecipe?.(name, resolved.recipe)
        // Where this project's tickets actually live (`ticketsFor`, `#382`) —
        // **before `where.looked()`**, so a refusal here (a `db` project whose
        // log already has GitHub-numbered work items) is durable: a throw after
        // `looked()` is not recorded as a `ProjectRefused` (see below).
        const recipe = resolved.recipe
        // **The pass's client, not the look's** (0126 §2): its calls wait out the lock and are made
        // again. `ticketsFor` returns this very object for a `github` source and `ticketedClientOf`
        // overwrites the ticket verbs unless `tickets === client`, so handing the look's `client`
        // here would send `comment`, `setLabels` and `closeIssue` back to the one that fails.
        const passClient = client.withRateLimited(githubLimitPort(store, options.log, { wait: true }))
        const tickets = yield* world.ticketsFor(project, recipe, passClient).pipe(Effect.orDie)
        // Discovery is a look: the listing before an attempt goes through the client that fails.
        const lookTickets = yield* world.ticketsFor(project, recipe, client).pipe(Effect.orDie)
        discovery = ticketedClientOf(client, lookTickets)
        // Looked at, now — not when the run below returns, which can be an hour
        // away, all of it with a refusal on record for a project being worked.
        yield* where.looked

        common = {
          project,
          client: ticketedClientOf(passClient, tickets),
          // **The runtime the recipe named** (`#313`).
          runtime: createRuntime(resolved.recipe.runtime.agent),
          // A function, not a snapshot: an installation token lasts an hour and a
          // run's wall limit is two.
          token: () => passClient.token(),
          // A team project's `branch.personal` the remote has none of is made at `branch.main`'s tip (#1358).
          personalBranch: (branch, from) =>
            ensurePersonalBranch(
              {
                branchExists: (n) => Effect.tryPromise(() => passClient.branchExists(n)),
                refSha: (n) => Effect.tryPromise(() => passClient.refSha(n)),
                createBranch: (n, sha) => Effect.tryPromise(() => passClient.createBranch(n, sha)),
              },
              branch,
              from,
            ),
          hookBinary: options.hookBinary,
          sandbox: processSandbox,
          verify: verifyMachineFor(name, options.locked),
          prompt: options.prompt,
          promptVersion: `ticket@${options.prompt.length}`,
          ...(options.merge === undefined ? {} : { merge: options.merge }),
          ...(options.snapshotWriter ? { snapshotWriter: options.snapshotWriter } : {}),
          log: options.log,
        }
      }

      // **An approval owed a continuation jumps the queue too, and before a
      // hand-picked issue does** (#465, 0120 §6). `continueTicket` is the
      // authority on whether this is still good — `not-approved`, `wrong-run`
      // and `lost-race` are all read off the store at the moment of the claim,
      // inside `runOnce` — so this is a dispatch rather than a second check:
      // a stale row (the item was closed, requeued or already continued by
      // another pass) is simply a `runOnce` that claims nothing, logged and
      // moved past like any other `notClaimed`.
      //
      // **The row never expires on its own** — `ContinueRequested` has no
      // "consumed" counterpart, the same choice `RunRequested` makes, so
      // `control.continuing` only ever grows and a row an earlier pass already
      // continued stays on the stream forever. Bounding it here costs one
      // `runOnce` per pass per stranded row, which is cheap next to a second
      // state machine that marks one "consumed" — and a row's ticket leaving
      // `approved` (landed, requeued, moved to a new wait) already makes the
      // next pass's fresh read skip it, so the only rows this loop spends
      // anything on are ones genuinely still owed a continuation.
      //
      // **A declined claim must fall through to this project's own queue in
      // the same pass**, not end the pass pretending nothing is runnable: a row
      // whose ticket is still `approved` on the log but that GitHub stops
      // offering (closed, `lingtai:hold` added, a new open blocker, a reassigned
      // `take: mine`) matches on every pass for ever otherwise, since declining
      // at claim appends nothing and releases nothing (`stage: 'claim'`, above)
      // — the lifecycle stays `approved` and the row stays live. So this walks
      // **every** live row for the project, in order, filtered the same way as
      // before — the first for this project whose ticket is **still**
      // `approved` on this run, read fresh rather than trusted from the reducer —
      // and only a `runOnce` that actually claimed something ends the pass.
      // One that declined at claim is logged and passed over, same as any other
      // `notClaimed`, and the walk continues to the next row.
      //
      // **Detached** (0122 §1) only where a ceiling is configured and this project
      // asks for more than one slot, or another project already has a pass in
      // flight: every other look awaits its pass, which is today's behaviour.
      const slots = options.slots
      // No ceiling, one pass in all: a limit above one holds only while a ceiling is set.
      const rule = slots ? attemptsAtOnce(resolved.recipe, slots.ceilingSet ? 'set' : 'unset') : undefined
      const limit = rule && 'atOnce' in rule ? rule.atOnce : concurrencyOf(resolved.recipe)
      const wanted = concurrencyOf(resolved.recipe)
      if (
        rule &&
        'atOnce' in rule &&
        rule.clamped !== null &&
        resolved.recipe.runtime.concurrency !== undefined &&
        wanted > 1
      ) {
        say(`${name}: runtime.concurrency ${wanted} is ignored — ${NO_CEILING_REASON}`)
      }
      // Passes already in flight, in any project, keep the look detached even when the
      // limit has since fallen to one or the ceiling has been removed: awaiting would
      // ignore them, and the slot count is what keeps a lowered
      // limit honest until they have drained.
      const detached =
        slots !== undefined && ((slots.ceilingSet && (limit > 1 || slots.anyMany === true)) || slots.set.size > 0)
      // No ceiling means one pass in all: any pass in flight, in any project, fills the installation.
      const isFull = (): boolean =>
        detached && (slots.ceilingSet ? slots.set.of(name).length >= limit : slots.set.size >= 1)

      /** Whether the work loop should look again: a pass that declined before doing any work freed nothing. */
      const report = (result: RunOnceResult): boolean => {
        if (result.ok === true)
          options.log(`${result.satisfied === true ? 'satisfied on' : 'landed'} ${result.mergeCommit.slice(0, 7)}`)
        else if (result.ok === 'held') options.log(`held at ${result.step}`)
        else options.log(`stopped at ${result.stage}: ${result.detail}`)
        tellEnding(result)
        return !declinedBeforeWork(result)
      }
      /**
       * Starts one pass into a slot and does not wait for it — and a pause or lock
       * stops it (0122 §2).
       */
      const launch = (issue: number, continuing?: { runId: string }): Effect.Effect<boolean> =>
        Effect.gen(function* () {
          // Asked before every start, as the awaited walk asks it before every pass: a pause
          // recorded while an earlier pass of this look was starting must stop this one.
          const paused = options.paused ? yield* options.paused : null
          if (paused !== null) {
            say(`${name}: #${issue} not started — ${paused}`)
            return false
          }
          const lock = options.locked ? yield* options.locked(name) : null
          if (lock !== null) {
            say(`${name}: #${issue} not started — ${lock}`)
            return false
          }
          // Asked once more right before the slot is taken: the answer above is a fact about before it.
          const pausedAfter = options.paused ? yield* options.paused : null
          const lockAfter = pausedAfter === null && options.locked ? yield* options.locked(name) : null
          if (pausedAfter !== null || lockAfter !== null) {
            say(`${name}: #${issue} not started — ${pausedAfter ?? lockAfter}`)
            return false
          }
          const leave = slots!.set.enter({ project: name, issue: String(issue) })
          options.outcome.ran += 1
          // Run with the look's services and not forked: the pass outlives the look, which a child
          // fiber would not, and the drain waits for it through `started` (0122 §4).
          const pass = Effect.runPromiseWith(services)(
            world
              .runOnce({ ...common, issue, ...(continuing ? { continuing } : {}) })
              .pipe(Effect.provide(tracedPorts)),
          ).then(
            (result) => {
              const worked = report(result)
              // A continuation declined at claim stays `approved` on the log, so the next look
              // would pick it again and starve the queue. Remember it for a while, and wake
              // once: whatever it kept out of its slot can go now.
              if (!worked && continuing) {
                declinedContinuations.set(`${name}#${issue}:${continuing.runId}`, Date.now())
                return true
              }
              return worked
            },
            (err: unknown) => {
              say(`${name}: #${issue} failed — ${err instanceof Error ? err.message : String(err)}`)
              return false
            },
          )
          slots!.started(pass.finally(leave))
          return true
        })

      // Asked right before an awaited start, after the reads that precede it: the
      // answer is a fact about the moment it is asked, not about before them.
      const stoppedNow = Effect.gen(function* () {
        const paused = options.paused ? yield* options.paused : null
        return paused !== null || !options.locked ? paused : yield* options.locked(name)
      })

      for (const c of options.control.continuing) {
        if (c.project !== name) continue
        if (isFull() || (detached && slots.set.of(name).some((f) => f.issue === c.issue))) continue
        if (
          detached &&
          Date.now() - (declinedContinuations.get(`${name}#${c.issue}:${c.runId}`) ?? -Infinity) < DECLINED_BACKOFF_MS
        )
          continue
        if (!(yield* stillOwed(store, name, c, { snapshots: stillOwedSnapshots, writer: options.snapshotWriter })))
          continue
        options.log(`${name}: continuing #${c.issue} — asked for by ${c.by}`)
        if (detached) {
          // Not a reason to stop looking: one that is declined at claim, or that has to
          // wait for a file, must leave the free slots to the rest of the project.
          yield* launch(Number(c.issue), { runId: c.runId })
          continue
        }
        const stopped = yield* stoppedNow
        if (stopped !== null) {
          say(`${name}: #${c.issue} not started — ${stopped}`)
          return 'looked' as const
        }
        const result: RunOnceResult = yield* world
          .runOnce({
            ...common,
            issue: Number(c.issue),
            continuing: { runId: c.runId },
          })
          .pipe(Effect.provide(tracedPorts))
        if (result.ok === false && result.stage === 'claim') {
          options.log(`${name}: continuation of #${c.issue} declined at claim — ${result.detail}`)
          continue
        }
        options.outcome.ran += 1
        if (result.ok === true)
          options.log(`${result.satisfied === true ? 'satisfied on' : 'landed'} ${result.mergeCommit.slice(0, 7)}`)
        else if (result.ok === 'held') options.log(`held at ${result.step}`)
        else options.log(`stopped at ${result.stage}: ${result.detail}`)
        tellEnding(result)
        return 'looked' as const
      }

      // A hand-picked issue jumps the queue.
      //
      // `lingtai now` used to append `RunRequested` and only *wake* the loop, which
      // then took whatever was at the top — so the command's name promised
      // something it did not do, and would have been wrong the moment the queue
      // held more than one item.
      //
      // A request needs no separate "consumed" event: it is satisfied when the
      // task stops being queued, which claiming it does. Filtering on that is
      // what keeps the control stream from growing a second state machine.
      // Asked, not read back: GitHub says what it is offering right now, so a
      // request for an issue that was closed or relabelled by hand since it was
      // made simply does not match.
      //
      // **`backoffMs: 0` — the command is called `now`** (0028). The backoff
      // stops *blind* retries, and a person naming an issue is not blind; every
      // other subtraction still applies, so a request for something already
      // claimed or landed still matches nothing. Until #95 this said
      // `source.backoff` like the pass below, and the two failures it produced
      // were both silent: the request matched nothing, so the daemon ran
      // whatever was at the top of the queue instead, and the request stayed
      // pending — because the only thing that consumes one is the item ceasing
      // to be queued.
      // `orDie`: a listing that failed ends the look as it always did (a rejection, now a defect), never as an empty queue.
      const offered = yield* runnableNowEffect({
        client: discovery,
        queue: queueOf(resolved.recipe),
        selection: selectionOf(resolved.recipe),
        landed: landedFor({ recipe: resolved.recipe, links: linksOfClient(discovery), store, project: name }),
      }).pipe(Effect.orDie)
      // **A red base passes a requested ticket over too** (#1208): the same look the queue makes, so a `now`
      // cannot claim a ticket the base would only release again. The request stays pending, and is said.
      const { offered: seen, line: baseRedLine } = yield* passOverForRedBase({
        store,
        project: name,
        recipe: resolved.recipe,
        base: branchOf(resolved.recipe),
        owner: common.client.owner ?? '',
        repo: common.client.repo,
        offered,
        ...(common.token === undefined ? {} : { token: common.token }),
        ...(common.remote === undefined ? {} : { remote: common.remote }),
      }).pipe(Effect.provide(tracedPorts))
      if (baseRedLine !== null) {
        options.log(`${name}: ${baseRedLine}`)
        for (const r of options.control.requested) {
          if (r.project === name && seen.skipped.some((s) => String(s.ref) === r.issue && s.reason === 'base-red'))
            say(`${name}: #${r.issue} not started — ${baseRedLine}`)
        }
      }
      const selected = yield* Effect.promise(() =>
        world.selectRunnable({
          project: name,
          offered: seen.runnable,
          kinds: kindsOf(resolved.recipe),
          mode: modeOf(resolved.recipe),
          backoffMs: 0,
        }),
      )
      // The rows and not a set of numbers. `selectRunnable` already carries the
      // kind and the title, and the line below is read by somebody watching a
      // pass decide what to spend an agent on: `taking #123` is a number they
      // have to go and look up before it means anything (#258).
      const queued = new Map(
        selected
          // The projection lags a claim: what is in flight here is taken already.
          .filter((t) => !(detached && slots.set.of(name).some((f) => f.issue === t.issue)))
          .map((t) => [t.issue, t] as const),
      )
      const asked = isFull()
        ? undefined
        : options.control.requested.find((r) => r.project === name && queued.has(r.issue))

      if (asked) {
        // Non-null because `queued.has` is what matched it. The shape is
        // `lingtai status`'s — `#123  bug  the title`.
        const task = queued.get(asked.issue)!
        options.log(`${name}: taking #${asked.issue}  ${task.kind}  ${task.title} — asked for by ${asked.by}`)
        tellTaking(asked.issue, task.title)
        if (detached) yield* launch(Number(asked.issue))
        else {
          const stopped = yield* stoppedNow
          if (stopped !== null) say(`${name}: #${asked.issue} not started — ${stopped}`)
          else {
            const result: RunOnceResult = yield* world
              .runOnce({ ...common, issue: Number(asked.issue) })
              .pipe(Effect.provide(tracedPorts))
            options.outcome.ran += 1
            if (result.ok === true)
              options.log(`${result.satisfied === true ? 'satisfied on' : 'landed'} ${result.mergeCommit.slice(0, 7)}`)
            else if (result.ok === 'held') options.log(`held at ${result.step}`)
            else options.log(`stopped at ${result.stage}: ${result.detail}`)
            tellEnding(result)
          }
        }
      }
      // Detached, a request and a continuation take a slot and the queue fills the rest.
      if ((!asked || detached) && !isFull()) {
        const ran: ScheduleResult = yield* world
          .runQueue({
            ...common,
            discovery,
            ...(options.tell
              ? {
                  took: (entry: { issue: string; title: string }) => tellTaking(entry.issue, entry.title),
                  ended: tellEnding,
                  failed: options.tell,
                }
              : {}),
            recipe: resolved.recipe,
            ...(detached ? { slots: { set: slots.set, limit, started: slots.started } } : { max: options.max ?? 1 }),
            // One ticket today, so the loop's own check comes first; handed in
            // anyway so a `max` above one cannot walk into a wall the ticket
            // before it just met.
            ...(options.paused ? { paused: options.paused } : {}),
            ...(options.locked ? { locked: options.locked } : {}),
          })
          .pipe(Effect.provide(tracedPorts))
        options.outcome.ran += ran.started ?? ran.ran.length
      }
      return 'looked' as const
    })
}

/**
 * Which registered projects a pass may look at, and the `'*'` refusal pushed
 * when some are skipped — **no App is a reason to skip every GitHub project,
 * not every project** (`#355`). A project with no owner has no App to check:
 * it goes through `conductWork`'s no-owner branch regardless, so the list
 * returned is every registered project with an App, and only the no-owner
 * ones without. No refusal is pushed when nothing was skipped — either
 * because there is an App, or because every registered project is
 * owner-less already.
 */
export function projectsForTurn(
  registered: readonly ProjectState[],
  canReach: boolean,
  outcome: TurnOutcome,
): readonly ProjectState[] {
  const projects = canReach ? registered : registered.filter((p) => p.owner === null)
  if (!canReach && registered.some((p) => p.owner !== null)) {
    outcome.refused.push({ project: '*', detail: 'no GitHub App configured' })
  }
  return projects
}

/**
 * Record a turn-wide refusal on each project it skipped, through the same
 * transition-only `record()` the per-project path uses: the first turn appends
 * `ProjectRefused`, an identical one appends nothing, and the first turn that
 * looks at the project again appends `ProjectRecovered` (`where.looked`). `ref`
 * is null because no recipe was read.
 */
export function refuseProjects(
  projects: readonly ProjectState[],
  detail: string,
  options: { store: EventStore; codeSha: string | null; log: (line: string) => void },
): Effect.Effect<void> {
  return Effect.forEach(
    projects.filter((p) => p.project !== null),
    (project) =>
      record(
        project,
        { refused: true, detail, ref: null, codeSha: options.codeSha },
        { store: options.store, log: options.log },
      ),
    { discard: true },
  )
}

/**
 * A pass, with the world provided around each item it takes.
 *
 * `runOnce` and `runQueue` ask for `Repo` and `AgentHost`
 * ([0026](../../../doc/decisions-archive/0026-the-conversion-past-the-seam.md)), so a
 * pass is a host as much as `lingtai run` is: it provides `PortsLive` and calls
 * `runPromise` at its own edge. The projector is the daemon's, held for as long
 * as the daemon runs, which is why there is no scope of that kind here.
 */
export function conductorTurn(options: ConductOptions = {}): Effect.Effect<TurnOutcome> {
  return Effect.gen(function* () {
    const log = options.log ?? (() => {})
    const outcome: TurnOutcome = { projects: 0, ran: 0, refused: [] }

    const store = options.store ?? eventStore
    const registeredProjects = options.projects ?? loadProjectsEffect()
    const hookBinary = options.hookBinary ?? resolve(root, 'packages/hook/bin/lingtai-hook')
    const hookThere = yield* Effect.promise(() =>
      readFile(hookBinary).then(
        () => true,
        () => false,
      ),
    )
    if (!hookThere) {
      // A run that records nothing must not start. Refusing the pass rather than
      // the daemon: the projections stay current, and the refusal is recorded as
      // `ProjectRefused` on every registered project (transition only, #148), so
      // why-nothing-runs says it in `lingtai status` and on the board.
      const detail = `no lingtai-hook binary at ${hookBinary}`
      outcome.refused.push({ project: '*', detail })
      const everyone = yield* registeredProjects.pipe(
        recovering((err) => {
          log(`could not record the refusal on the projects — ${err instanceof Error ? err.message : String(err)}`)
          return Effect.succeed([] as readonly ProjectState[])
        }),
      )
      yield* refuseProjects(everyone, detail, { store, codeSha: options.codeSha ?? null, log })
      ;(options.tell ?? log)(detail)
      return outcome
    }

    const promptPath = options.promptPath ?? resolve(root, 'prompts/ticket.md')
    const prompt = yield* Effect.promise(() => readFile(promptPath, 'utf8'))

    // Read once for the whole pass. A request that arrives mid-pass is answered
    // by the next one — which the append itself triggers.
    // `orDie`: a read the store refused ends the turn, told as `turn failed` by the loop, as the rejection was.
    const control = yield* readControlEffect(
      options.store,
      options.controlWriter ? { writer: options.controlWriter } : {},
    ).pipe(Effect.orDie)

    const registered = yield* registeredProjects
    const projects = projectsForTurn(registered, options.githubApp ?? hasGitHubAuth(), outcome)
    // The projects `projectsForTurn` dropped were refused as a whole: say so on each one's own stream.
    yield* refuseProjects(
      registered.filter((p) => !projects.includes(p)),
      'no GitHub App configured',
      { store, codeSha: options.codeSha ?? null, log },
    )

    // Whether a look awaits its pass must not depend on which project is visited
    // first, so with a ceiling and several projects each recipe is asked once up front.
    const ceilingSet = machineDayCeiling() !== undefined
    const anyMany =
      options.slots && ceilingSet && projects.length > 1 ? yield* anyWantsMany(projects, log, options.locked) : false

    return yield* conductProjects({
      projects,
      codeSha: options.codeSha ?? null,
      outcome,
      log,
      ...(options.store ? { store: options.store } : {}),
      ...(options.tell ? { tell: options.tell } : {}),
      ...(options.paused ? { paused: options.paused } : {}),
      ...(options.locked ? { locked: options.locked } : {}),
      work: conductWork(
        {
          hookBinary,
          prompt,
          control,
          outcome,
          max: options.max,
          ...(options.merge === undefined ? {} : { merge: options.merge }),
          ...(options.paused ? { paused: options.paused } : {}),
          ...(options.locked ? { locked: options.locked } : {}),
          ...(options.slots ? { slots: { ...options.slots, ceilingSet, anyMany } } : {}),
          log,
          ...(options.tell ? { tell: options.tell } : {}),
          ...(options.many ? { many: true } : {}),
          ...(options.onRecipe ? { onRecipe: options.onRecipe } : {}),
          ...(options.controlWriter ? { snapshotWriter: options.controlWriter } : {}),
          ...(options.store ? { store: options.store } : {}),
        },
        options.world,
      ),
    })
  })
}

/** `taking #1  <title>` — what a person sees when a pass takes a ticket (#766). */
export function takingLine(ref: string, title: string, project?: string): string {
  return `${project === undefined ? '' : `${project}  `}taking #${ref}${title === '' ? '' : `  ${title}`}`
}

/** `$0.40`; `302k in · 3.4k out unpriced` when nothing reported a price; never `$0.00` for an unpriced run (0110 §7). */
export function costWords(cost: { usd: number; unknown: number; usage?: Usage }): string {
  if (cost.unknown === 0) return `$${cost.usd.toFixed(2)}`
  const tokens = narrowTokens(cost.usage ?? [])
  const unpriced = tokens === undefined ? `${cost.unknown} unpriced` : `${tokens} unpriced`
  if (cost.usd === 0) return tokens === undefined ? 'unpriced' : unpriced
  return `$${cost.usd.toFixed(2)} + ${unpriced}`
}

/**
 * The one line a person gets when a pass ends (#766), or null where it lost the
 * claim — that is the trace's: `stopped at claim: …`. A refused environment or
 * recipe is not that: nothing ran, and the person is told why.
 *
 * Built from the summary `runOnce` attached, and from nothing else: it reads no
 * log and asks nobody, so a pass the daemon did not finish prints nothing.
 */
export function endingLine(result: RunOnceResult, options: { project: string; prefixed?: boolean }): string | null {
  if (result.ok === false && result.stage === 'claim') return null
  const summary = result.summary
  const ref = summary?.ref ?? result.ticketId?.match(/(\d+)$/)?.[1] ?? '?'
  const title = summary?.title ?? ''
  const steps = (summary?.ran ?? [])
    .filter((v) => v.ending !== 'held')
    .map((v) => `${v.step} ${v.ending === 'passed' ? symbol.pass() : symbol.fail()}`)
  const where =
    result.ok === true
      ? `${result.satisfied === true ? 'already satisfied on' : 'landed in'} ${result.mergeCommit.slice(0, 7)}`
      : result.ok === 'held'
        ? `waiting for you: ${summary?.wait === undefined ? 'the board' : waitCommand(waitMoves(summary.wait, { triage: null }), { project: options.project, issue: ref, reason: summary.wait })}`
        : `stopped at ${result.stage}: ${result.detail.replace(/\s+/g, ' ').trim()}`
  const parts = [...(steps.length > 0 ? [steps.join(' ')] : []), ...(summary ? [costWords(summary.cost)] : []), where]
  const head =
    ref === '?'
      ? options.project
      : `${options.prefixed === true ? `${options.project}  ` : ''}#${ref}${title === '' ? '' : `  ${title}`}`
  return `${head} — ${parts.join(' · ')}`
}

/** Whether any project's recipe asks for more than one slot. A recipe that cannot be read asks for one. */
function anyWantsMany(
  projects: readonly ProjectState[],
  log: (line: string) => void,
  locked?: (project: string) => Effect.Effect<string | null>,
  world: ConductWorld = liveConductWorld(),
): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    for (const project of projects) {
      if (!project.project) continue
      const name = project.project
      const wantsMany = Effect.gen(function* () {
        if (project.owner === null) {
          const { recipe } = yield* Effect.promise(() =>
            world.currentRecipe(project, undefined, project.base ?? undefined),
          )
          return concurrencyOf(recipe) > 1
        }
        // A locked project takes no work, so what its recipe asks for is moot — and asking would
        // make installation requests throughout a GitHub cooldown (0126 §5).
        if (locked && (yield* locked(name)) !== null) return false
        const owner = project.owner
        const client = yield* Effect.promise(() =>
          world.createGitHubClient({
            auth: githubClientAuth(),
            owner,
            repo: name,
            onRateLimited: githubLimitPort(eventStore, log, { wait: false }),
            retry: githubRetryLog(log),
          }),
        )
        const base = project.base ?? (yield* Effect.promise(() => client.defaultBranch()))
        const { recipe } = yield* Effect.promise(() => world.currentRecipe(project, client, base))
        return concurrencyOf(recipe) > 1
      }).pipe(
        // The walk meets the same refusal and records it; here it only means one slot.
        recovering(() => Effect.succeed(false)),
      )
      if (yield* wantsMany) return true
    }
    return false
  })
}

/** How far a project's work got before it refused: the branch, once known. */
export interface Where {
  ref: string | null
  /**
   * The project was looked at without refusing: records the recovery now, while
   * the rest of the work — a run, up to `runtime.limits.run.wall` — is still ahead.
   * Idempotent, since `turnTransition` appends nothing once nothing is on record.
   */
  looked: Effect.Effect<void>
}

export interface ProjectsOptions {
  projects: readonly ProjectState[]
  /**
   * One project's share of the pass. Throwing before `where.looked` is refusing
   * it; throwing after is a failure the outcome reports and the log does not
   * record as a refusal. `"looked-away"`
   * is returning before anything was read, which is neither a refusal nor a
   * recovery. Sets `where.ref` once it knows the branch, and calls `where.looked`
   * once it has read enough to know it does not refuse; `"looked"` calls it on
   * return if the work did not.
   */
  work: (project: ProjectState, where: Where) => Effect.Effect<'looked' | 'looked-away'>
  codeSha: string | null
  outcome: TurnOutcome
  log: (line: string) => void
  /**
   * Asked before each project, and a sentence back ends the pass there (#210).
   * The setup's pause stands for every project after it. An account's wall is
   * not this: it locks one runtime, and reaches the next project through
   * `locked`, which reads `acct-` fresh for each.
   */
  paused?: Effect.Effect<string | null>
  /** Asked after `paused`; a sentence skips this project and carries on to the next. */
  locked?: (project: string) => Effect.Effect<string | null>
  store?: EventStore
  /** Where a refusal is said to a person; absent, `log`. */
  tell?: (line: string) => void
}

/**
 * Every registered project, each in isolation — and a refusal's start and end
 * on the project's stream.
 *
 * Split from `conductorTurn` so the part that decides what reaches the log runs
 * without a GitHub App: that record is the claim of `#148`, and a claim about
 * the log is tested against the log.
 */
export function conductProjects(options: ProjectsOptions): Effect.Effect<TurnOutcome> {
  return Effect.gen(function* () {
    const { outcome, log, store = eventStore } = options
    const say = options.tell ?? log

    for (const project of options.projects) {
      const name = project.project
      // **No `!project.owner`** (`#355`) — `owner: null` is an ordinary,
      // registered project now, not one this pass skips.
      if (!name) continue
      if (options.paused) {
        const why = yield* options.paused
        if (why !== null) {
          say(`${name}: not looked at — ${why}`)
          break
        }
      }
      if (options.locked) {
        // One project's lock skips that project; the others are still looked at.
        const why = yield* options.locked(name)
        if (why !== null) {
          say(`${name}: not looked at — ${why}`)
          continue
        }
      }
      outcome.projects += 1
      let looked = false
      const where: Where = {
        ref: null,
        looked: Effect.suspend(() => {
          looked = true
          return record(project, { refused: false, ref: where.ref, codeSha: options.codeSha }, { store, log: say })
        }),
      }

      const failure = yield* Effect.gen(function* () {
        if ((yield* options.work(project, where)) === 'looked') yield* where.looked
        return null
      }).pipe(recovering((err) => Effect.succeed({ err })))
      if (failure !== null) {
        const err = failure.err
        // One project's problem is not the pass's. A misconfigured repository
        // must not stop the others from being worked.
        outcome.refused.push({ project: name, detail: err.message })
        say(`${name}: ${err.message}`)
        // **And on the log** (#148): this line was the whole record for hours
        // while a daemon too old for its recipe refused every sweep. Appended on
        // the transition only — `turnTransition` compares with what the stream
        // already holds, so the next identical sweep appends nothing.
        //
        // **Only before the project was looked at.** A throw after `looked()` —
        // an issue listing GitHub refuses, a merge lane's 502 — comes from a
        // project that was read and worked, which is not what `ProjectRefused`
        // says. Recorded, it would follow this sweep's `ProjectRecovered` with a
        // refusal, and every later sweep would append the same pair again.
        if (looked) continue
        yield* record(
          project,
          { refused: true, detail: err.message, ref: where.ref, codeSha: options.codeSha },
          { store, log: say },
        )
      }
    }

    return outcome
  })
}

/**
 * Append what `turnTransition` decides, if anything. Never throws: a record that
 * could not be written must not become the refusal of every project after this
 * one, and the next pass re-reads the stream and decides again.
 */
function record(
  project: ProjectState,
  seen: Parameters<typeof turnTransition>[1],
  options: { store: EventStore; log: (line: string) => void },
): Effect.Effect<void> {
  const { store, log } = options
  const name = project.project!
  // Re-reads rather than trusting the state the pass began with: a run can last an hour.
  return recordTurn(name, seen, store).pipe(
    recovering((err) => Effect.sync(() => log(`${name}: could not record the attempt on the log — ${err.message}`))),
  )
}
