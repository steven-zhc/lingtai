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
import { Effect } from 'effect'

import { parseCookies } from './cookies.ts'
import { expand } from './placeholders.ts'
import { type Cookie, type JsonSchema, type Model, type Seed, type Spent, SeedFailed, SeedNotTaken } from './ports.ts'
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
A command that exits non-zero is not the end: read its output and try again. Never print or invent credentials.`

export const SEED_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    done: { type: 'boolean', description: 'true when the state exists and nothing more needs running' },
    command: { type: 'string', description: 'the next shell command; empty when done' },
    note: { type: 'string', description: 'one line: what this command does, or, when done, what state now exists' },
  },
  required: ['done', 'command', 'note'],
}

/** What the host's shell says about one command. A shell that could not be run at all fails with why. */
export type SeedShell = (
  command: string,
  options: { cwd: string; timeoutMs: number; onOutput: (chunk: string) => void },
) => Effect.Effect<{ exitCode: number | null; timedOut: boolean }, SeedFailed>

export interface SeedLoopDeps {
  model: Model
  spent: Spent
  seedModel: string
  /** Names this run's calls: `verify:${runStamp}:seed:${n}:${turn}`. */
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
  vars: SeedLoopDeps['vars'],
  turns: readonly Turn[],
): string => {
  const params = Object.entries(seed.params).map(([name, what]) => `- ${name}: ${what}`)
  const ports = Object.entries(vars.ports).map(([name, port]) => `- ${name}: ${port}`)
  const parts = [
    SEED_SYSTEM,
    `Seed: ${seed.name} — ${seed.description}`,
    ...(params.length === 0 ? [] : [`Params:\n${params.join('\n')}`]),
    `Run directory (the only place you may write): ${vars.dir}`,
    `Ports (HTTP, through the proxy):\n${ports.length === 0 ? '(none)' : ports.join('\n')}`,
    `The seed's instructions:\n${expand(seed.body, vars).trim()}`,
    `The state this test needs: ${expand(sentence, vars)}`,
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

