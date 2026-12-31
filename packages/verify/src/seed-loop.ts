/**
 * How a `given:` line is run (ADR 0132 §12, #1878): Lingtai calls each seed's two commands and reads what they answer.
 * For each seed of the chain, parents first, it calls `taken-if:` (taken: skip the seed), then `run:`, then `taken-if:`
 * again (anything but taken is a seed that did not take). Each command answers one JSON line on the last line of its
 * stdout, read by `readAnswer`; no model runs a seed. The one model call of a line is the params call, which chooses
 * every seed's params from the sentence. This is the `Seed` port, and it knows nothing of Lingtai or of the sandbox:
 * the model, the shell, the seeds, the bill and the log are all handed in.
 *
 * **Every `ask` is followed by exactly one `spent`**, as the runner does (`run.ts`): the host's bill is one receipt per
 * `unmade` answer, and an `ask` without its `spent` makes a later real receipt be dropped.
 *
 * The environment's `timeout` bounds the whole line, the params call included: it is checked before every call and
 * again after the params call, since a model call is not aborted at the deadline (an aborted call is read as an
 * unavailable model and stops the whole run). An `is_error` answer is red, with the command's own message: it is never
 * read as "not there".
 */
import { randomUUID } from 'node:crypto'

import { Effect } from 'effect'

import { parseCookies } from './cookies.ts'
import { expand } from './placeholders.ts'
import {
  INVOCATION,
  type GivenRan,
  type Cookie,
  type JsonSchema,
  type Model,
  type Seed,
  type Spent,
  SeedFailed,
  SeedNotTaken,
} from './ports.ts'
import { answerJson, readAnswer } from './seed-answer.ts'
import { proveSeed, wrongText } from './seed-prove.ts'
import type { RefusedSeed, Seed as SeedEntry } from './seeds.ts'

export const SEED_MAX_USD = 0.5
/** What of a command's stdout is kept for reading its answer; the log has all of it, both streams. */
export const SEED_OUTPUT_TAIL = 16_000

/** Said in `seeds.log` and in the case's result when any port is `/tcp`: the shell's network is then not the declared ports. */
export const TCP_SENTENCE = 'every port on this machine was reachable: the environment declares a /tcp port'

/**
 * What the host's shell says about one command. A shell that could not be run at all fails with why. `onOutput` is
 * handed both streams, for the log; `stdout` is the tail of stdout alone, which is where an answer is read from.
 */
export type SeedShell = (
  command: string,
  options: {
    cwd: string
    timeoutMs: number
    onOutput: (chunk: string) => void
    /** The seed's params, each set as an environment variable of its own name before `command` runs. */
    params?: Readonly<Record<string, string>>
  },
) => Effect.Effect<{ exitCode: number | null; timedOut: boolean; stdout: string }, SeedFailed>

export interface SeedLoopDeps {
  model: Model
  spent: Spent
  seedModel: string
  /** Names this run's calls: `verify:${runStamp}:seed:${n}:params`. */
  runStamp: string
  signal: AbortSignal
  /** Read once, when the first `given:` runs; a failure is every line's. */
  seeds: Effect.Effect<{ seeds: readonly SeedEntry[]; refused: readonly RefusedSeed[] }, { message: string }>
  /** `{run:dir}` and `{port:<name>}` for the seed's body and the sentence. */
  vars: { dir: string; ports: Readonly<Record<string, number>> }
  /** Whether any declared port is `/tcp`. */
  tcp: boolean
  /** The environment's `timeout`: the line's whole time, and how it is written in the sentence that names it. */
  timeout: { ms: number; label: string }
  shell: SeedShell
  /** Appends to `seeds.log` as things happen. */
  log: (text: string) => void
  /** Where `seeds.log` is, for a not-taken message to point at (the fix round reads it). */
  logPath?: string
  /** `{run:dir}/<name>` as text, `null` when absent; a file that exists and cannot be read fails. The loop has no filesystem. */
  readRunFile?: (name: string) => Effect.Effect<string | null, { message: string }>
  /** Told as a line goes: the chain, each seed's params, and took or skipped per seed. */
  report?: (event: SeedEvent) => void
  now?: () => number
  /** The nonce the proof's changed values are made from; a fixed one in a test. */
  nonce?: () => string
}

const baseName = (dir: string): string => dir.replace(/\/+$/, '').split('/').pop() ?? ''

const money = (usd: number): string => `$${usd.toFixed(2)}`

