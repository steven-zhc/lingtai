/**
 * `claude.oauth_token` asked for at a terminal (#1169, 0127 §8). The write is
 * `@lingtai/setup`'s (`setClaudeTokenEffect`); this file is how a person at a
 * terminal gets the token into it, for `lingtai token claude` and the credentials step of `init` and `add`.
 *
 * **The token is a secret.** It is `Redacted` from the moment it is read off the
 * child's stdout or the paste prompt, no flag carries it (argv is readable in
 * `ps` and in shell history), and nothing here logs, echoes or appends it: the
 * child's output is echoed a whole line at a time with any token in it masked.
 * Nothing is appended to the log either; this is a machine-config edit, like
 * `writeGithubAuth`.
 */
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'

import { claudeTokenState, stateDir } from '@lingtai/env'
import {
  CLAUDE_TOKEN_SKIPPED,
  type ClaudeTokenSetAt,
  environmentWinsSentence,
  type MachineText,
  setClaudeTokenEffect,
} from '@lingtai/setup'
import { Effect, Redacted } from 'effect'

import { printCredentialSteps } from './credential-steps.ts'
import { heading, keyValues, symbol, under } from './output.ts'
import type { QuestionWorld } from './question.ts'

/** What `claude setup-token` prints a token as. Global, so a line with two is two matches. */
const TOKEN_RUN = /sk-ant-oat01-[A-Za-z0-9_-]+/g

/** A line with every token run in it replaced, so the terminal never shows one. */
export const maskTokens = (line: string): string => line.replace(TOKEN_RUN, 'sk-ant-oat01-…(hidden)')

/**
 * A whole ECMA-48 CSI: introducer (`ESC [` or the C1 byte), parameter bytes 0x30–0x3F (which holds the
 * private prefixes `<` `=` `>` `?`), intermediate bytes 0x20–0x2F, one final byte 0x40–0x7E.
 * Node's `stripVTControlCharacters` leaves `ESC [ > 4 m` as `4m`, so this runs first.
 */
// oxlint-disable-next-line no-control-regex
const CSI = /(?:\u001b\[|\u009b)[\u0030-\u003f]*[\u0020-\u002f]*[\u0040-\u007e]/g

/** Claude's advice for someone keeping the token themselves; Lingtai has already saved it, so it is not shown. */
const ADVICE = { startsWith: 'Store this token securely', includes: 'export CLAUDE_CODE_OAUTH_TOKEN' }

const BOX = /[─-╿]/g
const SPINNER = /^[·✢✳✶✻✽*]\s*/

/**
 * What to print for a line of `claude setup-token`, or null to print nothing.
 * Only ever called on a line `maskTokens` has already seen, and it masks again
 * after control sequences are removed. It decides what is shown, never what is
 * captured. `shown` holds the keys already printed this run.
 */
export const echoLine = (raw: string, shown: Set<string>): string | null => {
  const clean = (s: string): string =>
    maskTokens(
      // oxlint-disable-next-line no-control-regex
      stripVTControlCharacters(maskTokens(s).replace(CSI, '')).replace(/[\u0000-\u0008\u000a-\u001f\u007f]/g, ''),
    )
  const text = clean(raw).trimEnd()
  let key = text.trim()
  const afterBox = key
    .split(/[─-╿]/)
    .pop()!
    .trim()
  if (/[─-╿]/.test(key)) key = afterBox !== '' ? afterBox : key.replace(BOX, '').trim()
  key = key.replace(SPINNER, '').trim()
  // A redraw glues the welcome block onto the end of a frame: drop a tail that was already shown.
  let out = text
  for (const k of shown) {
    if (k.length >= 10 && key.length > k.length && key.endsWith(k)) {
      key = key.slice(0, -k.length).trim()
      out = out.trimEnd().slice(0, -k.length).trimEnd()
    }
  }
  if (key === '') return null
  if (key.startsWith(ADVICE.startsWith) || key.includes(ADVICE.includes)) return null
  if (shown.has(key)) return null
  shown.add(key)
  return out
}

/** How the child ended: its code, or that there is no `claude` to run. Chunks go to `onChunk` as they arrive. */
export type SetupTokenRun = { code: number | null; signal?: string } | { missing: true }

export interface ClaudeTokenWorld extends Pick<QuestionWorld, 'ask' | 'log'> {
  /** Spawns `claude setup-token` with stdin and stderr inherited and stdout piped. */
  run: (onChunk: (chunk: string) => void) => Promise<SetupTokenRun>
  machine: MachineText
  /** `config.yml`'s path. */
  path: string
  /** This process's environment — where `LINGTAI_CLAUDE_OAUTH_TOKEN` would be. */
  env: NodeJS.ProcessEnv
  /** Whether there is a terminal to ask at. */
  interactive: boolean
  /** What stops the command when `claude setup-token` was ended by a signal; absent, that falls back to a paste. */
  interrupted?: () => Error
}

/** `claude setup-token` over `node:child_process`; stdout is piped, which Claude Code 2.1.325 completes its sign-in with. */
export const liveSetupTokenRun = (): ClaudeTokenWorld['run'] => (onChunk) =>
  new Promise((resolve) => {
    const child = spawn('claude', ['setup-token'], { stdio: ['inherit', 'pipe', 'inherit'] })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => onChunk(chunk))
    // Ctrl+C reaches the child through the terminal; this process stays up to say what it leaves.
    const hold = (): void => {}
    process.on('SIGINT', hold)
    const done = (run: SetupTokenRun): void => {
      process.off('SIGINT', hold)
      resolve(run)
    }
    child.on('error', (err: NodeJS.ErrnoException) => done(err.code === 'ENOENT' ? { missing: true } : { code: null }))
    child.on('close', (code, signal) =>
      done(signal !== null ? { code: null, signal } : code === 130 ? { code: null, signal: 'SIGINT' } : { code }),
    )
  })

