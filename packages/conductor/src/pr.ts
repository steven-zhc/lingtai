import { createHash } from 'node:crypto'

/**
 * Serving a PR (0130 §5): the freeze, and the walk through In progress's steps.
 *
 * **A request is served by the daemon the way a discussion is** — off the pass path, from the log — but the loop
 * holds the walk in its in-flight set rather than delivering it (`work-loop.ts`'s `pr` option), so a drain waits for
 * the step in flight and a walk of minutes is not recorded as a failed plugin. Every IO here is an `Effect` (0101
 * §6); every append is a transition on the state it read (`@lingtai/project`'s `pr.ts`).
 *
 * The git side is a port, so the freeze is tested against a fake that answers by exit code, as git does.
 */
import { currentEntries, stepsOf } from '@lingtai/actions'
import {
  type CiCheck,
  type CiFailure,
  type CodeHost,
  type ConflictEnd,
  type Envelope,
  type PayloadOf,
  type PrState,
  FIRST_TIER,
  PR_FIX_LABEL,
  integrationStream,
  isOpen,
  parsePrStream,
  parseTicketStream,
  prDescription,
  prFixLimitReached,
  prFixLimitSentence,
  prFixDraft,
  prName,
  prStream,
  catchUpOwed,
  mergeBackOwed,
  ciVerdict,
  reduceTicket,
  stepsPathBeside,
  ticketStream,
} from '@lingtai/domain'
import type { AcceptanceNotPassed, DescribedTicket, RuntimeId, Usage } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store/store'
import { type GitHub, GitHubFailed, PermissionDenied, type PullState } from '@lingtai/github'
import {
  landingsInFlight,
  listPrs,
  openPr,
  recordPrClosed,
  recordPrMerged,
  readPr,
  withOneRetry,
  recordPrCiSkipped,
  recordPrCiFollowing,
  recordPrChecked,
  recordPrCiFailureRead,
  recordPrCiRerun,
  recordPrFixOpening,
  recordPrFixOpened,
  recordPrDraftOpened,
  recordPrDescriptionPushed,
  recordPrHeadAdopted,
  recordPrRetried,
  recordPrTakenBack,
  recordPrInProgress,
  recordPrOpened,
  recordPrPushed,
  recordPrRefused,
  recordPrRestart,
  recordPrFixLanded,
  recordPrFixRestart,
  recordPrMainConflicted,
  recordPrMainConflictRestart,
  readUnheldFixLandings,
  recordPrStepDone,
  recordPrWaiting,
} from '@lingtai/project'
import {
  type Recipe,
  assigneeTakenFor,
  casesPathOf,
  ciOf,
  modeOf,
  remoteOf,
  thePathForThisTicket,
  ticketSourceOf,
} from '@lingtai/recipe'
import type { MergeInWorktreeResult, StandMergeResult } from '@lingtai/repo'
import { Clock, Effect, Result, Semaphore } from 'effect'

import { CiProvider, type CiProviderShape } from './ci.ts'
import { type LandingLane, landingLane } from './landing-lane.ts'
import { mainConflict } from './pr-conflict.ts'
import { asError, dropRef, fetchInto, fetchedRef, gitSaid, remoteSha, targetRef } from './pr-git.ts'
import { outsideStep } from './pr-outside.ts'
import { type PrSummarizer, summaryStep, topupStep } from './pr-summary.ts'
import { buildStep, catchUpPersonal, mergePrBack, syncStep } from './pr-sync.ts'
import { type IssueChannel, tellGitHubEffect } from './tell.ts'

/** `git`'s answer in the project's mirror: its exit code (null when it never ran to one) and its stdout, trimmed. */
export interface PrGitAnswer {
  readonly code: number | null
  readonly stdout: string
  /** git's own explanation on a failure; empty on success or where git said nothing. */
  readonly stderr: string
}

export interface PrPorts {
  readonly store: EventStore
  /**
   * Whether the loop is stopping (#1542). Checked between steps: a walk that sees it true returns, leaving the PR
   * `in-progress` for the next daemon's resume. **Absent means not stopping.**
   */
  readonly stopping?: () => boolean
  /** The PRs `servePr` is walking now, keyed `project#n`; `makePrHandlers` owns it and `walking()` reads it (#1542). */
  readonly walks?: Map<
    string,
    { readonly project: string; readonly n: number; readonly codeHost: CodeHost; readonly name: string }
  >
  /** The project's resolved recipe: its mode and its two branches. */
  recipe(project: string): Effect.Effect<Recipe, Error>
  /** Brings the project's mirror up to date with the remote. */
  fetch(project: string): Effect.Effect<void, Error>
  /** Runs `git` in the project's mirror. A non-zero exit is an answer, not a failure. */
  git(project: string, args: readonly string[]): Effect.Effect<PrGitAnswer, Error>
  /**
   * Runs `git` in the project's mirror **against the remote** — `ls-remote`, `push` — with the token a fetch has. A
   * non-zero exit is an answer, not a failure. `git` stays for what is local (`merge-base`, `cat-file`).
   */
  remote(project: string, args: readonly string[]): Effect.Effect<PrGitAnswer, Error>
  /**
   * The project's own ticket channel: the one its tickets are read and closed through (GitHub's issues, or its own
   * store). **Never the raw GitHub client** — a `db` project's ticket numbers are not GitHub issues, and closing
   * one there would close an unrelated issue that shares the number.
   */
  tickets(project: string): Effect.Effect<IssueChannel, Error>
  /** The project's GitHub, as the Effect face. Fails where the project has no owner on record. */
  github(project: string): Effect.Effect<GitHub, Error>
  /**
   * The project's CI provider, built over its GitHub and its mirror (#1339). Null is *none declared* (`pr.ci.provider:
   * none`). **Absent, the `ci` step answers `again`**: a host that has not wired one reads nothing and decides nothing.
   */
  readonly ci?: (project: string, github: GitHub) => Effect.Effect<CiProviderShape | null, Error>
  /**
   * Where the board is, for a screenshot's link (#1676): `board.host` and the origin built from it. Null where it
   * cannot be read; absent where the host has none. Either way a screenshot prints as a path.
   */
  readonly board?: () => { readonly host: string; readonly origin: string } | null
  /** What the description reads of each ticket: whether it is still open on GitHub, and what it cost. Null is unknown. */
  facts(
    project: string,
    tickets: readonly string[],
  ): Effect.Effect<
    readonly {
      readonly ticket: string
      readonly open: boolean | null
      readonly spend: number | null
      /** What its landing pass's `build` recorded about acceptance (#1658); `'unread'` where that could not be read. Absent: nothing known. */
      readonly acceptance?: readonly AcceptanceNotPassed[] | null | 'unread'
      /** The lines its cases agent changed in fix rounds (#1714); `'unread'` where that could not be read. */
      readonly amended?: DescribedTicket['amended']
      /** Each sentence of its cases and the step it was translated to; `'unread'` where that could not be read. */
      readonly translated?: DescribedTicket['translated']
      /** The cases path its pass recorded (`<folder>/cases.md`, `{{issue}}` unexpanded); null or absent: none was recorded. */
      readonly casesAt?: string | null
    }[]
  >
  /**
   * The merge lane. **The conductor's own** (`landingLane`) by default and never a second one: a lane of its own would
   * order the push against nothing, and a pr-fix landing (#1341) and this push are the PR branch's two writers.
   */
  readonly lane?: LandingLane
  /**
   * `git merge --no-ff` of `theirs` into `at` in a throwaway worktree of the mirror (`pr-sync-…` / `pr-back-…`, never
   * `integrator-…`): the merge commit, the unmerged paths, or git's text. Pushes nothing and never fails.
   */
  merge(
    project: string,
    options: { name: string; at: string; theirs: string; message: string },
  ): Effect.Effect<MergeInWorktreeResult>
  /** Removes every `pr-sync-*` and `pr-back-*` worktree of the project: none can be live when a step starts. */
  sweep(project: string): Effect.Effect<void>
  /**
   * The recipe's `build` at one commit: one base check per `run:` action, as a pass asks (`baseCheckQuestion`).
   * `base` is the PR branch, never `branch.personal`: the answer is recorded on `int-{project}-{base}`, whose newest
   * `BaseChecked` is read as the state of that branch.
   */
  build(project: string, options: { sha: string; base: string; checkId: string }): Effect.Effect<PrBuildAnswer, Error>
  /** Where `branch` is checked out in a local remote, or null — a push to that branch is refused by git. */
  checkedOut(project: string, branch: string): Effect.Effect<string | null, Error>
  /** The projects to look at on a start. */
  projects(): Effect.Effect<readonly string[], Error>
  /**
   * What an agent needs to resolve a PR's conflict (#1313). **Absent means no agent can**: a conflicting sync then waits on
   * the person as it did before, and a conflicting merge back is `PrMergeBackFailed { why: 'conflict' }`.
   */
  readonly resolver?: ConflictResolver
  /**
   * The `pr:` agent's run, with no tools (#1318). **Absent means no summary is written**: `summary` and `topup` answer `done`
   * and append nothing, and the description is the generated one under the first ticket's title.
   */
  readonly summarizer?: PrSummarizer
  readonly log?: (line: string) => void
  /** How long the freeze waits between looks at a landing still in flight (default 1s); 0 in a test. */
  readonly landingWaitMs?: number
}

/** One agent run outside any attempt: what is dispatched, and what is handed back. */
export interface PrDispatch {
  readonly runtime: RuntimeId
  readonly model?: string
  readonly cwd: string
  readonly prompt: string
  readonly runId: string
  /** The runtime's own flags (`--max-turns`, a wall clock, `--max-budget-usd`): a PR round has no hook to enforce them. */
  readonly limits: { readonly turns?: number; readonly wallMs: number; readonly usd?: number }
}

export interface PrDispatched {
  readonly turns: number
  readonly durationMs: number
  readonly costUsd: number | null
  readonly usage?: Usage
  readonly text: string | null
  readonly failure: { readonly kind: string; readonly detail: string } | null
}

export interface ConflictResolver {
  /** `git merge --no-commit --no-ff` stood up in a `pr-sync-…` / `pr-back-…` worktree, markers left. Never aborts or releases. */
  standMerge(project: string, options: { name: string; at: string; theirs: string }): Effect.Effect<StandMergeResult>
  /** A worktree detached at `at`, nothing merged: a clean merge that built red, for an agent to amend (#1352). Never released. */
  standCommit(project: string, options: { name: string; at: string }): Effect.Effect<StandMergeResult>
  /** Runs `git` in a directory other than the mirror: a round's worktree. A non-zero exit is an answer. */
  gitIn(cwd: string, args: readonly string[]): Effect.Effect<PrGitAnswer, Error>
  /** One run of an agent. **Not bounded like a read**: its limit is the recipe's `run.wall`. */
  dispatch(project: string, request: PrDispatch): Effect.Effect<PrDispatched, Error>
  /** The runtime's `--version`, or null where it could not be asked (#929). */
  runtimeVersion(project: string, runtime: RuntimeId): Effect.Effect<string | null>
  /** A ticket's body as claimed, or the reason it could not be read. */
  ticketBody(project: string, ticket: string): Effect.Effect<string, Error>
  /** The sentence for a lock that stops new work on the project (0126 §6), or null when none does. */
  locked(project: string): Effect.Effect<string | null>
}

/** What a build of a commit came to: green, the first run that failed, or why it could not be told. */
export type PrBuildAnswer =
  | { readonly kind: 'green' }
  | { readonly kind: 'red'; readonly command: string; readonly evidence: string }
  | { readonly kind: 'unknown'; readonly why: string }

