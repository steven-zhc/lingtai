/**
 * How a `given:` line is run (ADR 0132 §12, #1698): a model that has no tools reads the seed's `SEED.md` body and the
 * line's sentence, and proposes one shell command at a time; the host runs each one and gives the result back, until
 * the model says it is done or a bound is hit. This is the `Seed` port, and it knows nothing of Lingtai or of the
 * sandbox: the model, the shell, the seeds, the bill and the log are all handed in.
 *
 * **Every `ask` is followed by exactly one `spent`**, as the runner does (`run.ts`): the host's bill is one receipt per
 * `unmade` answer, and an `ask` without its `spent` makes a later real receipt be dropped.
 *
 * Three bounds per line, each named when it ends the line: 20 turns (a `done` answer is one), the environment's
 * `timeout` (checked before every model call and again after it, since a call is not aborted at the deadline: an aborted
 * call is read as an unavailable model and stops the whole run), and $0.50 (checked after every call, a `done` included).
 * An answer that arrives past a bound is not acted on, whatever it says.
 */
import { randomUUID } from 'node:crypto'

import { Effect } from 'effect'

import { parseCookies } from './cookies.ts'
import { expand } from './placeholders.ts'
import {
  INVOCATION,
  type Cookie,
  type JsonSchema,
  type Model,
  type Seed,
  type Spent,
  SeedFailed,
  SeedNotTaken,
} from './ports.ts'
import { namesAParam } from './seed-lint.ts'
import type { RefusedSeed, Seed as SeedEntry } from './seeds.ts'

export const SEED_MAX_TURNS = 20
export const SEED_MAX_USD = 0.5
/** What of an earlier command's output the next prompt carries; the log has all of it. */
export const SEED_OUTPUT_TAIL = 16_000

/** Said in `seeds.log` and in the case's result when any port is `/tcp`: the shell's network is then not the declared ports. */
export const TCP_SENTENCE = 'every port on this machine was reachable: the environment declares a /tcp port'

export const SEED_SYSTEM = `You make the state an acceptance test needs, by running shell commands one at a time.
You are given a seed (instructions for making one kind of state) and a sentence saying what state this test needs.
Each turn, answer with the next single shell command to run, and done false; or, when the state exists, done true and a one-line note.
The command runs with sh in the seed's directory, which you may read and cannot write. You may write only under the run directory.
The network reaches only the ports named below, over HTTP through a proxy. Your earlier commands, their exit codes and their output are given.
The params are already chosen: use them, and do not choose others from the sentence.
Every param is an environment variable of its own name in each command: write "$name", in double quotes, never inside single quotes and never retyping its value.
A command that exits non-zero is not the end: read its output and try again. Never print or invent credentials.
When this seed's own instructions cannot be carried out with these params (something they rest on does not exist, say), answer done false, an empty command, and a note saying why: that ends the line, and the note is what the seed's author reads. Never stop because the seed does not make the whole state of the sentence: when it is one link of a chain, the seeds after it make the rest.`

export const SEED_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    done: { type: 'boolean', description: 'true when the state exists and nothing more needs running' },
    command: {
      type: 'string',
      description: 'the next shell command; empty when done, or when the state cannot be made',
    },
    note: { type: 'string', description: 'one line: what this command does, or, when done, what state now exists' },
  },
  required: ['done', 'command', 'note'],
}

/** What the host's shell says about one command. A shell that could not be run at all fails with why. */
export type SeedShell = (
  command: string,
  options: {
    cwd: string
    timeoutMs: number
    onOutput: (chunk: string) => void
    /** The seed's params, each set as an environment variable of its own name before `command` runs. */
    params?: Readonly<Record<string, string>>
  },
) => Effect.Effect<{ exitCode: number | null; timedOut: boolean }, SeedFailed>

export interface SeedLoopDeps {
  model: Model
  spent: Spent
  seedModel: string
  /** Names this run's calls: `verify:${runStamp}:seed:${n}:params` and `…:seed:${n}:${seed}:${turn}`. */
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
}

interface Turn {
  command: string
  exitCode: number | null
  timedOut: boolean
  output: string
  cut: boolean
}

