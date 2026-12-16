import { homedir } from 'node:os'

/**
 * The daemon's ports for serving a PR (0130 §5): the log, the project's recipe, the tickets that may be in the draft,
 * and the project's mirror — fetched, and asked about by exit code.
 *
 * Every IO is an `Effect` (0101 §6). `packages/conductor/src/pr.ts` is the serve; this is only what it is handed.
 */
import { NO_RUN_LOG, createRuntime, runtimeVersionOfEffect, writeUnhookedSettingsEffect } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import {
  type ConflictResolver,
  type PrPorts,
  type PrSummarizer,
  buildAt,
  decidePassSandbox,
  runtimesOf,
} from '@lingtai/conductor'
import { ciProviderFor } from '@lingtai/conductor/ci-providers'
import { projectClientEffect } from '@lingtai/conductor/filter'
import { ownerlessClientEffect } from '@lingtai/conductor/ownerless'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import {
  type AcceptanceNotPassed,
  acceptanceNotPassedOf,
  type CaseEdit,
  type DescribedTicket,
  reviewedCasesOf,
  translatedCasesOf,
  StepEnded,
  ticketStream,
  recordedCasesOf,
} from '@lingtai/domain'
import { boardHost, boardUrl, githubClientAuth, stateDir } from '@lingtai/env'
import type { EventStore } from '@lingtai/event-store/store'
import { createGitHubClient, makeGitHub } from '@lingtai/github'
import { loadProjectsEffect, readProjectStateEffect } from '@lingtai/project'
import { readSpendEffect } from '@lingtai/projector'
import { casesPathOf, invocationDecision, remoteOf } from '@lingtai/recipe'
import {
  RepoFailed,
  checkedOutAt,
  ensureMirrorEffect,
  gitEffect,
  isLocalRemote,
  mergeInWorktree,
  mirrorPathFor,
  standMergeUp,
  standCommitUp,
  sweepPrWorktrees,
} from '@lingtai/repo'
import { standInExcludes } from '@lingtai/sandbox'
import { Effect } from 'effect'

import { prepare } from './discuss.ts'
import { runSandboxOf } from './run-sandbox.ts'
import { processSandbox } from './sandbox.ts'
import { tracedPorts } from './tracing.ts'

/** How long the installation token may take: a read inside a write the drain waits for. */
const TOKEN_MS = 60_000

const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

/**
 * `locked` is the daemon's guard as a function (`lockedEffect`): the sentence for a lock that stops new work on a project,
 * or null. **Without it no agent is given a PR's conflict** — a round that could not be stopped by a pause, the day's
 * ceiling or an account limit would be new work outside every lock (0126 §6), so the person is asked as before.
 */