/**
 * How many times the freeze looks again at a landing in flight before it gives up. The request stays `requested`, and
 * what ends that landing — a `TicketLanded`, `TicketReleased` or `TicketClosed` — is in `PR_EVENTS`, so it is served again.
 */
const LANDING_LOOKS = 120

/**
 * The event that proves a step, appended **in place of** `PrStepDone` — one append, so a kill between two cannot leave
 * a step recorded done without the fact that shows it. The reducer folds each into the PR's `steps`.
 */
export type PrRecord = (project: string, n: number, store: EventStore) => Effect.Effect<unknown, Error>

/** What a step answers. `again` records nothing: the next serve runs it again. */
export type StepAnswer =
  | { readonly kind: 'done'; readonly headSha: string; readonly record?: PrRecord; readonly main?: string }
  | {
      readonly kind: 'wait'
      readonly reason: PayloadOf<'PrWaiting'>['reason']
      readonly detail: string
      readonly headSha: string
      /** What a conflict the agent did not resolve came to (#1313), for the person who must. */
      readonly conflict?: ConflictEnd
    }
  | { readonly kind: 'again' }
  /** An earlier step's work is gone: In progress starts again from its first step. */
  | { readonly kind: 'restart' }
  /** The head conflicts with `main` (#1768): recorded, and In progress starts again from the sync. */
  | {
      readonly kind: 'conflicted'
      readonly mainCommit: string
      readonly head: string
      readonly paths: readonly string[]
    }

export interface PrStep {
  readonly name: string
  /** A step must be safe to run twice: a kill leaves it unrecorded and it runs again. */
  run(context: { project: string; n: number; state: PrState; ports: PrPorts }): Effect.Effect<StepAnswer, Error>
}

export const inProgressStepNames = (steps: readonly PrStep[] = IN_PROGRESS_STEPS): readonly string[] =>
  steps.map((s) => s.name)

/** One PR is served at a time per project: the start-up resume and a live request can arrive together. */
const permits = new Map<string, Semaphore.Semaphore>()
const permitOf = (project: string): Semaphore.Semaphore => {
  const held = permits.get(project)
  if (held !== undefined) return held
  const made = Semaphore.makeUnsafe(1)
  permits.set(project, made)
  return made
}

/** Where a PR is pushed to: `github` where the recipe names no remote of its own, `none` for any other (0130 §5). */
/**
 * The `ci-timeout` sentence (#1730). A required check that never reported is named as such, and never called slow;
 * with nothing missing it is the sentence it always was.
 */
export const ciTimeoutDetail = (
  sha7: string,
  verdict: { readonly missing: readonly string[]; readonly pending: readonly string[] },
  runsUrl: string | null,
): string => {
  if (verdict.missing.length === 0) return `the checks on ${sha7} did not finish within the recipe's timeout`
  const running =
    verdict.pending.length === 0 ? '' : `; still running past the recipe's timeout: ${verdict.pending.join(', ')}`
  const link = runsUrl === null ? '' : ` — see the runs: ${runsUrl}`
  return `required checks never reported on ${sha7}: ${verdict.missing.join(', ')}${running}${link}`
}

export const prHostOf = (recipe: Recipe): 'github' | 'none' => (remoteOf(recipe) === null ? 'github' : 'none')

const PUSHING_PRS = (state: PrState) => ({
  prBranch: state.prBranch,
  target: state.target ?? state.frozenSha,
})

type Turn = StepAnswer | { readonly kind: 'failed'; readonly error: Error }

/**
 * **The only push of a PR branch**, never forced, in the branch's lane turn. Every read is inside the turn. It looks
 * first: a branch at `target` is recorded `existing` and nothing is pushed; one at the last commit Lingtai pushed is
 * fast-forwarded when `target` descends from it; a branch others pushed to after `outside` looked (it descends from the
 * last push) answers `restart`, so the walk goes round and `outside` merges it (#1353) — a moved head is never waited on;
 * a last push no longer in the branch's history (a force-push), or a branch gone, is for a person (`branch-moved`); and a
 * `target` that does not descend from the last push is a pr-fix landing that went first — nothing is appended and the
 * newer pass through In progress starts again.
 */
const pushStep: PrStep = {
  name: 'push',
  run: ({ project, n, ports }) =>
    Effect.gen(function* () {
      const initial = yield* readPr(project, n, ports.store)
      if (initial === null || initial.prBranch === null) return { kind: 'again' } as StepAnswer
      const prBranch = initial.prBranch
      const ref = `refs/heads/${prBranch}`

      const turn = Effect.gen(function* () {
        // Re-read inside the turn: a pr-fix landing that held the lane may have moved the target and the last push.
        const state = yield* readPr(project, n, ports.store)
        if (state === null || state.status !== 'in-progress' || state.prBranch !== prBranch) {
          return { kind: 'again' } as StepAnswer
        }
        const { target } = PUSHING_PRS(state)
        if (target === null) return { kind: 'again' } as StepAnswer
        // Recorded **inside** the lane's turn: once the lane is released a pr-fix pass may move the target, and a
        // record that came after would say this push proved that pass's.
        const pushed = (found: 'pushed' | 'existing') =>
          recordPrPushed(project, n, { headSha: target, found }, ports.store).pipe(
            // `PrPushed` names the target now, and the remote holds it: the ref that kept an unpushed merge has nothing left to keep.
            Effect.andThen(dropRef(ports, project, targetRef(n))),
            Effect.as<StepAnswer>({ kind: 'done', headSha: target, record: () => Effect.void }),
          )
        const moved = (at: string | null): StepAnswer => ({
          kind: 'wait',
          reason: 'branch-moved',
          detail:
            at === null
              ? `${prBranch} was pushed (${state.lastPushed?.slice(0, 7)}) and is no longer on the remote; target is ${target.slice(0, 7)}`
              : `${prBranch} is at ${at.slice(0, 7)}, which Lingtai did not push; target is ${target.slice(0, 7)}`,
          headSha: target,
        })

        const at = yield* remoteSha(ports, project, ref)
        if (at === target) return yield* pushed('existing')
        if (at === null && state.lastPushed !== null) return moved(null)
        // Before the first push the frozen commit is what the sync accepted on the remote; the target descends from it.
        if (at !== null && at !== state.lastPushed && !(state.lastPushed === null && at === state.frozenSha)) {
          // Others' commits on top of the last push are `outside`'s to merge: the walk goes round and never waits (#1353).
          // What is not on top of it — a force-push — is a person's.
          const base = state.lastPushed ?? state.frozenSha
          if (base === null) return moved(at)
          // `ls-remote` names a commit and does not bring it: fetched first, so a commit pushed after the mirror's last fetch is asked about.
          const prRef = fetchedRef(n, 'pr')
          const verdict = yield* Effect.gen(function* () {
            yield* fetchInto(ports, project, [[ref, prRef]])
            const rev = ['rev-parse', '--verify', '--quiet', `${prRef}^{commit}`] as const
            const got = yield* ports.git(project, rev)
            const head = got.stdout.trim()
            if (got.code !== 0 || head === '') return yield* Effect.fail(new Error(gitSaid(rev, got)))
            const onTop = ['merge-base', '--is-ancestor', base, head] as const
            const holds = yield* ports.git(project, onTop)
            if (holds.code === 1) return 'moved' as const
            if (holds.code !== 0) return yield* Effect.fail(new Error(gitSaid(onTop, holds)))
            // A remote `outside` has merged is under the target, and is fast-forwarded; one it has not seen is not.
            const merged = ['merge-base', '--is-ancestor', head, target] as const
            const seen = yield* ports.git(project, merged)
            if (seen.code === 1) return 'restart' as const
            if (seen.code !== 0) return yield* Effect.fail(new Error(gitSaid(merged, seen)))
            return 'merged' as const
          }).pipe(Effect.ensuring(dropRef(ports, project, prRef)))
          if (verdict === 'moved') return moved(at)
          if (verdict === 'restart') return { kind: 'restart' } as StepAnswer
        }

        // The commit has to be in the mirror to be pushed from it; a re-cloned mirror loses it, and the walk is run again.
        // git exits 1 or 128 for an object it does not have; the steps that made it are done again.
        const have = yield* ports.git(project, ['cat-file', '-e', `${target}^{commit}`])
        if (have.code === 1 || have.code === 128) return { kind: 'restart' } as StepAnswer
        if (have.code !== 0) return yield* Effect.fail(new Error(gitSaid(['cat-file', '-e', target], have)))
        if (at !== null) {
          const ask = ['merge-base', '--is-ancestor', at, target] as const
          const descends = yield* ports.git(project, ask)
          if (descends.code === 1) return { kind: 'again' } as StepAnswer
          if (descends.code !== 0) return yield* Effect.fail(new Error(gitSaid(ask, descends)))
        }

        // The refspec is built from `prBranch` alone: nothing here can name `branch.main` (0130 §7).
        const push = ['push', 'origin', `${target}:${ref}`] as const
        const answer = yield* ports.remote(project, push)
        if (answer.code === 0) return yield* pushed('pushed')
        // A lost push is one look, never a second blind push (#1125): the branch at `target` is the push having landed.
        const after = yield* remoteSha(ports, project, ref)
        if (after === target) return yield* pushed('pushed')
        return yield* Effect.fail(new Error(gitSaid(push, answer)))
      })

      const answer: Turn = yield* (ports.lane ?? landingLane).through(
        integrationStream(project, prBranch),
        { pr: prStream(project, n) },
        // A step that waits behind a pass appends nothing and is drawn as running.
        { onWait: () => Effect.void },
        turn.pipe(Effect.catch((error: Error) => Effect.succeed<Turn>({ kind: 'failed', error }))),
      )
      if (answer.kind === 'failed') return yield* Effect.fail(answer.error)
      return answer
    }),
}

/** A GitHub failure that is not the person's: no answer, a server error, or a rate limit. The step is run again. */
const notThePersons = (err: GitHubFailed): boolean =>
  err.status === 0 || err.status >= 500 || err.status === 429 || err.ratelimitRemaining === 0 || err.retryAfter !== null

/** What a PR is described as: the facts read for its tickets, and the pure rendering of them. */
export const describePr = (
  ports: PrPorts,
  project: string,
  n: number,
): Effect.Effect<{ title: string; body: string }, Error> =>
  describeRead(ports, project, n).pipe(Effect.map(({ title, body }) => ({ title, body })))

/**
 * The translation a ticket's cases have **in the commit the PR holds** (0132 §8), not the last one a visit logged: a
 * person may have edited the cases and run `verify run` since. **Only the entries the commit's own `cases.md` has a
 * sentence for** (`currentEntries`): the file is a person's and is never pruned, so it may hold an entry for a sentence
 * since edited away, which `build` does not run and the PR must not show as what was tested. `casesAt` is the folder the
 * ticket's pass recorded, not today's recipe's. Null where the commit has no `cases.steps.json` or no `cases.md` beside
 * it (person-written cases with none); `'unread'` where git or either file cannot be read.
 */
const committedTranslation = (
  ports: PrPorts,
  project: string,
  ref: string,
  casesAt: string,
  ticket: string,
): Effect.Effect<DescribedTicket['translated']> =>
  Effect.gen(function* () {
    const placed = thePathForThisTicket(casesAt, ticket)
    if ('escapes' in placed) return 'unread' as const
    const read = (path: string) =>
      Effect.gen(function* () {
        const listed = yield* ports.git(project, ['ls-tree', '--name-only', ref, '--', path])
        if (listed.code !== 0) return 'unread' as const
        if (listed.stdout.trim() === '') return null
        const shown = yield* ports.git(project, ['show', `${ref}:${path}`])
        return shown.code === 0 ? shown.stdout : ('unread' as const)
      })
    const steps = yield* read(stepsPathBeside(placed.path))
    if (steps === 'unread') return 'unread' as const
    if (steps === null) return null
    const cases = yield* read(placed.path)
    if (cases === 'unread') return 'unread' as const
    if (cases === null) return null
    const current = currentEntries(cases, steps)
    if (current === null) return 'unread' as const
    return current.length === 0
      ? null
      : current.flatMap((e) => stepsOf(e).map((step) => ({ sentence: e.sentence, step })))
  }).pipe(Effect.orElseSucceed(() => 'unread' as const))

