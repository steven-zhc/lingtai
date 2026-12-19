/**
 * `lingtai seed run "<sentence>" [--name <seed>] [--env <name>]` (#1704, ADR 0132 §13): a person's command, run from
 * a checkout. It chooses the seed a sentence asks for (or takes the one named), starts a fresh environment, runs the
 * seed the way acceptance does, says whether it took, and leaves the application running at that state until Ctrl+C.
 *
 * It is not a pass: it takes no conductor lock, appends no event, and bills no attempt. Its model calls are tallied
 * per model and printed at the end, as `verify run` does.
 *
 * **The seed runs as a one-step use case through `runCases`**, because a seed's "took" has two forms and only the
 * runner does both: `taken-if:` is the port's (Lingtai calls it and `run:` and reads their answers), `taken-when:` is
 * the runner's (it opens a page and asks). The verdict here is the one acceptance would reach.
 */
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

import { createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { paint, paintOn } from '@lingtai/env/colour'
import {
  type JsonSchema,
  type Model,
  type ModelAnswer,
  type RefusedSeed,
  type SeedEntry,
  type SeedShell,
  type UseCase,
  SeedFailed,
  SeedFiles,
  fsResultWriter,
  fsStash,
  parseCookies,
  prepareResultsDir,
  readSeeds,
  runCases,
} from '@lingtai/verify'
import {
  type EnvironmentFailed,
  type RunningEnvironment,
  durationMs,
  startEnvironment,
} from '@lingtai/verify/environment'
import { launchBrowser } from '@lingtai/verify/playwright'
import { Effect, Exit, Scope } from 'effect'

import { chatDir, prepare, readerSettings } from './discuss.ts'
import { type Ink, type Thing, heading, jsonDocument, jsonErrorDocument, section, thing, things } from './output.ts'
import { type SeedPortDeps, seedPortOver, seedProofOver } from './seed-port.ts'
import { type SeedShellContext, diskSeedFiles } from './seed-shell.ts'
import { unavailableOf } from './verify-machine.ts'
import { livePrint, printOf, type VerifyPrint } from './verify-print.ts'
import { type RecipeFacts, type Spend, recipeOf, runtimeModel, spendLine } from './verify.ts'

export interface VerifySeedOptions {
  /** What state is wanted, in a sentence: the seed's own model is given it, and so is the chooser. */
  sentence: string
  /** The seed to run; null asks the seed model to choose. */
  name: string | null
  /** The recipe's environment; null is the only one it has. */
  env: string | null
  project: string | null
  /** Keep the environment's `{run:dir}` instead of removing it at stop. */
  keep: boolean
  /** Wait for Ctrl+C after the verdict (the person's command). `false` returns right after it: 0 took, 1 did not. */
  hold?: boolean
  /** The checkout the seeds and the environment's `workdir` come from, in place of the recipe's `git rev-parse`. */
  root?: string
  /** `--here`: the run is in the checkout it was typed in. Only said back when the environment fails to start. */
  here?: boolean
  /**
   * Prove the seed instead of running a line (#1879, ADR 0132 §12): five answers of its own commands in one environment,
   * no browser and no case. Set by `seed write` and `verify init`; `seed run`, the person's command, leaves it off.
   */
  prove?: true
}

export interface SeedWorld {
  log: (line: string) => void
  err: (line: string) => void
  /** How lines are set apart (#1726); absent is plain text. */
  print?: VerifyPrint
}

export const liveWorld: SeedWorld = { log: (l) => console.log(l), err: (l) => console.error(l), print: livePrint() }

/** What `verifySeed` reaches for outside itself, so a test hands in fakes for the recipe, the model and the environment. */
export interface SeedParts {
  readonly recipe: (project: string | null) => Effect.Effect<RecipeFacts | string>
  readonly startEnvironment: typeof startEnvironment
  readonly launchBrowser: typeof launchBrowser
  readonly runCases: typeof runCases
  /** The model that chooses a seed: tool-free. Opened in the caller's scope, closed with it. */
  readonly chooser: Effect.Effect<Model, unknown, Scope.Scope>
  /** The model that runs the seed and looks at a page; its look may read `results` and nothing else. */
  readonly model: (results: string) => Effect.Effect<Model, unknown, Scope.Scope>
  readonly seedShell?: (context: SeedShellContext) => Effect.Effect<SeedShell, SeedFailed>
  readonly sandboxHere?: Effect.Effect<void, { message: string }>
  readonly seedFiles?: typeof diskSeedFiles
  /** A signal of the caller's own, in place of Ctrl+C: a test aborts it. */
  readonly abort?: AbortController
  /** The directory this command's logs and results go in. */
  readonly workDir?: Effect.Effect<string, unknown>
  /** Makes the checkout ready (an install), after a seed is chosen and before the environment starts. */
  readonly prepare?: (
    root: string,
    signal: AbortSignal,
    log: (line: string) => void,
  ) => Effect.Effect<void, EnvironmentFailed>
  /** Told of every model call as it is tallied, so a caller that runs this beside an agent can sum the spend. */
  readonly tally?: (model: string, costUsd: number | null, ms: number) => void
}

/** A tool-free runtime in a chat directory of its own, removed with the scope. */
const scopedAsk = (
  id: string,
): Effect.Effect<
  { runtime: ReturnType<typeof createRuntime>; where: { cwd: string; settingsPath: string } },
  unknown,
  Scope.Scope
> =>
  Effect.gen(function* () {
    const runtime = yield* Effect.try({ try: () => createRuntime('claude-code', { tools: 'none' }), catch: (e) => e })
    const where = yield* prepare(id)
    yield* Effect.addFinalizer(() =>
      Effect.tryPromise({ try: () => rm(chatDir(id), { recursive: true, force: true }), catch: (e) => e }).pipe(
        Effect.ignore,
      ),
    )
    return { runtime, where }
  })

const stampOf = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export const realSeedParts: SeedParts = {
  recipe: recipeOf,
  startEnvironment,
  launchBrowser,
  runCases,
  chooser: Effect.gen(function* () {
    const ask = yield* scopedAsk(`verify-${stampOf()}-choose`)
    return runtimeModel(ask.runtime, ask.where, runnableEnv({}))
  }),
  model: (results) =>
    Effect.gen(function* () {
      const stamp = stampOf()
      const ask = yield* scopedAsk(`verify-${stamp}`)
      // `realpath` once: on macOS the temp directory is a symlink, and the flag, the allow rule and the prompt must
      // all say the same string.
      const real = yield* Effect.tryPromise({ try: () => realpath(results), catch: (e) => e })
      const lookRuntime = yield* Effect.try({
        try: () => createRuntime('claude-code', { tools: { read: real } }),
        catch: (e) => e,
      })
      const lookId = `verify-${stamp}-look`
      const lookWhere = yield* prepare(lookId)
      yield* Effect.addFinalizer(() =>
        Effect.tryPromise({ try: () => rm(chatDir(lookId), { recursive: true, force: true }), catch: (e) => e }).pipe(
          Effect.ignore,
        ),
      )
      yield* Effect.tryPromise({
        try: () => writeFile(lookWhere.settingsPath, `${JSON.stringify(readerSettings(real), null, 2)}\n`),
        catch: (e) => e,
      })
      return runtimeModel(ask.runtime, ask.where, runnableEnv({}), {
        runtime: lookRuntime,
        where: lookWhere,
        results: real,
      })
    }),
}

// --- choosing ------------------------------------------------------------------------------------------------

/** Which environment: the one named, or the only one the recipe has. A string is the refusal to print. */
export const chooseEnvironment = (
  names: readonly string[],
  project: string,
  wanted: string | null,
): { name: string } | string => {
  const listed = names.length === 0 ? 'it names none' : `it names ${names.join(', ')}`
  if (wanted !== null) {
    return names.includes(wanted)
      ? { name: wanted }
      : `${project}'s recipe has no environment named ${wanted} under verify.environments — ${listed}`
  }
  if (names.length === 1) return { name: names[0]! }
  return names.length === 0
    ? `${project}'s recipe has no environment under verify.environments — say which with --env once it has one`
    : `${project}'s recipe has more than one environment under verify.environments — say which with --env; ${listed}`
}

/** The seeds and the refused directories as things (0121 §1): a refused one is `✗`, its reason the first and only fact. */
const seedThings = (seeds: readonly SeedEntry[], refused: readonly RefusedSeed[], root: string): Thing[] => [
  ...seeds.map((s): Thing => ({
    name: s.name,
    sentence: s.description,
    facts: [
      ...(s.needs.length === 0 ? [] : [['needs', s.needs.join(', ')] as const]),
      ...Object.entries(s.params).map(([param, what]) => [param, what] as const),
    ],
  })),
  ...refused.map((r): Thing => ({ name: relative(root, r.dir), facts: [['refused', r.reason]], failed: true })),
]

/**
 * The list `seed list` prints, and the one an unknown or refused name is answered with: the seeds directory as the
 * heading, each seed under it. `ink` follows the stream the lines are written to.
 */
const seedList = (
  seeds: readonly SeedEntry[],
  refused: readonly RefusedSeed[],
  where: { root: string; seedsDir: string },
  ink: Ink = paint,
): string[] =>
  seeds.length === 0 && refused.length === 0
    ? ['no seeds']
    : section(where.seedsDir, things(seedThings(seeds, refused, where.root), ink), ink).split('\n')

/** A seed as `--json` says it: what the text draws, with the params still an object and `run`, `takenIf` and `takenWhen` always a value. */
const seedJson = (s: SeedEntry, root: string) => ({
  name: s.name,
  description: s.description,
  dir: relative(root, s.dir),
  needs: s.needs,
  params: s.params,
  optional: s.optional,
  oneOf: s.oneOf,
  run: s.run,
  takenIf: s.takenIf,
  takenWhen: s.takenWhen,
})

/** Prints the `--json` error document and returns 2, the exit a refusal of these commands has always had. */
const jsonRefusal = (world: SeedWorld, command: string, code: string, message: string): number => {
  world.log(jsonErrorDocument(command, code, message))
  return 2
}

export const CHOOSER_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    fits: { type: 'boolean', description: 'true when one of the seeds makes the state the sentence asks for' },
    name: { type: 'string', description: 'the chosen seed’s name, exactly as listed; empty when none fits' },
    reason: { type: 'string', description: 'one line: why this seed, or why none fits' },
  },
  required: ['fits', 'name', 'reason'],
}

