/**
 * `lingtai seed write "<sentence>"`, `seed merge <name>` and `seed drop <name>` (#1705, ADR 0132 §13): an agent
 * writes a seed on a branch `seed/<name>`, in a worktree of Lingtai's own cut from the project's mirror, and a person
 * lands it or drops it. Neither touches the person's checkout.
 *
 * Like `seed run` these are not passes: no conductor lock, no event, no `RunSpent`, no ceiling check. What is spent is
 * printed at the end.
 *
 * **The agent does not run `seed run`; `seed write` does, between the agent's rounds.** The agent runs inside srt and
 * `seed run` starts srt again for every seed command (ADR 0127 §1: srt is the only boundary and cannot nest), so an
 * agent that called it would fail on the sandbox rather than on the seed. Each round is a new run, briefed with the
 * last verdict, as `pr-resolve.ts` briefs its rounds.
 *
 * Everything outside the process is reached through `SeedBranchParts`, so the tests run on fakes for git, the runtime
 * and `verifySeed`, as `SeedParts` does for `verifySeed`.
 */
import { posix } from 'node:path'

import type { SeedEvent } from '@lingtai/verify'
import type { EnvironmentFailed } from '@lingtai/verify/environment'
import { Effect, Scope } from 'effect'

import { type ClaimAnswer, holderLine } from './seed-claim.ts'
import { livePrint, printOf, type VerifyPrint } from './verify-print.ts'
import { type Spend, spendLine } from './verify.ts'

/** What git said: `code` 0 is success. Only a failure to run git at all is an error. */
export interface GitAnswer {
  code: number
  stdout: string
  stderr: string
}

export interface GitWhere {
  /** A directory; absent is the project's mirror. */
  cwd?: string
  /** Reaches the remote, so the project's token is given. */
  remote?: boolean
  /** Writes to the mirror's own metadata, so it holds the mirror's write lock. */
  write?: boolean
}

export interface SeedFacts {
  project: string
  /** `verify.seeds`, relative to the checkout. */
  seeds: string
  /** The branch the seed is cut from and lands on: `branch.personal` in team mode, `branch.main` in solo. */
  target: string
  /** `runtime.limits.run`. */
  limits: { wallMs: number; turns?: number; usd?: number }
  runtime: string
  /** Where a worktree of this project with this id lives. */
  worktreeOf: (id: string) => string
  /** The directory that holds them. */
  worktreesDir: string
}

export interface AgentRequest {
  runId: string
  cwd: string
  prompt: string
  limits: { wallMs: number; turns?: number; usd?: number }
  signal: AbortSignal
}

export interface AgentOutcome {
  turns: number
  durationMs: number
  costUsd: number | null
  failure: { kind: string; detail: string } | null
}

export interface TryRequest {
  name: string
  sentence: string
  env: string | null
  /** The seed worktree: the seeds and the environment's `workdir` come from here. */
  root: string
  abort: AbortController
  /** What is left of the command's one bound: the try stops when either is spent. */
  limits: { wallMs: number; usd?: number }
  tally: (model: string, costUsd: number | null, ms: number) => void
}

export interface TryResult {
  /** `verifySeed`'s own code: 0 took, 1 did not take, 2 could not be tried, 130 interrupted. */
  code: number
  /** What it printed, in order. */
  lines: string[]
  /** The path of `seeds.log`, when one was written. */
  seedsLog: string | null
  /** Set when the try was stopped because the bound it was given ran out, not because of Ctrl+C. */
  exhausted?: 'time' | 'budget'
  /** The param the seed `repeats` on, when it was asked for twice in one environment (#1875); null or absent when it ran once. */
  repeats?: string | null
  /** What the port reported, in order across both lines: the second line is what follows the second `chain`. */
  events?: readonly SeedEvent[]
}

/**
 * What became of the lowest seed on the second line of a try that asked for two (#1875). A skipped `given:` passes, so
 * only the events can say it: `took` is a second row, `skipped` is a check that could not tell it from the first, and
 * `unproven` is a second line that did not vary the param (the params call's fault, not the seed's).
 */
export type SecondLine = { kind: 'took' } | { kind: 'skipped' } | { kind: 'unproven'; why: string }

export const secondLineOf = (events: readonly SeedEvent[], seed: string, param: string): SecondLine => {
  const lines: SeedEvent[][] = []
  for (const event of events) {
    if (event.kind === 'chain') lines.push([])
    lines[lines.length - 1]?.push(event)
  }
  const paramsIn = (line: readonly SeedEvent[] | undefined): Record<string, string> | null => {
    const found = line?.find((e) => e.kind === 'params' && e.seed === seed)
    return found?.kind === 'params' ? found.params : null
  }
  const first = paramsIn(lines[0])
  const second = paramsIn(lines[1])
  if (first === null || second === null) return { kind: 'unproven', why: 'the second line did not run' }
  if ((first[param] ?? '') === (second[param] ?? '')) {
    return {
      kind: 'unproven',
      why: `the second line chose the same ${param} as the first (${JSON.stringify(first[param] ?? '')}), so it proves nothing about telling two apart`,
    }
  }
  const moved = Object.keys({ ...first, ...second }).filter(
    (k) => k !== param && (first[k] ?? '') !== (second[k] ?? ''),
  )
  // A parent's params count too: a changed login makes a different session, which has no row to find.
  const everySeed = (line: readonly SeedEvent[] | undefined): Map<string, Record<string, string>> =>
    new Map((line ?? []).flatMap((e) => (e.kind === 'params' && e.seed !== seed ? [[e.seed, e.params] as const] : [])))
  const firstParents = everySeed(lines[0])
  const secondParents = everySeed(lines[1])
  for (const name of new Set([...firstParents.keys(), ...secondParents.keys()])) {
    const a = firstParents.get(name) ?? {}
    const b = secondParents.get(name) ?? {}
    for (const k of Object.keys({ ...a, ...b })) {
      if ((a[k] ?? '') !== (b[k] ?? '')) moved.push(`${name}.${k}`)
    }
  }
  if (moved.length > 0) {
    return {
      kind: 'unproven',
      why: `the second line changed ${moved.join(', ')} as well as ${param}, so a check that skipped or took it would not be answering for ${param}`,
    }
  }
  const ended = lines[1]!.find((e) => (e.kind === 'took' || e.kind === 'skipped') && e.seed === seed)
  if (ended?.kind === 'skipped') return { kind: 'skipped' }
  if (ended?.kind === 'took') return { kind: 'took' }
  return { kind: 'unproven', why: `${seed} neither took nor was skipped on the second line` }
}