/**
 * `describePr` and whether every fact it needed was read. **A description with an unread fact in it is for a person to
 * see and is never taken as what the PR should say** (#1658): it is not recorded as pushed, so the next serve reads again.
 */
const describeRead = (
  ports: PrPorts,
  project: string,
  n: number,
): Effect.Effect<{ title: string; body: string; unread: boolean }, Error> =>
  Effect.gen(function* () {
    const state = yield* readPr(project, n, ports.store)
    const tickets = state?.tickets ?? []
    const facts = yield* ports.facts(
      project,
      tickets.map((t) => t.ticket),
    )
    const recipe = yield* ports.recipe(project)
    // The translation is read off the commit the PR holds; the log's last record stands only where there is none yet.
    const ref = state?.target ?? state?.frozenSha ?? null
    const committed = new Map<string, DescribedTicket['translated']>()
    if (ref !== null) {
      for (const t of tickets) {
        // The folder the ticket's own pass recorded (#1722), which is where `build` read the cases; the live recipe's
        // is only for a pass that recorded none, and a recipe edited since must not point the PR at another file.
        const casesAt = facts.find((f) => f.ticket === t.ticket)?.casesAt ?? casesPathOf(recipe)
        committed.set(t.ticket, yield* committedTranslation(ports, project, ref, casesAt, t.ticket))
      }
    }
    const translatedOf = (ticket: string, logged: DescribedTicket['translated']): DescribedTicket['translated'] =>
      committed.has(ticket) ? committed.get(ticket)! : (logged ?? null)
    const unread = facts.some(
      (f) => f.acceptance === 'unread' || f.amended === 'unread' || translatedOf(f.ticket, f.translated) === 'unread',
    )
    const described = prDescription({
      title: state?.summary?.title ?? null,
      summary: state?.summary?.text ?? null,
      ticketsAreIssues: ticketSourceOf(recipe) === 'github',
      board: ports.board?.() ?? null,
      tickets: tickets.map((t) => {
        const read = facts.find((f) => f.ticket === t.ticket)
        return {
          ...t,
          open: read?.open ?? null,
          acceptance: read?.acceptance ?? null,
          amended: read?.amended ?? null,
          translated: translatedOf(t.ticket, read?.translated),
        }
      }),
    })
    return { ...described, unread }
  })

/** What names a description: the hash of the title and the body, so one that has not changed is not pushed again. */
export const descriptionHash = (described: { title: string; body: string }): string =>
  createHash('sha256').update(`${described.title}\n${described.body}`, 'utf8').digest('hex')

/** Whether the board's address is readable here, so a description may differ from the last push with nothing owed. */
const boardKnown = (ports: PrPorts): boolean => (ports.board?.() ?? null) !== null

/**
 * **The only push of a PR's description** (#1318): the title and body regenerated from the log — the summary, the tickets,
 * `Closes #…` — and put on the code host when they differ from what was last pushed. Run at the end of every serve, so one
 * function answers the top-up, a locked or failed run (the description goes with no new summary), a person's edit at any
 * status, and a daemon that died between the record and the push. `PrDescriptionPushed` is appended **even when nothing
 * changed**, so what was owed is settled; a push that failed appends nothing and is made again at the next serve.
 */
export const pushDescription = (ports: PrPorts, project: string, n: number): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const state = yield* readPr(project, n, ports.store)
    if (state === null || !isOpen(state) || state.host === null) return
    // Not owed, a description is still read again where the board has an address: a `board.host` changed since the last
    // push moves the screenshot links with no event in the log (#1676). Unchanged, nothing is pushed or recorded.
    const owed = state.descriptionOwed
    if (!owed && !boardKnown(ports)) return
    const recipe = yield* ports.recipe(project)
    // On a remote that is not GitHub there is nothing to push to: `lingtai pr` prints the description.
    if (prHostOf(recipe) !== 'github') return
    const described = yield* describeRead(ports, project, n)
    if (described.unread) {
      if (!owed) return
      ports.log?.(
        `pr ${project} PR #${state.host.number}: a ticket's acceptance could not be read; the description is owed still`,
      )
      return
    }
    const hash = descriptionHash(described)
    if (!owed && hash === state.descriptionPushed) return
    if (hash !== state.descriptionPushed) {
      const github = yield* ports.github(project)
      const number = state.host.number
      const pushed = yield* github.updatePull(number, described).pipe(
        Effect.as(true),
        Effect.catch((err: unknown) => {
          if (err instanceof GitHubFailed && notThePersons(err)) {
            ports.log?.(
              `pr ${project} PR #${number}: the description was not pushed (${err.message}); it is ${owed ? 'owed still' : 'made again at the next serve'}`,
            )
            return Effect.succeed(false)
          }
          return Effect.fail(asError(err))
        }),
      )
      if (!pushed) return
    }
    // Acknowledges what was rendered, not what the log holds now: a summary change after `state` is still owed.
    yield* recordPrDescriptionPushed(project, n, { bodyHash: hash, basedOn: state.version }, ports.store)
  })

/**
 * Opens the PR on GitHub as a **draft** (so the project's own `pull_request` workflows run on it), looking first by
 * `head` so a restart opens no second one. On another remote there is nothing to open: the PR is In review, unfollowed.
 */
const openStep: PrStep = {
  name: 'open',
  run: ({ project, n, state, ports }) =>
    Effect.gen(function* () {
      const target = state.target ?? state.frozenSha
      const prBranch = state.prBranch
      if (target === null || prBranch === null) return { kind: 'again' } as StepAnswer
      const recipe = yield* ports.recipe(project)
      if (prHostOf(recipe) === 'none') {
        return {
          kind: 'done',
          headSha: target,
          record: (project, n, store) => recordPrOpened(project, n, { host: 'none', number: null, url: null }, store),
        } as StepAnswer
      }
      const existing = (
        found: 'opened' | 'existing',
        pull: { number: number; nodeId: string; url: string },
        described?: { title: string; body: string },
      ) =>
        ({
          kind: 'done',
          headSha: target,
          record: (project, n, store) =>
            recordPrDraftOpened(
              project,
              n,
              { number: pull.number, nodeId: pull.nodeId, url: pull.url, found },
              store,
            ).pipe(
              // The body it opened with is what the code host holds: nothing is owed a push until the log says otherwise.
              Effect.andThen(
                described === undefined
                  ? Effect.void
                  : recordPrDescriptionPushed(
                      project,
                      n,
                      { bodyHash: descriptionHash(described), basedOn: state.version },
                      store,
                    ),
              ),
            ),
        }) as StepAnswer
      // A PR opened on an earlier pass through In progress is answered from the state.
      if (state.host !== null) return existing('existing', state.host)

      const github = yield* ports.github(project)
      const found = yield* github.findOpenPull(prBranch).pipe(
        Effect.map(
          (pulls): StepAnswer | { readonly pulls: readonly { number: number; nodeId: string; url: string }[] } =>
            pulls.length === 1 ? { pulls } : pulls.length === 0 ? { pulls: [] } : severalOpen(pulls, target),
        ),
        Effect.catch((err: unknown) =>
          err instanceof GitHubFailed && notThePersons(err)
            ? Effect.succeed({ kind: 'again' } as StepAnswer)
            : Effect.fail(asError(err)),
        ),
      )
      if ('kind' in found) return found
      if (found.pulls[0] !== undefined) return existing('existing', found.pulls[0])

      const described = yield* describeRead(ports, project, n)
      // A body with an unread fact in it is not what the PR should open with: try again at the next serve (#1658).
      if (described.unread) return { kind: 'again' } as StepAnswer
      const opened = yield* github
        .openDraftPull({ title: described.title, head: prBranch, base: recipe.branch.main, body: described.body })
        .pipe(
          Effect.map((pull) => existing('opened', pull, described)),
          Effect.catch((err: unknown): Effect.Effect<StepAnswer, Error> => {
            if (err instanceof GitHubFailed && err.status === 422 && /draft/i.test(err.detail)) {
              return Effect.succeed({
                kind: 'wait',
                reason: 'draft-unsupported',
                detail: `${err.detail} — this repository's plan has no draft pull requests, and Lingtai never asks for review before CI`,
                headSha: target,
              })
            }
            if (err instanceof GitHubFailed && notThePersons(err)) return Effect.succeed({ kind: 'again' })
            return Effect.fail(asError(err))
          }),
        )
      return opened
    }),
}

const severalOpen = (pulls: readonly { number: number; url: string }[], target: string): StepAnswer => ({
  kind: 'wait',
  reason: 'several-open',
  detail: `more than one pull request is open from the PR branch: ${pulls.map((p) => `#${p.number} ${p.url}`).join(', ')}`,
  headSha: target,
})

/** How a failing check is named in a wait: its name, how it ended, and where to open it. */
const failingLine = (f: { name: string; state: string; url: string }): string =>
  `${f.name} (${f.state})${f.url === '' ? '' : ` ${f.url}`}`

const checkKey = (c: { name: string; state: string; url: string }): string => JSON.stringify([c.name, c.state, c.url])

/** `failing` is matched by name, state and link together: two checks may share a name and only one of them failed. */
const isFailing = (c: CiCheck, failing: readonly { name: string; state: string; url: string }[] | undefined): boolean =>
  failing?.some((f) => checkKey(f) === checkKey(c)) === true

const checkRows = (checks: readonly CiCheck[], failing?: readonly { name: string; state: string; url: string }[]) =>
  checks.map((c) => ({
    name: c.name,
    state: c.state,
    url: c.url,
    ...(isFailing(c, failing) ? { failing: true } : {}),
    ...(c.artifacts !== undefined && c.artifacts.length > 0 ? { artifacts: [...c.artifacts] } : {}),
  }))

/** What reading the failing checks of a red head may cost (0131 §6 item 2): each check, and all of them together. */
const READ_EACH_MS = 60_000
const READ_ALL_MS = 180_000
/** More failing checks than this are recorded unread rather than read. */
const READ_AT_MOST = 20

/**
 * Reads why each failing check failed, once, bounded: a check is a failure, or an `unread` reason as a value, never an
 * absent row. A read that fails is that check's reason and never the step's failure; defects are not caught.
 */
const readFailures = (
  failing: readonly CiCheck[],
  failureOf: ((check: CiCheck) => Effect.Effect<CiFailure | null, Error>) | undefined,
) =>
  Effect.gen(function* () {
    const deadline = (yield* Clock.currentTimeMillis) + READ_ALL_MS
    const rows: PayloadOf<'PrCiFailureRead'>['checks'][number][] = []
    for (const [i, c] of failing.entries()) {
      const at = { name: c.name, url: c.url }
      if (failureOf === undefined) {
        rows.push({ ...at, unread: 'this CI cannot read its logs' })
        continue
      }
      if (i >= READ_AT_MOST) {
        rows.push({ ...at, unread: 'not read: more than 20 failing checks' })
        continue
      }
      const remaining = deadline - (yield* Clock.currentTimeMillis)
      if (remaining <= 0) {
        rows.push({ ...at, unread: TIME_RAN_OUT })
        continue
      }
      const result = yield* Effect.result(
        failureOf(c).pipe(
          Effect.timeoutOrElse({
            duration: Math.min(READ_EACH_MS, remaining),
            orElse: () => Effect.succeed(TIMED_OUT),
          }),
        ),
      )
      if (Result.isFailure(result)) {
        const message = asError(result.failure).message
        rows.push({ ...at, unread: message === '' ? 'the read failed' : message })
      } else if (result.success === TIMED_OUT) rows.push({ ...at, unread: TIME_RAN_OUT })
      else if (result.success === null || result.success.excerpt === '')
        rows.push({ ...at, unread: 'no log for this check' })
      else rows.push({ ...at, failure: { ...result.success, annotations: [...result.success.annotations] } })
    }
    return rows
  })