/** The one question put to the seed model before anything is started: each seed's frontmatter, and the sentence. */
export const chooserPrompt = (sentence: string, seeds: readonly SeedEntry[]): string => {
  const listed = seeds.map((s) => {
    const params = Object.entries(s.params).map(
      ([name, what]) => `    - ${name}${s.optional.includes(name) ? ' (optional)' : ''}: ${what}`,
    )
    const groups = s.oneOf.map((g) => `    one of: ${g.join(', ')}`)
    return [`- ${s.name}: ${s.description}`, ...(params.length === 0 ? [] : ['  params:', ...params, ...groups])].join(
      '\n',
    )
  })
  return [
    'You choose which seed makes the state a person wants. A seed is a set of instructions that brings an application to one state.',
    `The seeds:\n${listed.join('\n')}`,
    `The state wanted: ${sentence}`,
    'Answer with the name of the one seed that makes this state, exactly as listed, and one line saying why. If none of them makes it, answer fits false, an empty name, and one line saying why none fits.',
  ].join('\n\n')
}

const asChoice = (raw: unknown): { fits: boolean; name: string; reason: string } | null => {
  if (typeof raw !== 'object' || raw === null) return null
  const o = raw as Record<string, unknown>
  if (typeof o['fits'] !== 'boolean' || typeof o['name'] !== 'string' || typeof o['reason'] !== 'string') return null
  return { fits: o['fits'], name: o['name'], reason: o['reason'] }
}