const baseName = (dir: string): string => dir.replace(/\/+$/, '').split('/').pop() ?? ''

const money = (usd: number): string => `$${usd.toFixed(2)}`

/** The prompt of one turn: a fresh run has no memory, so every earlier turn is in it. */
export const seedPrompt = (
  seed: SeedEntry,
  sentence: string,
  vars: SeedLoopDeps['vars'] & { params?: Readonly<Record<string, string>> },
  turns: readonly Turn[],
  /** The seeds this one is made for, when it is a parent in a chain: it makes its own part and nothing more. */
  dependents: readonly string[] = [],
): string => {
  const params = Object.entries(vars.params ?? {}).map(([name, value]) => `- ${name}: ${value}`)
  const ports = Object.entries(vars.ports).map(([name, port]) => `- ${name}: ${port}`)
  const parts = [
    SEED_SYSTEM,
    `Seed: ${seed.name} — ${seed.description}`,
    ...(params.length === 0
      ? []
      : [`Params chosen, each the environment variable of its name in every command:\n${params.join('\n')}`]),
    `Run directory (the only place you may write): ${vars.dir}`,
    `Ports (HTTP, through the proxy):\n${ports.length === 0 ? '(none)' : ports.join('\n')}`,
    `The seed's instructions:\n${expand(seed.body, vars).trim()}`,
    `The state this test needs (for context; the params above are already chosen from it): ${expand(sentence, vars)}`,
    ...(dependents.length === 0
      ? []
      : [
          `This seed is one link of a chain: make only what its own instructions make, with the params above, and say done. ${dependents.join(', ')} ${dependents.length === 1 ? 'runs' : 'run'} after it and ${dependents.length === 1 ? 'makes' : 'make'} the rest of the state.`,
        ]),
  ]
  turns.forEach((t, i) => {
    const exit = t.timedOut
      ? 'killed at the timeout'
      : `exit code ${t.exitCode === null ? 'none (a signal)' : t.exitCode}`
    const shown = t.output.length > SEED_OUTPUT_TAIL
    const body = shown ? t.output.slice(-SEED_OUTPUT_TAIL) : t.output
    parts.push(
      `Turn ${i + 1}\n$ ${t.command}\n${exit}\noutput${
        shown || t.cut ? ` (truncated: the last ${SEED_OUTPUT_TAIL} characters)` : ''
      }:\n${body}`,
    )
  })
  return parts.join('\n\n')
}

const asAnswer = (raw: unknown): { done: boolean; command: string; note: string } | null => {
  if (typeof raw !== 'object' || raw === null) return null
  const o = raw as Record<string, unknown>
  if (typeof o['done'] !== 'boolean' || typeof o['command'] !== 'string' || typeof o['note'] !== 'string') return null
  return { done: o['done'], command: o['command'], note: o['note'] }
}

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

const paramsPrompt = (chain: readonly SeedEntry[], sentence: string): string =>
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
    `The sentence: ${sentence}`,
  ].join('\n\n')