/** Everything a command reaches for outside itself, once the project is known. */
export interface SeedSession {
  facts: SeedFacts
  /** The text of the `write-seed` skill. A file that cannot be read is an error, never an empty string. */
  skill: Effect.Effect<string, Error>
  /** Fetches the mirror. */
  fetch: Effect.Effect<void, Error>
  git: (args: string[], where?: GitWhere) => Effect.Effect<GitAnswer, Error>
  /** The branch's checkout path where the remote is a local repository that has it checked out; null otherwise. */
  checkedOut: (branch: string) => Effect.Effect<string | null, Error>
  readText: (path: string) => Effect.Effect<string | null, Error>
  list: (dir: string) => Effect.Effect<string[], Error>
  remove: (path: string) => Effect.Effect<void, Error>
  /**
   * Takes a worktree's id for this command alone, until the scope ends: `ok` when it is ours, otherwise the holder the kernel's file
   * lock names (null when it did not name itself). The kernel holds the claim, so a holder that died never holds it and a
   * refusal always means the holder is running. Every command that removes or moves a worktree takes it first,
   * so two of them never work on the same one, and a worktree nobody holds is one nobody is using.
   */
  claim: (id: string) => Effect.Effect<ClaimAnswer, Error, Scope.Scope>
  /** The seeds under `dir` that `readSeeds` accepts, and the ones it refuses. */
  readSeeds: (dir: string) => Effect.Effect<{ names: string[]; refused: { name: string; reason: string }[] }, Error>
  agent: (request: AgentRequest) => Effect.Effect<AgentOutcome, Error>
  verify: (request: TryRequest) => Effect.Effect<TryResult, Error>
  now: () => number
  stamp: () => string
  /** A signal of the caller's own, in place of Ctrl+C: a test aborts it. */
  abort?: AbortController
  /**
   * Makes a fresh worktree ready to run in: the recipe's own `steps.prepared` `run:` actions, in order, in `root`. `seed run`
   * hands it to `verifySeed`, which calls it once a seed is chosen. Absent where there is nothing to run.
   */
  prepare?: (root: string, signal: AbortSignal, log: (line: string) => void) => Effect.Effect<void, EnvironmentFailed>
}

export interface SeedBranchParts {
  /** A string is the refusal to print. */
  open: (project: string | null) => Effect.Effect<SeedSession | string, Error>
}

export interface SeedWorld {
  log: (line: string) => void
  err: (line: string) => void
  /** How lines are set apart (#1726); absent is plain text. */
  print?: VerifyPrint
}

const liveWorld: SeedWorld = { log: (l) => console.log(l), err: (l) => console.error(l), print: livePrint() }

export interface SeedNewOptions {
  sentence: string
  project: string | null
  env: string | null
}

// --- naming --------------------------------------------------------------------------------------------------

const branchOf = (name: string): string => `seed/${name}`
// A seed's name is `[A-Za-z0-9][A-Za-z0-9_-]*` and never holds a dot, so the first dot ends the namespace: `seed.<name>`,
// `seed-merge.<name>` and `seed-pending.<stamp>` cannot name one another's worktree whatever a seed is called.
const worktreeId = (name: string): string => `seed.${name}`
const mergeWorktreeId = (name: string): string => `seed-merge.${name}`
const PENDING = 'seed-pending.'
/** A `seed run`'s own worktree. `seed-run-kept.` (`--keep`) is a different namespace on purpose: nothing sweeps it. */
const RUN = 'seed-run.'
export const RUN_KEPT = 'seed-run-kept.'
/** A `verify init`'s own worktree (#1818): removed when the command ends, and by the next sweep if it was killed. */
export const VERIFY_INIT = 'verify-init.'
/** What the next `seed write`, `seed run`, `verify init` or `verify run` removes when no live command holds it. */
/** A `verify run --env`'s own worktree (#1829); `verify-run-kept.` (`--keep`) is a namespace nothing sweeps, as with `seed run`. */
export const VERIFY_RUN = 'verify-run.'
export const VERIFY_RUN_KEPT = 'verify-run-kept.'
const SWEPT: readonly string[] = [PENDING, RUN, VERIFY_INIT, VERIFY_RUN]

/** The paths `git status --porcelain -z -uall` names, each with its two-letter status. */
export const changedPaths = (porcelainZ: string): { status: string; path: string }[] => {
  const parts = porcelainZ.split('\0').filter((p) => p !== '')
  const out: { status: string; path: string }[] = []
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i]!
    const status = entry.slice(0, 2)
    out.push({ status, path: entry.slice(3) })
    // A rename or a copy is followed by the path it came from, which the round touched as well: a rename out of a seed's
    // directory removes a file there.
    if (status[0] === 'R' || status[0] === 'C') {
      i += 1
      out.push({ status, path: parts[i]! })
    }
  }
  return out
}

/**
 * `verify.seeds` as git writes a path: `./e2e/seeds`, `e2e//seeds/` and `e2e/seeds` are one directory, and git reports
 * `e2e/seeds/...` for all of them.
 */
export const normalizeSeeds = (seeds: string): string => {
  const normal = posix.normalize(seeds.replace(/\\/g, '/')).replace(/\/+$/, '')
  return normal === '.' ? '' : normal
}

/** The prefix every path under the seeds directory starts with: empty where the seeds are the checkout's root. */
const seedsPrefix = (seeds: string): string => {
  const normal = normalizeSeeds(seeds)
  return normal === '' ? '' : `${normal}/`
}

/** The directories directly under `seeds` that a set of paths touches, and the paths that are not under any of them. */
export const seedDirsOf = (seeds: string, paths: readonly string[]): { dirs: string[]; outside: string[] } => {
  const prefix = seedsPrefix(seeds)
  const dirs = new Set<string>()
  const outside: string[] = []
  for (const path of paths) {
    const rest = path.startsWith(prefix) ? path.slice(prefix.length) : null
    const dir = rest === null ? null : rest.split('/')[0]!
    if (dir === null || dir === '' || !rest!.includes('/')) outside.push(path)
    else dirs.add(dir)
  }
  return { dirs: [...dirs], outside }
}

// --- the brief -----------------------------------------------------------------------------------------------

export interface BriefInput {
  skill: string
  sentence: string
  seeds: string
  target: string
  /** The name once chosen; null in the first round. */
  name: string | null
  /** What the last round left to say: a verdict, the tail of `seeds.log`, a refused path or name. */
  notes: readonly string[]
}

