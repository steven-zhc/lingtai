import { existsSync, readdirSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { parsePayload } from '@lingtai/domain'
import { Effect } from 'effect'

import {
  DEFAULT_RED_EVIDENCE,
  HEAD,
  attemptEvents,
  longWorktree,
  type Step,
} from '../lib/attempt.ts'
import { NeedsFirst, readClaim, toError, type SeedEnv } from '../lib/seeds.ts'

/** Where the `results` fixture's files go, under the run's directory: round 0 (the build's), execution 1. */
export const RESULTS_DIR = join('verify', '0-1')

type Events = ReturnType<typeof attemptEvents>

const endsBuild = (e: Events[number]): boolean =>
  e.type === 'StepEnded' && (e.data as { outcome?: { step?: string } }).outcome?.step === 'build'

/**
 * `--results yes` (#1961): the attempt's events with a `verify` action on the build step's outcome. It is the log's own
 * proof that acceptance ran on this commit, which makes the board's Use cases chip appear and the results read as this
 * commit's. Red with the build when the build is red; a green build with red use cases is a real state too.
 */
export const withResults = (events: Events): Events =>
  events.map((e) => {
    const data = e.data as { outcome?: { step?: string; actions: Record<string, unknown>[] } }
    if (e.type !== 'StepEnded' || data.outcome?.step !== 'build') return e
    const first = data.outcome.actions[0] as { evidence: string; result: unknown }
    const verify = {
      plugin: 'verify',
      name: 'acceptance',
      onSha: HEAD,
      evidence: first.evidence,
      yields: 'verdict',
      result: first.result,
    }
    const next = { ...data, outcome: { ...data.outcome, actions: [...data.outcome.actions, verify] } }
    return { ...e, data: parsePayload('StepEnded', next) } as (typeof events)[number]
  })

/** The committed use-case results `--results yes` writes: Allure's own files, real PNGs among them. */
export const RESULTS_FIXTURE = fileURLToPath(new URL('./fixture/', import.meta.url))

/** The earlier rounds `--rounds yes` adds (#1962): one directory per round, holding only `*-result.json` (the squares read nothing else). */
export const ROUNDS_FIXTURE = fileURLToPath(new URL('./fixture-rounds/', import.meta.url))

/** The execution directories `--rounds yes` writes, oldest first; `2-1` is the `results` fixture itself. */
export const ROUND_DIRS = ['0-1', '1-1', '2-1'] as const

/** Where a round's files come from, later ones over earlier: the last round is the `results` fixture, its use cases retitled by `fixture-rounds/2-1`. */
const sourcesOf = (name: string): string[] =>
  name === '2-1' ? [RESULTS_FIXTURE, join(ROUNDS_FIXTURE, name)] : [join(ROUNDS_FIXTURE, name)]

/** What a directory must hold for a round to be whole: the fixture's file names, and for the last round the attachments too. */
const filesOf = (name: string): string[] => [...new Set(sourcesOf(name).flatMap((d) => readdirSync(d)))]

/**
 * Writes the fixture as the run's `verify/0-1/allure-results/` under `home` (the board's `stateDir()`: `E2E_HOME` is
 * `LINGTAI_HOME` for every seed) and the `commit` file the board judges freshness by, which names `HEAD`. Not an event:
 * it is the disk half of what the build's `verify` action logged. Built beside the directory, under a name only this
 * process uses, and renamed into place, so a process that dies while copying leaves no `verify/0-1` for a taken-if to
 * mistake for the whole. **A directory that is already whole is never touched**: it is some invocation's published
 * result, and a second seed for the same ticket must leave it as it found it.
 *
 * With `rounds` (#1962) the three rounds `0-1`, `1-1` and `2-1` are built under one partial directory and published by one
 * rename of `verify/` itself, so no death part-way leaves a round for a taken-if to mistake for the whole.
 */
export const writeResults = (
  home: string,
  project: string,
  runId: string,
  rounds = false,
): Effect.Effect<string[], Error> =>
  Effect.tryPromise({
    try: async () => {
      const run = join(home, 'runs', project, runId)
      const names = rounds ? [...ROUND_DIRS] : ['0-1']
      const target = rounds ? join(run, 'verify') : join(run, RESULTS_DIR)
      const here = await readdir(RESULTS_FIXTURE)
      if (resultsWritten(home, project, runId, rounds)) return here
      const partial = `${target}.partial-${process.pid}`
      try {
        await rm(partial, { recursive: true, force: true })
        for (const name of names) {
          const into = rounds ? join(partial, name) : partial
          await mkdir(join(into, 'allure-results'), { recursive: true })
          for (const from of rounds ? sourcesOf(name) : [RESULTS_FIXTURE]) {
            const files = await readdir(from)
            await Promise.all(files.map((n) => copyFile(join(from, n), join(into, 'allure-results', n))))
          }
          await writeFile(join(into, 'commit'), `${HEAD}\n`)
        }
        // Publish by rename alone, and never delete what stands at `target`: a check that a directory is whole, followed by
        // a delete, does not own it, since another invocation may publish between the two. A rename onto a directory
        // that is not empty fails, and then whoever got there first owns it.
        try {
          await rename(partial, target)
        } catch (e) {
          const code = (e as NodeJS.ErrnoException).code
          if ((code === 'ENOTEMPTY' || code === 'EEXIST') && resultsWritten(home, project, runId, rounds)) return here
          if (code === 'ENOTEMPTY' || code === 'EEXIST') {
            throw new Error(`${target} exists and is not whole; it was left as found, remove it by hand`)
          }
          throw e
        }
        return here
      } finally {
        await rm(partial, { recursive: true, force: true })
      }
    },
    catch: toError,
  })

/** Whether the run's `verify/0-1/` (with `rounds`, `0-1`, `1-1` and `2-1`) holds every fixture file and the `commit` file: what `writeResults` leaves, whole or not at all. */
export const resultsWritten = (home: string, project: string, runId: string, rounds = false): boolean => {
  const there = (path: string): string[] => {
    try {
      return readdirSync(path)
    } catch {
      return []
    }
  }
  const names = rounds ? [...ROUND_DIRS] : ['0-1']
  return names.every((name) => {
    const dir = join(home, 'runs', project, runId, 'verify', name)
    const have = new Set(there(join(dir, 'allure-results')))
    const want = rounds ? filesOf(name) : readdirSync(RESULTS_FIXTURE)
    return want.every((n) => have.has(n)) && existsSync(join(dir, 'commit'))
  })
}

/** The `attempt` seed with `--results yes`: the lib's `attempt`, with the verify action and the files (#1961). */
export const attemptWithResultsSeed = (
  args: {
    project: string
    ticket: string
    until?: Step
    red?: Step
    evidence?: string
    worktree?: string
    results?: 'yes'
    rounds?: 'yes'
    home: string
  },
  env: SeedEnv,
): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const claim = yield* readClaim(args.project, args.ticket, env.store)
    if (claim === null) {
      return yield* Effect.fail(
        new NeedsFirst(`ticket ${args.project}#${args.ticket} has no TicketClaimed; run the ticket seed first`),
      )
    }
    const built = attemptEvents(claim.runId, {
      project: args.project,
      ticket: args.ticket,
      worktree: args.worktree ? args.worktree : longWorktree(args.home, args.project, args.ticket),
      evidence: args.evidence ? args.evidence : DEFAULT_RED_EVIDENCE,
      until: args.until ?? null,
      red: args.red ?? null,
    })
    if (args.results === 'yes' && !built.some(endsBuild)) {
      return yield* Effect.fail(
        new Error('--results yes needs an attempt that reaches build (--until build or later, or --red build/review)'),
      )
    }
    const events = args.results === 'yes' ? withResults(built) : built
    // Ownership first: the stream is this seed's to write only while it is empty, and nothing on disk is touched before
    // that is known, so a second invocation for the same ticket changes nothing the first one published.
    if (args.results === 'yes') {
      const held = yield* Effect.tryPromise({ try: () => env.store.read(claim.runId), catch: toError })
      if (held.length > 0) {
        return yield* Effect.fail(
          new Error(`attempt ${claim.runId} of ${args.project}#${args.ticket} already has events; nothing was written`),
        )
      }
    }
    // The files first, whole or not there: the events are the claim that they exist, so they are appended last, in one
    // append, and a process that dies partway leaves no events for files that are not on disk.
    if (args.results === 'yes') yield* writeResults(args.home, args.project, claim.runId, args.rounds === 'yes')
    yield* Effect.tryPromise({ try: () => env.store.append(claim.runId, 0, events), catch: toError })
  })