/** A seed and everything it needs, parents first: depth-first in the order `needs` is written, each seed once. */
export const chainOf = (name: string, seeds: readonly SeedEntry[]): SeedEntry[] => {
  const byName = new Map(seeds.map((s) => [s.name, s]))
  const out: SeedEntry[] = []
  const seen = new Set<string>()
  const walk = (n: string): void => {
    if (seen.has(n)) return
    seen.add(n)
    const seed = byName.get(n)
    if (seed === undefined) return
    for (const parent of seed.needs) walk(parent)
    out.push(seed)
  }
  walk(name)
  return out
}

/** What `seed run` is told as a line goes: the chain, each seed's params, and what became of each seed. */
export type SeedEvent =
  | { kind: 'chain'; names: string[] }
  | { kind: 'params'; seed: string; params: Record<string, string> }
  | { kind: 'skipped' | 'took'; seed: string }

/** A `taken-when:` is prose a model reads, so its params are said beside it rather than written into it. */
const withParams = (description: string, params: Readonly<Record<string, string>>): string =>
  Object.keys(params).length === 0 ? description : `${description} (params: ${paramsText(params)})`

const paramsText = (params: Readonly<Record<string, string>>): string => {
  const pairs = Object.entries(params).map(([k, v]) => `${k}=${JSON.stringify(v)}`)
  return pairs.length === 0 ? '(none)' : pairs.join(', ')
}

const paramsSchema = (chain: readonly SeedEntry[]): JsonSchema => ({
  type: 'object',
  properties: Object.fromEntries(
    chain.map((s) => [
      s.name,
      {
        type: 'object',
        properties: Object.fromEntries(
          Object.keys(s.params).map((p) => [p, { type: 'string', description: s.params[p]! }]),
        ),
      },
    ]),
  ),
  required: chain.map((s) => s.name),
})

/** The params answer checked against the chain: why it is outside the schema, or each seed's params. */
const asParams = (
  raw: unknown,
  chain: readonly SeedEntry[],
): { why: string; conflict?: true } | { params: Map<string, Record<string, string>> } => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return { why: 'it is not an object keyed by seed name' }
  const o = raw as Record<string, unknown>
  for (const key of Object.keys(o)) {
    if (!chain.some((s) => s.name === key)) return { why: `"${key}" is not a seed of this chain` }
  }
  const params = new Map<string, Record<string, string>>()
  for (const seed of chain) {
    const given = o[seed.name]
    if (typeof given !== 'object' || given === null || Array.isArray(given)) {
      return { why: `"${seed.name}" is missing or is not an object` }
    }
    const g = given as Record<string, unknown>
    const chosen: Record<string, string> = {}
    for (const [key, value] of Object.entries(g)) {
      if (!Object.hasOwn(seed.params, key)) return { why: `"${seed.name}" has no param "${key}"` }
      if (typeof value !== 'string') return { why: `${seed.name}.${key} is not a string` }
      chosen[key] = value
    }
    for (const group of seed.oneOf) {
      const set = group.filter((m) => Object.hasOwn(chosen, m) && chosen[m] !== '')
      if (set.length > 1) {
        return {
          why: `${seed.name}: set exactly one of ${group.join(', ')}, not both (it set ${set.join(' and ')})`,
          conflict: true,
        }
      }
    }
    // A declared param left out is empty, and said so when the seed runs.
    for (const declared of Object.keys(seed.params)) if (!Object.hasOwn(chosen, declared)) chosen[declared] = ''
    params.set(seed.name, chosen)
  }
  return { params }
}

/**
 * The params call's whole prompt. `refused` is why the last answer was refused, when this is the ask-again: the text is
 * then the first prompt and one more paragraph, and what an eval grades is the first (no `refused`).
 */