/** The parent a refusal says has no seed yet, or null: `needs names "book", which is no seed under verify.seeds`. */
export const missingParent = (reason: string | undefined): string | null =>
  reason === undefined
    ? null
    : (/needs names "([^"]+)", which is no seed under verify\.seeds/.exec(reason)?.[1] ?? null)

/** Why `seed write` stops when the seed needs a parent nobody has written: the person writes that one first. */
export const parentFirst = (seed: string, parent: string): string =>
  `${seed} needs ${parent}, which has no seed yet — write that one first (lingtai seed write "<a ${parent}>"), then this one again`

/** The agent's brief: the skill, then the state wanted, then what Lingtai does around the agent's turn. */
export const briefOf = (input: BriefInput): string =>
  [
    input.skill.trimEnd(),
    '---',
    `The state wanted: ${input.sentence}`,
    input.name === null
      ? `You are in a checkout of the project at ${input.target}. Write the seed under ${input.seeds}/<name>/ — write exactly one seed directory, the one for the lowest kind of data the sentence needs (the kind that rests on the others, not their parent), and extend the seed for that kind if there is one. Change nothing outside it.`
      : `You are in a checkout of the project, on the branch seed/${input.name}. The seed is ${input.seeds}/${input.name}/. Change nothing outside it.`,
    'Lingtai tries the seed after your turn. Do not run `lingtai` or the seed’s commands yourself. End your turn when the seed is written; the result is given to you if another round is needed.',
    ...(input.notes.length === 0 ? [] : ['What happened since your last turn:', ...input.notes.map((n) => `- ${n}`)]),
  ].join('\n\n')

// --- git helpers ---------------------------------------------------------------------------------------------

const failedWith = (what: string, a: GitAnswer): Error =>
  new Error(`${what}: ${(a.stderr || a.stdout).trim() || `git exited ${a.code}`}`)

/** A git that must succeed: a non-zero exit is an error saying `what` failed. */
const must = (session: SeedSession, what: string, args: string[], where?: GitWhere): Effect.Effect<string, Error> =>
  session
    .git(args, where)
    .pipe(Effect.flatMap((a) => (a.code === 0 ? Effect.succeed(a.stdout) : Effect.fail(failedWith(what, a)))))

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/**
 * The worktree removed: its directory and git's registration of it. Both steps tolerate their target already being gone,
 * so `seed drop` and a rerun of `seed merge` can share them without taking turns.
 */
export const removeWorktree = (session: SeedSession, path: string): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    yield* session.remove(path)
    yield* must(session, 'git worktree prune', ['worktree', 'prune'], { write: true })
  })

/**
 * Takes every worktree in `ids` for this command, or fails naming the one another live command holds, before anything is
 * done to any of them. They are taken in the order given and released with the scope.
 */
const claimAll = (session: SeedSession, ids: readonly string[]): Effect.Effect<void, Error, Scope.Scope> =>
  Effect.gen(function* () {
    for (const id of ids) {
      const answer = yield* session.claim(id)
      if (!answer.ok) {
        return yield* Effect.fail(
          new Error(
            `the worktree ${session.facts.worktreeOf(id)} is in use by another seed command (${holderLine(answer.holder)}) — nothing was changed`,
          ),
        )
      }
    }
  })

/** A remote branch's sha: null when it is absent, an error when it could not be read (never taken as absent). */
export const remoteSha = (session: SeedSession, branch: string): Effect.Effect<string | null, Error> =>
  Effect.gen(function* () {
    const a = yield* session.git(['ls-remote', '--heads', 'origin', `refs/heads/${branch}`], { remote: true })
    if (a.code !== 0) return yield* Effect.fail(failedWith(`could not read ${branch} on origin`, a))
    const line = a.stdout.split('\n').find((l) => l.endsWith(`refs/heads/${branch}`))
    return line === undefined ? null : line.split(/\s+/)[0]!
  })

/** Ctrl+C: a listener of our own aborts, removed with the scope. */
const interruptible = (session: SeedSession): Effect.Effect<AbortController, never, Scope.Scope> =>
  Effect.gen(function* () {
    const abort = session.abort ?? new AbortController()
    if (session.abort === undefined) {
      const onSignal = (): void => abort.abort()
      const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const
      yield* Effect.acquireRelease(
        Effect.sync(() => {
          for (const s of signals) process.on(s, onSignal)
        }),
        () =>
          Effect.sync(() => {
            for (const s of signals) process.off(s, onSignal)
          }),
      )
    }
    return abort
  })

/**
 * What a worktree holds that nothing else has: uncommitted changes, a merge in progress, or a commit that `within` (the ref
 * or sha that is to have everything on it) does not contain. A worktree that holds none of that is worth nothing to keep.
 */
const holdsWork = (session: SeedSession, path: string, within: string): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    const dirty = yield* session.git(['status', '--porcelain', '-uall'], { cwd: path })
    const midMerge = yield* session.git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: path })
    const inTarget = yield* session.git(['merge-base', '--is-ancestor', 'HEAD', within], { cwd: path })
    return dirty.code !== 0 || dirty.stdout.trim() !== '' || midMerge.code === 0 || inTarget.code !== 0
  })

/**
 * The pending worktrees (`seed-pending.<stamp>`) of `seed write` commands that are gone: one that was interrupted, or that
 * stopped before its seed had a name, leaves one that no `seed drop <name>` can address. A pending worktree whose command
 * still runs is held, and is not touched. A failure here is said and does not stop the command that is starting.
 */
const reclaimPending = (session: SeedSession, world: SeedWorld): Effect.Effect<void, Error> =>
  Effect.gen(function* () {
    const listed = yield* session.list(session.facts.worktreesDir)
    for (const id of listed.filter((l) => SWEPT.some((p) => l.startsWith(p)))) {
      const path = session.facts.worktreeOf(id)
      const reclaimed = yield* Effect.scoped(
        Effect.gen(function* () {
          if (!(yield* session.claim(id)).ok) return false
          yield* removeWorktree(session, path)
          return true
        }),
      ).pipe(Effect.result)
      if (reclaimed._tag === 'Failure')
        world.err(`an abandoned worktree ${path} could not be removed: ${messageOf(reclaimed.failure)}`)
      else if (reclaimed.success) {
        const by = id.startsWith(RUN)
          ? 'a seed run'
          : id.startsWith(VERIFY_INIT)
            ? 'a verify init'
            : id.startsWith(VERIFY_RUN)
              ? 'a verify run'
              : 'a seed write'
        world.log(`worktree: removed ${path}, left by ${by} that is gone`)
      }
    }
  })