// --- printing ------------------------------------------------------------------------------------------------

/** The last `n` lines of a command's output. */
export const tailOf = (output: string, n = 10): string[] => {
  const lines = output.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n')
  return output === '' ? [] : lines.slice(-n)
}

/** The shell, seen: the command before it runs, then the tail of its output and its exit. `seeds.log` has all of it. */
const watchedShell =
  (world: SeedWorld) =>
  (inner: SeedShell): SeedShell =>
  (command, options) =>
    Effect.gen(function* () {
      const p = printOf(world).out
      world.log(p.gutter(`$ ${command}`, { undimmed: true }))
      const indent = (line: string): string => (p.layout ? p.gutter(line) : `  ${line}`)
      let out = ''
      const done = yield* inner(command, {
        ...options,
        onOutput: (chunk) => {
          out = (out + chunk).slice(-8_000)
          options.onOutput(chunk)
        },
      })
      for (const line of tailOf(out)) world.log(indent(line))
      world.log(
        indent(
          done.timedOut
            ? 'killed at the timeout'
            : `exit ${done.exitCode === null ? 'none (a signal)' : done.exitCode}`,
        ),
      )
      return done
    })

/** A cookie jar as a Playwright storage state, which `playwright open --load-storage` takes. */
export const storageStateOf = (text: string): string | null => {
  const parsed = parseCookies(text)
  if ('error' in parsed) return null
  return `${JSON.stringify({ cookies: parsed.cookies.map((c) => ({ ...c, sameSite: 'Lax' })), origins: [] }, null, 2)}\n`
}

// --- the command ---------------------------------------------------------------------------------------------

/**
 * `lingtai seed list [--project <p>]`: the seeds `seed run` would read, printed. It never asks which environment, so a
 * recipe with none, or with two and no `--env`, lists its seeds all the same. No model, no environment, no event.
 */
