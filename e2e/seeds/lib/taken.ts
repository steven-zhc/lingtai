// The independent read `taken-if:` answers with. It runs before the seed too (the pre-check), when nothing of this seed
// has run, so each check reads the data its flags name and answers `taken: false` (a `NotThere`) where that data is
// absent; a read that cannot be made at all is `is_error`. It never asks whether a command finished: the log is the
// only witness.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { integrationStream, reduceAttempt, reduceTicket, ticketStream } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'
import { listPrs, readDraft, readProjectEffect } from '@lingtai/project'
import { Effect } from 'effect'

import type { AttemptArgs } from './args.ts'
import { LANDING_BASE, MERGE_COMMIT, expectedSteps, type Shape } from './attempt.ts'
import { RESULTS_DIR } from '../attempt/results.ts'
import { NotThere } from './answer.ts'
import { main, usage } from './main.ts'
import { readClaim, toError } from './seeds.ts'

/** What a check reads: the store, and whether `{home}/<project>/recipe.yml` exists (the one read that is not the log). */
export interface TakenEnv {
  readonly store: EventStore
  readonly hasRecipe: (project: string) => boolean
  /** Whether the run's `verify/0-1/allure-results/` is on disk; left out, only what the log says is checked. */
  readonly hasResults?: (project: string, runId: string) => boolean
}

/** The data is not there (or is not what was asked for): `taken: false`. Any other failure is `is_error`. */
const fail = (message: string) => Effect.fail(new NotThere(message))

const registered = (project: string, env: TakenEnv) =>
  Effect.gen(function* () {
    if ((yield* readProjectEffect(project, env.store)) === null)
      return yield* fail(`project ${project} is not registered`)
  })

/** The project is registered and has its recipe.yml. */
export const projectTaken = (a: { project: string }, env: TakenEnv) =>
  Effect.gen(function* () {
    yield* registered(a.project, env)
    if (!env.hasRecipe(a.project)) return yield* fail(`project ${a.project} has no recipe.yml`)
    return [`project ${a.project}`]
  })

/** The project is registered and the ticket's stream has a `TicketClaimed` (with this title, when one is named). */
export const ticketTaken = (a: { project: string; number: string; title?: string }, env: TakenEnv) =>
  Effect.gen(function* () {
    yield* registered(a.project, env)
    const claim = yield* readClaim(a.project, a.number, env.store)
    if (claim === null) return yield* fail(`ticket ${a.project}#${a.number} has no TicketClaimed`)
    if (a.title !== undefined && claim.title !== a.title) {
      return yield* fail(
        `ticket ${a.project}#${a.number} is titled ${JSON.stringify(claim.title)}, wanted ${JSON.stringify(a.title)}`,
      )
    }
    return [`ticket ${a.project}#${a.number}: ${claim.runId}`]
  })

type Row = { type: string; data: any }

/** The ticket's claim names a `pass-` stream whose `StepEnded` rows are the ones `until` or `red` implies. */
export const attemptTaken = (a: AttemptArgs & { results?: 'yes' }, env: TakenEnv) =>
  Effect.gen(function* () {
    yield* registered(a.project, env)
    const claim = yield* readClaim(a.project, a.ticket, env.store)
    if (claim === null) return yield* fail(`ticket ${a.project}#${a.ticket} has no TicketClaimed`)
    const rows = (yield* Effect.tryPromise({ try: () => env.store.read(claim.runId), catch: toError })) as Row[]
    if (rows.length === 0) return yield* fail(`ticket ${a.project}#${a.ticket}'s attempt ${claim.runId} has no steps`)
    const shape: Shape = { until: a.until ?? null, red: a.red ?? null }
    const want = expectedSteps(shape)
    let ended = rows.filter((e) => e.type === 'StepEnded').map((e) => e.data.outcome)
    // A landing's rows follow `--until review` and nothing else: `proposed` ended, `merge` begun and ended, the receipt.
    const landed =
      a.until === 'review' &&
      rows.length >= 4 &&
      rows.slice(-4).map((e) => `${e.type}:${e.data.step ?? e.data.outcome?.step}`).join() ===
        'StepEnded:proposed,StepStarted:merge,StepEnded:merge,RunFinished:undefined'
    if (landed) ended = ended.slice(0, -2)
    const names = ended.map((o) => o.step as string)
    const said = `ticket ${a.project}#${a.ticket} ended ${names.join(',') || '(nothing)'}`
    if (names.length !== want.ended.length || want.ended.some((s, i) => names[i] !== s)) {
      return yield* fail(`${said}, wanted ${want.ended.join(',')}`)
    }
    const verdictOf = (o: any): string | undefined => o.actions[0]?.result?.assessment?.verdict
    for (const o of ended) {
      const red = o.step === a.red
      if (red && verdictOf(o) !== 'refused') return yield* fail(`${said}, but ${o.step} is not red`)
      if (!red && verdictOf(o) === 'refused') return yield* fail(`${said}, but ${o.step} is red`)
    }
    const last = rows[rows.length - 1]
    if (landed) {
      // The attempt was taken through the end by the landing seed: the steps up to review stand as asked.
    } else if (want.open !== null && !(last?.type === 'StepStarted' && last.data.step === want.open)) {
      return yield* fail(`${said}, which is not waiting at ${want.open}`)
    }
    else if (want.open === null && last?.type !== 'StepEnded') return yield* fail(`${said}, which has a step still open`)
    if (a.evidence !== undefined) {
      const got = ended.find((o) => o.step === a.red)?.actions[0]?.evidence
      if (got !== a.evidence) return yield* fail(`${said}, but the red step's evidence is not the one asked for`)
    }
    // `--results yes` is a `verify` action on the build step's outcome and the results on disk; without it, neither.
    const build = ended.find((o) => o.step === 'build')
    if (build !== undefined) {
      const logged = (build.actions as { plugin?: string }[]).some((x) => x.plugin === 'verify')
      if (logged !== (a.results === 'yes')) {
        return yield* fail(`${said}, but the build ${logged ? 'logged' : 'did not log'} a verify action`)
      }
    }
    if (a.results === 'yes' && env.hasResults !== undefined && !env.hasResults(a.project, claim.runId)) {
      return yield* fail(`${said}, but the run has no ${RESULTS_DIR}/allure-results on disk`)
    }
    if (a.worktree !== undefined) {
      const got = ended.find((o) => o.step === 'admit')?.actions[0]?.evidence
      if (got !== a.worktree) return yield* fail(`${said}, but the admit row's worktree is ${JSON.stringify(got)}`)
    }
    return [`${said}${landed ? '; landed' : want.open === null ? '' : `; waits at ${want.open}`}`]
  })

