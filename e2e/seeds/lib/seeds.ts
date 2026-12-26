import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The named seeds: each states a history by calling the functions the conductor calls where one records
// that state, and by appending the events a real history holds where none does (0129 §3) — an attempt's
// steps are appended only inside `runPass`. A seed never writes a projection's table or a snapshot. A
// record function that refuses answers `false` and writes nothing, so every call here turns a refusal
// into a failure that names the seed, the call and the PR.
import { landTicketEffect } from '@lingtai/conductor/ticket'
import { attemptStream, parsePayload, reduceTicket, ticketStream } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'
import {
  readDraft,
  recordPrClosed,
  recordPrDraftOpened,
  recordPrInProgress,
  recordPrMerged,
  readProjectEffect,
  registerProject,
  requestPrSubmit,
} from '@lingtai/project'
import { Effect } from 'effect'

import {
  DEFAULT_RED_EVIDENCE,
  HEAD,
  LANDING_BASE,
  MERGE_COMMIT,
  attemptEvents,
  landingEvents,
  longWorktree,
  waitsAtProposed,
  type Step,
} from './attempt.ts'
import { RESULTS_DIR, withResults } from '../attempt/results.ts'

/** What a seed is given: the store, and the writes that are not events. */
export interface SeedEnv {
  readonly store: EventStore
  /**
   * Makes the project's checkout, `{E2E_HOME}/<project>/repo`, and writes `{E2E_HOME}/<project>/recipe.yml`
   * naming it as `repo.remote`, as `lingtai add --local` does (the checkout itself is the remote, 0104 §15).
   */
  readonly recipe: (project: string) => Effect.Effect<void, Error>
  /** The number the project's own ticket table (`source.tickets: db`) gives the next ticket opened in it. */
  readonly nextTicket: (project: string) => Effect.Effect<number, Error>
  /** Opens a ticket in that table and answers the number it was given. */
  readonly openTicket: (
    project: string,
    ticket: { title: string; body: string; labels: readonly string[] },
  ) => Effect.Effect<number, Error>
}

export type Seed = (args: never, env: SeedEnv) => Effect.Effect<void, Error>

/**
 * A project with no owner is one `lingtai add --local` made, and its recipe says so twice: its tickets are in the
 * project's own table (`tickets: db`, numbered from 1) and its remote is its own checkout. A recipe with only the first
 * is one Lingtai never writes, and the board's queue refuses it by name (`ownerlessRefusal`, filter.ts).
 */
export const recipeFor = (remote: string) => `version: 2
mode: team
branch: { main: main, personal: lingtai-base }
repo: { remote: ${JSON.stringify(remote)} }
source: { kinds: [feature], tickets: db }
env: { plantAt: .env.local }
runtime: { agent: claude-code }
`

/** A seed's parent data is absent: the command exits 2 and the message names the seed to run first. */
export class NeedsFirst extends Error {
  override readonly name = 'NeedsFirst'
}

export const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)))

/** The project must be registered, or the seed to run first is `project`. */
const needsProject = (project: string, store: EventStore) =>
  Effect.gen(function* () {
    if ((yield* readProjectEffect(project, store)) === null) {
      return yield* Effect.fail(new NeedsFirst(`project ${project} is not registered; run the project seed first`))
    }
  })

export type Claim = { runId: string; title: string | null; kind: string | null }

/** The `TicketClaimed` on a ticket's stream, or null when the stream has none. */
export const readClaim = (project: string, number: string, store: EventStore) =>
  Effect.tryPromise({ try: () => store.read(ticketStream(project, number)), catch: toError }).pipe(
    Effect.map((rows) => (rows.find((e) => e.type === 'TicketClaimed')?.data as Claim | undefined) ?? null),
  )

/** The ticket's claim, or the seed to run first is `ticket`. */
const claimOf = (project: string, number: string, store: EventStore) =>
  Effect.gen(function* () {
    const claim = yield* readClaim(project, number, store)
    if (claim === null) {
      return yield* Effect.fail(
        new NeedsFirst(`ticket ${project}#${number} has no TicketClaimed; run the ticket seed first`),
      )
    }
    return claim
  })

const sha = (n: number, salt: string) => (salt + String(n)).padEnd(40, '0').slice(0, 40)

const refused = (seed: string, call: string, project: string, n: number) =>
  Effect.fail(new Error(`seed ${seed}: ${call} was refused for ${project} PR ${n}`))

/** A registered team project with no PRs yet. */
export const project = (args: { project: string }, env: SeedEnv): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const answer = yield* registerProject(
      args.project,
      { project: args.project, owner: null, base: 'main', configHash: 'seed', fromSha: 'seed' },
      { store: env.store },
    )
    if (answer.kind !== 'registered')
      return yield* Effect.fail(new Error(`seed project: registerProject answered ${answer.kind}`))
    yield* env.recipe(args.project)
  })