export function livePrPorts(
  store: EventStore,
  log: (line: string) => void,
  locked?: (project: string) => Effect.Effect<string | null>,
): PrPorts {
  /** A project's resolved recipe, from its recorded state. */
  const recipeOf = (project: string) =>
    readProjectStateEffect(project, store).pipe(
      Effect.flatMap((state) => currentRecipeEffect(state)),
      Effect.map((resolved) => resolved.recipe),
      Effect.mapError(asError),
    )
  /** The project's GitHub owner and repo; null where it has none on record (a local remote). */
  const slugOf = (project: string) =>
    readProjectStateEffect(project, store).pipe(
      Effect.map((state) =>
        state.owner === null || state.project === null ? null : { owner: state.owner, repo: state.project },
      ),
      Effect.mapError(asError),
    )
  const githubOf = (project: string) =>
    Effect.gen(function* () {
      const slug = yield* slugOf(project)
      if (slug === null) return yield* Effect.fail(new Error(`${project} has no GitHub owner on record`))
      return yield* makeGitHub({ auth: githubClientAuth(), ...slug }).pipe(Effect.mapError(asError))
    })
  /** A token source for git: the installation's, or none where the project has no owner (`git` plants nothing). */
  const tokenOf = (project: string) =>
    Effect.gen(function* () {
      const slug = yield* slugOf(project)
      if (slug === null) return undefined
      // Building the client and asking for its token are requests: bounded, so a stalled one cannot hold a push the
      // drain waits for. The token is resolved here (an installation's lasts an hour), never inside `git`.
      return yield* Effect.gen(function* () {
        const client = yield* Effect.tryPromise({
          try: () => createGitHubClient({ auth: githubClientAuth(), ...slug }),
          catch: asError,
        })
        return yield* Effect.tryPromise({ try: () => client.token(), catch: asError })
      }).pipe(
        Effect.timeoutOrElse({
          duration: TOKEN_MS,
          orElse: () => Effect.fail(new Error(`the installation token did not arrive in ${TOKEN_MS}ms`)),
        }),
      )
    })
  const answered = (run: Effect.Effect<string, RepoFailed>) =>
    run.pipe(
      Effect.map((stdout) => ({ code: 0, stdout, stderr: '' })),
      Effect.catch((err: RepoFailed) =>
        typeof err.exitCode === 'number'
          ? Effect.succeed({ code: err.exitCode, stdout: err.stdout ?? '', stderr: err.stderr ?? '' })
          : Effect.fail(asError(err)),
      ),
    )
  // The body **as claimed**, off the ticket's own stream: the issue on GitHub may have been edited since the work landed,
  // and the agents are told what the code that conflicts was written to mean.
  const ticketBody = (project: string, ticket: string) =>
    Effect.tryPromise({ try: () => store.read(ticketStream(project, ticket)), catch: asError }).pipe(
      Effect.flatMap((events) => {
        const claimed = events
          .filter((e) => e.type === 'TicketClaimed' || e.type === 'TicketContinued')
          .map((e) => (e.data as { body?: string }).body)
          .filter((body): body is string => body !== undefined)
        const body = claimed.at(-1)
        return body === undefined
          ? Effect.fail(new Error(`no body was recorded when #${ticket} was claimed`))
          : Effect.succeed(body)
      }),
    )
  /**
   * Whether the pass that landed a ticket passed its acceptance without being green (#1658): its last `build`
   * `StepEnded`, off the pass's own stream, read by `acceptanceNotPassedOf`. Null where the ticket has no pass or no
   * `build` on record; **`'unread'` where a read fails**, because an unreadable record is never taken as a pass.
   */
  const acceptanceOf = (
    project: string,
    ticket: string,
  ): Effect.Effect<{
    readonly acceptance: readonly AcceptanceNotPassed[] | null | 'unread'
    readonly amended: DescribedTicket['amended']
    readonly translated: DescribedTicket['translated']
    readonly casesAt: string | null
  }> =>
    Effect.gen(function* () {
      const claims = yield* Effect.tryPromise({ try: () => store.read(ticketStream(project, ticket)), catch: asError })
      const runId = claims
        .filter((e) => e.type === 'TicketClaimed' || e.type === 'TicketContinued')
        .map((e) => (e.data as { runId?: string }).runId)
        .filter((id): id is string => typeof id === 'string')
        .at(-1)
      if (runId === undefined) return { acceptance: null, amended: null, translated: null, casesAt: null }
      const events = yield* Effect.tryPromise({ try: () => store.read(runId), catch: asError })
      // Where the pass's cases were, as it recorded them and as `build` reads them; a recipe edited since moves nothing.
      const recorded = recordedCasesOf(events)
      const casesAt = recorded === null ? null : 'cases' in recorded ? recorded.cases : casesPathOf(recorded.recipe)
      let found: AcceptanceNotPassed[] | null = null
      // #1714: every fix round's changed cases, read off the `implement` visits; a visit that cannot be read is
      // listed as unread and never taken as no change.
      const amended: { round: number; edits: readonly CaseEdit[] }[] = []
      // The last translation a visit recorded is the one the branch holds (each commit writes the whole file).
      let translated: DescribedTicket['translated'] = null
      for (const e of events) {
        if (e.type !== 'StepEnded') continue
        const ended = StepEnded.safeParse(e.data)
        if (!ended.success)
          return { acceptance: 'unread' as const, amended: 'unread' as const, translated: 'unread' as const, casesAt }
        if (ended.data.outcome.step === 'build') found = acceptanceNotPassedOf(ended.data.outcome)
        if (ended.data.outcome.step === 'implement') {
          translated = translatedCasesOf(ended.data.outcome) ?? translated
          const reviewed = reviewedCasesOf(ended.data.outcome)
          if (reviewed !== null && reviewed.answer._tag === 'change') {
            amended.push({ round: reviewed.round, edits: reviewed.answer.edits })
          }
        }
      }
      return { acceptance: found, amended: amended.length === 0 ? null : amended, translated, casesAt }
    }).pipe(
      Effect.orElseSucceed(() => ({
        acceptance: 'unread' as const,
        amended: 'unread' as const,
        translated: 'unread' as const,
        casesAt: null,
      })),
    )
  /**
   * The `pr:` agent (#1318): **no tools**, as a discussion's is — an empty directory and a settings file that denies
   * everything (`prepare`), a runtime built with `tools: 'none'`, and nothing but what it needs to authenticate. Without
   * `locked` no summary run is made, for the reason no conflict round is: it would be new work outside every lock.
   */
  const summarizer: PrSummarizer | undefined =
    locked === undefined
      ? undefined
      : {
          write: (_project, request) =>
            Effect.gen(function* () {
              const { cwd, settingsPath } = yield* prepare(request.runId.replace(/[^A-Za-z0-9._-]/g, '_')).pipe(
                Effect.mapError(asError),
              )
              // `createRuntime` throws for a runtime that cannot be held to no tools: that is a failed run, not a defect.
              const runtime = yield* Effect.try({
                try: () => createRuntime(request.runtime, { tools: 'none' }),
                catch: asError,
              })
              const outcome = yield* runtime.run({
                runId: request.runId,
                cwd,
                prompt: request.prompt,
                ...(request.model === undefined ? {} : { model: request.model }),
                settingsPath,
                env: runnableEnv({}),
                limits: request.limits,
                log: NO_RUN_LOG,
              })
              return {
                turns: outcome.turns,
                durationMs: outcome.durationMs,
                costUsd: outcome.costUsd,
                ...(outcome.usage === undefined ? {} : { usage: outcome.usage }),
                text: outcome.text ?? null,
                failure: outcome.failure ?? null,
              }
            }),
          runtimeVersion: (_project, runtime) =>
            Effect.try({ try: () => createRuntime(runtime, { tools: 'none' }), catch: asError }).pipe(
              Effect.flatMap((made) => runtimeVersionOfEffect(made, runnableEnv({}))),
              Effect.orElseSucceed(() => null),
            ),
          ticketBody,
          locked,
        }
  const resolver: ConflictResolver | undefined =
    locked === undefined
      ? undefined
      : {
          standMerge: (project, options) => standMergeUp({ project, ...options }),
          standCommit: (project, options) => standCommitUp({ project, ...options }),
          gitIn: (cwd, args) => answered(gitEffect([...args], { cwd })),
          // Unhooked, as the cold reviewer is: the hook's events belong to a pass's stream and a PR's has none. The run is
          // bounded by the runtime's own flags — turns, wall and dollars — and by nothing of the hook's.
          dispatch: (project, request) =>
            Effect.gen(function* () {
              const runtime = createRuntime(request.runtime)
              const settingsPath = yield* writeUnhookedSettingsEffect(request.runId, 'pr', stateDir(), false).pipe(
                Effect.mapError(asError),
              )
              // **The recipe's own sandbox decision, as a pass makes it** (0127): sandboxed where the host can, refused by name
              // where it must and cannot, and unwrapped where the recipe turned it off or the runtime cannot be wrapped.
              const recipe = yield* recipeOf(project)
              const pass = yield* decidePassSandbox(recipe.sandbox, processSandbox)
              const sandbox = runSandboxOf(pass, {
                project,
                runtime: request.runtime,
                codexNamed: runtimesOf(recipe).includes('codex'),
                worktree: request.cwd,
                runId: request.runId,
                home: stateDir(),
                hostHome: homedir(),
              })
              const outcome = yield* runtime.run({
                ...(sandbox === undefined ? {} : { sandbox }),
                runId: request.runId,
                cwd: request.cwd,
                prompt: request.prompt,
                ...(request.model === undefined ? {} : { model: request.model }),
                settingsPath,
                env: runnableEnv({}),
                limits: request.limits,
                log: NO_RUN_LOG,
                traceTools: true,
              })
              return {
                turns: outcome.turns,
                durationMs: outcome.durationMs,
                costUsd: outcome.costUsd,
                ...(outcome.usage === undefined ? {} : { usage: outcome.usage }),
                text: outcome.text ?? null,
                failure: outcome.failure ?? null,
              }
            }),
          runtimeVersion: (_project, runtime) =>
            runtimeVersionOfEffect(createRuntime(runtime), runnableEnv({})).pipe(Effect.orElseSucceed(() => null)),
          ticketBody,
          locked,
        }
  return {
    store,
    log,
    ...(resolver === undefined ? {} : { resolver }),
    ...(summarizer === undefined ? {} : { summarizer }),
    recipe: recipeOf,
    fetch: (project) =>
      Effect.gen(function* () {
        const recipe = yield* recipeOf(project)
        const remote = remoteOf(recipe) ?? undefined
        const slug = yield* slugOf(project)
        if (slug === null && remote === undefined) {
          return yield* Effect.fail(new Error(`${project} has no GitHub owner on record: the mirror cannot be fetched`))
        }
        const token = yield* tokenOf(project)
        // srt's stand-in names, so `git add -A` works in a sandboxed conflict round (#1152): the exclude lives in the mirror's
        // `info/exclude`, which every worktree of it shares, and is written on each fetch — so a sandbox enabled later is covered.
        const decided = yield* decidePassSandbox(recipe.sandbox, processSandbox).pipe(Effect.orElseSucceed(() => null))
        const sandboxed = decided !== null && invocationDecision(decided.decision, 'claude-code').kind === 'sandboxed'
        yield* ensureMirrorEffect({
          project,
          owner: slug?.owner ?? '',
          repo: slug?.repo ?? project,
          remote,
          token,
          ...(sandboxed ? { exclude: standInExcludes } : {}),
        }).pipe(Effect.mapError(asError), Effect.asVoid)
      }),
    git: (project, args) => answered(gitEffect([...args], { cwd: mirrorPathFor(project) })),
    remote: (project, args) =>
      Effect.gen(function* () {
        const token = yield* tokenOf(project)
        const run = gitEffect([...args], { cwd: mirrorPathFor(project), token })
        // A fetch is retried by the git port itself; a push is never retried blind.
        return yield* answered(run)
      }),
    github: githubOf,
    // The CI provider the recipe names, over this project's GitHub and mirror (#1339).
    ci: (project, github) =>
      Effect.gen(function* () {
        const recipe = yield* recipeOf(project)
        return ciProviderFor(recipe, {
          github,
          git: (args) => answered(gitEffect([...args], { cwd: mirrorPathFor(project) })),
        })
      }),
    merge: (project, options) => mergeInWorktree({ project, ...options }),
    sweep: (project) => sweepPrWorktrees({ project }),
    build: (project, options) =>
      Effect.gen(function* () {
        const recipe = yield* recipeOf(project)
        const token = yield* tokenOf(project)
        return yield* buildAt({
          store,
          log,
          home: stateDir(),
          project,
          recipe,
          sha: options.sha,
          base: options.base,
          checkId: options.checkId,
          sandbox: processSandbox,
          token,
        }).pipe(Effect.provide(tracedPorts))
      }),
    checkedOut: (project, branch) =>
      Effect.gen(function* () {
        const remote = remoteOf(yield* recipeOf(project))
        if (remote === null || !isLocalRemote(remote)) return null
        const listed = yield* gitEffect(['worktree', 'list', '--porcelain'], { cwd: remote }).pipe(
          Effect.mapError(asError),
        )
        const found = checkedOutAt(listed, branch)
        if (found === 'unreadable') return yield* Effect.fail(new Error(`could not read the worktrees of ${remote}`))
        return found === null ? null : found.dir
      }),
    // The project's own channel, never the raw GitHub client: a `db` project's ticket numbers are not issues there.
    tickets: (project) =>
      Effect.gen(function* () {
        const state = yield* readProjectStateEffect(project, store).pipe(Effect.mapError(asError))
        if (state.owner === null) {
          const recipe = (yield* currentRecipeEffect(state)).recipe
          return (yield* ownerlessClientEffect(state, recipe)).client
        }
        return (yield* projectClientEffect(state)).client
      }).pipe(Effect.mapError(asError)),
    // `boardHost` throws on a `board.host` it cannot read: a screenshot then prints as a path (#1676).
    board: () => {
      try {
        return { host: boardHost(), origin: boardUrl() }
      } catch {
        return null
      }
    },
    facts: (project, tickets) =>
      Effect.gen(function* () {
        const github = yield* githubOf(project).pipe(Effect.orElseSucceed(() => null))
        return yield* Effect.forEach(tickets, (ticket) =>
          Effect.gen(function* () {
            const open =
              github === null || !/^\d+$/.test(ticket)
                ? null
                : yield* github.getIssue(Number(ticket)).pipe(
                    Effect.map((issue) => issue.state === 'open'),
                    Effect.orElseSucceed(() => null),
                  )
            const rows = yield* readSpendEffect({ project, ticket }).pipe(Effect.orElseSucceed(() => null))
            const spend =
              rows === null || rows.length === 0 || rows.some((r) => r.costUsd === null)
                ? null
                : rows.reduce((sum, r) => sum + (r.costUsd ?? 0), 0)
            const { acceptance, amended, translated, casesAt } = yield* acceptanceOf(project, ticket)
            return { ticket, open, spend, acceptance, amended, translated, casesAt }
          }),
        )
      }),
    projects: () =>
      loadProjectsEffect().pipe(
        Effect.map((projects) => projects.flatMap((p) => (p.project === null ? [] : [p.project]))),
        Effect.mapError(asError),
      ),
  }
}
