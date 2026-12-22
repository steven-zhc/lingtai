/**
 * `lingtai verify init [--name <env>] [--project <p>]` (#1706, ADR 0132 §13): a person's command. It works in a worktree
 * of its own, cut from the landing branch the way `seed write` cuts its own (#1818): never the person's checkout. An agent
 * that can read that worktree and nothing else drafts `verify.environments.<name>`; Lingtai starts the draft until `ready`
 * answers (the step and output tail of a failure go back for a revised draft, three tries at most); one more turn drafts an
 * example seed, tried with `verifySeed`; the draft and what happened are shown, and only a person's yes writes anything.
 *
 * **What is written, and in what order**, each step only if the one before it allowed it: a backup of the recipe the
 * draft was shown against (`recipe.yml.<ISO>.bak`, created exclusively); the example seed, the skill and the cases example
 * in the worktree, each created exclusively, committed in one commit and pushed to the landing branch with the lease
 * `seed merge` uses; and only then the recipe itself, through `changeRecipe`'s `{ text, expected }` form. A landing that is
 * refused leaves the recipe as it was; a recipe that is refused after the landing leaves files on the branch that name no
 * environment. The recipe's guarantee is the board recipe editor's and no stronger: this command adds no lock and no
 * compare-and-swap (Out of scope of #1706).
 *
 * It is not a pass: it takes no conductor lock, appends no event, and prints what it spent as `verify run` does.
 */
import { execFileSync } from 'node:child_process'
import { chmod, lstat, mkdir, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'

import { createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { currentRecipeEffect, signedInHere } from '@lingtai/conductor/projects'
import { repoRoot, stateDir } from '@lingtai/env'
import { HOST_FOR_SAVING, changeRecipe, readProjectEffect, recipePath } from '@lingtai/project'
import { EXAMPLE_TEMPLATE, VerifyBlock, type VerifyEnvironment, editedText } from '@lingtai/recipe'
import { parseDuration } from '@lingtai/recipe/duration'
import { ceilingOf, verifyOf } from '@lingtai/recipe/settings'
import type { JsonSchema } from '@lingtai/verify'
import { type EnvironmentFailed, startEnvironment } from '@lingtai/verify/environment'
import { Cause, Effect, type Scope } from 'effect'
import { parse as parseYaml, stringify } from 'yaml'

import { chatDir, prepare, readerSettings } from './discuss.ts'
import { keyValues, section, symbol } from './output.ts'
import { chooseProject, projectPorts } from './pr.ts'
import { PromptRefused, askConfirm, interactivity } from './prompt.ts'
import {
  VERIFY_INIT,
  cutWorktree,
  remoteSha,
  removeWorktree,
  type SeedBranchParts,
  type SeedSession,
} from './seed-branch.ts'
import { holderLine } from './seed-claim.ts'
import { livePrint, printOf, type VerifyPrint } from './verify-print.ts'
import { type SeedParts, liveWorld as seedLiveWorld, realSeedParts, verifySeed } from './verify-seed.ts'
import { type Spend, spendLine } from './verify.ts'
import { WRITE_SEED_SKILL } from './write-seed-skill.ts'

export interface VerifyInitOptions {
  project: string | null
  /** The environment's name under `verify.environments`. */
  name: string
}

export interface InitWorld {
  log: (line: string) => void
  err: (line: string) => void
  /** How lines are set apart (#1726); absent is plain text. */
  print?: VerifyPrint
}

const liveWorld: InitWorld = { log: (l) => console.log(l), err: (l) => console.error(l), print: livePrint() }

/** The most drafts tried: each is one agent turn and one start. */
export const MAX_TRIES = 3

/** The skill's place in the repository, relative to its root. */
export const SKILL_AT = '.claude/skills/write-seed/SKILL.md'

export interface InitFacts {
  project: string
  /** The worktree cut from the landing branch: everything is read and written there, never in the person's checkout. */
  root: string
  /** `~/.lingtai/<project>/recipe.yml`. */
  recipePath: string
  /** `verify.seeds`, relative to `root`. */
  seeds: string
  /** `verify.example`, relative to `root`: where the generic example is written when nothing is there (#1770). */
  example: string
  seedModel: string
  /** What each agent turn may take: the recipe's `runtime.limits.run`. */
  limits: { wallMs: number; usd?: number }
}

export interface AgentAsk {
  runId: string
  prompt: string
  schema: JsonSchema
  /** The one directory the agent may read, and nothing else. */
  root: string
  limits: InitFacts['limits']
  /** Ctrl+C: the turn is stopped when it aborts. */
  signal?: AbortSignal
}

export interface AgentAnswer {
  answer: unknown
  costUsd: number | null
  failure: string | null
}

/** One file of the example seed, relative to the seed's own directory. */
export interface SeedFile {
  path: string
  text: string
}

export type Changed = { ok: true } | { ok: false; reason: string; message: string }

/** What `verifyInit` reaches for outside itself, so a test hands in fakes for every one. */
export interface InitParts {
  /** Why nobody can be asked, or null. Checked before any money is spent. */
  readonly refusal: () => string | null
  readonly facts: (project: string | null) => Effect.Effect<Omit<InitFacts, 'root'> | string>
  /** The repository as the brief shows it: the file list and the text of what tells how it runs. */
  readonly survey: (root: string) => Effect.Effect<string, unknown>
  readonly skillText: Effect.Effect<string, unknown>
  /** Lingtai's generic example of cases (#1770). A failure is an error naming the path, never a fall back. */
  readonly exampleText: Effect.Effect<string, unknown>
  /** One agent turn that reads `root` and nothing else. */
  readonly agent: (ask: AgentAsk) => Effect.Effect<AgentAnswer, unknown>
  readonly startEnvironment: typeof startEnvironment
  /** The exit the proof (#1879) gives for the example seed over the draft: 0 proven, 1 a step answered wrong, else it could not be tried. */
  readonly trySeed: (
    seed: { name: string; files: readonly SeedFile[] },
    draft: VerifyEnvironment,
    facts: InitFacts,
    envName: string,
    tally: (model: string, costUsd: number | null, ms: number) => void,
    abort: AbortController,
    /** Each line the proof printed, so the step that answered wrong can go back to the agent verbatim. */
    said?: (line: string) => void,
    /** Each line the proof complained of, which is where the reason a seed could not be proven is. */
    complained?: (line: string) => void,
  ) => Effect.Effect<number, unknown>
  /** The recipe text, or null when there is no file. */
  readonly readRecipe: (path: string) => Effect.Effect<string | null, unknown>
  /** A person's answer; a cancel is no. */
  readonly confirm: (message: string, signal: AbortSignal) => Effect.Effect<boolean, unknown>
  /** Creates the file exclusively: false when one is already there, which is left alone. */
  readonly create: (path: string, text: string) => Effect.Effect<boolean, unknown>
  readonly changeRecipe: (project: string, input: { text: string; expected: string }) => Effect.Effect<Changed, unknown>
  readonly now: () => string
  /** A signal of the caller's own, in place of Ctrl+C: a test aborts it. */
  readonly abort?: AbortController
}

// --- the briefs ----------------------------------------------------------------------------------------------

const STRING = { type: 'string' }

export const DRAFT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    workdir: { type: 'string', description: 'where the commands run, relative to the repository root; "." by default' },
    env: { type: 'object', additionalProperties: STRING, description: 'variables the commands get' },
    ports: {
      type: 'object',
      additionalProperties: { anyOf: [STRING, { type: 'integer' }] },
      description: '"free" unless the project fixes one',
    },
    setup: { ...STRING, description: 'run once, before start' },
    start: { ...STRING, description: 'starts the application in the foreground' },
    ready: {
      anyOf: [STRING, { type: 'array', items: STRING, minItems: 1 }],
      description: 'URL(s) that answer when up',
    },
    open: {
      ...STRING,
      description:
        "where the browser starts; the origin of ready when absent. A case's `open /path` goes to that path on this URL's origin, not under its path",
    },
    timeout: { ...STRING, description: 'how long setup and ready may take, like 120s' },
    reset: { ...STRING, description: 'returns the data to what setup left, only when the project has an obvious way' },
    clean: { ...STRING, description: 'run when the environment stops, only when setup made something to remove' },
  },
  required: ['start', 'ready'],
}

