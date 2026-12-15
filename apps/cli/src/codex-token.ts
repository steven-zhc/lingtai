/**
 * `lingtai token codex`: prints how Codex signs in, runs `codex login` with the terminal inherited, then reads
 * `codex login status` and says whether it took. Codex keeps its own login; Lingtai stores nothing and never reads
 * what `codex login` prints. Nothing is appended to the log either.
 */
import { spawn } from 'node:child_process'

import { codexAuthEffect } from '@lingtai/agent/auth'
import { Effect } from 'effect'

import { printCredentialSteps } from './credential-steps.ts'
import { heading, keyValues, renderNextColon, symbol, under } from './output.ts'
import type { QuestionWorld } from './question.ts'

/** How `codex login` ended: its code, or that there is no `codex` to run. */
/** `signal` is set when the child was ended by one — Ctrl+C reaches it as `SIGINT`. */
export type CodexLoginRun = { code: number | null; signal?: string } | { missing: true }

/** What `codex login status` said, as far as this command needs it. */
export interface CodexStatus {
  state: 'signed-in' | 'signed-out' | 'did-not-start' | 'not-installed'
  detail: string
}

export interface CodexTokenWorld extends Pick<QuestionWorld, 'ask' | 'log'> {
  /** Whether there is a terminal to run `codex login` at. */
  interactive: boolean
  status: () => Effect.Effect<CodexStatus>
  /** Spawns `codex login` with the terminal inherited. */
  login: () => Promise<CodexLoginRun>
  /** What stops the command when `codex login` was ended by a signal; absent, that is an ordinary failed login. */
  interrupted?: () => Error
}

const firstLine = (detail: string): string => detail.split('\n')[0]?.trim() || 'no output'

const NOT_INSTALLED = '`codex` is not installed here'

const signedIn = (world: Pick<CodexTokenWorld, 'log'>, detail: string): void => {
  world.log(`${symbol.pass()} signed in`)
  for (const line of under(
    keyValues([
      ['status', firstLine(detail)],
      ['kept in', "Codex's own home: $CODEX_HOME, else ~/.codex — Lingtai stores nothing"],
    ]),
  ))
    world.log(line)
}

/** `lingtai token codex`. Exit code 0 signed in, 1 not. */
export const codexTokenCommand = (world: CodexTokenWorld): Effect.Effect<0 | 1, unknown> =>
  Effect.gen(function* () {
    world.log(heading('token codex'))
    world.log('')
    if (!world.interactive) {
      printCredentialSteps(world, 'codex')
      world.log(`${symbol.fail()} this needs a terminal`)
      world.log(renderNextColon('codex login'))
      return 1 as const
    }
    const before = yield* world.status()
    if (before.state === 'not-installed') {
      printCredentialSteps(world, 'codex')
      world.log(`${symbol.fail()} ${NOT_INSTALLED}`)
      return 1 as const
    }
    if (before.state === 'signed-in') {
      signedIn(world, before.detail)
      const again = yield* Effect.tryPromise(() =>
        world.ask('', { message: 'sign in again? (no / yes)', defaultValue: 'no', choices: ['no', 'yes'] }),
      )
      if (again !== 'yes') return 0 as const
    }
    return yield* codexLoginFlow(world)
  })

/** The flow `lingtai token codex` runs once it has decided to: the steps, `codex login`, then `codex login status`. Exit code 0 signed in, 1 not. */
export const codexLoginFlow = (world: CodexTokenWorld): Effect.Effect<0 | 1, unknown> =>
  Effect.gen(function* () {
    printCredentialSteps(world, 'codex')
    const ended = yield* Effect.tryPromise(() => world.login())
    if ('missing' in ended) {
      world.log(`${symbol.fail()} ${NOT_INSTALLED}`)
      return 1 as const
    }
    if (ended.signal !== undefined && world.interrupted !== undefined) return yield* Effect.fail(world.interrupted())
    const after = yield* world.status()
    if (ended.code !== 0) {
      world.log(
        `${symbol.fail()} not signed in — \`codex login\` did not finish (${ended.code === null ? 'ended by a signal' : `exit ${ended.code}`})`,
      )
      return 1 as const
    }
    if (after.state === 'signed-in') {
      signedIn(world, after.detail)
      return 0 as const
    }
    world.log(`${symbol.fail()} not signed in — ${firstLine(after.detail)}`)
    return 1 as const
  })

/** `codex login` over `node:child_process`, the terminal inherited. */
export const liveCodexLogin = (env?: Record<string, string>): Promise<CodexLoginRun> =>
  new Promise((resolve) => {
    const child = spawn('codex', ['login'], env === undefined ? { stdio: 'inherit' } : { stdio: 'inherit', env })
    // Ctrl+C reaches the child through the terminal; this process stays up to say what it leaves.
    const hold = (): void => {}
    process.on('SIGINT', hold)
    const done = (run: CodexLoginRun): void => {
      process.off('SIGINT', hold)
      resolve(run)
    }
    child.on('error', (err: NodeJS.ErrnoException) => done(err.code === 'ENOENT' ? { missing: true } : { code: null }))
    child.on('close', (code, signal) =>
      done(signal !== null ? { code: null, signal } : code === 130 ? { code: null, signal: 'SIGINT' } : { code }),
    )
  })

/** The live world for `lingtai token codex`. */
export const liveCodexTokenWorld = (
  base: Pick<CodexTokenWorld, 'ask' | 'log' | 'interactive'>,
  env: NodeJS.ProcessEnv = process.env,
): CodexTokenWorld => ({
  ...base,
  status: () =>
    codexAuthEffect(
      'codex',
      Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => typeof e[1] === 'string')),
    ),
  login: liveCodexLogin,
})