/** The `Seed` port over a model and a shell. Its `n` is how many lines it has been asked to run. */
export const makeSeedPort = (deps: SeedLoopDeps): Seed => {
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

  return (name, sentence) =>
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
      const basePrompt = paramsPrompt(chain, expand(sentence, deps.vars))
      // An answer that sets two of a one-of is asked for again once, told which: the schema permits it, so the
      // model's own schema retry never sees it.
      let again = ''
      let checked: ReturnType<typeof asParams>
      for (let attempt = 1; ; attempt++) {
        const t0 = now()
        const chosen = yield* deps.model.ask({
          prompt: again === '' ? basePrompt : `${basePrompt}\n\n${again}`,
          schema: paramsSchema(chain),
          model: deps.seedModel,
          signal: deps.signal,
          callId: `verify:${deps.runStamp}:seed:${n}${attempt === 1 ? '' : `:${attempt}`}:params`,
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
          return yield* didNotTake(
            `the model did not choose the params${chosen.failure === null ? '' : `: ${chosen.failure}`}`,
          )
        }
        checked = asParams(chosen.answer, chain)
        if ('why' in checked) {
          if ('conflict' in checked && attempt < 2 && now() < deadline) {
            again = `Your last answer was refused: ${checked.why}. Answer again, setting at most one param of each one-of group.`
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

      // `taken-if:` as written, with the seed's params in its environment. The result is the shell's, and what it
      // means is the caller's.
      const takenIf = (seed: SeedEntry, label: string) =>
        Effect.gen(function* () {
          const command = expand(seed.taken?.kind === 'if' ? seed.taken.command : '', deps.vars)
          deps.log(`[${label}] $ ${command}\n`)
          let output = ''
          const ran = yield* deps
            .shell(command, {
              cwd: seed.dir,
              timeoutMs: Math.max(1, deadline - now()),
              params: paramsOf(seed),
              onOutput: (chunk) => {
                deps.log(chunk)
                output = (output + chunk).slice(-4 * SEED_OUTPUT_TAIL)
              },
            })
            .pipe(Effect.catch((e) => Effect.fail(refuse(e.message, seed))))
          if (deps.signal.aborted) return yield* refuse('interrupted', seed)
          deps.log(
            ran.timedOut
              ? `\n[${label}] killed at the timeout\n`
              : `\n[${label}] exit code ${ran.exitCode === null ? 'none (a signal)' : ran.exitCode}\n`,
          )
          return { command, output, ok: !ran.timedOut && ran.exitCode === 0, ran }
        })

      // A chain of one keeps the log as it was; a longer one names the seed on each turn.
      const tag = (seed: SeedEntry): string => (chain.length === 1 ? 'turn ' : `${seed.name} turn `)

      // One seed's turn loop, then its own post-check. Its bounds are its own: 20 turns and $0.50.
      const runOne = (seed: SeedEntry) =>
        Effect.gen(function* () {
          const params = paramsOf(seed)
          for (const [key, value] of Object.entries(params)) {
            if (value === '') deps.log(`params ${seed.name}: ${key} is empty\n`)
          }
          const vars = { ...deps.vars, params }
          const turns: Turn[] = []
          let usd = 0
          for (let turn = 1; turn <= SEED_MAX_TURNS; turn++) {
            if (deps.signal.aborted) return yield* refuse('interrupted', seed)
            if (now() >= deadline) return yield* didNotTake(deps.timeout.label, seed)

            const t1 = now()
            const answered = yield* deps.model.ask({
              prompt: seedPrompt(
                seed,
                sentence,
                vars,
                turns,
                seed === lowest ? [] : chain.slice(chain.indexOf(seed) + 1).map((s) => s.name),
              ),
              schema: SEED_SCHEMA,
              model: deps.seedModel,
              signal: deps.signal,
              callId: `verify:${deps.runStamp}:seed:${n}:${seed.name}:${turn}`,
            })
            yield* deps.spent({
              costUsd: answered.costUsd,
              ...(answered.usage === undefined ? {} : { usage: answered.usage }),
              ms: now() - t1,
              model: deps.seedModel,
            })
            if (answered.costUsd === null) deps.log(`[${tag(seed)}${turn}] model call: unpriced\n`)
            else {
              usd += answered.costUsd
              deps.log(`[${tag(seed)}${turn}] model call: ${money(answered.costUsd)}, ${money(usd)} so far\n`)
            }
            if (deps.signal.aborted) return yield* refuse('interrupted', seed)

            if (answered.answer === null) {
              return yield* didNotTake(
                `the model did not answer${answered.failure === null ? '' : `: ${answered.failure}`}`,
                seed,
              )
            }
            const answer = asAnswer(answered.answer)
            if (answer === null) {
              return yield* didNotTake(
                `the model's answer was outside the schema: ${JSON.stringify(answered.answer).slice(0, 200)}`,
                seed,
              )
            }

            // The bounds bind a `done` as they bind a command: a line that overran its time or its money did not take.
            if (usd >= SEED_MAX_USD) return yield* didNotTake(money(SEED_MAX_USD), seed)
            if (now() >= deadline) return yield* didNotTake(deps.timeout.label, seed)

            if (answer.done) {
              const last = turns[turns.length - 1]
              if (seed.taken?.kind === 'if') {
                const checkedAfter = yield* takenIf(seed, 'taken-if')
                if (!checkedAfter.ok) {
                  const tail = checkedAfter.output.slice(-SEED_OUTPUT_TAIL).trim()
                  return yield* didNotTake(
                    `taken-if: ${checkedAfter.command} ${checkedAfter.ran.timedOut ? 'was killed at the timeout' : `exited ${checkedAfter.ran.exitCode === null ? 'on a signal' : checkedAfter.ran.exitCode}`}${tail === '' ? '' : `\n${tail}`}`,
                    seed,
                  )
                }
              } else if (seed.taken === null && last !== undefined && (last.timedOut || last.exitCode !== 0)) {
                return yield* didNotTake(
                  `the model said done, but the last command ${last.timedOut ? 'was killed at the timeout' : `exited ${last.exitCode === null ? 'on a signal' : last.exitCode}`}`,
                  seed,
                )
              }
              deps.log(`done: ${answer.note}\n`)
              return { usd }
            }
            if (answer.command.trim() === '') {
              const why = answer.note.trim()
              return yield* didNotTake(
                why === ''
                  ? 'the model proposed an empty command and did not say done'
                  : `the model could not make the state: ${why}`,
                seed,
              )
            }
            if (deps.signal.aborted) return yield* refuse('interrupted', seed)

            // The command as the model wrote it: its params are in its environment, so a model never retypes a long
            // value (1A.3: a 770-character evidence went in as 920, and the check then read a different one).
            const command = answer.command
            deps.log(`[${tag(seed)}${turn}] $ ${command}\n`)
            let output = ''
            let cut = false
            const ran = yield* deps
              .shell(command, {
                cwd: seed.dir,
                timeoutMs: Math.max(1, deadline - now()),
                params: paramsOf(seed),
                onOutput: (chunk) => {
                  deps.log(chunk)
                  output += chunk
                  if (output.length > 4 * SEED_OUTPUT_TAIL) {
                    output = output.slice(-4 * SEED_OUTPUT_TAIL)
                    cut = true
                  }
                },
              })
              .pipe(Effect.catch((e) => Effect.fail(refuse(e.message, seed))))
            deps.log(
              ran.timedOut
                ? `\n[${tag(seed)}${turn}] killed at the timeout\n`
                : `\n[${tag(seed)}${turn}] exit code ${ran.exitCode === null ? 'none (a signal)' : ran.exitCode}\n`,
            )
            turns.push({ command, exitCode: ran.exitCode, timedOut: ran.timedOut, output, cut })
          }
          return yield* didNotTake(`${SEED_MAX_TURNS} turns`, seed)
        })

      let lowestUsd = 0
      let lowestSkipped = false
      for (const seed of chain) {
        if (deps.signal.aborted) return yield* refuse('interrupted', seed)
        // A seed with no params has one possible state, so its check is a pre-check. A seed that declares params needs
        // a check that names one: otherwise it would answer for whatever an earlier line made, so its seed runs.
        if (
          seed.taken?.kind === 'if' &&
          (Object.keys(seed.params).length === 0 || namesAParam(seed.taken.command, Object.keys(seed.params)))
        ) {
          // Already made with these params? Then it is skipped: a seed is not idempotent, and running it again would fail.
          if (now() >= deadline) return yield* didNotTake(deps.timeout.label, seed)
          const pre = yield* takenIf(seed, 'taken-if')
          if (pre.ok) {
            deps.log(`${seed.name}: skipped (taken)\n`)
            deps.report?.({ kind: 'skipped', seed: seed.name })
            if (seed === lowest) lowestSkipped = true
            continue
          }
        }
        const ran = yield* runOne(seed)
        if (seed === lowest) lowestUsd = ran.usd
        else {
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
      } else if (lowest.taken?.kind === 'when') {
        deps.log(`${lowest.name}: ran; its taken-when is checked next\n`)
      } else {
        deps.log(`${lowest.name}: took\n`)
        deps.report?.({ kind: 'took', seed: lowest.name })
      }
      return {
        note: deps.tcp ? TCP_SENTENCE : null,
        cookies,
        takenWhen:
          lowest.taken?.kind === 'when'
            ? {
                description: withParams(expand(lowest.taken.description, deps.vars), paramsOf(lowest)),
                deadline,
                usd: lowestUsd,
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