export const SEED_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    name: { ...STRING, description: 'the seed directory’s name: lower case letters, digits and "-"' },
    files: {
      type: 'array',
      items: {
        type: 'object',
        properties: { path: { ...STRING, description: 'relative to the seed directory' }, text: STRING },
        required: ['path', 'text'],
      },
      description: 'every file of the seed, SEED.md included',
    },
  },
  required: ['name', 'files'],
}

const failureOf = (attempt: { step: string; tail: string }): string =>
  `The last draft failed at step "${attempt.step}":\n${attempt.tail}`

export const draftPrompt = (name: string, survey: string, last: { step: string; tail: string } | null): string =>
  [
    `You draft one acceptance environment, named ${name}, for the repository you may read. Lingtai starts it for acceptance: a fresh run directory, a port for every name in ports, then setup, then start, then it waits until every ready URL answers.`,
    'You may only read. Do not try to install, start or change anything: Lingtai starts your draft and tells you what happened.',
    [
      'The fields: workdir, env, ports, setup, start, ready, open, timeout, and reset / clean only when the project has an obvious way',
      '(prisma migrate reset; dropping a database setup created). `reset` returns the data to what setup left without restarting start; `clean` runs when the environment stops.',
      'Ports are `free` unless the project fixes one; name them and refer to them as {port:<name>} in env, start and ready. {run:dir} is a directory of this run alone: put databases and files there.',
      "env holds one-off values only, never a secret and never a value copied from the conductor's own environment. A name that begins LINGTAI_ is allowed, with an isolated value of its own such as {run:dir}/home: if the project's own scripts need LINGTAI_HOME (or another LINGTAI_ name) to run, set it.",
    ].join('\n'),
    survey,
    last === null ? '' : failureOf(last),
    'Answer with the environment as the schema says.',
  ]
    .filter((part) => part !== '')
    .join('\n\n')

export const seedPrompt = (name: string, skill: string, draft: VerifyEnvironment, seedsDir: string): string =>
  [
    `Write the smallest example seed that works with the environment ${name}, for the repository you may read. Name it after the kind of data it makes, as the skill below says — never after the environment. The skill says how a seed is written.`,
    skill,
    `The environment, as drafted:\n${stringify({ [name]: draft })}`,
    [
      `You cannot write files: answer with the seed's files as text — a name and each file's path inside the seed directory (it will be created at ${seedsDir}/<name>/), SEED.md among them.`,
      `The seed runs with its own directory, ${seedsDir}/<name>/, as the working directory, in a checkout of the project: the application's root is the checkout's root, so a relative path (a cd to the root, say) is fine. Reach the running application through its environment, {port:<name>}, or its own commands.`,
    ].join('\n'),
  ].join('\n\n')

// --- parsing what the agent answered -------------------------------------------------------------------------

/** The agent's answer as the recipe would read it, or the recipe's own refusals. */
export const parseDraft = (name: string, raw: unknown): { draft: VerifyEnvironment } | { refused: string[] } => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    return { refused: ['the answer was not an object'] }
  const parsed = VerifyBlock.safeParse({ environments: { [name]: { ...raw, 'runs-on': 'local', run: 'ai' } } })
  if (!parsed.success) {
    return { refused: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) }
  }
  return { draft: parsed.data.environments![name]! }
}

const SEED_NAME = /^[a-z0-9][a-z0-9-]*$/
const MAX_SEED_FILES = 8