/**
 * A worktree of Lingtai's own, cut from the target as just fetched: fetch, read the target, sweep what abandoned commands
 * left, claim a fresh id under `prefix` and `git worktree add --detach`. The claim is held until the caller's scope ends.
 */
export const cutWorktree = (
  session: SeedSession,
  world: SeedWorld,
  prefix: string,
  /** Told the path once the claim is held and before `git worktree add` runs, so a caller can own its removal from then on. */
  claimed?: (path: string) => Effect.Effect<void, never, Scope.Scope>,
): Effect.Effect<{ cut: string; path: string }, Error, Scope.Scope> =>
  Effect.gen(function* () {
    const { facts } = session
    yield* session.fetch
    const cut = (yield* must(session, `cannot read ${facts.target}`, [
      'rev-parse',
      '--verify',
      `refs/heads/${facts.target}^{commit}`,
    ])).trim()
    yield* reclaimPending(session, world)
    const id = `${prefix}${session.stamp()}`
    // Held before the worktree exists and until this command ends, so a later command sweeping abandoned worktrees finds
    // this one taken, and one whose command is gone not.
    const answer = yield* session.claim(id)
    if (!answer.ok)
      return yield* Effect.fail(new Error(`${id} is held by another command (${holderLine(answer.holder)})`))
    const path = facts.worktreeOf(id)
    if (claimed !== undefined) yield* claimed(path)
    yield* must(session, 'git worktree add', ['worktree', 'add', '--force', '--detach', path, cut], { write: true })
    return { cut, path }
  })

/** What is said of a pending worktree a command leaves behind: the next `seed write` removes it. */
const PENDING_KEPT = 'it is removed by the next `lingtai seed write`'

const tailLines = (text: string | null, n: number): string[] =>
  text === null ? [] : text.replace(/\n+$/, '').split('\n').slice(-n)

// --- seed write ------------------------------------------------------------------------------------------------