/** The `Seed` port over a model and a shell. Its `n` is how many lines it has been asked to run. */
export const makeSeedPort = (deps: SeedLoopDeps): Seed => {
  const now = deps.now ?? Date.now
  let lines = 0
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
      const say = (message: string): string => {
        deps.log(`${message}\n`)
        return deps.tcp ? `${message}\n${TCP_SENTENCE}` : message
      }
      // Broken: a person's, or the environment's (the seed was not tried, or the run was stopped).
      const refuse = (message: string): SeedFailed => new SeedFailed({ message: say(message) })
      // Red: the seed was tried on this branch and its state is not there (#1699).
      const didNotTake = (why: string) =>
        new SeedNotTaken({
          message: say(
            `the seed did not take: ${why}${deps.logPath === undefined ? '' : `\nseeds.log: ${deps.logPath}`}`,
          ),
        })

      const read = yield* load
      deps.log(`\n=== given: ${name} ${expand(sentence, deps.vars)}\n`)
      if (deps.tcp) deps.log(`${TCP_SENTENCE}\n`)
      if ('failed' in read) return yield* refuse(`the seeds could not be read: ${read.failed}`)
      const seed = read.seeds.find((s) => s.name === name)
      if (seed === undefined) {
        const refused = read.refused.find((r) => baseName(r.dir) === name)
        return yield* refuse(
          refused === undefined
            ? `no seed named "${name}" under verify.seeds`
            : `the seed "${name}" was refused: ${refused.reason}`,
        )
      }

      const startedAt = now()
      const deadline = startedAt + deps.timeout.ms
      const turns: Turn[] = []
      let usd = 0
      for (let turn = 1; turn <= SEED_MAX_TURNS; turn++) {
        if (deps.signal.aborted) return yield* refuse('interrupted')
        if (now() >= deadline) return yield* didNotTake(deps.timeout.label)

        const t0 = now()
        const answered = yield* deps.model.ask({
          prompt: seedPrompt(seed, sentence, deps.vars, turns),
          schema: SEED_SCHEMA,
          model: deps.seedModel,
          signal: deps.signal,
          callId: `verify:${deps.runStamp}:seed:${n}:${turn}`,
        })
        yield* deps.spent({
          costUsd: answered.costUsd,
          ...(answered.usage === undefined ? {} : { usage: answered.usage }),
          ms: now() - t0,
          model: deps.seedModel,
        })
        if (answered.costUsd === null) deps.log(`[turn ${turn}] model call: unpriced\n`)
        else {
          usd += answered.costUsd
          deps.log(`[turn ${turn}] model call: ${money(answered.costUsd)}, ${money(usd)} so far\n`)
        }
        if (deps.signal.aborted) return yield* refuse('interrupted')

        if (answered.answer === null) {
          return yield* didNotTake(
            `the model did not answer${answered.failure === null ? '' : `: ${answered.failure}`}`,
          )
        }
        const answer = asAnswer(answered.answer)
        if (answer === null) {
          return yield* didNotTake(
            `the model's answer was outside the schema: ${JSON.stringify(answered.answer).slice(0, 200)}`,
          )
        }

        // The bounds bind a `done` as they bind a command: a line that overran its time or its money did not take.
        if (usd >= SEED_MAX_USD) return yield* didNotTake(money(SEED_MAX_USD))
        if (now() >= deadline) return yield* didNotTake(deps.timeout.label)

        if (answer.done) {
          const last = turns[turns.length - 1]
          if (seed.taken?.kind === 'if') {
            const command = expand(seed.taken.command, deps.vars)
            if (now() >= deadline) return yield* didNotTake(deps.timeout.label)
            deps.log(`[taken-if] $ ${command}\n`)
            let output = ''
            const ran = yield* deps
              .shell(command, {
                cwd: seed.dir,
                timeoutMs: Math.max(1, deadline - now()),
                onOutput: (chunk) => {
                  deps.log(chunk)
                  output = (output + chunk).slice(-4 * SEED_OUTPUT_TAIL)
                },
              })
              .pipe(Effect.catch((e) => Effect.fail(refuse(e.message))))
            if (deps.signal.aborted) return yield* refuse('interrupted')
            deps.log(
              ran.timedOut
                ? '\n[taken-if] killed at the timeout\n'
                : `\n[taken-if] exit code ${ran.exitCode === null ? 'none (a signal)' : ran.exitCode}\n`,
            )
            if (ran.timedOut || ran.exitCode !== 0) {
              const tail = output.slice(-SEED_OUTPUT_TAIL).trim()
              return yield* didNotTake(
                `taken-if: ${command} ${ran.timedOut ? 'was killed at the timeout' : `exited ${ran.exitCode === null ? 'on a signal' : ran.exitCode}`}${tail === '' ? '' : `\n${tail}`}`,
              )
            }
          } else if (seed.taken === null && last !== undefined && (last.timedOut || last.exitCode !== 0)) {
            return yield* didNotTake(
              `the model said done, but the last command ${last.timedOut ? 'was killed at the timeout' : `exited ${last.exitCode === null ? 'on a signal' : last.exitCode}`}`,
            )
          }
          deps.log(`done: ${answer.note}\n`)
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
          return {
            note: deps.tcp ? TCP_SENTENCE : null,
            cookies,
            takenWhen:
              seed.taken?.kind === 'when'
                ? {
                    description: expand(seed.taken.description, deps.vars),
                    deadline,
                    usd,
                    maxUsd: SEED_MAX_USD,
                    timeoutLabel: deps.timeout.label,
                    now,
                    logPath: deps.logPath ?? null,
                  }
                : null,
          }
        }
        if (answer.command.trim() === '')
          return yield* didNotTake('the model proposed an empty command and did not say done')
        if (deps.signal.aborted) return yield* refuse('interrupted')

        deps.log(`[turn ${turn}] $ ${answer.command}\n`)
        let output = ''
        let cut = false
        const ran = yield* deps
          .shell(answer.command, {
            cwd: seed.dir,
            timeoutMs: Math.max(1, deadline - now()),
            onOutput: (chunk) => {
              deps.log(chunk)
              output += chunk
              if (output.length > 4 * SEED_OUTPUT_TAIL) {
                output = output.slice(-4 * SEED_OUTPUT_TAIL)
                cut = true
              }
            },
          })
          .pipe(Effect.catch((e) => Effect.fail(refuse(e.message))))
        deps.log(
          ran.timedOut
            ? `\n[turn ${turn}] killed at the timeout\n`
            : `\n[turn ${turn}] exit code ${ran.exitCode === null ? 'none (a signal)' : ran.exitCode}\n`,
        )
        turns.push({ command: answer.command, exitCode: ran.exitCode, timedOut: ran.timedOut, output, cut })
      }
      return yield* didNotTake(`${SEED_MAX_TURNS} turns`)
    })
}