/** The agent's seed, or why it is not one: a name, relative paths inside the seed's directory, and a `SEED.md`. */
export const parseSeed = (raw: unknown): { name: string; files: SeedFile[] } | { refused: string } => {
  const o = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null
  if (o === null || typeof o['name'] !== 'string' || !Array.isArray(o['files'])) {
    return { refused: 'the answer was not a name and files' }
  }
  if (!SEED_NAME.test(o['name'])) return { refused: `"${o['name']}" is not a seed name` }
  const files: SeedFile[] = []
  for (const f of o['files'] as unknown[]) {
    const file = typeof f === 'object' && f !== null ? (f as Record<string, unknown>) : null
    if (file === null || typeof file['path'] !== 'string' || typeof file['text'] !== 'string') {
      return { refused: 'a file was not a path and text' }
    }
    const path = file['path']
    if (
      path === '' ||
      isAbsolute(path) ||
      path.includes('\\') ||
      path.split('/').some((s) => s === '..' || s === '.' || s === '')
    ) {
      return { refused: `"${path}" is not a path inside the seed directory` }
    }
    // Staging overwrites and publication refuses an existing file: two entries for one file would test one body and
    // publish the other. Compared lower-cased, as a case-insensitive filesystem would see them.
    if (files.some((g) => g.path.toLowerCase() === path.toLowerCase())) {
      return { refused: `"${path}" is listed twice` }
    }
    files.push({ path, text: file['text'] })
  }
  if (files.length > MAX_SEED_FILES) return { refused: `more than ${MAX_SEED_FILES} files` }
  if (!files.some((f) => f.path === 'SEED.md')) return { refused: 'no SEED.md' }
  return { name: o['name'], files }
}

/** The line `verifySeed` printed for the wrong step: what follows `did not take: `, colour taken off; null if none. */
const printedWrongStep = (lines: readonly string[]): string | null => {
  const plain = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
  for (const line of lines) {
    const text = line.replace(plain, '')
    const at = text.indexOf('did not take: ')
    if (at >= 0) return text.slice(at + 'did not take: '.length)
  }
  return null
}

/** What a proof's verdict lines begin with, as `verifySeed` prints them on `err`; its other `err` lines are diagnostics. */
const FAILURE_LINE =
  /^(environment failure|the seed could not be run|seeds\.log could not be written|the model did not answer|the application was not reachable|the seed was not run)\b/

/** The first line the proof gave as the reason it failed, colour taken off, skipping its diagnostics (a port that was held and replaced); null if none. */
const firstComplaint = (lines: readonly string[]): string | null => {
  const plain = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')
  for (const l of lines) {
    for (const part of l.replace(plain, '').split('\n')) {
      const line = part.trim()
      if (FAILURE_LINE.test(line)) return line
    }
  }
  return null
}

export const wrongStepOf = (lines: readonly string[]): string => printedWrongStep(lines) ?? 'a step answered wrong'

/** The seed prompt again, with the seed the agent wrote and the first answer that was wrong, quoted as it came. */
export const seedAgainPrompt = (
  first: string,
  seed: { name: string; files: readonly SeedFile[] },
  failure: string,
): string =>
  [
    first,
    `You wrote the seed ${seed.name} with these files:\n${seed.files.map((f) => `--- ${f.path}\n${f.text}`).join('\n')}`,
    `Lingtai proved it in the environment and a step answered otherwise: ${failure}`,
    'Answer the whole seed again, corrected, in the same form.',
  ].join('\n\n')

/** The note a seed that did not take carries, written into its `SEED.md` at creation and never edited in later. */
export const withNote = (files: readonly SeedFile[], why: string): SeedFile[] =>
  files.map((f) => {
    if (f.path !== 'SEED.md') return f
    const note = `> Note: \`lingtai verify init\` tried this seed and ${why}. Check it before relying on it.`
    return { ...f, text: `${f.text.replace(/\n*$/, '\n')}\n${note}\n` }
  })

/** Whether the recipe text already declares `verify.environments.<name>`; null when it cannot be read as YAML. */
export const declares = (text: string, name: string): boolean | null => {
  try {
    const raw = parseYaml(text) as { verify?: { environments?: Record<string, unknown> } } | null
    return raw?.verify?.environments?.[name] !== undefined
  } catch {
    return null
  }
}

// --- the command ---------------------------------------------------------------------------------------------

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

const landedWhat = (seed: boolean, seedName: string): string =>
  seed
    ? `example seed ${seedName}, the write-seed skill and the cases example`
    : 'write-seed skill and the cases example'

const portsValue = (ports: Record<string, { port: number; tcp: boolean }>): string => {
  const named = Object.entries(ports).map(([n, p]) => `${n}=${p.port}${p.tcp ? '/tcp' : ''}`)
  return named.length === 0 ? 'none' : named.join(' ')
}

interface Tried {
  draft: VerifyEnvironment
  /** What the try found, as `[key, value]` for `keyValues`. */
  facts: (readonly [string, string])[]
}