const TIME_RAN_OUT = 'not read: the time for reading ran out'
const TIMED_OUT = Symbol('timed out')

/** The marker a pr-fix's body ends with: `splitMarker`'s shape, naming the PR and the head it was opened for. */
export const prFixMarker = (n: number, headSha: string): string => `<!-- lingtai:pr-fix pr=${n} head=${headSha} -->`

/** Clocks disagree between this machine and GitHub's; the same hour `split-ticket.ts` allows. */
const FIX_SKEW_MS = 60 * 60_000

/**
 * **A red that survived the re-run opens one `lingtai:pr-fix` ticket for the head** (0131 §6 items 3 and 4), carrying the
 * failure that was read. Answers the words to add to the `ci-red` wait's detail: empty when a ticket exists or was opened,
 * and the reason when none can be (a project without GitHub issues, a log that could not be read). A look or a create that
 * *failed* answers `{ retry }` instead: the step puts it in the `ci-red` wait's detail, and *Check again* walks `ci`
 * and lands here again. It never fails.
 *
 * **Once per head**: `PrFixOpening` is recorded before anything is created and `PrFixOpened` after; from the create to the
 * append nothing can interrupt, since a create already sent cannot be taken back. A restart between the two finds the
 * issue by its marker among those opened since the intent, and a create that failed is looked for the same way, because a
 * timed-out create is not proof of absence.
 */
const openPrFix = (input: {
  project: string
  n: number
  target: string
  recipe: Recipe
  github: GitHub
  ports: PrPorts
  detail: string
}): Effect.Effect<string | { retry: string }> =>
  Effect.gen(function* () {
    const { project, n, target, recipe, github, ports } = input
    // A project whose tickets are not GitHub issues has nothing to open one in: the board's button gives it a command.
    if (ticketSourceOf(recipe) !== 'github') return " — no pr-fix opened: this project's tickets are not GitHub issues"
    const state = yield* readPr(project, n, ports.store)
    if (state === null || state.failureRead?.headSha !== target) return ''
    // Two were opened already: a third red head waits on the person. Nothing is appended and nothing is sent.
    if (prFixLimitReached(state, target)) return ` — no pr-fix opened: ${prFixLimitSentence(state)}`
    const unread = state.failureRead.checks.flatMap((c) => ('unread' in c ? [`${c.name}: ${c.unread}`] : []))
    if (unread.length > 0) return ` — no pr-fix opened: ${unread.join('; ')}`
    if (state.prFixes[target]?.issue != null) return ''

    const marker = prFixMarker(n, target)
    // The page's own draft, given the wait this step is about to record: it writes the Problem row and the failing checks
    // only for a PR that is waiting on `ci-red` for this head.
    const wait = { step: 'ci', reason: 'ci-red', detail: input.detail, headSha: target } as NonNullable<PrState['wait']>
    const draft = prFixDraft(prName(state, prHostOf(recipe)), { ...state, status: 'waiting', wait }, FIRST_TIER, {
      failure: state.failureRead,
      marker,
    })
    const body = draft.body(draft.checks.length, 0)
    const assignee = assigneeTakenFor(recipe)

    const open = Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const failedAt = (step: 'look' | 'create') => (error: unknown) => ({ step, error })
        yield* recordPrFixOpening(project, n, { headSha: target, marker }, ports.store).pipe(
          Effect.mapError(failedAt('create')),
        )
        const intent = (yield* readPr(project, n, ports.store).pipe(Effect.mapError(failedAt('create'))))?.prFixes[
          target
        ]
        // A refused intent (the PR closed, or its head moved, since the read above) leaves nothing to find the issue by.
        if (intent === undefined)
          return yield* Effect.fail({
            step: 'create',
            error: new Error('the PR is no longer being followed on this head'),
          })
        const since = new Date((intent?.at ?? new Date(yield* Clock.currentTimeMillis)).getTime() - FIX_SKEW_MS)
        const look = (): Effect.Effect<number | null, unknown> =>
          github
            .listIssuesSince(since)
            .pipe(
              Effect.map(
                (listed) =>
                  listed.filter((i) => i.body.includes(marker)).sort((a, b) => a.number - b.number)[0]?.number ?? null,
              ),
            )
        // Nothing is sent yet, so a read that hangs may still be interrupted.
        let issue = yield* restore(look()).pipe(Effect.mapError(failedAt('look')))
        if (issue === null) {
          const created = yield* Effect.result(
            github.createIssue({
              title: draft.title,
              body,
              labels: [PR_FIX_LABEL],
              ...(assignee === null ? {} : { assignees: [assignee] }),
            }),
          )
          if (Result.isSuccess(created)) issue = created.success.number
          else {
            // A timed-out create is not proof of absence: look by marker before failing.
            const again = yield* Effect.result(look())
            issue = Result.isSuccess(again) ? again.success : null
            if (issue === null) return yield* Effect.fail({ step: 'create', error: created.failure })
          }
        }
        yield* recordPrFixOpened(project, n, { headSha: target, issue }, ports.store).pipe(
          Effect.mapError(failedAt('create')),
        )
        // A refusal here would leave the issue unrecorded and unreconciled: the marker lookup on Check again finds it.
        const recorded = (yield* readPr(project, n, ports.store).pipe(Effect.mapError(failedAt('create'))))?.prFixes[
          target
        ]?.issue
        if (recorded == null)
          return yield* Effect.fail({
            step: 'create',
            error: new Error(`issue #${issue} was created and not recorded`),
          })
      }),
    )
    yield* open
    return ''
  }).pipe(
    Effect.catch((failed: unknown) => {
      const said = (step: 'look' | 'create' | undefined, error: unknown) =>
        `${step === 'look' ? 'could not look for an existing pr-fix' : 'could not open the pr-fix'}: ${asError(error).message}`
      return Effect.succeed({
        retry:
          typeof failed === 'object' && failed !== null && 'step' in failed && 'error' in failed
            ? said((failed as { step: 'look' | 'create' }).step, (failed as { error: unknown }).error)
            : said(undefined, failed),
      })
    }),
  )

/**
 * Reads the project's CI on the PR's head and decides **nothing itself**: `ciVerdict` does (#1339). It runs each time the
 * PR is served — the sweep's `resume` serves every PR In progress on its timer — and answers `again` while the checks
 * run, so there is one append path and one fence (`walkPr`'s target check). A read that fails appends nothing and is
 * read again; a missing permission is `PermissionDenied`, which `walkPr` turns into a wait `denied`.
 * A red head's failing checks are re-run once through the provider first (0131 §6); a red that stays red, a refused
 * re-run and a head with nothing to re-run wait on *check again* (`lingtai pr retry`, #1314).
 */
