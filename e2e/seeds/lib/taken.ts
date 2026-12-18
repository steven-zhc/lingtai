// The independent read `taken-if:` prints into seeds.log. It runs before the seed too (the pre-check), when nothing of
// this seed has run, so each check reads the data its flags name and answers *not taken* (a failure of one line) where
// that data is absent. It never asks whether a command finished: the log is the only witness.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { ticketStream } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'
import { listPrs, readDraft, readProjectEffect } from '@lingtai/project'
import { Effect } from 'effect'

import type { AttemptArgs } from './args.ts'
import { expectedSteps, type Shape } from './attempt.ts'
import { main, usage } from './main.ts'
import { readClaim, toError } from './seeds.ts'
import type { WaitArgs } from './wait.ts'

/** What a check reads: the store, and whether `{home}/<project>/recipe.yml` exists (the one read that is not the log). */
export interface TakenEnv {
  readonly store: EventStore
  readonly hasRecipe: (project: string) => boolean
}

const fail = (message: string) => Effect.fail(new Error(message))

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
export const attemptTaken = (a: AttemptArgs, env: TakenEnv) =>
  Effect.gen(function* () {
    yield* registered(a.project, env)
    const claim = yield* readClaim(a.project, a.ticket, env.store)
    if (claim === null) return yield* fail(`ticket ${a.project}#${a.ticket} has no TicketClaimed`)
    const rows = (yield* Effect.tryPromise({ try: () => env.store.read(claim.runId), catch: toError })) as Row[]
    if (rows.length === 0) return yield* fail(`ticket ${a.project}#${a.ticket}'s attempt ${claim.runId} has no steps`)
    const shape: Shape = { until: a.until ?? null, red: a.red ?? null }
    const want = expectedSteps(shape)
    const ended = rows.filter((e) => e.type === 'StepEnded').map((e) => e.data.outcome)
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
    if (want.open !== null && !(last?.type === 'StepStarted' && last.data.step === want.open)) {
      return yield* fail(`${said}, which is not waiting at ${want.open}`)
    }
    if (want.open === null && last?.type !== 'StepEnded') return yield* fail(`${said}, which has a step still open`)
    if (a.evidence !== undefined) {
      const got = ended.find((o) => o.step === a.red)?.actions[0]?.evidence
      if (got !== a.evidence) return yield* fail(`${said}, but the red step's evidence is not the one asked for`)
    }
    if (a.worktree !== undefined) {
      const got = ended.find((o) => o.step === 'admit')?.actions[0]?.evidence
      if (got !== a.worktree) return yield* fail(`${said}, but the admit row's worktree is ${JSON.stringify(got)}`)
    }
    return [`${said}${want.open === null ? '' : `; waits at ${want.open}`}`]
  })

/** The ticket's attempt is routed to a person on its `pass-` stream and the ticket's own stream holds the `WaitStarted` for it. */
export const waitTaken = (a: WaitArgs, env: TakenEnv) =>
  Effect.gen(function* () {
    yield* registered(a.project, env)
    const claim = yield* readClaim(a.project, a.ticket, env.store)
    if (claim === null) return yield* fail(`ticket ${a.project}#${a.ticket} has no TicketClaimed`)
    const at = `ticket ${a.project}#${a.ticket}`
    const pass = (yield* Effect.tryPromise({ try: () => env.store.read(claim.runId), catch: toError })) as Row[]
    if (!pass.some((e) => e.type === 'ProposalRouted')) return yield* fail(`${at}'s attempt was not routed`)
    const rows = (yield* Effect.tryPromise({
      try: () => env.store.read(ticketStream(a.project, a.ticket)),
      catch: toError,
    })) as Row[]
    const started = rows.find((e) => e.type === 'WaitStarted' && e.data.reason?.run?.runId === claim.runId)
    if (started === undefined) return yield* fail(`${at} has no WaitStarted for ${claim.runId}`)
    if (a.reason !== undefined && started.data.reason?.proposal?.output !== a.reason) {
      return yield* fail(`${at}'s wait does not carry the reason asked for`)
    }
    return [`${at} waits on a person: ${started.data.reason._tag}`]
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

/** The entry a seed's `taken.ts` calls: its flags are parsed first (a refusal is exit 2), then its check runs. */
export async function takenBy<A>(
  parsed: A | { refused: string },
  line: string,
  check: (a: A, env: TakenEnv) => Effect.Effect<string[], Error>,
): Promise<never> {
  if (typeof parsed === 'object' && parsed !== null && 'refused' in parsed) usage(String(parsed.refused), line)
  return main((home, store) =>
    check(parsed as A, { store, hasRecipe: (p) => existsSync(join(home, p, 'recipe.yml')) }).pipe(
      Effect.map((lines) => void lines.forEach((l) => console.log(l))),
    ),
  )
}