export function verifyInit(
  options: VerifyInitOptions,
  world: InitWorld = liveWorld,
  parts: InitParts = realInitParts,
  branch: SeedBranchParts,
): Effect.Effect<number, unknown> {
  return Effect.scoped(
    Effect.gen(function* () {
      const po = printOf(world).out
      // Before any money is spent: nobody to ask means nothing to draft for.
      const cannotAsk = parts.refusal()
      if (cannotAsk !== null) {
        world.err(cannotAsk)
        return 2
      }
      const opened = yield* branch.open(options.project).pipe(Effect.result)
      if (opened._tag === 'Failure') {
        world.err(`cannot read the recipe: ${messageOf(opened.failure)}`)
        return 2
      }
      if (typeof opened.success === 'string') {
        world.err(opened.success)
        return 2
      }
      const session: SeedSession = opened.success
      const base = yield* parts.facts(options.project)
      if (typeof base === 'string') {
        world.err(base)
        return 2
      }
      const name = options.name
      const target = session.facts.target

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
      const spent = (code: number): number => {
        world.log(spendLine(byModel, latencies))
        return code
      }
      const ask = (request: AgentAsk): Effect.Effect<AgentAnswer, unknown> =>
        Effect.gen(function* () {
          const t0 = Date.now()
          const answered = yield* parts.agent(request)
          tally('agent', answered.costUsd, Date.now() - t0)
          return answered
        })

      // Ctrl+C: `entry.ts` runs without Effect's own SIGINT interruption, so Node would end the process and leave a
      // detached server and its run directory behind. A listener of our own aborts; the start's signal stops its group
      // and the scope closes it. Installed before the first environment is started, as `verifySeed` does.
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
      const interrupted = (): number => {
        world.log('interrupted; nothing was written')
        return spent(130)
      }

      // One `verify init` per project at a time, by name. The id has no dot and no worktree behind it, so the sweep of
      // abandoned worktrees never looks at it; it is released with the scope.
      const claimed = yield* session.claim('verify-init')
      if (!claimed.ok) {
        world.err(
          `another \`verify init\` for ${base.project} is running (${holderLine(claimed.holder)}) — nothing was done`,
        )
        return 2
      }
      // A local project whose checkout has the landing branch out refuses the push at the end: said before any money is spent.
      const where = yield* session.checkedOut(target).pipe(Effect.result)
      if (where._tag === 'Failure') {
        world.err(`cannot tell whether ${target} is checked out: ${messageOf(where.failure)} — nothing was written`)
        return 2
      }
      if (where.success !== null) {
        world.err(
          `${target} is checked out at ${where.success}, so a push to it would be refused — nothing was written`,
        )
        return 2
      }
      // Registered right after the claim and before the worktree exists, so whatever interrupts the cut still removes it.
      const removeOnExit = (path: string): Effect.Effect<void, never, Scope.Scope> =>
        Effect.addFinalizer(() =>
          removeWorktree(session, path).pipe(
            Effect.catch((e) =>
              Effect.sync(() => world.err(`✗ the worktree ${path} could not be removed: ${messageOf(e)}`)),
            ),
          ),
        )
      const made = yield* cutWorktree(session, world, VERIFY_INIT, removeOnExit).pipe(Effect.result)
      if (made._tag === 'Failure') {
        world.err(`✗ the worktree could not be made: ${messageOf(made.failure)}; nothing was written`)
        yield* session.git(['worktree', 'prune'], { write: true }).pipe(Effect.ignore)
        return 2
      }
      const { path: worktree, cut } = made.success
      const facts: InitFacts = { ...base, root: worktree }
      world.log(`worktree: ${worktree}`)
      world.log(`cut from ${target} at ${cut.slice(0, 12)}`)
      if (abort.signal.aborted) return interrupted()

      // A fresh worktree has no dependencies: made ready as every ticket's is, once, so a draft that reaches `ready`
      // here is one that will reach it for a ticket. Nothing has been spent, and this is not a try.
      if (session.prepare !== undefined) {
        const readied = yield* session.prepare(worktree, abort.signal, world.log).pipe(Effect.result)
        if (abort.signal.aborted) return interrupted()
        if (readied._tag === 'Failure') {
          world.err(`the worktree could not be made ready: ${messageOf(readied.failure)}; nothing was written`)
          return 2
        }
      }

      const survey = yield* parts.survey(facts.root)
      const stamp = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

      // --- the draft, tried until it starts -------------------------------------------------------------------
      let last: { step: string; tail: string } | null = null
      let lastDraft: unknown = null
      let tried: Tried | null = null
      for (let attempt = 1; attempt <= MAX_TRIES && tried === null; attempt++) {
        world.log(`draft ${attempt} of ${MAX_TRIES}`)
        const answered: AgentAnswer = yield* ask({
          runId: `init-${stamp}-draft${attempt}`,
          prompt: draftPrompt(name, survey, last),
          schema: DRAFT_SCHEMA,
          root: facts.root,
          limits: facts.limits,
          signal: abort.signal,
        })
        if (abort.signal.aborted) return interrupted()
        if (answered.answer === null) {
          last = {
            step: 'draft',
            tail: `the agent gave no draft${answered.failure === null ? '' : `: ${answered.failure}`}`,
          }
          world.err(last.tail)
          continue
        }
        lastDraft = answered.answer
        const parsed = parseDraft(name, answered.answer)
        if ('refused' in parsed) {
          // A draft the recipe would refuse is a failed try that started nothing.
          last = { step: 'recipe', tail: parsed.refused.join('\n') }
          world.err(`the recipe would refuse this draft:\n${last.tail}`)
          continue
        }
        lastDraft = parsed.draft
        const { draft } = parsed
        // Its own scope: whatever the try started is stopped before the next attempt and before anyone is asked.
        const result = yield* Effect.scoped(
          Effect.gen(function* () {
            const running = yield* parts.startEnvironment(draft, {
              cwd: resolve(facts.root, draft.workdir),
              root: facts.root,
              signal: abort.signal,
            })
            const found: (readonly [string, string])[] = [
              ['started', `ready answered at ${running.base}`],
              ['ports', portsValue(running.ports)],
            ]
            if (running.reset !== null) {
              yield* running.reset
              found.push(['reset', 'ran once'])
            }
            return found
          }),
        ).pipe(Effect.result)
        if (abort.signal.aborted) return interrupted()
        if (result._tag === 'Failure') {
          const f = result.failure as EnvironmentFailed
          last = { step: f.step, tail: `${f.message}${f.tail === '' ? '' : `\n${f.tail}`}` }
          const pe = printOf(world).err
          world.err(
            `${symbol.fail(pe.ink)} try ${attempt}: ${f.step} ${pe.fail('failed')} — ${f.message}${f.tail === '' ? '' : `\n${pe.gutter(f.tail)}`}`,
          )
          continue
        }
        tried = { draft, facts: result.success }
      }

      if (tried === null) {
        world.err(`no draft reached ready in ${MAX_TRIES} tries; nothing was written`)
        world.log('the last draft:')
        world.log(
          typeof lastDraft === 'object' && lastDraft !== null
            ? stringify({ verify: { environments: { [name]: lastDraft } } })
            : 'none',
        )
        if (last !== null) world.log(`its failure — ${last.step}:\n${last.tail}`)
        return spent(1)
      }

      // --- the example seed, tried before anything is written ----------------------------------------------
      const skill = yield* parts.skillText
      const template = yield* parts.exampleText.pipe(Effect.result)
      if (template._tag === 'Failure') {
        world.err(`${messageOf(template.failure)}; nothing was written`)
        return spent(2)
      }
      const seedsAt = facts.seeds
      const drafted = yield* ask({
        runId: `init-${stamp}-seed`,
        prompt: seedPrompt(name, skill, tried.draft, seedsAt),
        schema: SEED_SCHEMA,
        root: facts.root,
        limits: facts.limits,
        signal: abort.signal,
      })
      // Ctrl+C during the drafting: no environment is started and no seed is run for it.
      if (abort.signal.aborted) return interrupted()
      const seed =
        drafted.answer === null
          ? { refused: `no answer${drafted.failure === null ? '' : `: ${drafted.failure}`}` }
          : parseSeed(drafted.answer)
      let seedFiles: SeedFile[] | null = null
      let seedName = ''
      let seedLine: string
      if ('refused' in seed) {
        seedLine = `no example seed was drafted: ${seed.refused}`
      } else {
        // A wrong step goes back to the agent, up to MAX_TRIES drafts; the last draft lands however the proof ended,
        // with a note unless it was proven (0132 §12).
        let current: { name: string; files: SeedFile[] } = seed
        let code = 2
        let failure = 'a step answered wrong'
        let rounds = 0
        let redrafted: string | null = null
        let said: string[] = []
        let complaints: string[] = []
        for (; rounds < MAX_TRIES;) {
          rounds += 1
          seedName = current.name
          const heard: string[] = []
          const complained: string[] = []
          said = heard
          complaints = complained
          code = yield* parts
            .trySeed(
              current,
              tried.draft,
              facts,
              name,
              tally,
              abort,
              (l) => void heard.push(l),
              (l) => void complained.push(l),
            )
            .pipe(Effect.catch(() => Effect.succeed(2)))
          // The wrong step was printed before any later error (a state file that would not write) made the exit 2: what
          // was printed is the answer, and an error after it does not make the seed one that "could not be tried".
          if (code !== 0 && printedWrongStep(said) !== null) code = 1
          if (code !== 1) break
          failure = wrongStepOf(said)
          if (abort.signal.aborted) return interrupted()
          if (rounds === MAX_TRIES) break
          world.log(`seed ${seedName} was not proven: ${failure}`)
          const again = yield* ask({
            runId: `init-${stamp}-retry-${rounds}-seed`,
            prompt: seedAgainPrompt(seedPrompt(name, skill, tried.draft, seedsAt), current, failure),
            schema: SEED_SCHEMA,
            root: facts.root,
            limits: facts.limits,
            signal: abort.signal,
          })
          if (abort.signal.aborted) return interrupted()
          const next =
            again.answer === null
              ? { refused: `no answer${again.failure === null ? '' : `: ${again.failure}`}` }
              : parseSeed(again.answer)
          if ('refused' in next) {
            redrafted = next.refused
            break
          }
          current = next
        }
        seedFiles = current.files
        if (code === 0) {
          seedLine = `${symbol.pass(po.ink)} seed ${seedName} proven`
        } else if (code === 1 || printedWrongStep(said) !== null) {
          const step = wrongStepOf(said)
          seedFiles = withNote(current.files, `a step answered wrong: ${step}`)
          seedLine =
            redrafted !== null
              ? `${symbol.fail(po.ink)} seed ${seedName} was not proven (${step}), and the agent's next draft was refused: ${redrafted} — it will be written with a note: a step answered wrong`
              : `${symbol.fail(po.ink)} seed ${seedName} was not proven after ${rounds} ${rounds === 1 ? 'try' : 'tries'} — ${step} — it will be written with a note: a step answered wrong`
        } else {
          const reason = firstComplaint(complaints)
          seedFiles = withNote(
            current.files,
            reason === null ? 'it could not be proven' : `it could not be proven: ${reason}`,
          )
          seedLine = `${symbol.fail(po.ink)} seed ${seedName} could not be proven — it will be written with a note saying so`
        }
      }

      if (abort.signal.aborted) return interrupted()

      // --- show, then ask -----------------------------------------------------------------------------------
      // Read once, now: this is `expected`, and the text edited and the backup are both made from it.
      const expected = yield* parts.readRecipe(facts.recipePath).pipe(Effect.orElseSucceed(() => null))
      const shown = stringify({ verify: { environments: { [name]: tried.draft } } })
      if (expected === null) {
        world.err(`cannot read the recipe at ${facts.recipePath}; nothing was written. The draft:`)
        world.log(shown)
        return spent(2)
      }
      const exists = declares(expected, name)
      if (exists === null) {
        world.err(`the recipe at ${facts.recipePath} is not readable YAML; nothing was written. The draft:`)
        world.log(shown)
        return spent(2)
      }
      world.log(shown)
      world.log(section('tried', keyValues(tried.facts, po.ink), po.ink))
      world.log(seedLine)
      world.log(
        `Writing verify.environments.${name} turns nothing on by itself. Acceptance starts when you add \`verify: ${name}\` as an action under \`build:\` in the recipe.`,
      )

      const yes = yield* parts.confirm(
        `Write verify.environments.${name} to ${facts.recipePath} and land the files on ${target}?`,
        abort.signal,
      )
      // A signal at the question ends it as a refusal; it is read before the answer, or the command would say 0.
      if (abort.signal.aborted) return interrupted()
      if (!yes) {
        world.log('nothing was written; the draft above is for copying')
        return spent(0)
      }
      if (exists) {
        const replace = yield* parts.confirm(
          `${facts.recipePath} already declares verify.environments.${name}. Replace it?`,
          abort.signal,
        )
        if (abort.signal.aborted) return interrupted()
        if (!replace) {
          world.log('nothing was written; the draft above is for copying')
          return spent(0)
        }
      }

      if (abort.signal.aborted) return interrupted()

      // --- write: the backup, the files on the landing branch, then the recipe, stopping at the first refusal ------
      const text = yield* Effect.try({
        try: () =>
          editedText(expected, [{ path: ['verify', 'environments', name], value: tried.draft }], facts.recipePath),
        catch: (e) => e,
      }).pipe(Effect.result)
      if (text._tag === 'Failure') {
        world.err(`the recipe refuses the edit: ${messageOf(text.failure)}; nothing was written`)
        return spent(1)
      }
      const backup = `${facts.recipePath}.${parts.now()}.bak`
      if (!(yield* parts.create(backup, expected))) {
        world.err(`${backup} already exists and a backup is never replaced; nothing was written`)
        return spent(1)
      }

      const written: string[] = []
      const left: string[] = []
      const put = (rel: string, body: string): Effect.Effect<void, unknown> =>
        parts.create(join(facts.root, rel), body).pipe(Effect.map((made) => void (made ? written : left).push(rel)))
      if (seedFiles !== null) {
        for (const f of seedFiles) yield* put(relative(facts.root, join(facts.root, seedsAt, seedName, f.path)), f.text)
      }
      yield* put(SKILL_AT, skill)
      const exampleRel = relative(facts.root, join(facts.root, facts.example))
      yield* put(exampleRel, template.success)
      for (const path of written) world.log(`${symbol.pass(po.ink)} wrote ${join(facts.root, path)}`)
      for (const path of left) world.log(`left alone, it exists on ${target}: ${path}`)

      // Whether anything is to be committed or not, the landing branch is read now: a worktree that was cut a while ago
      // says what the branch had then, and "every file is already there" is a claim about the branch as it is.
      const now = yield* remoteSha(session, target).pipe(Effect.result)
      if (now._tag === 'Failure') {
        world.err(
          `${messageOf(now.failure)} — nothing was pushed, and the recipe was not written (the backup ${backup} stays)`,
        )
        return spent(2)
      }
      if (now.success !== cut) {
        world.err(
          `${target} moved to ${now.success?.slice(0, 12) ?? 'nothing'} since the worktree was cut (it was ${cut.slice(0, 12)}) — nothing was pushed, and the recipe was not written (the backup ${backup} stays); run it again`,
        )
        return spent(2)
      }
      // Ctrl+C while that read was pending: nothing has been pushed yet, and nothing will be.
      if (abort.signal.aborted) {
        world.log(`interrupted; nothing was pushed and the recipe was not written (the backup ${backup} stays)`)
        return spent(130)
      }

      let landedAt: string | null = null
      if (written.length === 0) {
        world.log(`nothing to land: every file is already on ${target}`)
      } else {
        // Only the paths Lingtai wrote, forced: the skill is under `.claude/`, which many machines ignore globally, and a
        // plain add would leave it out. Never `-A`: that would stage whatever else the worktree holds.
        const git = (what: string, args: string[], remote = false) =>
          session.git(args, { cwd: worktree, ...(remote ? { remote: true } : {}) }).pipe(
            Effect.map((a) =>
              a.code === 0 ? null : `${what}: ${(a.stderr || a.stdout).trim() || `git exited ${a.code}`}`,
            ),
            Effect.catch((e) => Effect.succeed(`${what}: ${messageOf(e)}`)),
          )
        const refusedStep =
          (yield* git('git add', ['add', '-f', '--', ...written])) ??
          (yield* git('git commit', [
            'commit',
            '-q',
            '-m',
            `verify: ${name}'s ${landedWhat(seedFiles !== null, seedName)}`,
          ]))
        if (refusedStep !== null) {
          world.err(`${refusedStep}; nothing was pushed, and the recipe was not written (the backup ${backup} stays)`)
          return spent(2)
        }
        const head = yield* session.git(['rev-parse', 'HEAD'], { cwd: worktree }).pipe(Effect.result)
        if (head._tag === 'Failure' || head.success.code !== 0) {
          world.err(`cannot read the commit just made; nothing was pushed, and the recipe was not written`)
          return spent(2)
        }
        const sha = head.success.stdout.trim()
        // Ctrl+C during the staging, the commit or that read: the commit is local and harmless, and the push is not made.
        if (abort.signal.aborted) {
          world.log(`interrupted; nothing was pushed and the recipe was not written (the backup ${backup} stays)`)
          return spent(130)
        }
        const ref = `refs/heads/${target}`
        const push = yield* session
          .git(['push', 'origin', `HEAD:${ref}`, `--force-with-lease=${ref}:${cut}`], { cwd: worktree, remote: true })
          .pipe(Effect.result)
        const pushed = push._tag === 'Success' && push.success.code === 0
        if (abort.signal.aborted) {
          // A push git completed is on the branch whatever the abort says, and there is no log to answer: ask the remote.
          const after = yield* remoteSha(session, target).pipe(Effect.orElseSucceed(() => undefined))
          const done = pushed || after === sha
          world.log(
            done
              ? `interrupted; the files were pushed to ${target} at ${sha.slice(0, 12)}${after === sha || after === undefined ? '' : ` (it has moved on to ${after?.slice(0, 12) ?? 'nothing'} since)`} and the recipe was not written (the backup ${backup} stays)`
              : after === cut
                ? 'interrupted; nothing was pushed and nothing else was written'
                : after === undefined
                  ? `interrupted; whether the files reached ${target} could not be read, and the recipe was not written (the backup ${backup} stays)`
                  : `interrupted; ${target} is not at ${cut.slice(0, 12)} any more, so whether the files reached it could not be settled, and the recipe was not written (the backup ${backup} stays)`,
          )
          return spent(130)
        }
        if (!pushed) {
          const why =
            push._tag === 'Failure'
              ? messageOf(push.failure)
              : (push.success.stderr || push.success.stdout).trim() || `git exited ${push.success.code}`
          world.err(
            `${target} could not be pushed: ${why} — the recipe was not written (the backup ${backup} stays); running it again is safe`,
          )
          return spent(2)
        }
        landedAt = sha
        world.log(`${symbol.pass(po.ink)} landed on ${target} at ${sha.slice(0, 12)}`)
      }

      if (written.includes(exampleRel)) {
        world.log(
          `${facts.example} is the example the acceptance agent follows when it writes cases: editing it changes how cases are written, and it may be left as it is`,
        )
      }

      const changed = yield* parts.changeRecipe(facts.project, { text: text.success, expected })
      if (!changed.ok) {
        world.err(
          changed.reason === 'stale'
            ? `the recipe changed since the draft was shown, so it was not written (the backup ${backup} stays): ${changed.message}`
            : `the recipe was not written (the backup ${backup} stays): ${changed.reason} — ${changed.message}`,
        )
        if (landedAt !== null) {
          world.err(
            `the files are on ${target} and name no environment, so they are harmless; the draft follows for copying`,
          )
        }
        world.log('the draft, for copying:')
        world.log(shown)
        return spent(1)
      }
      world.log(
        `${symbol.pass(po.ink)} wrote verify.environments.${name} to ${facts.recipePath}; the previous recipe is at ${backup}`,
      )
      world.log(
        landedAt === null
          ? `nothing was written to your checkout; ${target} already had every file`
          : `landed on ${target} at ${landedAt.slice(0, 12)}; your checkout was not touched`,
      )
      world.log(
        `the agent read ${target} as pushed, not what is uncommitted in your checkout: a change you have not pushed there was not in what it saw`,
      )
      return spent(0)
    }),
  )
}