/** The ticket landed at the fixed merge commit, its attempt's `merge` integrated, and the lane holds the success. */
export const landingTaken = (a: { project: string; ticket: string }, env: TakenEnv) =>
  Effect.gen(function* () {
    yield* registered(a.project, env)
    const claim = yield* readClaim(a.project, a.ticket, env.store)
    if (claim === null) return yield* fail(`ticket ${a.project}#${a.ticket} has no TicketClaimed`)
    const read = (stream: string) => Effect.tryPromise({ try: () => env.store.read(stream), catch: toError })
    const id = ticketStream(a.project, a.ticket)
    const state = reduceTicket(yield* read(id))
    if (state.lifecycle.status !== 'landed' || state.landed?.mergeCommit !== MERGE_COMMIT) {
      return yield* fail(`ticket ${a.project}#${a.ticket} has not landed at ${MERGE_COMMIT}`)
    }
    const rows = yield* read(claim.runId)
    const pass = rows as Row[]
    // Ending `merge` leaves the attempt running: it is finished only by its receipt, `RunFinished`.
    if (reduceAttempt(rows).lifecycle.status !== 'finished') {
      return yield* fail(`ticket ${a.project}#${a.ticket}'s attempt ${claim.runId} is not finished: it has no RunFinished`)
    }
    const last = pass.filter((e) => e.type === 'StepEnded').at(-1)
    if (
      last === undefined ||
      last.data.outcome.step !== 'merge' ||
      last.data.outcome.actions[0]?.result?.integration?._tag !== 'Integrated'
    ) {
      return yield* fail(`ticket ${a.project}#${a.ticket}'s attempt ${claim.runId} does not end in an integrated merge`)
    }
    const lane = (yield* read(integrationStream(a.project, LANDING_BASE))) as Row[]
    if (!lane.some((e) => e.type === 'IntegrationSucceeded' && e.data.ticketId === id)) {
      return yield* fail(`${a.project}'s ${LANDING_BASE} lane has no IntegrationSucceeded for ${id}`)
    }
    return [`ticket ${a.project}#${a.ticket} landed as ${MERGE_COMMIT.slice(0, 7)}`]
  })

/** Every PR the flags name stands in the state named; with none named, at least one PR has merged or closed. */
export const prHistoryTaken = (a: { project: string; merged: number[]; closed: number[] }, env: TakenEnv) =>
  Effect.gen(function* () {
    yield* registered(a.project, env)
    if (!env.hasRecipe(a.project)) return yield* fail(`project ${a.project} has no recipe.yml`)
    const prs = yield* listPrs(a.project, env.store)
    const lines = [`project ${a.project}`, ...prs.map((pr) => `  PR ${pr.n}: ${pr.status}`)]
    const wanted = [...a.merged.map((n) => [n, 'merged'] as const), ...a.closed.map((n) => [n, 'closed'] as const)]
    for (const [n, status] of wanted) {
      const got = prs.find((pr) => pr.n === n)?.status
      if (got !== status) return yield* fail(`${a.project} PR ${n} is ${got ?? 'absent'}, wanted ${status}`)
    }
    if (wanted.length === 0 && !prs.some((pr) => pr.status === 'merged' || pr.status === 'closed')) {
      return yield* fail(`${a.project} has no PR that merged or closed`)
    }
    const draft = yield* readDraft(a.project, env.store)
    return [...lines, `  draft: ${draft.map((t) => `#${t.ticket}`).join(', ') || '(empty)'}`]
  })

/** The entry a seed's `taken.ts` calls: its flags are parsed first (a refusal is `is_error`), then its check runs and answers. */
export async function takenBy<A>(
  parsed: A | { refused: string },
  line: string,
  check: (a: A, env: TakenEnv) => Effect.Effect<string[], Error>,
): Promise<never> {
  if (typeof parsed === 'object' && parsed !== null && 'refused' in parsed) {
    return usage(String(parsed.refused), line, 'taken-if')
  }
  return main(
    (home, store) =>
      check(parsed as A, {
        store,
        hasRecipe: (p) => existsSync(join(home, p, 'recipe.yml')),
        hasResults: (p, runId) => existsSync(join(home, 'runs', p, runId, RESULTS_DIR, 'allure-results')),
      }),
    undefined,
    'taken-if',
  )
}