export function seedNew(
  options: SeedNewOptions,
  world: SeedWorld = liveWorld,
  parts: SeedBranchParts,
): Effect.Effect<number, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const opened = yield* parts.open(options.project).pipe(Effect.result)
      if (opened._tag === 'Failure') {
        world.err(`cannot read the recipe: ${messageOf(opened.failure)}`)
        return 2
      }
      if (typeof opened.success === 'string') {
        world.err(opened.success)
        return 2
      }
      const session = opened.success
      const { facts } = session
      const abort = yield* interruptible(session)

      // Reads that can fail come before anything is made or run: a refusal costs nothing.
      const skill = yield* session.skill.pipe(Effect.result)
      if (skill._tag === 'Failure') {
        world.err(`the write-seed skill could not be read: ${messageOf(skill.failure)}`)
        return 2
      }
      const prepared = yield* cutWorktree(session, world, PENDING).pipe(Effect.result)
      if (prepared._tag === 'Failure') {
        world.err(`the seed worktree could not be made: ${messageOf(prepared.failure)}`)
        return 2
      }
      const { cut } = prepared.success
      let path = prepared.success.path
      world.log(`worktree: ${path}`)
      world.log(`cut from ${facts.target} at ${cut.slice(0, 12)}`)

      // What this command spent: the agent's turns and what the try spent, per model.
      const byModel: Spend = new Map()
      const latencies: number[] = []
      const tally = (model: string, costUsd: number | null, ms: number): void => {
        const m = byModel.get(model) ?? { calls: 0, usd: 0, unpriced: 0 }
        m.calls += 1
        latencies.push(ms)
        if (costUsd === null) m.unpriced += 1
        else m.usd += costUsd
        byModel.set(model, m)
      }
      let spentUsd = 0
      let spentTurns = 0
      const startedAt = session.now()
      const addUsd = (cost: number | null): void => {
        spentUsd += cost ?? 0
      }
      // Every model call of this command, the agent's and the try's, goes through one tally and counts against one bound.
      const tallyAll = (model: string, costUsd: number | null, ms: number): void => {
        tally(model, costUsd, ms)
        addUsd(costUsd)
      }
      const leftOf = (): { wallMs: number; turns?: number; usd?: number } => ({
        wallMs: facts.limits.wallMs - (session.now() - startedAt),
        ...(facts.limits.turns === undefined ? {} : { turns: facts.limits.turns - spentTurns }),
        ...(facts.limits.usd === undefined ? {} : { usd: facts.limits.usd - spentUsd }),
      })
      const isSpent = (l: { wallMs: number; turns?: number; usd?: number }): boolean =>
        l.wallMs <= 0 || (l.turns ?? 1) <= 0 || (l.usd ?? 1) <= 0
      const spent = (code: number): number => {
        world.log(spendLine(byModel, latencies))
        return code
      }

      let name: string | null = null
      let pushed: string | null = null
      let lastLog: string | null = null
      let notes: string[] = []
      let took = false
      let ending = 'the bound is spent'
      let round = 0
      let lastNotes: string | null = null

      const result = yield* Effect.gen(function* () {
        while (true) {
          round += 1
          // What the agent is sent back with is said here too, one line each: 27 rounds once went by with nothing on
          // screen but their numbers (LocalLibrary, 2026-12-15).
          for (const note of notes) world.log(`  sent back: ${note.split('\n')[0]}`)
          // A round that would be sent back with what the last one was is no progress, whatever the bound has left.
          const said = notes.join('\n')
          if (round > 2 && said !== '' && said === lastNotes) {
            ending = 'the agent was sent back with the same note twice — the seed is not moving'
            return 1
          }
          lastNotes = said
          const left = leftOf()
          if (isSpent(left)) {
            ending = 'the bound is spent'
            return 1
          }
          world.log(`round ${round}: the agent writes the seed`)
          const ran = yield* session
            .agent({
              runId: `seed-new-${session.stamp()}-${round}`,
              cwd: path,
              prompt: briefOf({
                skill: skill.success,
                sentence: options.sentence,
                seeds: normalizeSeeds(facts.seeds) || '.',
                target: facts.target,
                name,
                notes,
              }),
              limits: left,
              signal: abort.signal,
            })
            .pipe(Effect.result)
          if (ran._tag === 'Failure') {
            world.err(`the agent could not be run: ${messageOf(ran.failure)}`)
            return 2
          }
          const outcome = ran.success
          spentTurns += outcome.turns
          tallyAll(`agent (${facts.runtime})`, outcome.costUsd, outcome.durationMs)
          if (abort.signal.aborted) {
            world.log('interrupted')
            return 130
          }
          notes = []
          if (outcome.failure !== null) {
            world.err(`the agent stopped: ${outcome.failure.kind} — ${outcome.failure.detail}`)
            ending = `the agent stopped (${outcome.failure.kind})`
          }

          // A commit the agent made itself is not in `git status`: unwind it to changes against the last head this command
          // knew, so every check below sees it. `--soft` keeps the index: a file the agent force-added past an ignore rule
          // stays staged, where `status` names it and the commit takes it, rather than becoming an untracked file `git add`
          // would skip while the try still read it off the worktree.
          const known = pushed ?? cut
          const head = (yield* must(session, 'git rev-parse', ['rev-parse', 'HEAD'], { cwd: path })).trim()
          if (head !== known) {
            yield* must(session, 'git reset', ['reset', '--soft', '-q', known], { cwd: path })
            notes.push(
              'you committed in the worktree: the commits were undone to plain changes; Lingtai commits for you',
            )
          }

          // What the round changed, read off the worktree.
          const status = yield* must(session, 'git status', ['status', '--porcelain', '-z', '-uall'], { cwd: path })
          const changed = changedPaths(status)
          const { dirs, outside } = seedDirsOf(
            facts.seeds,
            changed.map((c) => c.path),
          )

          if (name === null) {
            // The branch cannot exist before the agent has chosen a name: it is read off the diff.
            if (dirs.length !== 1) {
              notes.push(
                dirs.length === 0
                  ? `nothing was written under ${normalizeSeeds(facts.seeds) || '.'}/ — write one seed directory there`
                  : `more than one seed directory was changed (${dirs.join(', ')}) — write exactly one`,
              )
              if (outcome.failure !== null) return 1
              continue
            }
            const chosen = dirs[0]!
            const read = yield* session.readSeeds(`${path}/${facts.seeds}`)
            const refusedOne = read.refused.find((r) => r.name === chosen)
            if (refusedOne !== undefined || !read.names.includes(chosen)) {
              const parent = missingParent(refusedOne?.reason)
              if (parent !== null) {
                notes = [parentFirst(chosen, parent)]
                return 1
              }
              notes.push(`the seed ${chosen} is refused: ${refusedOne?.reason ?? 'it is not a seed'}`)
              if (outcome.failure !== null) return 1
              continue
            }
            // An existing branch of that name is refused, naming it, before anything moves.
            const existing = yield* remoteSha(session, branchOf(chosen))
            if (existing !== null) {
              world.err(`${branchOf(chosen)} already exists on origin at ${existing.slice(0, 12)} — nothing was pushed`)
              world.err(`the work is left at ${path}`)
              return 2
            }
            const moved = facts.worktreeOf(worktreeId(chosen))
            // Taken before anything is decided about the name: a `seed merge` or `seed drop` of it, or a second `seed write`
            // that chose it, holds it for as long as it works there, and is refused by ours.
            const taken = yield* session.list(facts.worktreesDir)
            const answer = taken.includes(worktreeId(chosen))
              ? ({ ok: false, holder: null } as ClaimAnswer)
              : yield* session.claim(worktreeId(chosen))
            if (!answer.ok) {
              world.err(
                `a worktree ${worktreeId(chosen)} already exists at ${moved} — another seed command has that name${taken.includes(worktreeId(chosen)) ? '' : ` (${holderLine(answer.holder)})`}`,
              )
              world.err(`the work is left at ${path}`)
              return 2
            }
            yield* must(session, 'git worktree move', ['worktree', 'move', path, moved], { write: true })
            path = moved
            name = chosen
            world.log(`seed: ${name} on ${branchOf(name)}`)
            world.log(`worktree: ${path}`)
          }

          // Changes outside the seed's directory are not committed (rule 3, mechanically): put back as they stood.
          const mine = `${seedsPrefix(facts.seeds)}${name}/`
          const stray = changed.filter((c) => !c.path.startsWith(mine))
          for (const c of stray) {
            if (c.status === '??') {
              yield* session.remove(`${path}/${c.path}`)
              continue
            }
            const restored = yield* session.git(
              ['restore', `--source=${cut}`, '--staged', '--worktree', '--', c.path],
              { cwd: path },
            )
            if (restored.code !== 0) {
              yield* session.remove(`${path}/${c.path}`)
              yield* session.git(['rm', '-r', '-q', '--cached', '--ignore-unmatch', '--', c.path], { cwd: path })
            }
          }
          if (stray.length > 0 || outside.length > 0) {
            notes.push(
              `these paths are outside ${mine} and were put back as they stood: ${stray.map((c) => c.path).join(', ')}`,
            )
          }
          // What the try reads is what is pushed. A file git ignores is in the worktree but never in the commit (`add -A`
          // skips it), so a seed that reads one passes here and fails in every checkout of the branch: removed, and said.
          const ignored = (yield* must(
            session,
            'git ls-files',
            ['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'],
            { cwd: path },
          ))
            .split('\0')
            .filter((p) => p !== '')
          if (ignored.length > 0) {
            // Twice `-f`: a nested git repository is left alone by one. What still stands after it is refused, not assumed gone.
            yield* must(session, 'git clean', ['clean', '-f', '-f', '-d', '-X', '-q'], { cwd: path })
            const left = (yield* must(
              session,
              'git status',
              ['status', '--porcelain', '--ignored', '--untracked-files=all', '-z'],
              { cwd: path },
            ))
              .split('\0')
              .filter((l) => l.startsWith('!! '))
            if (left.length > 0) {
              return yield* Effect.fail(
                new Error(
                  `these ignored files could not be removed, so the seed would be tried on what is not committed: ${left.map((l) => l.slice(3)).join(', ')}`,
                ),
              )
            }
            notes.push(
              `these files are ignored by git, so they are not part of the seed, and were removed before it was tried — only what is committed is tried: ${ignored.slice(0, 20).join(', ')}${ignored.length > 20 ? `, and ${ignored.length - 20} more` : ''}`,
            )
          }

          // Commit, then push: a seed that exists only in the mirror is deleted by the next pass's fetch.
          yield* must(session, 'git add', ['add', '-A', '--', mine], { cwd: path })
          const staged = yield* session.git(['diff', '--cached', '--quiet'], { cwd: path })
          if (staged.code === 0) {
            if (round > 1 || pushed !== null) {
              ending = 'the last round changed nothing under the seed, so there is nothing new to try'
              return 1
            }
          } else {
            yield* must(session, 'git commit', ['commit', '-q', '-m', `seed: ${name}`], { cwd: path })
            const pushing = (yield* must(session, 'git rev-parse', ['rev-parse', 'HEAD'], { cwd: path })).trim()
            const lease = `--force-with-lease=refs/heads/${branchOf(name)}:${pushed ?? ''}`
            const push = yield* session.git(['push', 'origin', `HEAD:refs/heads/${branchOf(name)}`, lease], {
              cwd: path,
              remote: true,
            })
            if (push.code !== 0) {
              world.err(`${branchOf(name)} could not be pushed: ${(push.stderr || push.stdout).trim()}`)
              world.err(`the work is kept at ${path}; nothing more was spent`)
              return 2
            }
            pushed = pushing
          }

          // A round that used the bound up is pushed (above) but not tried: the try is a spend of the same bound.
          const afterAgent = leftOf()
          if (isSpent(afterAgent)) {
            ending = 'the bound is spent'
            return 1
          }
          // Tried by this process, outside the agent's sandbox (the agent's own would nest srt), with what is left.
          world.log(`round ${round}: trying ${name}`)
          const tried = yield* session
            .verify({
              name,
              sentence: options.sentence,
              env: options.env,
              root: path,
              abort,
              limits: { wallMs: afterAgent.wallMs, ...(afterAgent.usd === undefined ? {} : { usd: afterAgent.usd }) },
              tally: tallyAll,
            })
            .pipe(Effect.result)
          if (tried._tag === 'Failure') {
            world.err(`the seed could not be tried: ${messageOf(tried.failure)}`)
            return 2
          }
          for (const line of tried.success.lines) world.log(`  ${line}`)
          lastLog = tried.success.seedsLog
          // `verifySeed` tallies its model calls through `tallyAll`, so what they cost is already in the bound.
          if (tried.success.exhausted !== undefined && tried.success.code > 1 && !abort.signal.aborted) {
            ending = 'the bound is spent'
            return 1
          }
          if (tried.success.code === 130 || abort.signal.aborted) {
            world.log('interrupted')
            return 130
          }
          if (tried.success.code === 0) {
            // A seed that `repeats` was tried twice in one environment, and a skipped `given:` still passes (#1875).
            const param = tried.success.repeats ?? null
            if (param !== null) {
              const second = secondLineOf(tried.success.events ?? [], name, param)
              if (second.kind === 'unproven') {
                world.err(`the seed could not be tried twice — it is not known whether it takes: ${second.why}`)
                return 2
              }
              if (second.kind === 'skipped') {
                notes.push(
                  `the seed took once, and a second ${name} with ${param} changed was skipped as already there, so its taken-if: cannot tell two apart — make taken-if: filter on $${param}, so that two rows with the same other attributes are two`,
                )
                const log =
                  lastLog === null ? null : yield* session.readText(lastLog).pipe(Effect.orElseSucceed(() => null))
                if (log !== null) notes.push(`the end of seeds.log:\n${tailLines(log, 40).join('\n')}`)
                if (outcome.failure !== null) return 1
                continue
              }
            }
            took = true
            return 0
          }
          if (tried.success.code !== 1) {
            // A seed the reader refused is the agent's to fix, as a red one is: the refusal says what to write instead.
            const refusal = tried.success.lines.find((l) => l.includes(`the seed ${name} is refused: `))
            if (refusal !== undefined) {
              const parent = missingParent(refusal)
              if (parent !== null) {
                ending = parentFirst(name, parent)
                return 1
              }
              notes.push(`Lingtai could not read the seed, so it was not tried — ${refusal.trim()}`)
              if (outcome.failure !== null) return 1
              continue
            }
            world.err('the seed could not be tried — it is not known whether it takes')
            return 2
          }
          const verdict = tried.success.lines.find((l) => l.startsWith('did not take')) ?? 'did not take'
          const log = lastLog === null ? null : yield* session.readText(lastLog).pipe(Effect.orElseSucceed(() => null))
          notes.push(`the seed was tried and ${verdict}`)
          if (log !== null) notes.push(`the end of seeds.log:\n${tailLines(log, 40).join('\n')}`)
          if (outcome.failure !== null) return 1
        }
      })

      // Assigned inside the loop above, which the compiler does not follow out of it.
      const fin = {
        name: name as string | null,
        pushed: pushed as string | null,
        lastLog: lastLog as string | null,
        took: took as boolean,
      }
      if (result === 2 || result === 130) {
        if (fin.name !== null && fin.pushed !== null) {
          world.log(`${branchOf(fin.name)} was pushed; \`lingtai seed drop ${fin.name}\` removes it`)
        }
        world.log(`worktree: ${path}`)
        if (fin.name === null) world.log(`the worktree has no seed yet: ${PENDING_KEPT}`)
        return spent(result)
      }
      if (fin.name === null) {
        world.err(`no seed was written: ${notes.join('; ') || ending}`)
        world.log(`worktree: ${path}`)
        world.log(`the worktree has no seed yet: ${PENDING_KEPT}`)
        return spent(1)
      }
      const seedName: string = fin.name
      const diff = yield* session.git(['diff', cut, 'HEAD'], { cwd: path })
      const po = printOf(world).out
      for (const line of diff.stdout.replace(/\n+$/, '').split('\n')) world.log(po.gutter(line))
      if (fin.took) {
        world.log(`${po.pass('took')} — ${branchOf(seedName)} is pushed`)
        world.log(`lingtai seed merge ${seedName}   lands it on ${facts.target}`)
        world.log(`lingtai seed drop ${seedName}    removes the branch and the worktree`)
        return spent(0)
      }
      world.log(`${po.fail('not taken')}: ${ending}`)
      if (fin.lastLog !== null) world.log(`seeds.log: ${fin.lastLog}`)
      world.log(`lingtai seed merge ${seedName}   lands it as it stands`)
      world.log(`lingtai seed drop ${seedName}    removes the branch and the worktree`)
      return spent(1)
    }),
  )
}