const ciStep: PrStep = {
  name: 'ci',
  run: ({ project, n, state, ports }) =>
    Effect.gen(function* () {
      if (state.prBranch === null || state.host === null) return { kind: 'again' } as StepAnswer
      const recipe = yield* ports.recipe(project)
      const settings = ciOf(recipe)
      if (ports.ci === undefined && settings.provider !== 'none') return { kind: 'again' } as StepAnswer
      // The head is the pull request's own *now*: the branch is shared, so it moves (a suggestion, *Update branch*, a push).
      const github = yield* ports.github(project)
      const pull = yield* github
        .getPull(state.host.number)
        .pipe(
          Effect.catch((err: unknown) =>
            err instanceof GitHubFailed && !(err instanceof PermissionDenied) && notThePersons(err)
              ? Effect.succeed(null)
              : Effect.fail(asError(err)),
          ),
        )
      if (pull === null) return { kind: 'again' } as StepAnswer
      // No CI verdict is recorded for a PR that is closed or merged: the sweep records that.
      if (pull.state !== 'open' || pull.merged) return { kind: 'again' } as StepAnswer
      const target = pull.headSha
      // A head that conflicts with `main` gets no checks from GitHub, so it would wait on CI that never starts (#1768):
      // asked of git before the verdict, and before `PrCiFollowing` resets the clock for a head about to be replaced. A
      // failed read is neither a conflict nor the absence of one: the next serve asks again.
      const probed = yield* Effect.result(mainConflict(ports, project, n, state))
      if (Result.isFailure(probed)) {
        if (probed.failure instanceof PermissionDenied) return yield* Effect.fail(probed.failure)
        ports.log?.(`pr ${project} #${n}: main conflict read failed: ${probed.failure.message}`)
        return { kind: 'again' } as StepAnswer
      }
      if (probed.success.kind === 'conflict') {
        return {
          kind: 'conflicted',
          mainCommit: probed.success.mainCommit,
          head: probed.success.head,
          paths: probed.success.paths,
        } as StepAnswer
      }
      // Recorded as the step's own event, so the verdict and every wait carry the head CI followed.
      yield* recordPrCiFollowing(project, n, { headSha: target }, ports.store)
      const skipped = (why: string): StepAnswer => ({
        kind: 'done',
        headSha: target,
        record: (project, n, store) => recordPrCiSkipped(project, n, { headSha: target, why }, store),
      })
      if (settings.provider === 'none') return skipped('the recipe says pr.ci.provider: none')
      if (ports.ci === undefined) return { kind: 'again' } as StepAnswer
      // Built over the step's own (bounded) GitHub, so no read the adapter makes outlives the walk's limit.
      const provider = yield* ports.ci(project, github)
      if (provider === null) return skipped('the recipe says pr.ci.provider: none')

      const head = {
        sha: target,
        branch: state.prBranch,
        ...(state.host === null ? {} : { pr: { number: state.host.number } }),
      }
      const hostNumber = state.host.number
      const read = Effect.gen(function* () {
        const ci = yield* CiProvider
        if (settings.provider === 'detect') {
          // The head GitHub reported may be one somebody else pushed: the mirror has it only once it is fetched.
          yield* ports.fetch(project)
        }
        if (settings.provider === 'detect' && (yield* ci.detect(head)) === 'none') {
          return skipped('no workflow runs on pull requests')
        }
        const { checks } = yield* ci.observe(target)
        // An `api` provider is started by Lingtai; an on-push one is started by the push, and `start` is a no-op.
        if (ci.capabilities.trigger === 'api' && checks.length === 0) yield* ci.start(head)
        const now = yield* Clock.currentTimeMillis
        const current = yield* readPr(project, n, ports.store)
        // The head's one re-run (0131 §6): a re-run that started something restarts the clock for this head, a refused one did not.
        const rerun = current?.ciReruns[target]
        const rerunAt = rerun !== undefined && rerun.refused === null ? rerun.at : undefined
        const verdict = ciVerdict({
          // `ciVerdict` anchors its timeout on the oldest counted `startedAt`, so a check that survives from before the re-run
          // must not carry an earlier start into the clock this head was given.
          checks:
            rerunAt === undefined
              ? checks
              : checks.map((c) =>
                  c.startedAt !== undefined && c.startedAt < rerunAt ? { ...c, startedAt: rerunAt } : c,
                ),
          required: settings.required,
          pushedAt: rerunAt ?? current?.pushedAt ?? new Date(now),
          now: new Date(now),
          timeoutMs: settings.timeoutMs,
        })
        // A verdict that waits on a person is about the head observed: if the head moved meanwhile, record nothing and
        // answer `again`, so the next sweep follows the new head.
        if (verdict.kind === 'red' || verdict.kind === 'none-started' || verdict.kind === 'timed-out') {
          const now = yield* github.getPull(hostNumber)
          if (now.headSha !== target) return { kind: 'again' } as StepAnswer
        }
        switch (verdict.kind) {
          case 'running':
            return { kind: 'again' } as StepAnswer
          case 'green':
            return {
              kind: 'done',
              headSha: target,
              record: (project, n, store) =>
                recordPrChecked(project, n, { headSha: target, verdict: 'green', checks: checkRows(checks) }, store),
            } as StepAnswer
          case 'red': {
            // Once per head the failing checks are re-run through the provider and followed on; **recorded before the
            // answer**, refused or not, so a sweep never re-runs (or retries a refused re-run) on the same head.
            let notRerun = rerun?.refused ?? null
            const names = new Set(verdict.failing.map((f) => f.name))
            const rerunnable = checks.filter((c) => c.id !== undefined && names.has(c.name))
            if (rerun === undefined && ci.capabilities.canRerun && ci.rerun !== undefined && rerunnable.length > 0) {
              const sent = [...new Set(rerunnable.map((c) => c.name))]
              const result = yield* Effect.result(ci.rerun(rerunnable))
              if (Result.isSuccess(result)) {
                yield* recordPrCiRerun(project, n, { headSha: target, checks: sent }, ports.store)
                return { kind: 'again' } as StepAnswer
              }
              notRerun = asError(result.failure).message
              yield* recordPrCiRerun(project, n, { headSha: target, checks: sent, refused: notRerun }, ports.store)
            }
            // Once per head, **before the red is recorded and the wait answers**: the state's `failureRead` says it was read,
            // so a later sweep or a restart calls `failureOf` no more. The step never fails because a read did.
            if (current?.failureRead?.headSha !== target) {
              const failingChecks = checks.filter((c) => isFailing(c, verdict.failing))
              const rows = yield* readFailures(failingChecks, ci.failureOf?.bind(ci))
              yield* recordPrCiFailureRead(project, n, { headSha: target, checks: rows }, ports.store)
            }
            // The verdict is recorded once per head; the wait that follows is `walkPr`'s own record.
            yield* recordPrChecked(
              project,
              n,
              {
                headSha: target,
                verdict: 'red',
                checks: checkRows(checks, verdict.failing),
              },
              ports.store,
            )
            const detail = `CI failed on ${target.slice(0, 7)}: ${verdict.failing.map(failingLine).join('; ')}${
              notRerun === null ? '' : ` — not re-run: ${notRerun}`
            }`
            // Here and not after the wait: a PR that waits is no longer walked, so *Check again* is what comes back to this.
            const opened = yield* openPrFix({ project, n, target, recipe, github, ports, detail })
            // A failed look or create still waits on `ci-red`, with the failure in the detail: a PR that is not waiting would
            // show In progress and offer nobody *Check again*, and a denied create would be retried on every sweep, in silence.
            // *Check again* (`lingtai pr retry`) walks `ci` again and lands here, where the recorded intent finds an issue
            // created meanwhile by its marker.
            if (typeof opened !== 'string')
              ports.log?.(`pr ${project} PR #${hostNumber}: ${opened.retry}; Check again tries once more`)
            const opening = typeof opened === 'string' ? opened : ` — no pr-fix opened, ${opened.retry}`
            return { kind: 'wait', reason: 'ci-red', detail: `${detail}${opening}`, headSha: target } as StepAnswer
          }
          case 'none-started':
            return {
              kind: 'wait',
              reason: 'ci-none-started',
              detail: `no check started on ${target.slice(0, 7)} within 30 minutes of the push`,
              headSha: target,
            } as StepAnswer
          case 'timed-out':
            return {
              kind: 'wait',
              reason: 'ci-timeout',
              detail: ciTimeoutDetail(target.slice(0, 7), verdict, ci.runsUrl?.(head) ?? null),
              headSha: target,
            } as StepAnswer
        }
      }).pipe(Effect.provideService(CiProvider, provider))
      return yield* read.pipe(
        Effect.catch((err: unknown): Effect.Effect<StepAnswer, Error> => {
          if (err instanceof PermissionDenied) return Effect.fail(err)
          // Any other failed read is no verdict: nothing is appended and the next sweep reads again.
          ports.log?.(`pr ${project} PR #${hostNumber}: the CI read failed: ${asError(err).message}`)
          return Effect.succeed({ kind: 'again' })
        }),
      )
    }),
}

/**
 * Marks the draft ready for review and records **In review** (`PrOpened`). It looks first (`getPull`): a pull request
 * already not a draft — marked by hand, or by a run that died before recording, or a pr-fix pass's, which is already
 * ready — is not marked again. A host `none` never reaches here: `openStep` appended `PrOpened` and the walk ended.
 */
const readyStep: PrStep = {
  name: 'ready',
  run: ({ project, state, ports }) =>
    Effect.gen(function* () {
      const followed = state.following
      if (followed === null || state.host === null) return { kind: 'again' } as StepAnswer
      const host = state.host
      const github = yield* ports.github(project)
      const pull = yield* github
        .getPull(host.number)
        .pipe(
          Effect.catch((err: unknown) =>
            err instanceof GitHubFailed && !(err instanceof PermissionDenied) && notThePersons(err)
              ? Effect.succeed(null)
              : Effect.fail(asError(err)),
          ),
        )
      if (pull === null) return { kind: 'again' } as StepAnswer
      // A closed or merged PR is not In review: record nothing, and the sweep records `PrClosed` or `PrMerged`.
      if (pull.state !== 'open' || pull.merged) return { kind: 'again' } as StepAnswer
      // A moved head is the ordinary case, never a wait: nothing is marked, and the walk goes back to `ci` on the new head.
      if (pull.headSha !== followed) {
        return {
          kind: 'done',
          headSha: followed,
          record: (project, n, store) => recordPrCiFollowing(project, n, { headSha: pull.headSha }, store),
        } as StepAnswer
      }
      // The gap between this look and the mutation is accepted: GitHub has no "mark ready only if the head is still X".
      if (pull.draft) yield* github.markReadyForReview(host.nodeId).pipe(Effect.mapError(asError))
      return {
        kind: 'done',
        headSha: followed,
        record: (project, n, store) =>
          recordPrOpened(project, n, { host: 'github' as const, number: host.number, url: host.url }, store),
      } as StepAnswer
    }),
}

/**
 * **In progress, as a fixed list.** `sync`, `build` (#1312), `outside` (#1353), `summary` (#1318), `push`, `open`, `ci` (#1339), `topup`
 * (#1318) and `ready`, in 0131 §2's order: the summary is written before the push so the draft opens with it, and
 * topped up after CI with each pr-fix that joined since.
 * Nothing else orders them, and the PR page draws its *What Lingtai did* rows from this list and the records.
 */
export const IN_PROGRESS_STEPS: readonly PrStep[] = [
  syncStep,
  buildStep,
  outsideStep,
  summaryStep,
  pushStep,
  openStep,
  ciStep,
  topupStep,
  readyStep,
]

/**
 * The freeze of a `requested` PR: `branch.personal` at one commit, and the tickets that commit holds. A read that
 * fails fails the effect and records nothing, so the freeze is served again; it is never *no tickets*.
 */
export const freezePr = (ports: PrPorts, project: string, n: number): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const refuse = (reason: PayloadOf<'PrSubmitRefused'>['reason'], detail: string) =>
      recordPrRefused(project, n, { reason, detail }, ports.store).pipe(Effect.asVoid)

    const recipe = yield* ports.recipe(project)
    if (modeOf(recipe) !== 'team') {
      return yield* refuse('solo', `${project} lands on ${recipe.branch.main} itself; there is no PR`)
    }
    const main = recipe.branch.main
    const personal = recipe.branch.personal ?? main

    // **Git and the log are read together or not at all.** A landing pushes before it records `TicketLanded`, so a
    // frozen commit can hold a ticket the draft cannot yet name. Its integration is attempted before it pushes, so
    // once the commit is read a landing that reached it is visible on the lane: wait it out, and read the commit again.
    const verify = ['rev-parse', '--verify', '--quiet', `refs/heads/${personal}^{commit}`] as const
    const mainVerify = ['rev-parse', '--verify', '--quiet', `refs/heads/${main}^{commit}`] as const
    let frozenSha = ''
    let mainSha = ''
    for (let look = 0; ; look++) {
      yield* ports.fetch(project)
      const head = yield* ports.git(project, verify)
      if (head.code === 1) return yield* refuse('personal-missing', `${personal} is not in the mirror`)
      if (head.code !== 0) return yield* refuse('git', gitSaid(verify, head))
      frozenSha = head.stdout.trim()
      // `main` comes from the same fetch as the personal head: the tickets it already holds are not this PR's.
      const mainHead = yield* ports.git(project, mainVerify)
      if (mainHead.code === 1) return yield* refuse('main-missing', `${main} is not in the mirror`)
      if (mainHead.code !== 0) return yield* refuse('git', gitSaid(mainVerify, mainHead))
      mainSha = mainHead.stdout.trim()
      const pending: string[] = []
      for (const landing of yield* landingsInFlight(project, personal, ports.store)) {
        // A landing whose push is certain is owed. One nobody finished is for git to say: the frozen commit holds the
        // branch head if it pushed, whatever became of the ticket (a release or a close takes nothing back), and a
        // head the mirror lacks was never pushed.
        if (landing.headSha === null) {
          pending.push(landing.ticketId)
          continue
        }
        const known = yield* ports.git(project, ['rev-parse', '--verify', '--quiet', `${landing.headSha}^{commit}`])
        if (known.code === 1) continue
        if (known.code !== 0) return yield* refuse('git', gitSaid(['rev-parse', landing.headSha], known))
        const ask = ['merge-base', '--is-ancestor', landing.headSha, frozenSha] as const
        const held = yield* ports.git(project, ask)
        if (held.code === 0) pending.push(landing.ticketId)
        else if (held.code !== 1) return yield* refuse('git', gitSaid(ask, held))
      }
      if (pending.length === 0) break
      if (look >= LANDING_LOOKS) {
        return yield* Effect.fail(new Error(`a landing on ${personal} is still in flight (${pending.join(', ')})`))
      }
      yield* Effect.sleep(ports.landingWaitMs ?? 1000)
    }

    // The PR branch is named by the frozen commit — `<personal>-pr-<sha7>`, never by Lingtai's own `n` — and recorded on
    // `PrInProgress.prBranch`: a retry reuses the recorded name, and nothing rebuilds one from a sha. A name is taken if
    // the remote has it or an earlier PR of this project recorded it (a merged PR's branch is usually deleted, and the
    // mirror prunes it); the next free `-2`, `-3` is then used.
    const base = `${personal}-pr-${frozenSha.slice(0, 7)}`
    const lsArgs = ['ls-remote', '--heads', 'origin', `refs/heads/${base}*`] as const
    const listed = yield* ports.remote(project, lsArgs)
    if (listed.code !== 0) return yield* refuse('git', gitSaid(lsArgs, listed))
    const taken = new Set<string>()
    for (const line of listed.stdout.split('\n')) {
      const name = line.trim().split('\t')[1]
      if (name?.startsWith('refs/heads/')) taken.add(name.slice('refs/heads/'.length))
    }
    for (const other of yield* listPrs(project, ports.store)) {
      if (other.n !== n && other.prBranch !== null) taken.add(other.prBranch)
    }
    let prBranch = base
    for (let k = 2; taken.has(prBranch); k++) prBranch = `${base}-${k}`

    // The tickets are the PR's own draft list, read with the PR, and the write is pinned to the version it was read
    // at: a landing between the read and the write moves the stream, the write fails, and the whole block runs once
    // more — reads the list, asks git, decides — so a list that lacks a ticket the commit holds is never frozen.
    // A ticket landed after `frozenSha` is not an ancestor on the second pass either, and goes to the next draft.
    yield* withOneRetry(
      Effect.gen(function* () {
        const state = yield* readPr(project, n, ports.store)
        if (state === null) return
        // A refusal here is decided against `state`, so it is written at that version: a landing since moves the stream,
        // the write fails, and the block runs again over the newer list.
        const refuseAt = (reason: PayloadOf<'PrSubmitRefused'>['reason'], detail: string) =>
          recordPrRefused(project, n, { reason, detail }, ports.store, state).pipe(Effect.asVoid)
        const held: PayloadOf<'PrInProgress'>['tickets'] = []
        const notKept: PayloadOf<'PrDraftTicketAdded'>[] = []
        const onMain: string[] = []
        for (const t of state.draft) {
          // Already on `main` (a PR merged by hand): neither held nor kept for the next draft. Only 0 and 1 answer.
          const onMainAsk = ['merge-base', '--is-ancestor', t.mergeCommit, mainSha] as const
          const onMainAnswer = yield* ports.git(project, onMainAsk)
          if (onMainAnswer.code === 0) {
            onMain.push(t.ticket)
            continue
          }
          if (onMainAnswer.code !== 1) return yield* refuseAt('git', gitSaid(onMainAsk, onMainAnswer))
          const ask = ['merge-base', '--is-ancestor', t.mergeCommit, frozenSha] as const
          const answer = yield* ports.git(project, ask)
          // 0 yes, 1 no; anything else is git failing, never *not an ancestor*.
          if (answer.code === 0) {
            const events = yield* Effect.tryPromise({
              try: () => ports.store.read(ticketStream(project, t.ticket)),
              catch: asError,
            })
            held.push({
              ticket: t.ticket,
              mergeCommit: t.mergeCommit,
              title: reduceTicket(events).title ?? `#${t.ticket}`,
            })
          } else if (answer.code === 1) notKept.push({ ticket: t.ticket, mergeCommit: t.mergeCommit, from: n })
          else return yield* refuseAt('git', gitSaid(ask, answer))
        }
        if (held.length === 0) {
          return yield* refuseAt(
            'nothing-landed',
            onMain.length > 0
              ? `no ticket has landed on ${personal} that a PR does not already hold; ${onMain.map((t) => `#${t}`).join(', ')} already on ${main}`
              : `no ticket has landed on ${personal} that a PR does not already hold`,
          )
        }
        yield* recordPrInProgress(
          project,
          n,
          { branch: personal, main, frozenSha, prBranch, tickets: held },
          ports.store,
          { state, notKept },
        )
      }),
    )
  })

