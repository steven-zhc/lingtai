/**
 * The `Seed` port of one environment instance (#1698, #1699): the model proposes commands, the sandboxed shell runs
 * them, `seeds.log` records them. It is the one builder both `verify:` (`verify-machine.ts`) and `lingtai seed run`
 * (`verify-seed.ts`) compose, so the two cannot disagree about what a seed is or what ends one.
 *
 * It owns no policy about what a failure does to the run: a shell that could not be started and a log line that could
 * not be written are handed to the caller (`onShellDown`, `onLogLost`), which records why and stops its own run.
 */
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import {
  type Model,
  type Seed,
  type SeedEvent,
  type SeedShell,
  type Spent,
  SeedFailed,
  SeedFiles,
  type SeedLoopDeps,
  makeSeedPort,
  makeSeedProof,
  readSeeds,
} from '@lingtai/verify'
import { type GroupHooks, type RunningEnvironment } from '@lingtai/verify/environment'
import { Effect } from 'effect'

import { type SeedShellContext, diskSeedFiles, makeSeedShell, sandboxHere } from './seed-shell.ts'

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export interface SeedPortDeps {
  readonly environment: RunningEnvironment
  /** The checkout: the seeds are read from `<root>/<seedsPath>` and the shell's worktree is this. */
  readonly root: string
  readonly seedsPath: string
  readonly seedModel: string
  readonly timeout: { ms: number; label: string }
  /** Where `seeds.log` and `seed-sandbox.json` go. */
  readonly logDir: string
  readonly model: Model
  readonly spent: Spent
  /** Names this instance's calls; two instances must not share one (a call id is also a Claude session id). */
  readonly runStamp: string
  readonly signal: AbortSignal
  readonly hooks: GroupHooks
  /** The sandbox could not be had or the shell could not be started: said once, and the caller stops. */
  readonly onShellDown: (message: string) => void
  /** A line of `seeds.log` could not be written: the audit has a hole, and the caller stops. */
  readonly onLogLost: (message: string) => void
  readonly seedShell?: (context: SeedShellContext) => Effect.Effect<SeedShell, SeedFailed>
  readonly sandboxHere?: Effect.Effect<void, { message: string }>
  readonly seedFiles?: typeof diskSeedFiles
  /** Wraps the real shell, to see each command as it runs. */
  readonly wrapShell?: (shell: SeedShell) => SeedShell
  /** Told as a line goes: the chain, each seed's params, took or skipped per seed. */
  readonly report?: (event: SeedEvent) => void
}

const loopDepsOver = (deps: SeedPortDeps): SeedLoopDeps => {
  const { environment } = deps
  const vars = {
    dir: environment.dir,
    ports: Object.fromEntries(Object.entries(environment.ports).map(([name, p]) => [name, p.port])),
  }
  const seedLog = join(deps.logDir, 'seeds.log')
  const here = deps.sandboxHere ?? sandboxHere
  let inner: SeedShell | null = null
  const down = (message: string): SeedFailed => {
    deps.onShellDown(message)
    return new SeedFailed({ message: `the seed shell could not be started: ${message}` })
  }
  const shell: SeedShell = (command, options) =>
    Effect.gen(function* () {
      if (inner === null) {
        yield* here.pipe(Effect.mapError((e) => down(e.message)))
        const made = yield* (deps.seedShell ?? makeSeedShell)({
          worktree: deps.root,
          runDir: environment.dir,
          ports: environment.ports,
          processEnv: environment.processEnv,
          logDir: deps.logDir,
          hooks: deps.hooks,
        }).pipe(Effect.mapError((e) => down(e.message)))
        inner = deps.wrapShell === undefined ? made : deps.wrapShell(made)
      }
      return yield* inner(command, options)
    })
  const files = deps.seedFiles ?? diskSeedFiles
  return {
    model: deps.model,
    spent: deps.spent,
    seedModel: deps.seedModel,
    runStamp: deps.runStamp,
    signal: deps.signal,
    seeds: readSeeds(resolve(deps.root, deps.seedsPath)).pipe(
      Effect.provideService(SeedFiles, files),
      Effect.mapError((e) => ({ message: e.message })),
    ),
    vars,
    tcp: Object.values(environment.ports).some((p) => p.tcp),
    timeout: deps.timeout,
    shell,
    ...(deps.report === undefined ? {} : { report: deps.report }),
    logPath: seedLog,
    readRunFile: (name) =>
      Effect.tryPromise({
        try: () => readFile(join(environment.dir, name), 'utf8'),
        catch: (e) => e as NodeJS.ErrnoException,
      }).pipe(
        Effect.catch((e) => (e.code === 'ENOENT' ? Effect.succeed(null) : Effect.fail({ message: messageOf(e) }))),
      ),
    log: (text) => {
      try {
        appendFileSync(seedLog, text)
      } catch (e) {
        deps.onLogLost(messageOf(e))
      }
    },
  }
}

export const seedPortOver = (deps: SeedPortDeps): Seed => makeSeedPort(loopDepsOver(deps))

/** The proof of a seed (#1879) over the same shell and log as the port, so the sandbox is wired in one place. */
export const seedProofOver = (deps: SeedPortDeps) => makeSeedProof(loopDepsOver(deps))