export const paramsPrompt = (
  chain: readonly SeedEntry[],
  sentence: string,
  refused?: string,
  before: readonly GivenRan[] = [],
): string =>
  [
    `You choose the params for a chain of seeds, from one sentence. A seed is instructions for making one kind of state; the seeds are listed parents first and each is run in that order with the params you choose here.`,
    `Answer with an object keyed by seed name, each an object of the params that seed declares, every value a string.`,
    [
      `Give every required param a value, and make one up when the sentence names none: a name like the description's example, a number like its example. A seed cannot make its state without them, so an empty one fails.`,
      `Keep the chain consistent: a param that names a parent's state takes the value given to that parent — one with the same name as a parent's param takes that param's value, and one that names the parent seed itself takes the parent's identifier.`,
      `An optional param the sentence does not call for, or says there is none of, is "" — never a word that stands for nothing, such as none, 0 or n/a. Of each one-of group set exactly the one the sentence calls for and leave the others "".`,
    ].join(' '),
    ...chain.map((s) => {
      const params = Object.entries(s.params).map(
        ([name, what]) => `  - ${name}${s.optional.includes(name) ? ' (optional)' : ''}: ${what}`,
      )
      const groups = s.oneOf.map((g) => `  One of: ${g.join(', ')}`)
      return `Seed: ${s.name} — ${s.description}\n${params.length === 0 ? '  (no params)' : `  Params:\n${[...params, ...groups].join('\n')}`}`
    }),
    ...(before.length === 0
      ? []
      : [
          [
            `These given lines of the same use case ran before this one:`,
            ...before.map(
              (b) =>
                `- ${b.seed} — ${b.sentence}\n${Object.entries(b.params)
                  .map(([seed, p]) => `  ${seed}: ${paramsText(p)}`)
                  .join('\n')}`,
            ),
            `A seed of this chain that one of them made keeps the params it was made with, unless the sentence asks for another one.`,
          ].join('\n'),
        ]),
    `The sentence: ${sentence}`,
    ...(refused === undefined
      ? []
      : [`Your last answer was refused: ${refused}. Answer again, setting at most one param of each one-of group.`]),
  ].join('\n\n')

/** The `Seed` port over a model and a shell. Its `n` is how many lines it has been asked to run. */
export const makeSeedPort = (deps: SeedLoopDeps): Seed => lineOver(deps, false) as Seed

/**
 * The proof of a seed (#1879) over the same line: the params call, the parents made as a line makes them, and then the
 * lowest seed proved by `proveSeed` instead of made. It shares every command call with the port, so how a command is
 * called is written once. A wrong answer fails as `SeedNotTaken` with the step's own line.
 */
export const makeSeedProof = (
  deps: SeedLoopDeps,
): ((name: string, sentence: string) => Effect.Effect<{ proven: true }, SeedFailed | SeedNotTaken>) =>
  lineOver(deps, true) as never