/** The step a walk runs next: the first not recorded since the latest `PrInProgress`. One choice, for the walk and the drain's sentence. */
export const nextStepOf = <S extends { readonly name: string }>(
  steps: readonly S[],
  state: { readonly steps: readonly { readonly step: string }[] },
): S | undefined => steps.find((s) => !state.steps.some((r) => r.step === s.name))

/**
 * Walks In progress from the first step not recorded since the latest `PrInProgress`. `done` records the step and
 * goes on; `wait` records the wait and stops; `again` records nothing and stops. A `PermissionDenied` from any step
 * is a wait `denied`.
 */
export const walkPr = (
  ports: PrPorts,
  project: string,
  n: number,
  steps: readonly PrStep[] = IN_PROGRESS_STEPS,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    // A conflict with `main` sends the PR back to the sync once a walk: a sync that ends without clearing it would
    // otherwise go round for ever, and the next serve (the sweep's timer) looks again.
    let conflictedHere = false
    for (;;) {
      // The loop is stopping (#1542): the step before this one finished and is recorded, so stop at the boundary.
      if (ports.stopping?.() === true) return
      let state = yield* readPr(project, n, ports.store)
      // A pr-fix landed on the PR's branch (#1341): In progress starts again from its first step, on the fix's head,
      // before anything else — a walk already under way on the old pass is answered by the target having moved.
      if (state !== null && state.fixOwed) {
        yield* recordPrFixRestart(project, n, ports.store)
        state = yield* readPr(project, n, ports.store)
      } else if (state !== null && state.syncOwed !== null) {
        // The head conflicts with `main` (#1768): the sync runs again, and hands the conflict to the agent.
        yield* recordPrMainConflictRestart(project, n, ports.store)
        state = yield* readPr(project, n, ports.store)
      }
      if (state === null || state.status !== 'in-progress') return
      const next = nextStepOf(steps, state)
      if (next === undefined) return
      const answer = yield* next.run({ project, n, state, ports }).pipe(
        Effect.catch((err: unknown) =>
          err instanceof PermissionDenied
            ? Effect.succeed<StepAnswer>({
                kind: 'wait',
                reason: 'denied',
                detail: err.message,
                headSha: state.target ?? state.frozenSha ?? '',
              })
            : Effect.fail(asError(err)),
        ),
      )
      if (answer.kind === 'again') return
      // The answer is about the pass the step began on: a newer pass through In progress (a pr-fix landing) moved the
      // target meanwhile, so nothing is recorded and the walk begins again on it.
      const now = yield* readPr(project, n, ports.store)
      if (now === null || now.status !== 'in-progress' || now.target !== state.target) continue
      if (answer.kind === 'restart') {
        yield* recordPrRestart(project, n, ports.store)
        return
      }
      if (answer.kind === 'conflicted') {
        if (conflictedHere) return
        conflictedHere = true
        const { kind: _kind, ...conflict } = answer
        yield* recordPrMainConflicted(project, n, { ...conflict, paths: [...conflict.paths] }, ports.store)
        continue
      }
      if (answer.kind === 'wait') {
        yield* recordPrWaiting(
          project,
          n,
          {
            step: next.name,
            reason: answer.reason,
            detail: answer.detail,
            headSha: answer.headSha,
            ...(answer.conflict === undefined ? {} : { conflict: answer.conflict }),
          },
          ports.store,
        )
        return
      }
      const record = answer.record
      if (record === undefined) {
        yield* recordPrStepDone(
          project,
          n,
          { step: next.name, headSha: answer.headSha, ...(answer.main === undefined ? {} : { main: answer.main }) },
          ports.store,
        )
      } else {
        yield* record(project, n, ports.store)
      }
    }
  })

/**
 * **A retry** (*check again*, #1314), served before the walk and in the PR branch's lane turn, so a pr-fix landing on the same
 * branch is ordered with it; it pushes nothing. What a person did on the branch is read, never assumed:
 * - the branch is where Lingtai left it (or was never pushed and is not there): nothing to adopt, In progress walks again —
 *   *check again* for a CI wait, or after a lock lifted;
 * - it is somewhere else and holds the frozen commit: the head is adopted, and the walk builds it;
 * - it does not hold the frozen commit, or is gone: the PR waits on you, `sync-rewritten`, and nothing is built;
 * - a read that failed: `sync-unknown` with git's text — never read as *resolved*.
 */
const serveRetry = (ports: PrPorts, project: string, n: number): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const first = yield* readPr(project, n, ports.store)
    if (first === null || first.prBranch === null || first.pending?.kind !== 'retry') return
    const prBranch = first.prBranch
    const ref = `refs/heads/${prBranch}`
    const headRef = fetchedRef(n, 'head')

    type Seen =
      | { readonly kind: 'unchanged' }
      | { readonly kind: 'adopt'; readonly head: string }
      | { readonly kind: 'rewritten'; readonly detail: string }
    const turn = Effect.gen(function* () {
      const state = yield* readPr(project, n, ports.store)
      if (state === null || state.status !== 'waiting' || state.pending?.kind !== 'retry') return
      const frozen = state.frozenSha
      if (frozen === null) return
      const wait = (reason: 'sync-rewritten' | 'sync-unknown', detail: string) =>
        recordPrWaiting(
          project,
          n,
          { step: state.wait?.step ?? 'sync', reason, detail, headSha: state.target ?? frozen },
          ports.store,
        )
      const gone = `${prBranch} no longer holds the frozen commit ${frozen.slice(0, 7)}`
      const seen: Seen | string = yield* Effect.gen(function* () {
        const at = yield* remoteSha(ports, project, ref)
        if (at === null)
          return state.lastPushed === null
            ? ({ kind: 'unchanged' } as Seen)
            : ({ kind: 'rewritten', detail: gone } as Seen)
        if (at === state.lastPushed) return { kind: 'unchanged' } as Seen
        yield* fetchInto(ports, project, [[ref, headRef]])
        const verify = ['rev-parse', '--verify', '--quiet', `${headRef}^{commit}`] as const
        const head = yield* ports.git(project, verify)
        if (head.code !== 0) return gitSaid(verify, head)
        const sha = head.stdout.trim()
        const ask = ['merge-base', '--is-ancestor', frozen, sha] as const
        const holds = yield* ports.git(project, ask)
        if (holds.code === 1) return { kind: 'rewritten', detail: gone } as Seen
        if (holds.code !== 0) return gitSaid(ask, holds)
        return { kind: 'adopt', head: sha } as Seen
      }).pipe(
        Effect.catch((err: Error) => Effect.succeed(err.message)),
        Effect.ensuring(dropRef(ports, project, headRef)),
      )
      if (typeof seen === 'string') {
        yield* wait('sync-unknown', seen)
        return
      }
      if (seen.kind === 'rewritten') {
        yield* wait('sync-rewritten', seen.detail)
        return
      }
      if (seen.kind === 'adopt') {
        yield* recordPrHeadAdopted(project, n, { head: seen.head, by: state.pending.by }, ports.store)
      }
      yield* recordPrRetried(project, n, ports.store)
    })

    yield* (ports.lane ?? landingLane)
      .through(
        integrationStream(project, prBranch),
        { pr: prStream(project, n) },
        { onWait: () => Effect.void },
        turn.pipe(Effect.catch((error: Error) => Effect.succeed({ failed: error }))),
      )
      .pipe(Effect.flatMap((out) => (out !== undefined && 'failed' in out ? Effect.fail(out.failed) : Effect.void)))
  })

/**
 * **Back** (#1314): the draft is closed on the code host and the PR is `PrClosed`, which returns its tickets to Draft. They stay
 * on `branch.personal`, nothing is reverted, and the PR branch is not deleted. A `closePull` that fails records nothing and the
 * request is served again; a `422` that says it is closed already is recorded as closed. On another remote, or before the
 * draft was opened, there is nothing to close and `PrClosed` is recorded, with the PR's tickets handed back to the draft in the same
 * transaction (two streams).
 */