// --- the real parts ------------------------------------------------------------------------------------------

const io = <A>(f: () => Promise<A>): Effect.Effect<A, unknown> => Effect.tryPromise({ try: f, catch: (e) => e })

const isCode = (e: unknown, code: string): boolean => (e as NodeJS.ErrnoException | null)?.code === code

const readIfThere = (path: string): Effect.Effect<string | null, unknown> =>
  io(() => readFile(path, 'utf8')).pipe(
    Effect.catch((e) => (isCode(e, 'ENOENT') ? Effect.succeed(null) : Effect.fail(e))),
  )

const LISTED = 400
const TEXT_CAP = 8_000

/** The file list and the text of whatever tells how the project runs, as the brief puts it. */
const surveyOf = (root: string): Effect.Effect<string, unknown> =>
  Effect.gen(function* () {
    const listed = yield* Effect.try({
      try: () => execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }),
      catch: (e) => e,
    })
    const files = listed.split('\n').filter((f) => f !== '')
    const migrations = [...new Set(files.filter((f) => /(^|\/)migrations?\//.test(f)).map((f) => dirname(f)))]
    const wanted = files.filter((f) =>
      /^(package\.json|\.env\.example|README[^/]*|(docker-)?compose\.ya?ml|docker-compose\.ya?ml)$/i.test(f),
    )
    const texts: string[] = []
    for (const f of wanted) {
      const body = yield* readIfThere(join(root, f))
      if (body !== null) texts.push(`--- ${f}\n${body.slice(0, TEXT_CAP)}`)
    }
    return [
      `The repository's files (${files.length}${files.length > LISTED ? `, the first ${LISTED}` : ''}); you can Read any of them:`,
      files.slice(0, LISTED).join('\n'),
      migrations.length === 0 ? 'No migration directories.' : `Migration directories:\n${migrations.join('\n')}`,
      ...texts,
    ].join('\n\n')
  })

/** One agent turn that may read `root` and nothing else, in a chat directory of its own removed afterwards. */
const readerTurn = (ask: AgentAsk): Effect.Effect<AgentAnswer, unknown> =>
  Effect.scoped(
    Effect.gen(function* () {
      // `realpath` once: the flag, the allow rule and the prompt must all say the same string.
      const real = yield* io(() => realpath(ask.root))
      const runtime = yield* Effect.try({
        try: () => createRuntime('claude-code', { tools: { read: real } }),
        catch: (e) => e,
      })
      const id = `verify-${ask.runId}`
      const where = yield* prepare(id)
      yield* Effect.addFinalizer(() => io(() => rm(chatDir(id), { recursive: true, force: true })).pipe(Effect.ignore))
      yield* io(() => writeFile(where.settingsPath, `${JSON.stringify(readerSettings(real), null, 2)}\n`))
      return yield* runtime
        .run({
          runId: ask.runId,
          cwd: where.cwd,
          settingsPath: where.settingsPath,
          prompt: ask.prompt,
          env: runnableEnv({}),
          outputSchema: ask.schema,
          // No `turns`: a schema answer is a forced tool call, and a one-turn cap ends every call unanswered.
          limits: ask.limits,
          ...(ask.signal === undefined ? {} : { signal: ask.signal }),
        })
        .pipe(
          Effect.map((o): AgentAnswer => ({
            answer: o.structured ?? null,
            costUsd: o.costUsd,
            failure: o.failure === null || o.failure === undefined ? null : `${o.failure.kind}: ${o.failure.detail}`,
          })),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(cause as Cause.Cause<never>)
              : Effect.succeed<AgentAnswer>({ answer: null, costUsd: null, failure: messageOf(Cause.squash(cause)) }),
          ),
        )
    }),
  )