const lineOver = (deps: SeedLoopDeps, proof: boolean) => {
  const now = deps.now ?? Date.now
  let lines = 0
  // A port recreated over the same log restarts `lines` at 1, so the count alone names two parts of one file.
  const portId = randomUUID()
  let loaded: { seeds: readonly SeedEntry[]; refused: readonly RefusedSeed[] } | { failed: string } | null = null

  const load = Effect.gen(function* () {
    if (loaded === null) {
      loaded = yield* deps.seeds.pipe(Effect.catch((e) => Effect.succeed({ failed: e.message })))
    }
    return loaded
  })

  return (name: string, sentence: string, before: readonly GivenRan[] = []) =>
    Effect.gen(function* () {
      const n = (lines += 1)
      const invocation = `${portId}-${n}`
      const say = (message: string): string => {
        deps.log(`${message}\n`)
        return deps.tcp ? `${message}\n${TCP_SENTENCE}` : message
      }
      // Which seed a message is about: nothing for the one the line names, the seed and its dependent for a needed one.
      let chain: SeedEntry[] = []
      const whose = (seed: SeedEntry): string => {
        if (seed.name === name) return ''
        const by = chain.find((s) => s.needs.includes(seed.name))
        return `"${seed.name}"${by === undefined ? '' : `, which "${by.name}" needs`}`
      }
      // Broken: a person's, or the environment's (the seed was not tried, or the run was stopped).
      const refuse = (message: string, seed?: SeedEntry): SeedFailed => {
        const who = seed === undefined ? '' : whose(seed)
        return new SeedFailed({ message: say(who === '' ? message : `${message} (in ${who})`) })
      }
      // Red: the seed was tried on this branch and its state is not there (#1699).
      const didNotTake = (why: string, seed?: SeedEntry) => {
        const who = seed === undefined ? '' : whose(seed)
        return new SeedNotTaken({
          message: say(
            `the seed did not take: ${who === '' ? '' : `${who}: `}${why}${deps.logPath === undefined ? '' : `\nseeds.log: ${deps.logPath}\n${INVOCATION}${invocation}`}`,
          ),
        })
      }

      const read = yield* load
      deps.log(`\n=== given: ${name} ${expand(sentence, deps.vars)}\n${INVOCATION}${invocation}\n`)
      if (deps.tcp) deps.log(`${TCP_SENTENCE}\n`)
      for (const b of before) deps.log(`before: ${b.seed} (${Object.keys(b.params).join(', ')})\n`)
      if ('failed' in read) return yield* refuse(`the seeds could not be read: ${read.failed}`)
      const named = read.seeds.find((s) => s.name === name)
      if (named === undefined) {
        const refused = read.refused.find((r) => baseName(r.dir) === name)
        return yield* refuse(
          refused === undefined
            ? `no seed named "${name}" under verify.seeds`
            : `the seed "${name}" was refused: ${refused.reason}`,
        )
      }
      chain = chainOf(name, read.seeds)
      const lowest = chain[chain.length - 1]!

      // The environment's deadline binds the whole line, the params call included.
      const deadline = now() + deps.timeout.ms

      // One call chooses every seed's params.
      if (deps.signal.aborted) return yield* refuse('interrupted')
      if (now() >= deadline) return yield* didNotTake(deps.timeout.label)
      const expanded = expand(sentence, deps.vars)
      // An answer that sets two of a one-of is asked for again once, told which: the schema permits it, so the
      // model's own schema retry never sees it. An answer that did not fit ends the call and is asked again
      // unchanged, within the same two attempts.
      let refused: string | undefined
      let checked: ReturnType<typeof asParams>
      for (let attempt = 1; ; attempt++) {
        const t0 = now()
        const chosen = yield* deps.model.ask({
          prompt: paramsPrompt(chain, expanded, refused, before),
          schema: paramsSchema(chain),
          model: deps.seedModel,
          signal: deps.signal,
          callId: `verify:${deps.runStamp}:seed:${n}${attempt === 1 ? '' : `:${attempt}`}:params`,
          misfit: 'end',
        })
        yield* deps.spent({
          costUsd: chosen.costUsd,
          ...(chosen.usage === undefined ? {} : { usage: chosen.usage }),
          ms: now() - t0,
          model: deps.seedModel,
        })
        deps.log(
          chosen.costUsd === null
            ? '[params] model call: unpriced\n'
            : `[params] model call: ${money(chosen.costUsd)}\n`,
        )
        if (deps.signal.aborted) return yield* refuse('interrupted')
        if (chosen.answer === null) {
          if (chosen.misfit === true && attempt < 2 && now() < deadline) continue
          return yield* didNotTake(
            `the model did not choose the params${chosen.failure === null ? '' : `: ${chosen.failure}`}`,
          )
        }
        checked = asParams(chosen.answer, chain)
        if ('why' in checked) {
          if ('conflict' in checked && attempt < 2 && now() < deadline) {
            refused = checked.why
            continue
          }
          return yield* didNotTake(
            `the params answer was outside the schema: ${checked.why}: ${JSON.stringify(chosen.answer).slice(0, 200)}`,
          )
        }
        break
      }
      if (now() >= deadline) return yield* didNotTake(deps.timeout.label)
      const paramsOf = (seed: SeedEntry): Record<string, string> => checked.params.get(seed.name)!

      deps.log(`=== chain: ${chain.map((s) => s.name).join(' → ')}\n`)
      deps.report?.({ kind: 'chain', names: chain.map((s) => s.name) })
      for (const seed of chain) {
        deps.log(`params ${seed.name}: ${paramsText(paramsOf(seed))}\n`)
        deps.report?.({ kind: 'params', seed: seed.name, params: paramsOf(seed) })
      }

      // One command of a seed, called as written with the seed's params in its environment, and its answer read. A
      // shell that cannot run it, a stop and the deadline are the line's; what the command answered is the seed's.
      const call = (
        seed: SeedEntry,
        which: 'taken-if' | 'run',
        params: Readonly<Record<string, string>> = paramsOf(seed),
      ) =>
        Effect.gen(function* () {
          if (deps.signal.aborted) return yield* refuse('interrupted', seed)
          if (now() >= deadline) return yield* didNotTake(deps.timeout.label, seed)
          const label = `${seed.name} ${which}`
          const command = expand(which === 'run' ? seed.run : seed.takenIf, deps.vars)
          deps.log(`[${label}] $ ${command}\n`)
          if (params !== paramsOf(seed)) deps.log(`[${label}] params: ${paramsText(params)}\n`)
          const ran = yield* deps
            .shell(command, {
              cwd: seed.dir,
              timeoutMs: Math.max(1, deadline - now()),
              params,
              onOutput: (chunk) => deps.log(chunk),
            })
            .pipe(Effect.catch((e) => Effect.fail(refuse(e.message, seed))))
          if (deps.signal.aborted) return yield* refuse('interrupted', seed)
          deps.log(
            ran.timedOut
              ? `\n[${label}] killed at the timeout\n`
              : `\n[${label}] exit code ${ran.exitCode === null ? 'none (a signal)' : ran.exitCode}\n`,
          )
          const answer = readAnswer(which, ran)
          deps.log(`[${label}] answer: ${JSON.stringify(answerJson(answer))}\n`)
          return answer
        })

      const errored = (which: string, message: string): string =>
        `${which} answered is_error${message === '' ? '' : `: ${message}`}`

      // One seed: skipped when `taken-if:` says it is there, otherwise `run:` and then `taken-if:` again.
      const makeOne = (seed: SeedEntry) =>
        Effect.gen(function* () {
          for (const [key, value] of Object.entries(paramsOf(seed))) {
            if (value === '') deps.log(`params ${seed.name}: ${key} is empty\n`)
          }
          const before = yield* call(seed, 'taken-if')
          if (before.kind !== 'taken') return yield* didNotTake(errored('taken-if', before.message), seed)
          if (before.taken) {
            deps.log(`${seed.name}: skipped (taken)\n`)
            deps.report?.({ kind: 'skipped', seed: seed.name })
            return { skipped: true }
          }
          const made = yield* call(seed, 'run')
          if (made.kind !== 'made') return yield* didNotTake(errored('run', made.message), seed)
          const after = yield* call(seed, 'taken-if')
          if (after.kind !== 'taken') return yield* didNotTake(errored('taken-if', after.message), seed)
          if (!after.taken) {
            return yield* didNotTake(
              `run made the data, but taken-if: says it is not there — made: ${made.message}; taken-if: ${after.message}`,
              seed,
            )
          }
          return { skipped: false }
        })

      // The proof makes the parents as a line does and proves the lowest seed instead of making it.
      if (proof) {
        for (const seed of chain) {
          if (seed === lowest) continue
          const done = yield* makeOne(seed)
          if (!done.skipped) {
            deps.log(`${seed.name}: took\n`)
            deps.report?.({ kind: 'took', seed: seed.name })
          }
        }
        const nonce = (deps.nonce ?? (() => randomUUID().replace(/-/g, '').slice(0, 6)))()
        deps.log(`proving ${lowest.name}, nonce ${nonce}\n`)
        const proved = yield* proveSeed({
          seed: lowest,
          params: paramsOf(lowest),
          nonce,
          call: (which, p) => call(lowest, which, p),
          note: (text) => deps.log(`${lowest.name}: ${text}\n`),
        })
        if (!proved.proven) return yield* new SeedNotTaken({ message: say(wrongText(proved)) })
        deps.log(`${lowest.name}: proven\n`)
        deps.report?.({ kind: 'took', seed: lowest.name })
        return { proven: true as const }
      }

      let lowestSkipped = false
      for (const seed of chain) {
        const done = yield* makeOne(seed)
        if (seed === lowest) lowestSkipped = done.skipped
        else if (!done.skipped) {
          deps.log(`${seed.name}: took\n`)
          deps.report?.({ kind: 'took', seed: seed.name })
        }
      }

      // Its parents may have left cookies, so they are read once, after the lowest seed.
      let cookies: readonly Cookie[] = []
      if (deps.readRunFile !== undefined) {
        const file = yield* deps
          .readRunFile('cookies.txt')
          .pipe(Effect.catch((e) => Effect.fail(refuse(`cookies.txt could not be read: ${e.message}`))))
        if (file !== null) {
          const parsed = parseCookies(file)
          if ('error' in parsed) return yield* didNotTake(parsed.error)
          cookies = parsed.cookies
          deps.log(`cookies.txt: ${cookies.length} cookie${cookies.length === 1 ? '' : 's'}\n`)
        }
      }
      // A `taken-when:` is checked by the runner after this returns, so the lowest seed is not said to have taken yet.
      if (lowestSkipped) {
        // already said: skipped (taken)
      } else if (lowest.takenWhen !== null) {
        deps.log(`${lowest.name}: ran; its taken-when is checked next\n`)
      } else {
        deps.log(`${lowest.name}: took\n`)
        deps.report?.({ kind: 'took', seed: lowest.name })
      }
      return {
        ran: {
          seed: name,
          sentence: expanded,
          params: Object.fromEntries(chain.map((s) => [s.name, paramsOf(s)])),
        },
        note: deps.tcp ? TCP_SENTENCE : null,
        cookies,
        takenWhen:
          lowest.takenWhen !== null
            ? {
                description: withParams(expand(lowest.takenWhen, deps.vars), paramsOf(lowest)),
                deadline,
                usd: 0,
                maxUsd: SEED_MAX_USD,
                timeoutLabel: deps.timeout.label,
                now,
                logPath: deps.logPath ?? null,
                invocation,
                took: () => {
                  deps.log(`${lowest.name}: took\n`)
                  deps.report?.({ kind: 'took', seed: lowest.name })
                },
              }
            : null,
      }
    })
}