const serveBack = (ports: PrPorts, project: string, n: number): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const state = yield* readPr(project, n, ports.store)
    if (state === null || state.pending?.kind !== 'back' || !isOpen(state)) return
    const recipe = yield* ports.recipe(project)
    if (prHostOf(recipe) === 'github' && state.host !== null) {
      const number = state.host.number
      const github = yield* ports.github(project)
      // A close request's answer is not evidence of how the PR ended: the host is read, and a PR it merged is merged.
      const merged = (host: PullState) =>
        recordPrMerged(project, n, { how: 'host', headSha: host.headSha, mergeSha: host.mergeCommitSha }, ports.store)
      const before = yield* github.getPull(number).pipe(Effect.mapError(asError))
      if (before.merged) {
        yield* merged(before)
        return
      }
      if (before.state === 'open') {
        yield* github
          .closePull(number)
          .pipe(
            Effect.catch((err: unknown) =>
              err instanceof GitHubFailed && err.status === 422 && /closed/i.test(err.detail)
                ? Effect.void
                : Effect.fail(asError(err)),
            ),
          )
        // The close's answer says nothing of how it ended: it may have been merged after the read above, so the host says.
        const after = yield* github.getPull(number).pipe(Effect.mapError(asError))
        if (after.merged) {
          yield* merged(after)
          return
        }
      }
    }
    const headSha = state.lastPushed ?? state.target ?? state.frozenSha
    if (headSha === null) return
    yield* recordPrTakenBack(project, n, { headSha }, ports.store)
  })

/** Serves one PR under its project's permit: re-reads, and stops unless it is still `requested` or `in-progress`. */
export const servePr = (
  ports: PrPorts,
  project: string,
  n: number,
  steps: readonly PrStep[] = IN_PROGRESS_STEPS,
): Effect.Effect<void, Error> =>
  permitOf(project).withPermits(1)(
    Effect.gen(function* () {
      // A walk queued behind a stopping one does not begin: freezing is the start of a walk (#1542).
      if (ports.stopping?.() === true) return
      const state = yield* readPr(project, n, ports.store)
      if (state === null) return
      // The code host is read here, once: the drain names the walk from it and never reads a recipe while stopping.
      const codeHost = prHostOf(yield* ports.recipe(project))
      // Walking from here, and not while queued on the permit; each of the trailing calls is owed again by the resume.
      const key = `${project}#${n}`
      yield* Effect.sync(() => void ports.walks?.set(key, { project, n, codeHost, name: prName(state, codeHost) }))
      yield* servePrWalk(ports, project, n, steps, state)
    }).pipe(Effect.ensuring(Effect.sync(() => void ports.walks?.delete(`${project}#${n}`)))),
  )

const servePrWalk = (
  ports: PrPorts,
  project: string,
  n: number,
  steps: readonly PrStep[],
  state: PrState,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    if (state.status === 'requested') yield* freezePr(ports, project, n)
    // A person's request is answered before the walk: a back ends the PR, and a retry says where it walks from.
    if (state.pending?.kind === 'back') return yield* serveBack(ports, project, n)
    if (state.pending?.kind === 'retry' && state.status !== 'merged') yield* serveRetry(ports, project, n)
    if (ports.stopping?.() === true) return
    yield* walkPr(ports, project, n, steps)
    if (ports.stopping?.() === true) return
    // A PR that reached In review is merged back into `branch.personal`, once, in that branch's lane turn.
    yield* mergePrBack(ports, project, n)
    // A PR that was merged has `main`'s tip brought into `branch.personal`, once (#1371). Never in the sweep: it pushes.
    yield* catchUpPersonal(ports, project, n)
    // The description on the code host follows the log: a top-up, a lock's reason, a person's edit (#1318).
    yield* pushDescription(ports, project, n)
  })

/** Serves every `requested` or `in-progress` PR of the given projects. One PR's failure is that PR's. */
export const servePendingPrs = (
  ports: PrPorts,
  projects: readonly string[],
  steps: readonly PrStep[] = IN_PROGRESS_STEPS,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const say = (line: string) => ports.log?.(line)
    // One PR's failure is that PR's: the others are still owed their serve, and nothing sweeps for them later.
    for (const project of projects) {
      const prs = yield* listPrs(project, ports.store).pipe(
        Effect.catch((err: Error) => Effect.sync(() => (say(`pr resume ${project}: ${err.message}`), [] as PrState[]))),
      )
      // Named from the recipe as it stands; a recipe that cannot be read names the PR as a project with no host would.
      const codeHost = yield* ports.recipe(project).pipe(
        Effect.map(prHostOf),
        Effect.orElseSucceed((): CodeHost => 'none'),
      )
      for (const pr of prs) {
        if (
          (pr.status === 'requested' ||
            pr.status === 'in-progress' ||
            pr.pending !== null ||
            pr.fixOwed ||
            pr.syncOwed !== null ||
            ((pr.descriptionOwed || boardKnown(ports)) && pr.host !== null && isOpen(pr)) ||
            mergeBackOwed(pr) ||
            catchUpOwed(pr)) &&
          pr.n !== null
        ) {
          yield* servePr(ports, project, pr.n, steps).pipe(
            Effect.catch((err: Error) =>
              Effect.sync(() => say(`pr resume ${project} ${prName(pr, codeHost)}: ${err.message}`)),
            ),
          )
        }
      }
    }
  })

/** How long a read (a fetch, a request to the host) may take before it is a failed read: the drain waits on the walk. */
const READ_MS = 60_000

/**
 * The ports with every **read** bounded, so a walk the loop tracks for the drain (0030) can never be held by a fetch or
 * a request that does not answer. A read that times out fails like any failed read — a step answers `again` and the
 * next sweep asks again. A push is not bounded: it is a write, and the drain waits for it on purpose.
 */
const bounded = (ports: PrPorts, ms: number): PrPorts => {
  const within = <A, E>(what: string, e: Effect.Effect<A, E>, fail: () => E): Effect.Effect<A, E> =>
    e.pipe(
      Effect.timeoutOrElse({
        duration: ms,
        // Only the timeout is logged as one: an answer that failed is its own error, said by whoever reads it.
        orElse: () =>
          Effect.sync(() => void ports.log?.(`pr: ${what} did not answer in ${ms}ms`)).pipe(
            Effect.andThen(Effect.fail(fail())),
          ),
      }),
    )
  return {
    ...ports,
    fetch: (project) => within('fetch', ports.fetch(project), () => new Error('the fetch timed out')),
    // `facts` cannot fail: null is *unknown*, which is what a read that never answered is. Its acceptance is `'unread'`
    // and not absent: absent is *nothing known*, and a description rendered from it would strip a warning the PR shows.
    facts: (project, tickets) =>
      ports.facts(project, tickets).pipe(
        Effect.timeoutOrElse({
          duration: ms,
          orElse: () =>
            Effect.succeed(
              tickets.map((ticket) => ({
                ticket,
                open: null,
                spend: null,
                acceptance: 'unread' as const,
                amended: 'unread' as const,
                translated: 'unread' as const,
              })),
            ),
        }),
      ),
    // A push is a write and is waited for; every other `git` against the remote is a read (`ls-remote`).
    remote: (project, args) =>
      args[0] === 'push'
        ? ports.remote(project, args)
        : within('remote', ports.remote(project, args), () => new Error('the remote read timed out')),
    tickets: (project) => within('tickets', ports.tickets(project), () => new Error('the ticket channel timed out')),
    ci:
      ports.ci === undefined
        ? undefined
        : (project, github) =>
            ports.ci!(project, github).pipe(
              Effect.map((provider): CiProviderShape | null =>
                provider === null
                  ? null
                  : {
                      ...provider,
                      detect: (head) =>
                        within('ci detect', provider.detect(head), () => new Error('the CI detect timed out')),
                      observe: (sha) =>
                        within('ci observe', provider.observe(sha), () => new Error('the CI read timed out')),
                    },
              ),
            ),
    // Building the client is itself a request (the installation read), so it is bounded as well as the calls on it.
    github: (project) =>
      within('github', ports.github(project), () => new Error('the GitHub client timed out')).pipe(
        Effect.map((github): GitHub => ({
          ...github,
          findOpenPull: (head) =>
            within('findOpenPull', github.findOpenPull(head), () => new GitHubFailed(0, 'pulls', 'timed out')),
          // A look for an issue is a read; the create beside it is a write and is waited for, as a push is.
          listIssuesSince: (since) =>
            within('listIssuesSince', github.listIssuesSince(since), () => new GitHubFailed(0, 'issues', 'timed out')),
          getPull: (number) =>
            within('getPull', github.getPull(number), () => new GitHubFailed(0, `pulls/${number}`, 'timed out')),
          checkRunsAt: (sha) =>
            within(
              'checkRunsAt',
              github.checkRunsAt(sha),
              () => new GitHubFailed(0, `commits/${sha}/check-runs`, 'timed out'),
            ),
          combinedStatusAt: (sha) =>
            within(
              'combinedStatusAt',
              github.combinedStatusAt(sha),
              () => new GitHubFailed(0, `commits/${sha}/status`, 'timed out'),
            ),
        })),
      ),
  }
}

/** What the sweep last saw of each open PR on the host (`updated_at` and head), so a read that changed nothing ends early. */
type SweepMemory = Map<string, string>

/**
 * Whether the PR's last pushed head is in `refs/heads/<main>` of the mirror: `yes` / `no` by git's exit code, `unknown`
 * for anything else (a failed read, never *no*).
 */
const reachable = (
  ports: PrPorts,
  project: string,
  state: PrState,
): Effect.Effect<'yes' | 'no' | 'unknown' | 'none', Error> =>
  Effect.gen(function* () {
    if (state.lastPushed === null || state.main === null) return 'none' as const
    const ask = ['merge-base', '--is-ancestor', state.lastPushed, `refs/heads/${state.main}`] as const
    const answer = yield* ports.git(project, ask)
    if (answer.code === 0) return 'yes' as const
    if (answer.code === 1) return 'no' as const
    ports.log?.(`pr sweep ${project}: ${gitSaid(ask, answer)}`)
    return 'unknown' as const
  })

/**
 * Asks about one open PR and appends **the transition**, never the state: merged (the host says so, or its head is on
 * `branch.main`) or closed without merging (the host says so, and git does not find it). Anything else — open, a failed
 * read, a 404 — appends nothing and the next sweep asks again. Answers whether this call appended `PrMerged`.
 */
const learnOnePr = (
  ports: PrPorts,
  memory: SweepMemory,
  project: string,
  state: PrState,
): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    const n = state.n
    if (n === null) return false
    const recipe = yield* ports.recipe(project)
    const onGitHub = prHostOf(recipe) === 'github'
    const say = (line: string) => ports.log?.(`pr sweep ${project} ${prName(state, prHostOf(recipe))}: ${line}`)

    let host: PullState | null = null
    let key: string | null = null
    if (onGitHub && state.host !== null) {
      const number = state.host.number
      host = yield* ports.github(project).pipe(
        Effect.flatMap((github) => github.getPull(number)),
        Effect.catch((err: unknown) =>
          Effect.sync(() => (say(`read of #${number} failed: ${asError(err).message}`), null)),
        ),
      )
      if (host !== null) {
        key = `${host.state} ${host.merged} ${host.updatedAt} ${host.headSha}`
        // An answer equal to the last one ends the host's part here; git is still asked, it costs nothing.
        if (memory.get(prStream(project, n)) === key) host = null
      }
    } else if (!onGitHub) {
      yield* ports.fetch(project)
    }

    const git = yield* reachable(ports, project, state)
    const pushed = state.lastPushed

    if (host !== null && host.merged) {
      yield* recordPrMerged(
        project,
        n,
        { how: 'host', headSha: host.headSha, mergeSha: host.mergeCommitSha },
        ports.store,
      )
      return true
    }
    if (git === 'yes' && pushed !== null) {
      return yield* recordPrMerged(project, n, { how: 'git', headSha: pushed, mergeSha: null }, ports.store)
    }
    if (host !== null && host.state === 'closed' && (git === 'no' || git === 'none')) {
      yield* recordPrClosed(project, n, { headSha: host.headSha }, ports.store)
      return false
    }
    if (host !== null && key !== null && host.state === 'open') memory.set(prStream(project, n), key)
    // Only a GitHub PR is followed to a conflict with `main`: any other remote was never followed past its push (#1768).
    if (onGitHub) yield* findMainConflict(ports, project, state, say)
    return false
  })