// --- seed drop -----------------------------------------------------------------------------------------------

export function seedDrop(
  options: { name: string; project: string | null },
  world: SeedWorld = liveWorld,
  parts: SeedBranchParts,
): Effect.Effect<number, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const opened = yield* parts.open(options.project).pipe(Effect.result)
      if (opened._tag === 'Failure') {
        world.err(`cannot read the recipe: ${messageOf(opened.failure)}`)
        return 2
      }
      if (typeof opened.success === 'string') {
        world.err(opened.success)
        return 2
      }
      const session = opened.success
      const { name } = options
      const done = yield* Effect.gen(function* () {
        yield* session.fetch
        // The seed's own worktree, and the one a `seed merge` that did not finish leaves.
        const worktrees = [worktreeId(name), mergeWorktreeId(name)].map((id) => ({
          id,
          path: session.facts.worktreeOf(id),
        }))
        // Both taken before either is removed: a worktree a `seed write` is still writing in, or a `seed merge` is resolving in,
        // is not dropped from under it.
        yield* claimAll(
          session,
          worktrees.map((w) => w.id),
        )
        const listed = yield* session.list(session.facts.worktreesDir)
        for (const w of worktrees) {
          if (listed.includes(w.id)) {
            yield* removeWorktree(session, w.path)
            world.log(`worktree: removed ${w.path}`)
          } else world.log(`worktree: none at ${w.path}`)
        }
        const sha = yield* remoteSha(session, branchOf(name))
        if (sha === null) {
          world.log(`branch: ${branchOf(name)} is not on origin`)
        } else {
          yield* must(
            session,
            `${branchOf(name)} could not be deleted`,
            [
              'push',
              'origin',
              '--delete',
              `--force-with-lease=refs/heads/${branchOf(name)}:${sha}`,
              `refs/heads/${branchOf(name)}`,
            ],
            { remote: true },
          )
          world.log(`branch: deleted ${branchOf(name)} on origin`)
        }
        // The mirror's own copy goes with it, where a fetch has not already pruned it.
        yield* session.git(['update-ref', '-d', `refs/heads/${branchOf(name)}`], { write: true })
      }).pipe(Effect.result)
      if (done._tag === 'Failure') {
        world.err(`${printOf(world).err.fail('not dropped')}: ${messageOf(done.failure)}`)
        return 2
      }
      return 0
    }),
  )
}