const stageOf = (dir: string, name: string, files: readonly SeedFile[]): Effect.Effect<void, unknown> =>
  Effect.forEach(files, (f) =>
    io(() => mkdir(dirname(join(dir, name, f.path)), { recursive: true })).pipe(
      Effect.andThen(io(() => writeFile(join(dir, name, f.path), f.text))),
    ),
  ).pipe(Effect.asVoid)

/** Where the try puts the seed, seen from a test: whether the directory is there, putting it, taking it away. */
export interface Staging {
  readonly exists: (dir: string) => Effect.Effect<boolean, unknown>
  readonly stage: (dir: string, name: string, files: readonly SeedFile[]) => Effect.Effect<void, unknown>
  readonly unstage: (dir: string) => Effect.Effect<void, unknown>
}

/** Makes a directory tree removable again: a seed command may leave its own directory without write permission. */
const openUp = (p: string): Effect.Effect<void> =>
  Effect.gen(function* () {
    const s = yield* io(() => lstat(p))
    if (s.isSymbolicLink()) return
    yield* io(() => chmod(p, s.mode | 0o700))
    if (s.isDirectory()) {
      const names = yield* io(() => readdir(p))
      yield* Effect.forEach(names, (n) => openUp(join(p, n)))
    }
  }).pipe(Effect.ignore)