/** One seed by name, or why there is none: the answer `seed run --name` and `seed show` both give. */
const namedSeed = (
  seeds: readonly SeedEntry[],
  refused: readonly RefusedSeed[],
  name: string,
  seedsDir: string,
): SeedEntry | string => {
  const found = seeds.find((s) => s.name === name)
  if (found !== undefined) return found
  const why = refused.find((r) => r.dir.replace(/\/+$/, '').split('/').pop() === name)
  return why === undefined ? `no seed named ${name} under ${seedsDir}` : `the seed ${name} is refused: ${why.reason}`
}

/** A refusal to read: the exit code, and the code and sentence `--json` gives it. */
type Unread = { code: 2; error: { code: 'recipe' | 'seeds-unreadable'; message: string } }

/** The recipe, then the seeds it names read from the checkout; or why they could not be. */
const recipeAndSeeds = (
  options: { project: string | null; root?: string },
  parts: Pick<SeedParts, 'recipe' | 'seedFiles'>,
): Effect.Effect<
  { facts: RecipeFacts; root: string; seeds: readonly SeedEntry[]; refused: readonly RefusedSeed[] } | Unread,
  unknown
> =>
  Effect.gen(function* () {
    const facts = yield* parts.recipe(options.project)
    if (typeof facts === 'string') return { code: 2, error: { code: 'recipe', message: facts } } as const
    const root = options.root ?? facts.root
    const read = yield* readSeeds(resolve(root, facts.seeds)).pipe(
      Effect.provideService(SeedFiles, parts.seedFiles ?? diskSeedFiles),
      Effect.result,
    )
    if (read._tag === 'Failure') {
      return {
        code: 2,
        error: {
          code: 'seeds-unreadable',
          message: `the seeds under ${facts.seeds} could not be read: ${read.failure.message}`,
        },
      } as const
    }
    return { facts, root, seeds: read.success.seeds, refused: read.success.refused }
  })

const unread = (got: object): got is Unread => 'error' in got

export function seedListing(
  options: { project: string | null; root?: string; json?: boolean },
  world: SeedWorld = liveWorld,
  parts: Pick<SeedParts, 'recipe' | 'seedFiles'> = realSeedParts,
): Effect.Effect<number, unknown> {
  return Effect.gen(function* () {
    const got = yield* recipeAndSeeds(options, parts)
    if (unread(got)) {
      if (options.json === true) return jsonRefusal(world, 'seed list', got.error.code, got.error.message)
      world.err(got.error.message)
      return got.code
    }
    if (options.json === true) {
      world.log(
        jsonDocument('seed list', {
          seeds: got.seeds.map((s) => seedJson(s, got.root)),
          refused: got.refused.map((r) => ({ dir: relative(got.root, r.dir), reason: r.reason })),
        }),
      )
      return 0
    }
    for (const line of seedList(got.seeds, got.refused, { root: got.root, seedsDir: got.facts.seeds })) world.log(line)
    return 0
  })
}

/**
 * `lingtai seed show <name> [--project <p>]`: one seed, as `seed list` and `seed run` read it — its directory,
 * description, params, how it is checked, and the body of its SEED.md as read. An unknown or refused name is answered
 * as `seed run --name` answers it. No model, no environment, no event.
 */
export function seedShow(
  options: { project: string | null; name: string; root?: string; json?: boolean },
  world: SeedWorld = liveWorld,
  parts: Pick<SeedParts, 'recipe' | 'seedFiles'> = realSeedParts,
): Effect.Effect<number, unknown> {
  return Effect.gen(function* () {
    const got = yield* recipeAndSeeds(options, parts)
    if (unread(got)) {
      if (options.json === true) return jsonRefusal(world, 'seed show', got.error.code, got.error.message)
      world.err(got.error.message)
      return got.code
    }
    const seed = namedSeed(got.seeds, got.refused, options.name, got.facts.seeds)
    if (typeof seed === 'string') {
      if (options.json === true) {
        const refusedName = got.refused.some((r) => r.dir.replace(/\/+$/, '').split('/').pop() === options.name)
        return jsonRefusal(world, 'seed show', refusedName ? 'refused-seed' : 'unknown-seed', seed)
      }
      world.err(seed)
      const ink = paintOn(process.stderr)
      for (const line of seedList(got.seeds, got.refused, { root: got.root, seedsDir: got.facts.seeds }, ink)) {
        world.err(line)
      }
      return 2
    }
    const body = seed.body.replace(/\n+$/, '')
    if (options.json === true) {
      world.log(jsonDocument('seed show', { seed: { ...seedJson(seed, got.root), body } }))
      return 0
    }
    const commands: readonly (readonly [string, string])[] = [
      ['run', seed.run],
      ['taken-if', seed.takenIf],
      ...(seed.takenWhen === null ? [] : ([['taken-when', seed.takenWhen]] as const)),
    ]
    const params = Object.entries(seed.params).map(
      ([param, what]) => [seed.optional.includes(param) ? `${param}?` : param, what] as const,
    )
    const lines = [
      ...thing({
        name: seed.name,
        sentence: seed.description,
        facts: [
          ['dir', relative(got.root, seed.dir)],
          ['needs', seed.needs.length === 0 ? 'none' : seed.needs.join(', ')],
          ...(params.length === 0 ? [['params', 'none'] as const] : params),
          ...commands,
        ],
      }),
      // The body is printed as written, at column 0, under a heading that says whose words they are.
      '',
      heading('SEED.md'),
      ...body.split('\n'),
    ]
    for (const line of lines) world.log(line)
    return 0
  })
}