// --- seed merge ----------------------------------------------------------------------------------------------

export function seedMerge(
  options: { name: string; project: string | null },
  world: SeedWorld = liveWorld,
  parts: SeedBranchParts,
): Effect.Effect<number, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const opened = yield* parts.open(options.project).pipe(Effect.result)
      if (opened._tag === 'Failure') {
        world.err(`cannot read the recipe: ${messageOf(opened.failure)}`)
        return 2
      }
      if (typeof opened.success === 'string') {
        world.err(opened.success)
        return 2
      }
      const session = opened.success
      const { facts } = session
      const { name } = options
      const abort = yield* interruptible(session)
      const branch = branchOf(name)
      const ref = `refs/heads/${facts.target}`
      const seedPath = facts.worktreeOf(worktreeId(name))
      const mergePath = facts.worktreeOf(mergeWorktreeId(name))

      // What the conflict agent spent, if one ran: printed at the end like every other command's.
      const byModel: Spend = new Map()
      const latencies: number[] = []
      const spent = (code: number): number => {
        if (byModel.size > 0) world.log(spendLine(byModel, latencies))
        return code
      }

      // The two worktrees this command may remove, each taken exclusively before anything is decided about it (`claimAll`,
      // first in `merged`): a command that holds one — a `seed write` still writing in the seed's, a `seed merge` or `seed
      // drop` working on either — refuses this one, and one that starts later is refused by ours.

      // Set once the target has the seed, so that what fails after it is said to be a cleanup and not a merge that did not
      // happen.
      let inTarget = false as boolean

      // Neither worktree goes while it holds work that is not published (`holdsWork`): the seed's, while it has a commit or a
      // change that the pushed branch (`seedSha`) does not; the merge worktree, while it has a change or a merge in progress,
      // and — where somebody else landed the seed — a commit the target does not have. A merge this command made and pushed
      // itself (`own`) has nothing to be behind, so only its working tree is read. What was kept is what it answers.
      const cleanup = (own: boolean, seedSha: string) =>
        Effect.gen(function* () {
          const present = yield* session.list(facts.worktreesDir)
          const keepMerge =
            present.includes(mergeWorktreeId(name)) && (yield* holdsWork(session, mergePath, own ? 'HEAD' : ref))
          if (keepMerge) {
            world.err(`the merge of ${branch} left work at ${mergePath}, and it was not removed`)
            world.err(`finish it there, or \`lingtai seed drop ${name}\` removes it`)
          } else yield* removeWorktree(session, mergePath)
          const keepSeed = present.includes(worktreeId(name)) && (yield* holdsWork(session, seedPath, seedSha))
          if (keepSeed) {
            world.err(`the seed's worktree ${seedPath} holds work that is not on origin, and it was not removed`)
            world.err(`\`lingtai seed drop ${name}\` removes it`)
          } else yield* removeWorktree(session, seedPath)
          yield* session.git(['update-ref', '-d', `refs/heads/${branch}`], { write: true })
          return { keepMerge, keepSeed }
        })
      const merged = yield* Effect.gen(function* () {
        yield* claimAll(session, [worktreeId(name), mergeWorktreeId(name)])
        yield* session.fetch
        const seedSha = yield* remoteSha(session, branch)
        if (seedSha === null) {
          world.err(`${branch} is not on origin — nothing to merge`)
          return 2
        }
        // The seed's worktree may hold what origin does not: a correction whose push failed. Merging what origin has would
        // land the older commit and then remove the correction, so nothing is merged while the worktree holds it.
        if (
          (yield* session.list(facts.worktreesDir)).includes(worktreeId(name)) &&
          (yield* holdsWork(session, seedPath, seedSha))
        ) {
          world.err(`the seed's worktree ${seedPath} holds work that is not on origin — nothing was merged`)
          world.err(`push it from there, or \`lingtai seed drop ${name}\` removes it with the branch`)
          return 2
        }
        // Where an earlier run landed the merge and stopped before the cleanup: straight to the cleanup.
        const landed = yield* session.git(['merge-base', '--is-ancestor', seedSha, ref])
        if (landed.code === 0) {
          inTarget = true
          world.log(`${branch} is already in ${facts.target}`)
          // The lease is on `seedSha`, the commit checked above: a commit pushed since is not in the target, so the
          // deletion is refused rather than taken to have landed.
          yield* must(
            session,
            `${branch} could not be deleted`,
            [
              'push',
              'origin',
              '--delete',
              `--force-with-lease=refs/heads/${branch}:${seedSha}`,
              `refs/heads/${branch}`,
            ],
            { remote: true },
          )
          const kept = yield* cleanup(false, seedSha)
          world.log(
            kept.keepMerge || kept.keepSeed
              ? `removed ${branch} and what held nothing`
              : `removed ${branch} and its worktrees`,
          )
          return 0
        }
        if (landed.code !== 1) return yield* Effect.fail(failedWith('could not compare the branches', landed))

        const where = yield* session.checkedOut(facts.target)
        if (where !== null) {
          world.err(`${facts.target} is checked out at ${where}, so a push to it would be refused — nothing was merged`)
          return 2
        }

        const start = (yield* must(session, `cannot read ${facts.target}`, [
          'rev-parse',
          '--verify',
          `${ref}^{commit}`,
        ])).trim()

        // A merge worktree left by an earlier run is replaced only where it holds nothing: clean, no merge in progress and
        // nothing on it that the target does not have. Anything else is somebody's unfinished resolution.
        const present = yield* session.list(facts.worktreesDir)
        if (present.includes(mergeWorktreeId(name))) {
          if (yield* holdsWork(session, mergePath, ref)) {
            world.err(`an earlier merge of ${branch} left work at ${mergePath}, and it was not removed`)
            world.err(`finish it there, or \`lingtai seed drop ${name}\` removes it with the branch`)
            return 2
          }
          yield* removeWorktree(session, mergePath)
        }
        yield* must(session, 'git worktree add', ['worktree', 'add', '--force', '--detach', mergePath, start], {
          write: true,
        })
        const merge = yield* session.git(['merge', '--no-ff', '-m', `merge ${branch}`, seedSha], { cwd: mergePath })
        let resolvedByAgent = false
        if (merge.code !== 0) {
          const unmerged = yield* must(session, 'git diff', ['diff', '--name-only', '--diff-filter=U'], {
            cwd: mergePath,
          })
          if (unmerged.trim() === '') {
            world.err(`the merge failed: ${(merge.stderr || merge.stdout).trim()}`)
            world.err(`the worktree is kept at ${mergePath}`)
            return 2
          }
          // A conflict: one agent run, bounded as the recipe bounds a run, with the markers left in.
          world.log(`a conflict in ${unmerged.trim().split('\n').join(', ')} — an agent resolves it`)
          const ran = yield* session
            .agent({
              runId: `seed-merge-${session.stamp()}`,
              cwd: mergePath,
              prompt: [
                `A merge of ${branch} into ${facts.target} stopped with conflicts in:`,
                unmerged.trim(),
                'Resolve every conflict so that both sides’ seeds keep working, `git add` the files, and finish the merge with `git commit --no-edit`. Do not push and do not change anything else.',
              ].join('\n\n'),
              limits: facts.limits,
              signal: abort.signal,
            })
            .pipe(Effect.result)
          if (ran._tag === 'Failure') {
            world.err(`the agent could not be run: ${messageOf(ran.failure)}`)
          } else {
            const outcome = ran.success
            byModel.set(`agent (${facts.runtime})`, {
              calls: 1,
              usd: outcome.costUsd ?? 0,
              unpriced: outcome.costUsd === null ? 1 : 0,
            })
            latencies.push(outcome.durationMs)
            world.log(`the conflict agent ran ${outcome.turns} turn${outcome.turns === 1 ? '' : 's'}`)
            if (outcome.failure !== null) {
              world.err(`the agent stopped: ${outcome.failure.kind} — ${outcome.failure.detail}`)
            }
          }
          // Read off the graph, not off prose: HEAD's parents are exactly [start, seed] and no merge is in progress.
          const parentsLine = yield* session.git(['rev-list', '--parents', '-n', '1', 'HEAD'], { cwd: mergePath })
          const parents = parentsLine.stdout.trim().split(/\s+/).slice(1)
          const inProgress = yield* session.git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], { cwd: mergePath })
          const resolved =
            parentsLine.code === 0 &&
            parents.length === 2 &&
            parents[0] === start &&
            parents[1] === seedSha &&
            inProgress.code !== 0
          // Whatever the agent left uncommitted is not in what is pushed, and the cleanup would discard it with the worktree.
          const left = resolved ? yield* session.git(['status', '--porcelain', '-uall'], { cwd: mergePath }) : null
          if (!resolved || left === null || left.code !== 0 || left.stdout.trim() !== '') {
            world.err('the conflict is not resolved. The merge is left unfinished; to finish it by hand:')
            world.err(`  git -C ${mergePath} status`)
            world.err(`  git -C ${mergePath} commit        (after resolving and adding the files)`)
            world.err(`  git -C ${mergePath} push origin HEAD:${facts.target}`)
            return abort.signal.aborted ? 130 : 1
          }
          resolvedByAgent = true
        }

        // A merge that stopped short of the push leaves nothing worth keeping unless an agent resolved a conflict in it:
        // a clean one is made again, from the target as it is then, by running this again.
        const stoppedShort = Effect.gen(function* () {
          if (resolvedByAgent) world.err(`the resolved merge is kept at ${mergePath}`)
          else yield* removeWorktree(session, mergePath)
        })

        // The target moved before the push: refused, naming it. The seed's branch is untouched, so running it again is safe.
        const now = yield* remoteSha(session, facts.target)
        if (now !== start) {
          world.err(
            `${facts.target} moved to ${now?.slice(0, 12) ?? 'nothing'} since the merge began (it was ${start.slice(0, 12)}) — nothing was pushed; run it again`,
          )
          yield* stoppedShort
          return 2
        }
        const push = yield* session.git(['push', 'origin', `HEAD:${ref}`, `--force-with-lease=${ref}:${start}`], {
          cwd: mergePath,
          remote: true,
        })
        if (push.code !== 0) {
          world.err(`${facts.target} could not be pushed: ${(push.stderr || push.stdout).trim()}`)
          yield* stoppedShort
          return 2
        }
        inTarget = true
        yield* must(
          session,
          `${branch} could not be deleted`,
          ['push', 'origin', '--delete', `--force-with-lease=refs/heads/${branch}:${seedSha}`, `refs/heads/${branch}`],
          { remote: true },
        )
        yield* cleanup(true, seedSha)
        world.log(`merged ${branch} into ${facts.target} and removed the branch and its worktrees`)
        return 0
      }).pipe(Effect.result)
      if (merged._tag === 'Failure') {
        // Past the push the seed is in the target: what failed is the branch's deletion or the cleanup, and the operator is
        // told so, with what finishes it, rather than that nothing was merged.
        if (inTarget) {
          world.err(`${branch} is in ${facts.target}, but the cleanup did not finish: ${messageOf(merged.failure)}`)
          world.err(`\`lingtai seed drop ${name}\` removes what is left`)
          return spent(1)
        }
        world.err(`${printOf(world).err.fail('not merged')}: ${messageOf(merged.failure)}`)
        return spent(2)
      }
      return spent(merged.success)
    }),
  )
}