/**
 * A ticket on the board: opened in the project's ticket table, the way `source.tickets: db` numbers it, and then
 * claimed — its stream's `TicketClaimed`, whose `runId` names the `pass-` stream an attempt goes on. The table numbers
 * tickets from 1 in the order they are opened, so a number that is not the next one is refused before anything is
 * written: a claim on a number the table never gave is a history Lingtai cannot have (`TicketSourceConflict`).
 */
export const ticket = (
  args: { project: string; number: string; title?: string; kind?: string },
  env: SeedEnv,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    yield* needsProject(args.project, env.store)
    const next = yield* env.nextTicket(args.project)
    if (String(next) !== args.number) {
      return yield* Effect.fail(
        new Error(
          `seed ticket: ${args.project}'s tickets are numbered from 1 in the order they are opened, so the next one ` +
            `is ${next}, not ${args.number}; ask for ${next}`,
        ),
      )
    }
    const kind = args.kind ? args.kind : 'feature'
    const opened = yield* env.openTicket(args.project, {
      title: args.title ? args.title : `Ticket ${args.number}`,
      body: '',
      labels: [kind],
    })
    if (String(opened) !== args.number) {
      return yield* Effect.fail(
        new Error(`seed ticket: ${args.project}'s table numbered the ticket ${opened}, not ${args.number}`),
      )
    }
    const event = {
      type: 'TicketClaimed' as const,
      actor: 'conductor',
      data: parsePayload('TicketClaimed', {
        runId: attemptStream(randomUUID()),
        worker: 'conductor:seed',
        title: args.title ? args.title : null,
        kind,
      }),
    }
    yield* Effect.tryPromise({
      try: () => env.store.append(ticketStream(args.project, args.number), 0, [event]),
      catch: toError,
    })
  })

/** The committed use-case results `--results yes` writes: Allure's own files, real PNGs among them. */
export const RESULTS_FIXTURE = fileURLToPath(new URL('../attempt/fixture/', import.meta.url))

/**
 * Writes the fixture as the run's `verify/0-1/allure-results/` under `home` (the board's `stateDir()`: `E2E_HOME` is
 * `LINGTAI_HOME` for every seed) and the `commit` file the board judges freshness by, which names `HEAD`. Not an event:
 * it is the disk half of what the build's `verify` action logged.
 */
export const writeResults = (home: string, project: string, runId: string): Effect.Effect<string[], Error> =>
  Effect.tryPromise({
    try: () => {
      const dir = join(home, 'runs', project, runId, RESULTS_DIR)
      const results = join(dir, 'allure-results')
      return mkdir(results, { recursive: true })
        .then(() => readdir(RESULTS_FIXTURE))
        .then((names) =>
          Promise.all(names.map((n) => copyFile(join(RESULTS_FIXTURE, n), join(results, n)))).then(() => names),
        )
        .then((names) => writeFile(join(dir, 'commit'), `${HEAD}\n`).then(() => names))
    },
    catch: toError,
  })

/** An attempt on a ticket the `ticket` seed made: the steps it ran, in the `pass-` stream the claim names. */
export const attempt = (
  args: {
    project: string
    ticket: string
    until?: Step
    red?: Step
    evidence?: string
    worktree?: string
    results?: 'yes'
    home: string
  },
  env: SeedEnv,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const claim = yield* claimOf(args.project, args.ticket, env.store)
    const built = attemptEvents(claim.runId, {
      project: args.project,
      ticket: args.ticket,
      worktree: args.worktree ? args.worktree : longWorktree(args.home, args.project, args.ticket),
      evidence: args.evidence ? args.evidence : DEFAULT_RED_EVIDENCE,
      until: args.until ?? null,
      red: args.red ?? null,
    })
    const events = args.results === 'yes' ? withResults(built) : built
    // One append: a process that dies partway leaves the whole attempt or none of it.
    yield* Effect.tryPromise({ try: () => env.store.append(claim.runId, 0, events), catch: toError })
    if (args.results === 'yes') yield* writeResults(args.home, args.project, claim.runId)
  })

/**
 * A ticket whose attempt waits at `proposed` (`attempt --until review`), taken through `merge` and landed: the pass's
 * last rows and the lane's two in one append, then `TicketLanded` on the ticket as the conductor writes it. No draft
 * PR is made (`pr-history`'s). The attempt is finished by its `RunFinished` receipt, which closes the pass's rows: ending
 * `merge` alone leaves it `running`. Nothing is written on the ticket after `TicketLanded`: this recipe declares no `end:`.
 */