const diskStaging: Staging = {
  exists: (dir) =>
    io(() => stat(dir)).pipe(
      Effect.as(true),
      Effect.catch((e) => (isCode(e, 'ENOENT') ? Effect.succeed(false) : Effect.fail(e))),
    ),
  stage: stageOf,
  unstage: (dir) => openUp(dir).pipe(Effect.andThen(io(() => rm(dir, { recursive: true, force: true })))),
}

/**
 * Runs `run` with the seed staged at `<seedsAt>/<name>/` and takes it away afterwards, whatever the try did: what lands
 * is the write phase's own exclusive create, never this copy. A directory of that name already there is the branch's
 * own: it is not staged over and not removed, and the seed could not be tried (2).
 *
 * The release is registered before anything is written, so a staging that fails halfway is cleaned too. The write phase
 * creates exclusively and would report a leftover as the branch's own, so a directory that is still there after the
 * release is not carried on from: the init dies there, with nothing written, rather than land without the seed.
 */
export const tryStaged = (
  staging: Staging,
  seedsAt: string,
  seed: { name: string; files: readonly SeedFile[] },
  run: () => Effect.Effect<number, unknown>,
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    const at = join(seedsAt, seed.name)
    if (yield* staging.exists(at)) return 2
    const release = staging.unstage(at).pipe(
      Effect.ignore,
      Effect.andThen(staging.exists(at).pipe(Effect.orElseSucceed(() => true))),
      Effect.flatMap((left) =>
        left ? Effect.die(new Error(`could not remove the staged seed at ${at}; nothing was written`)) : Effect.void,
      ),
    )
    return yield* Effect.scoped(
      Effect.acquireRelease(Effect.void, () => release).pipe(
        Effect.andThen(Effect.suspend(() => staging.stage(seedsAt, seed.name, seed.files))),
        Effect.andThen(Effect.suspend(run)),
      ),
    )
  })