export function verifySeed(
  options: VerifySeedOptions,
  world: SeedWorld = liveWorld,
  parts: SeedParts = realSeedParts,
): Effect.Effect<number, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const facts = yield* parts.recipe(options.project)
      if (typeof facts === 'string') {
        world.err(facts)
        return 2
      }
      const chosenEnv = chooseEnvironment(Object.keys(facts.environments), facts.project, options.env)
      if (typeof chosenEnv === 'string') {
        world.err(chosenEnv)
        return 2
      }
      const spec = facts.environments[chosenEnv.name]!
      const root = options.root ?? facts.root

      // The seeds are read from the checkout. A list that cannot be read is never taken as empty.
      const read = yield* readSeeds(resolve(root, facts.seeds)).pipe(
        Effect.provideService(SeedFiles, parts.seedFiles ?? diskSeedFiles),
        Effect.result,
      )
      if (read._tag === 'Failure') {
        world.err(`the seeds under ${facts.seeds} could not be read: ${read.failure.message}`)
        return 2
      }
      const { seeds, refused } = read.success

      // What this command spent, per model; the chooser, the params call and a `taken-when:` look all count.
      const byModel: Spend = new Map()
      const latencies: number[] = []
      const tally = (model: string, costUsd: number | null, ms: number): void => {
        const m = byModel.get(model) ?? { calls: 0, usd: 0, unpriced: 0 }
        m.calls += 1
        latencies.push(ms)
        parts.tally?.(model, costUsd, ms)
        if (costUsd === null) m.unpriced += 1
        else m.usd += costUsd
        byModel.set(model, m)
      }

      // Ctrl+C: a listener of our own aborts, and the scope below stops the environment. Installed before the
      // chooser is asked and before the environment starts: before that Ctrl+C takes Node's default and a detached
      // group outlives it.
      const abort = parts.abort ?? new AbortController()
      if (parts.abort === undefined) {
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
      // The last lines of every exit after a model call was made: what was spent is printed whatever the outcome.
      const spent = (code: number): number => {
        world.log(spendLine(byModel, latencies))
        return code
      }

      // Chosen before anything is started: none fitting starts nothing.
      let seedName: string
      if (options.name !== null) {
        const found = namedSeed(seeds, refused, options.name, facts.seeds)
        if (typeof found === 'string') {
          world.err(found)
          for (const line of seedList(seeds, refused, { root, seedsDir: facts.seeds }, paintOn(process.stderr))) {
            world.err(line)
          }
          return 2
        }
        seedName = found.name
        world.log(`seed: ${printOf(world).out.accent(seedName)} (named)`)
      } else {
        if (seeds.length === 0) {
          world.err(`no seed to choose from under ${facts.seeds}`)
          for (const line of seedList(seeds, refused, { root, seedsDir: facts.seeds }, paintOn(process.stderr))) {
            world.err(line)
          }
          return 2
        }
        const chooser = yield* parts.chooser
        const t0 = Date.now()
        const asked = yield* chooser.ask({
          prompt: chooserPrompt(options.sentence, seeds),
          schema: CHOOSER_SCHEMA,
          model: facts.seedModel,
          signal: abort.signal,
          callId: `verify:${stampOf()}:choose`,
        })
        tally(facts.seedModel, asked.costUsd, Date.now() - t0)
        if (abort.signal.aborted) {
          world.log('interrupted')
          return spent(130)
        }
        const down = unavailableOf(asked, undefined)
        if (down !== null) {
          world.err(`the model did not answer: ${down}`)
          return spent(2)
        }
        const choice = asChoice(asked.answer)
        if (choice === null) {
          world.err(
            `the seed model's answer was not a choice${asked.failure === null ? '' : `: ${asked.failure}`}; nothing was started`,
          )
          return spent(2)
        }
        if (!choice.fits) {
          world.err(`no seed fits: ${choice.reason}`)
          for (const line of seedList(seeds, refused, { root, seedsDir: facts.seeds }, paintOn(process.stderr))) {
            world.err(line)
          }
          return spent(2)
        }
        if (!seeds.some((s) => s.name === choice.name)) {
          world.err(`the seed model chose "${choice.name}", which is not one of the seeds: ${choice.reason}`)
          for (const line of seedList(seeds, refused, { root, seedsDir: facts.seeds }, paintOn(process.stderr))) {
            world.err(line)
          }
          return spent(2)
        }
        seedName = choice.name
        world.log(`seed: ${printOf(world).out.accent(seedName)} — ${choice.reason}`)
      }

      const work =
        parts.workDir === undefined
          ? yield* Effect.tryPromise({ try: () => mkdtemp(join(tmpdir(), 'lingtai-verify-seed-')), catch: (e) => e })
          : yield* parts.workDir
      world.log(printOf(world).out.closing(`logs: ${work}`))
      const results = yield* prepareResultsDir(work)
      // `realpath` once: the reader authorizes the real directory, and a stash under the symlinked path (macOS's
      // temp directory) is refused as outside it.
      const realResults = yield* Effect.tryPromise({ try: () => realpath(results), catch: (e) => e })

      // Why the run stopped, when it was not Ctrl+C.
      let died: EnvironmentFailed | null = null
      let unavailable: string | null = null
      let sandboxDown: string | null = null
      let logLost: string | null = null

      const stopped = yield* Effect.scoped(
        Effect.gen(function* () {
          const envLog: string[] = []
          yield* Effect.addFinalizer(() =>
            Effect.tryPromise({
              try: () => writeFile(join(work, 'environment.log'), `${envLog.join('\n')}\n`),
              catch: (e) => e,
            }).pipe(Effect.ignore),
          )
          // Set when the proof's first command is about to run: before it the environment's end stops everything.
          let commandsBegun = false
          // Owned the moment it exists, so an interruption while the start waits for readiness still stops it.
          let live: Scope.Closeable | null = null
          yield* Effect.addFinalizer(() => (live === null ? Effect.void : Scope.close(live, Exit.void)))
          const scope = yield* Effect.uninterruptible(
            Scope.make().pipe(Effect.tap((made) => Effect.sync(() => void (live = made)))),
          )
          const started = parts
            .startEnvironment(spec, {
              cwd: resolve(root, spec.workdir),
              root,
              keep: options.keep,
              signal: abort.signal,
              log: (line) => {
                envLog.push(line)
                if (!line.startsWith('[')) world.err(line)
              },
              onExit: (failure) => {
                died = failure
                // A step the environment's end interrupts may already have streamed its answer: a proof's commands are let
                // finish (the deadline bounds them) so that a wrong step is not discarded as a seed that was never tried.
                // Until the first command runs there is no answer to keep, and the start and the params call are stopped.
                if (options.prove !== true || !commandsBegun) abort.abort()
              },
            })
            .pipe(Effect.provideService(Scope.Scope, scope))
          // The checkout made ready first (an install in a fresh worktree); its failure is a start failure, said the same way.
          const opened = yield* (
            parts.prepare === undefined
              ? started
              : parts.prepare(root, abort.signal, (line) => void envLog.push(line)).pipe(Effect.flatMap(() => started))
          ).pipe(Effect.result)
          if (opened._tag === 'Failure') {
            // Closed here so that `clean` runs for a start that failed partway.
            yield* Scope.close(scope, Exit.void)
            const f = opened.failure
            const pe = printOf(world).err
            world.err(`${pe.fail('environment failure')}: ${f.step} — ${f.message}`)
            if (f.tail !== '') world.err(pe.gutter(f.tail))
            world.err(pe.closing(`the whole log: ${join(work, 'environment.log')}`, true))
            if (options.here === true)
              world.err(`it ran in ${root} because of --here; without the flag \`seed run\` uses a worktree of its own`)
            return f.interrupted ? 130 : 2
          }
          const environment: RunningEnvironment = opened.success

          const model = yield* parts.model(results)
          // The seed's turns and the page look are asked through here: the first call that gets no answer from the
          // runtime stops the run, so nothing more is spent at a wall and the seed is not called "not taken" for it.
          let unmade = 0
          const watched: Model = {
            ask: (q) =>
              Effect.gen(function* () {
                if (unavailable !== null) {
                  unmade += 1
                  return { answer: null, costUsd: null, failure: unavailable } satisfies ModelAnswer
                }
                const t0 = Date.now()
                const answer = yield* model.ask(q)
                // Taken first: an abort interrupts the runner ahead of its own `spent`.
                tally(q.model, answer.costUsd, Date.now() - t0)
                unmade += 1
                if (abort.signal.aborted) return answer
                const why = unavailableOf(answer, q.read)
                if (why === null) return answer
                unavailable = why
                abort.abort()
                return answer
              }),
          }
          const stamp = stampOf()
          const portDeps: SeedPortDeps = {
            environment,
            root,
            seedsPath: facts.seeds,
            seedModel: facts.seedModel,
            timeout: { ms: durationMs(spec.timeout), label: spec.timeout },
            logDir: work,
            model: watched,
            spent: (r) =>
              Effect.sync(() => {
                if (unmade > 0) unmade -= 1
                else tally(r.model, r.costUsd, r.ms)
              }),
            runStamp: stamp,
            signal: abort.signal,
            // No group hooks: there is no daemon to reconcile after a SIGKILL, which `--help` says.
            hooks: { signal: abort.signal },
            onShellDown: (message) => {
              sandboxDown ??= message
              abort.abort()
            },
            onLogLost: (message) => {
              logLost ??= message
              // A proof is five shell calls and no model: the answers it reads are the diagnosis the log would have
              // kept, so it is let finish. Stopping it here would drop the answer a streamed step had just given, and
              // a wrong step would be read as a seed that was never tried.
              if (options.prove !== true) abort.abort()
            },
            wrapShell: (shell) => {
              const watched = watchedShell(world)(shell)
              return (command, o) => {
                commandsBegun = true
                return watched(command, o)
              }
            },
            report: (event) => {
              const p = printOf(world).out
              world.log(
                p.gutter(
                  event.kind === 'chain'
                    ? `chain: ${event.names.join(' → ')}`
                    : event.kind === 'params'
                      ? `params ${event.seed}: ${
                          Object.entries(event.params)
                            .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
                            .join(', ') || '(none)'
                        }`
                      : `${event.seed}: ${event.kind === 'took' ? 'took' : 'skipped (taken)'}`,
                  { undimmed: true },
                ),
              )
            },
            ...(parts.seedShell === undefined ? {} : { seedShell: parts.seedShell }),
            ...(parts.sandboxHere === undefined ? {} : { sandboxHere: parts.sandboxHere }),
            ...(parts.seedFiles === undefined ? {} : { seedFiles: parts.seedFiles }),
          }

          // A proof calls the seed's own commands and nothing else: no browser opens and no case runs (#1879).
          const summary =
            options.prove === true
              ? yield* seedProofOver(portDeps)(seedName, options.sentence).pipe(
                  Effect.map(() => ({ end: 'ran' as const, results: [{ status: 'passed' as const, message: null }] })),
                  Effect.catch((e) =>
                    Effect.succeed({
                      end: 'ran' as const,
                      results: [
                        {
                          status: e._tag === 'SeedNotTaken' ? ('failed' as const) : ('broken' as const),
                          message: e.message.replace(/^the seed did not take: /, ''),
                        },
                      ],
                    }),
                  ),
                )
              : yield* Effect.scoped(
                  // Chromium is closed before the wait, not held open for the whole hold.
                  Effect.gen(function* () {
                    const useCase: UseCase = {
                      name: seedName,
                      line: 0,
                      steps: [{ kind: 'given', line: 1, seed: seedName, sentence: options.sentence }],
                    }
                    const browser = yield* parts.launchBrowser().pipe(Effect.result)
                    if (browser._tag === 'Failure') return browser.failure
                    return yield* parts.runCases([useCase], {
                      browser: browser.success,
                      model: watched,
                      spent: (r) =>
                        Effect.sync(() => {
                          if (unmade > 0) unmade -= 1
                          else tally(r.model, r.costUsd, r.ms)
                        }),
                      seed: seedPortOver(portDeps),
                      stash: fsStash(realResults),
                      write: fsResultWriter(results, 'seed run'),
                      base: environment.base,
                      signal: abort.signal,
                      runStamp: stamp,
                    })
                  }),
                )

          const reason = (): number | null => {
            const gone = died as EnvironmentFailed | null
            if (gone !== null) {
              const pe = printOf(world).err
              world.err(`${pe.fail('environment failure')}: ${gone.step} — ${gone.message}`)
              if (gone.tail !== '') world.err(pe.gutter(gone.tail))
              return 2
            }
            const noSandbox = sandboxDown as string | null
            if (noSandbox !== null) {
              world.err(`the seed could not be run: ${noSandbox}`)
              return 2
            }
            const lost = logLost as string | null
            if (lost !== null) {
              world.err(`seeds.log could not be written, so the record of the seed is incomplete: ${lost}`)
              return 2
            }
            const down = unavailable as string | null
            if (down !== null) {
              world.err(`the model did not answer: ${down}`)
              return 2
            }
            return null
          }

          if (!('end' in summary)) {
            world.err(summary.message)
            return 2
          }
          // A seeds.log that could not be written, or an environment that ended mid-proof, leaves the run broken, not the
          // answer: a step the proof saw answered wrong is still said, or it is lost with them and nothing goes back to
          // the agent.
          const answered = summary.results[0]
          const lostLog = logLost as string | null
          const gone = died as EnvironmentFailed | null
          if (
            options.prove === true &&
            (lostLog !== null || gone !== null) &&
            sandboxDown === null &&
            unavailable === null &&
            summary.end !== 'interrupted' &&
            answered?.status === 'failed'
          ) {
            const pe = printOf(world).err
            if (gone !== null) {
              world.err(`${pe.fail('environment failure')}: ${gone.step} — ${gone.message}`)
              if (gone.tail !== '') world.err(pe.gutter(gone.tail))
            }
            if (lostLog !== null)
              world.err(`seeds.log could not be written, so the record of the seed is incomplete: ${lostLog}`)
            world.log(`${printOf(world).out.fail('did not take')}: ${answered.message ?? 'no reason given'}`)
            return 1
          }
          const refusal = reason()
          if (refusal !== null) return refusal
          // Ctrl+C before the seed finished: stop, nothing to hold.
          if (abort.signal.aborted || summary.end === 'interrupted') {
            world.log('interrupted')
            return 130
          }
          if (summary.end === 'unreachable') {
            world.err(`the application was not reachable at ${environment.base}`)
            return 2
          }
          if (summary.end === 'environment') {
            const f = summary.failure
            const pe = printOf(world).err
            world.err(`${pe.fail('environment failure')}: ${f === undefined ? 'unknown' : `${f.step} — ${f.message}`}`)
            if (f !== undefined && f.tail !== '') world.err(pe.gutter(f.tail))
            return 2
          }
          const outcome = summary.results[0]
          if (outcome === undefined || (outcome.status !== 'passed' && outcome.status !== 'failed')) {
            // A seed that was not tried: an unknown or refused seed, the sandbox, a check that could not be made.
            world.err(`the seed was not run: ${outcome?.message ?? 'no result'}`)
            return 2
          }
          const took = outcome.status === 'passed'
          const po = printOf(world).out
          world.log(
            took
              ? `${po.pass(options.prove === true ? 'proven' : 'took')}${outcome.message === null ? '' : `: ${outcome.message}`}`
              : `${po.fail('did not take')}: ${outcome.message ?? 'no reason given'}`,
          )
          // What waits on the person is said before the closing block on a terminal, so the address, the log and what
          // follows the stop (`stopped`, the spend) are contiguous; off one the order is today's.
          const holdLine = `${
            took ? 'the application is running at this state — ' : 'the application is left running so you can look — '
          }${po.signal('Ctrl+C stops it')}`
          if (po.layout && options.hold !== false) world.log(holdLine)
          world.log(po.closing(`seeds.log: ${join(work, 'seeds.log')}`, true))
          world.log(po.closing(`open: ${environment.base}`))
          // Whether or not the seed took: the cookies it wrote are the state being looked at.
          {
            const jar = yield* Effect.tryPromise({
              try: () => readFile(join(environment.dir, 'cookies.txt'), 'utf8'),
              catch: (e) => e,
            }).pipe(Effect.orElseSucceed(() => null))
            const state = jar === null ? null : storageStateOf(jar)
            if (state !== null) {
              const path = join(work, 'storage-state.json')
              yield* Effect.tryPromise({ try: () => writeFile(path, state), catch: (e) => e })
              world.log(
                po.closing(
                  `to open a browser with the seed's cookies: npx playwright open --load-storage ${path} ${environment.base}`,
                ),
              )
            }
          }
          if (options.hold === false) return took ? 0 : 1
          if (!po.layout) world.log(holdLine)
          // The hold. The environment's own end, a model that stops answering, or Ctrl+C ends it.
          yield* Effect.promise(
            () =>
              new Promise<void>((done) => {
                if (abort.signal.aborted) done()
                else abort.signal.addEventListener('abort', () => done(), { once: true })
              }),
          )
          const after = reason()
          if (after !== null) return after
          return took ? 0 : 1
        }),
      )
      world.log('stopped')
      world.log(printOf(world).out.closing(spendLine(byModel, latencies)))
      return stopped
    }),
  )
}