export const landing = (args: { project: string; ticket: string }, env: SeedEnv): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const { store } = env
    const claim = yield* claimOf(args.project, args.ticket, store)
    const id = ticketStream(args.project, args.ticket)
    const read = (stream: string) => Effect.tryPromise({ try: () => store.read(stream), catch: toError })
    if (reduceTicket(yield* read(id)).lifecycle.status === 'landed') {
      return yield* Effect.fail(new Error(`seed landing: ${args.project}#${args.ticket} is already landed`))
    }
    const rows = yield* read(claim.runId)
    if (!waitsAtProposed(rows as never)) {
      return yield* Effect.fail(
        new NeedsFirst(
          `ticket ${args.project}#${args.ticket}'s attempt is not waiting at proposed with review accepted; ` +
            `run the attempt seed with --until review first`,
        ),
      )
    }
    const { pass, lane } = landingEvents(claim.runId, { ...args, mergeCommit: MERGE_COMMIT, base: LANDING_BASE })
    const laneRows = yield* read(lane.streamId)
    yield* Effect.tryPromise({
      try: () =>
        store.appendAll([
          { streamId: claim.runId, expectedVersion: rows.length, events: pass },
          { streamId: lane.streamId, expectedVersion: laneRows.length, events: lane.events },
        ]),
      catch: toError,
    })
    yield* landTicketEffect(id, { mergeCommit: MERGE_COMMIT, base: LANDING_BASE, draft: null }, store)
  })

/** PRs that ended: each `merged` or `closed`, in the order of their numbers. */
export const prHistory = (
  args: { project: string; merged?: number[]; closed?: number[] },
  env: SeedEnv,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const p = args.project
    const { store } = env
    yield* needsProject(p, store)
    const all = [
      ...(args.merged ?? []).map((n) => [n, 'merged'] as const),
      ...(args.closed ?? []).map((n) => [n, 'closed'] as const),
    ].sort((a, b) => a[0] - b[0])
    // What the draft must hold after the last PR: each PR freezes the whole draft, a merge takes it all out of the
    // draft and a close hands it all back, so only the last PR's end decides.
    let expected: string[] = []
    for (const [n, how] of all) {
      // Each PR lands one ticket of its own, opened in the project's table so its number is one the table gave.
      const issue = String(yield* env.openTicket(p, { title: `Landed in PR ${n}`, body: '', labels: ['feature'] }))
      const mergeCommit = sha(n, 'c')
      const head = sha(n, 'a')
      yield* landTicketEffect(
        ticketStream(p, issue),
        { mergeCommit, base: 'lingtai-base', draft: { project: p } },
        store,
      )
      // Freeze what the draft holds, not only the ticket that just landed: tickets an earlier closed PR handed
      // back are in it, and freezing a part would drop them when this PR ends.
      const held = yield* readDraft(p, store)
      if (!held.some((t) => t.ticket === issue)) return yield* refused('prHistory', 'landTicketEffect', p, n)
      const asked = yield* requestPrSubmit(p, 'team', 'github', 'human:seed', store)
      if (asked.kind !== 'requested' || asked.n !== n) {
        return yield* Effect.fail(
          new Error(`seed prHistory: requestPrSubmit for ${p} answered ${JSON.stringify(asked)}, wanted PR ${n}`),
        )
      }
      const frozen = yield* recordPrInProgress(
        p,
        n,
        {
          branch: 'lingtai-base',
          main: 'main',
          frozenSha: head,
          prBranch: `lingtai-base-pr-${head.slice(0, 7)}`,
          tickets: held.map((t) => ({ ticket: t.ticket, mergeCommit: t.mergeCommit, title: `#${t.ticket}` })),
        },
        store,
      )
      if (!frozen) return yield* refused('prHistory', 'recordPrInProgress', p, n)
      const opened = yield* recordPrDraftOpened(
        p,
        n,
        { number: n, nodeId: `PR_seed_${n}`, url: `https://example.invalid/${p}/pull/${n}`, found: 'opened' },
        store,
      )
      if (!opened) return yield* refused('prHistory', 'recordPrDraftOpened', p, n)
      const ended =
        how === 'merged'
          ? yield* recordPrMerged(p, n, { how: 'host', headSha: head, mergeSha: sha(n, 'd') }, store)
          : yield* recordPrClosed(p, n, { headSha: head }, store)
      if (!ended) return yield* refused('prHistory', how === 'merged' ? 'recordPrMerged' : 'recordPrClosed', p, n)
      expected = how === 'merged' ? [] : held.map((t) => t.ticket)
    }
    // Read back what the page will read: the tickets the last PR handed back (none, if it merged) are in the draft,
    // or the seed fails by name. A ticket a later merged PR took has left the draft legitimately.
    const draft = yield* readDraft(p, store)
    const held = new Set(draft.map((t) => t.ticket))
    const lost = expected.filter((t) => !held.has(t))
    if (lost.length > 0) {
      return yield* Effect.fail(
        new Error(`seed prHistory: ${p}'s draft lost ${lost.join(', ')} that closed PRs handed back`),
      )
    }
  })

/** The home the seed writes to: `E2E_HOME` or a refusal. An inherited `LINGTAI_HOME` is never used in its place; unset would resolve to the operator's own `~/.lingtai`. */
export interface Refusal {
  readonly refused: string
}
export function homeOf(env: Record<string, string | undefined>): string | Refusal {
  const home = env.E2E_HOME
  if (home === undefined || home === '') {
    return { refused: 'E2E_HOME is not set; the seed never writes ~/.lingtai' }
  }
  return home
}