export const trySeedWith =
  (staging: Staging, verify: typeof verifySeed): InitParts['trySeed'] =>
  (seed, draft, facts, envName, tally, abort, said, complained) => {
    const world = {
      ...seedLiveWorld,
      ...(said === undefined ? {} : { log: (l: string) => (said(l), seedLiveWorld.log(l)) }),
      ...(complained === undefined ? {} : { err: (l: string) => (complained(l), seedLiveWorld.err(l)) }),
    }
    // The seed is tried where `seed run` runs it: `<worktree>/<seeds>/<name>`, in Lingtai's own init worktree.
    const seedsAt = join(facts.root, facts.seeds)
    return tryStaged(staging, seedsAt, seed, () =>
      Effect.scoped(
        Effect.gen(function* () {
          // A controller of the seed try's own: `verifySeed` aborts its controller on its own failures (model gone,
          // environment dead), and that is not a person's Ctrl+C. Init's abort reaches it; its abort never reaches init's.
          const own = new AbortController()
          const forward = (): void => own.abort()
          if (abort.signal.aborted) own.abort()
          else abort.signal.addEventListener('abort', forward, { once: true })
          yield* Effect.addFinalizer(() => Effect.sync(() => abort.signal.removeEventListener('abort', forward)))
          const recipe: SeedParts['recipe'] = () =>
            Effect.succeed({
              project: facts.project,
              root: facts.root,
              environments: { [envName]: draft } as never,
              seeds: facts.seeds,
              seedModel: facts.seedModel,
            })
          return yield* verify(
            {
              sentence: 'the example seed',
              name: seed.name,
              env: envName,
              project: facts.project,
              keep: false,
              hold: false,
              prove: true,
              root: facts.root,
            },
            world,
            { ...realSeedParts, recipe, tally, abort: own },
          )
        }),
      ),
    )
  }

export const realInitParts: InitParts = {
  refusal: () => {
    const how = interactivity(false)
    return how.stdinIsTTY && how.stdoutIsTTY
      ? null
      : 'verify init asks a person to confirm what it drafted, and this is not a terminal — run it where you can answer'
  },
  facts: (project) =>
    Effect.gen(function* () {
      const chosen = yield* chooseProject(project ?? undefined, projectPorts)
      if ('refused' in chosen) return chosen.refused.verdict.detail ?? 'no project'
      const state = yield* readProjectEffect(chosen.project)
      if (state === null) return `no project named ${chosen.project} is registered — run lingtai add <owner>/<repo>`
      const { recipe } = yield* currentRecipeEffect(state)
      const verify = verifyOf(recipe)
      const run = ceilingOf(recipe).run
      return {
        project: chosen.project,
        recipePath: recipePath(chosen.project, stateDir()),
        seeds: verify.seeds,
        example: verify.example,
        seedModel: verify.seedModel,
        limits: { wallMs: parseDuration(run.wall), ...(run.usd === undefined ? {} : { usd: run.usd }) },
      } satisfies Omit<InitFacts, 'root'>
    }).pipe(Effect.catch((e) => Effect.succeed(`cannot read the recipe: ${messageOf(e)}`))),
  survey: surveyOf,
  skillText: io(() => readFile(resolve(repoRoot(), WRITE_SEED_SKILL), 'utf8')),
  exampleText: Effect.suspend(() => {
    const path = resolve(repoRoot(), EXAMPLE_TEMPLATE)
    return Effect.tryPromise({
      try: () => readFile(path, 'utf8'),
      catch: (e) => new Error(`cannot read the example template at ${path}: ${messageOf(e)}`),
    })
  }),
  agent: readerTurn,
  startEnvironment,
  trySeed: trySeedWith(diskStaging, verifySeed),
  readRecipe: readIfThere,
  confirm: (message, signal) =>
    io(() => askConfirm(printOf(liveWorld).out.signal(message), 'a person', interactivity(false), false, signal)).pipe(
      Effect.catch((e) => (e instanceof PromptRefused ? Effect.succeed(false) : Effect.fail(e))),
    ),
  create: (path, text) =>
    io(() => mkdir(dirname(path), { recursive: true })).pipe(
      Effect.andThen(io(() => writeFile(path, text, { flag: 'wx' }))),
      Effect.as(true),
      Effect.catch((e) => (isCode(e, 'EEXIST') ? Effect.succeed(false) : Effect.fail(e))),
    ),
  changeRecipe: (project, input) =>
    Effect.gen(function* () {
      const state = yield* readProjectEffect(project)
      const result = yield* changeRecipe(
        project,
        {
          text: input.text,
          expected: input.expected,
          base: state?.base ?? null,
          signedIn: signedInHere,
          hostFacts: HOST_FOR_SAVING.hostFacts,
        },
        { by: `human:${userInfo().username}` },
      )
      return result.ok
        ? ({ ok: true } as const)
        : ({ ok: false, reason: result.reason, message: result.message } as const)
    }),
  now: () => new Date().toISOString(),
}