/**
 * Runs the child; the token if it printed exactly one and exited 0, else
 * `fallback`, one line saying why. Stdout is echoed a whole line at a time,
 * masked, so a token split across two chunks is never printed half unmasked.
 */
export const takeFromSetupToken = (
  world: Pick<ClaudeTokenWorld, 'run' | 'log' | 'interrupted'>,
): Effect.Effect<{ token: Redacted.Redacted<string> } | { fallback: string } | { interrupted: true }> =>
  Effect.promise(() => {
    const found: string[] = []
    const shown = new Set<string>()
    let pending = ''
    const line = (text: string): void => {
      for (const m of text.matchAll(TOKEN_RUN)) found.push(m[0])
      const out = echoLine(text, shown)
      if (out !== null) world.log(out)
    }
    const onChunk = (chunk: string): void => {
      pending += chunk
      const parts = pending.split('\n')
      pending = parts.pop() ?? ''
      for (const part of parts) line(part)
    }
    return world
      .run(onChunk)
      .then((ended): { token: Redacted.Redacted<string> } | { fallback: string } | { interrupted: true } => {
        if (pending !== '') line(pending)
        if ('missing' in ended) return { fallback: '`claude` is not on PATH' }
        if (ended.signal !== undefined && world.interrupted !== undefined) return { interrupted: true }
        if (ended.code !== 0) return { fallback: '`claude setup-token` did not finish' }
        if (found.length === 0) return { fallback: 'no token was in what `claude setup-token` printed' }
        if (found.length > 1) return { fallback: 'more than one token was in what `claude setup-token` printed' }
        return { token: Redacted.make(found[0]!) }
      })
  })

/** The token from `claude setup-token`, else pasted at a hidden prompt; null is a skip (an empty answer). */
export const obtainClaudeToken = (
  world: ClaudeTokenWorld,
  /** False where the choice to run was already the answer to a question (the machine list's own). */
  askFirst = true,
): Effect.Effect<Redacted.Redacted<string> | null, unknown> =>
  Effect.gen(function* () {
    printCredentialSteps(world, 'claude-code')
    // Before the browser sign-in starts, so deferring is a choice and not a Ctrl+C that abandons the command.
    if (askFirst) {
      const go = yield* Effect.tryPromise(() =>
        world.ask('', {
          message: 'run `claude setup-token` now, or skip and set the token later?',
          defaultValue: 'run',
          choices: ['run', 'skip'],
        }),
      )
      if (go === 'skip') return null
    }
    world.log('running `claude setup-token` — finish the sign-in in the browser')
    const taken = yield* takeFromSetupToken(world)
    if ('interrupted' in taken) return yield* Effect.fail(world.interrupted!())
    if ('token' in taken) return taken.token
    world.log(`${taken.fallback} — paste the token instead (run \`claude setup-token\` in another terminal)`)
    const pasted = yield* Effect.tryPromise(() =>
      world.ask('', {
        message: 'the token `claude setup-token` printed (leave empty to skip)',
        defaultValue: '',
        secret: true,
      }),
    )
    return pasted === null || pasted.trim() === '' ? null : Redacted.make(pasted)
  })