/**
 * An In review PR, or one waiting at step 8 or on a conflict with an older `main`, may now conflict with `main` (#1768):
 * the sweep records the fact and takes no work, so the next walk runs the sync. Outside `learnOnePr`'s memo — `main`
 * moving does not change the host's answer. A failed read records nothing and never fails the sweep.
 */
const findMainConflict = (
  ports: PrPorts,
  project: string,
  state: PrState,
  say: (line: string) => void,
): Effect.Effect<void> =>
  Effect.gen(function* () {
    const n = state.n
    if (n === null || state.syncOwed !== null) return
    const watched =
      state.status === 'in-review' ||
      (state.status === 'waiting' && (state.wait?.step === 'ci' || state.wait?.reason === 'sync-conflict'))
    if (!watched) return
    const found = yield* mainConflict(ports, project, n, state)
    if (found.kind !== 'conflict') return
    yield* recordPrMainConflicted(
      project,
      n,
      { mainCommit: found.mainCommit, head: found.head, paths: [...found.paths] },
      ports.store,
    )
  }).pipe(Effect.catch((err: Error) => Effect.sync(() => say(`main conflict read failed: ${err.message}`))))

/**
 * Closes every ticket a merged PR held, keyed by its `PrMerged`: a ticket whose stream already has
 * `IssueUpdated { change: 'closed' }` after it is skipped, so a second sweep closes none and a restart in the middle
 * finishes the rest. Every merged PR is visited, so a close that failed under an earlier PR is retried after later
 * ones merge; `memory` remembers a PR whose tickets are all closed, so the reads stop once it is done.
 */
const closeMergedTickets = (
  ports: PrPorts,
  memory: SweepMemory,
  project: string,
  state: PrState,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    if (state.status !== 'merged' || state.ended === null || state.n === null) return
    const doneKey = `closed ${prStream(project, state.n)}`
    if (memory.get(doneKey) === 'done') return
    const after = state.ended.seq
    let channel: IssueChannel | null = null
    // Only what the merged commit held: a fix that landed on the branch after it is not in the merge (#1341).
    let merged = state.tickets.filter((t) => state.mergedTickets.includes(t.ticket))
    // A merged head the PR never recorded (a person added a commit on top of the PR branch) has unknown coverage: each
    // ticket the floor left out is closed when git proves its commit is in what merged, and asked again until it is.
    let unproven = 0
    if (!state.mergedExact) {
      const left = state.tickets.filter((x) => !state.mergedTickets.includes(x.ticket))
      // The merged head is one nobody here recorded: the mirror may not hold it yet, and an ancestry check against a
      // commit it lacks proves nothing. Fetched before asking, on every sweep; a fetch that fails leaves them unproven.
      const fetched = left.length === 0 ? null : yield* Effect.result(ports.fetch(project))
      if (fetched !== null && Result.isFailure(fetched)) unproven += left.length
      // A fetch of the branches that succeeds is not a head that arrived: a squash merge deletes the PR branch, and the
      // mirror only mirrors branches. The head is checked for, then fetched by the PR's own ref, which the host keeps; one
      // still absent proves nothing either way, and git's 128 for it is never read as *not an ancestor*.
      const headRef = `refs/lingtai/pr/${state.n}/merged-head`
      let headHere = false
      if (fetched !== null && !Result.isFailure(fetched)) {
        const have = () =>
          ports.git(project, ['cat-file', '-e', `${state.ended!.headSha}^{commit}`]).pipe(
            Effect.map((a) => a.code === 0),
            Effect.catch(() => Effect.succeed(false)),
          )
        headHere = yield* have()
        // The host's own PR number, never Lingtai's `n`; a PR with none (another remote) stays unproven.
        if (!headHere && state.host !== null) {
          yield* ports
            .remote(project, ['fetch', 'origin', `+refs/pull/${state.host.number}/head:${headRef}`])
            .pipe(Effect.catch(() => Effect.void))
          headHere = yield* have()
        }
      }
      for (const t of fetched !== null && Result.isFailure(fetched) ? [] : left) {
        let held = false
        for (const into of [
          headHere ? state.ended.headSha : null,
          state.main === null ? null : `refs/heads/${state.main}`,
        ]) {
          if (into === null || held) continue
          const ask = ['merge-base', '--is-ancestor', t.mergeCommit, into] as const
          const answer = yield* ports.git(project, ask)
          if (answer.code === 0) held = true
        }
        if (held) merged = [...merged, t]
        else unproven++
      }
      // Dropped only after the ancestry was asked: the ref is what kept the fetched head from being collected.
      yield* dropRef(ports, project, headRef)
    }
    for (const t of merged) {
      const ticketId = ticketStream(project, t.ticket)
      const events = yield* Effect.tryPromise({ try: () => ports.store.read(ticketId), catch: asError })
      const closed = events.some(
        (e) => e.type === 'IssueUpdated' && e.seq > after && (e.data as PayloadOf<'IssueUpdated'>).change === 'closed',
      )
      if (closed) continue
      channel ??= yield* ports.tickets(project)
      yield* tellGitHubEffect({ store: ports.store, github: channel, ticketId, change: { kind: 'closed' } })
    }
    // Only a pass that found every ticket with a recorded close is done (a failed close is `IssueUpdateFailed`).
    let all = true
    for (const t of merged) {
      const events = yield* Effect.tryPromise({
        try: () => ports.store.read(ticketStream(project, t.ticket)),
        catch: asError,
      })
      if (
        !events.some(
          (e) =>
            e.type === 'IssueUpdated' && e.seq > after && (e.data as PayloadOf<'IssueUpdated'>).change === 'closed',
        )
      )
        all = false
    }
    if (all && unproven === 0) memory.set(doneKey, 'done')
  })

/** Each pr-fix landing on the open PR's branch that the PR does not hold gets its `PrFixLanded`, once (#1341). */
const mendFixLandings = (ports: PrPorts, project: string, pr: PrState): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    if (pr.n === null) return
    const landings = yield* readUnheldFixLandings(project, pr, ports.store)
    for (const landed of landings) yield* recordPrFixLanded(project, pr.n, landed, ports.store)
  })

/**
 * The sweep's read (#1317): for each project, the open PR (the highest not in `draft`, which may sit below a draft), asked about once; then the tickets of the
 * merged PRs closed. One project's failure is that project's.
 */
export const learnPrEnds = (
  ports: PrPorts,
  projects: readonly string[],
  memory: SweepMemory = new Map(),
): Effect.Effect<void> =>
  Effect.gen(function* () {
    for (const project of projects) {
      yield* Effect.gen(function* () {
        const latest = yield* openPr(project, ports.store)
        if (latest !== null && latest.status !== 'requested') {
          // A pr-fix that landed on the PR's branch and never told the PR (the process died between the two): told now,
          // **before** the PR's end is learned — a PR merged meanwhile would refuse the request and lose the fix for good.
          const repaired = yield* Effect.result(mendFixLandings(ports, project, latest))
          if (Result.isFailure(repaired)) {
            // **A repair that failed records no ending**: the PR stays open, so the next sweep repairs it first.
            ports.log?.(`pr sweep ${project}: ${repaired.failure.message}`)
          } else {
            // Learned from the state the repair left, never the one read before it: the PR's head moved with the fix.
            const mended = yield* openPr(project, ports.store)
            if (mended !== null) yield* learnOnePr(ports, memory, project, mended)
          }
        }
        const prs = yield* listPrs(project, ports.store)
        for (const merged of prs.filter((p) => p.status === 'merged')) {
          yield* closeMergedTickets(ports, memory, project, merged).pipe(
            Effect.catch((err: Error) => Effect.sync(() => ports.log?.(`pr sweep ${project}: ${err.message}`))),
          )
        }
      }).pipe(Effect.catch((err: Error) => Effect.sync(() => ports.log?.(`pr sweep ${project}: ${err.message}`))))
    }
  })

/** One PR a drain is waiting for: where its walk is, or that it could not be read. */
export interface PrWalking {
  readonly project: string
  /** Lingtai's own number: the daemon keys on it and no sentence shows it. */
  readonly n: number
  /** What a sentence calls the PR (`prName`), from the walk's own code host: nothing reads a recipe during a shutdown. */
  readonly name: string
  /** The step the walk will run next (`freeze` for a PR still requested); null when it is past them or unread. */
  readonly step: string | null
  readonly unread: boolean
}

/**
 * The handlers the loop's `pr` option takes. `serve` answers the event's own stream — or, for a ticket's event (a
 * landing that ended, a release, a close), the PRs of that ticket's project, since a freeze that gave up waiting on a
 * landing is served again by what ends it. `resume` serves every PR of every project that is `requested` or
 * `in-progress`.
 */
export const makePrHandlers = (
  raw: PrPorts,
  steps: readonly PrStep[] = IN_PROGRESS_STEPS,
  readMs: number = READ_MS,
) => {
  const walks: NonNullable<PrPorts['walks']> = new Map()
  const ports: PrPorts = { ...bounded(raw, readMs), walks }
  const memory: SweepMemory = new Map()
  const projectsOf = (label: string) =>
    ports.projects().pipe(
      Effect.catch((err: Error) =>
        Effect.sync(() => {
          ports.log?.(`${label}: ${err.message}`)
          return [] as readonly string[]
        }),
      ),
    )
  return {
    serve: (event: Envelope): Effect.Effect<void> => {
      const named = parsePrStream(event.streamId)
      if (named !== null) return servePr(ports, named.project, named.n, steps).pipe(Effect.orDie)
      const ticket = parseTicketStream(event.streamId)
      if (ticket === null) return Effect.void
      return servePendingPrs(ports, [ticket.project], steps)
    },
    resume: (): Effect.Effect<void> =>
      Effect.gen(function* () {
        yield* servePendingPrs(ports, yield* projectsOf('pr resume'), steps)
      }),
    /**
     * The PRs `servePr` is walking now, each with the step the walk is at (#1542): the first not recorded, as `walkPr`
     * picks it. A PR past its steps has none; one whose read failed has the step `null` and `unread: true`.
     */
    walking: (): Effect.Effect<readonly PrWalking[]> =>
      Effect.forEach([...walks.values()], ({ project, n, codeHost, name: started }) =>
        readPr(project, n, ports.store).pipe(
          Effect.map((state): PrWalking => {
            // The name changes mid-walk (`the PR being submitted` becomes `PR #5` once the host number is recorded).
            const name = state === null ? started : prName(state, codeHost)
            if (state === null || state.status === 'requested')
              return { project, n, name, step: state === null ? null : 'freeze', unread: false }
            if (state.status !== 'in-progress') return { project, n, name, step: null, unread: false }
            return { project, n, name, step: nextStepOf(steps, state)?.name ?? null, unread: false }
          }),
          Effect.catch(() => Effect.succeed<PrWalking>({ project, n, name: started, step: null, unread: true })),
        ),
      ),
    /**
     * What the daemon runs at startup and on its sweep timer, **paused or not** — learning that a PR merged records a
     * fact and takes no work: what each open PR came to, and the tickets of a merged one closed. It pushes nothing, so it
     * can be interrupted; the walks owed are `resume`'s.
     */
    sweep: (): Effect.Effect<void> =>
      Effect.gen(function* () {
        const projects = yield* projectsOf('pr sweep')
        yield* learnPrEnds(ports, projects, memory)
      }),
  }
}