/** `claudeTokenState` over this world's file; a read that threw is `unreadable`, never *not set*. */
export const stateOf = (world: Pick<ClaudeTokenWorld, 'machine' | 'path' | 'env'>): ClaudeTokenSetAt => {
  try {
    return claudeTokenState(world.env, world.path, world.machine.read(world.path))
  } catch {
    return { unreadable: `${world.path} could not be read, so claude.oauth_token is unknown` }
  }
}

/** Writes a token and says so; the refusal's sentence otherwise. Returns whether it was saved. */
const save = (world: ClaudeTokenWorld, token: Redacted.Redacted<string>): Effect.Effect<boolean> =>
  setClaudeTokenEffect(world.machine, world.path, token, world.env).pipe(
    Effect.map((done) => {
      world.log(`${symbol.pass()} saved claude.oauth_token`)
      const lines = [
        ...keyValues([['file', world.path]]),
        ...(done.environmentWins ? [environmentWinsSentence("this process's")] : []),
      ]
      for (const line of under(lines)) world.log(line)
      return true
    }),
    Effect.catch((refused) => {
      world.log(`${symbol.fail()} ${refused.say}.`)
      world.log(under([CLAUDE_TOKEN_SKIPPED]).join('\n'))
      return Effect.succeed(false)
    }),
  )

/**
 * The flow `lingtai token claude` runs once it has decided to: the steps, the sign-in (or the paste), the write.
 * `askFirst` is the command's own *run now, or skip?*; the credentials step has already asked its question.
 * Exit code 0 saved or skipped, 1 refused.
 */
export const claudeTokenFlow = (world: ClaudeTokenWorld, askFirst = false): Effect.Effect<0 | 1, unknown> =>
  Effect.gen(function* () {
    const token = yield* obtainClaudeToken(world, askFirst)
    if (token === null) {
      world.log('skipped — nothing was changed')
      return 0 as const
    }
    return (yield* save(world, token)) ? (0 as const) : (1 as const)
  })

/** `lingtai token claude`: runs whenever asked. Exit code 0 saved or kept, 1 refused. */
export const claudeTokenCommand = (world: ClaudeTokenWorld): Effect.Effect<0 | 1, unknown> =>
  Effect.gen(function* () {
    world.log(heading('token claude'))
    world.log('')
    const state = stateOf(world)
    if ('unreadable' in state) {
      world.log(`${symbol.fail()} ${state.unreadable} — fix it and run this again`)
      return 1 as const
    }
    if (!world.interactive) {
      printCredentialSteps(world, 'claude-code')
      world.log(`${symbol.fail()} this needs a terminal — or set claude.oauth_token in ~/.lingtai/config.yml by hand`)
      return 1 as const
    }
    const where: [string, string][] = [
      ...(state.environment
        ? [['environment', 'LINGTAI_CLAUDE_OAUTH_TOKEN, which a run reads first'] as [string, string]]
        : []),
      ...(state.file ? [['file', world.path] as [string, string]] : []),
    ]
    if (where.length > 0) {
      world.log('a token is already set:')
      for (const line of under(keyValues(where))) world.log(line)
    }
    if (state.environment || state.file) {
      const choice = yield* Effect.tryPromise(() =>
        world.ask('', { message: 'replace it, or keep it?', defaultValue: 'keep', choices: ['keep', 'replace'] }),
      )
      if (choice !== 'replace') {
        world.log('kept — nothing was changed')
        return 0 as const
      }
    }
    return yield* claudeTokenFlow(world, true)
  })

/** The live world for `lingtai token claude` and the add flows. */
export const liveClaudeTokenWorld = (
  base: Pick<ClaudeTokenWorld, 'ask' | 'log' | 'machine' | 'interactive'>,
  env: NodeJS.ProcessEnv = process.env,
): ClaudeTokenWorld => ({ ...base, run: liveSetupTokenRun(), path: join(stateDir(env), 'config.yml'), env })
