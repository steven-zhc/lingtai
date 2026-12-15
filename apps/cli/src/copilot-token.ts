/**
 * `copilot.github_token` asked for at a terminal (#1305): `lingtai token copilot`. The write is
 * `@lingtai/setup`'s (`setCopilotTokenEffect`); this file is how a person at a terminal gets the token
 * into it.
 *
 * **The token is a secret.** It is `Redacted` from the moment the hidden prompt returns it, no flag
 * carries it, and nothing here logs, echoes or appends it. Nothing is appended to the log either; this
 * is a machine-config edit, like `lingtai token claude`.
 */
import { join } from 'node:path'

import { sandboxFactsOf } from '@lingtai/agent/sandbox-facts'
import { copilotTokenState, stateDir } from '@lingtai/env'
import { copilotEnvironmentWinsSentence, type MachineText, setCopilotTokenEffect } from '@lingtai/setup'
import { Effect, Redacted } from 'effect'

import { printCredentialSteps } from './credential-steps.ts'
import { heading, keyValues, symbol, under } from './output.ts'
import type { QuestionWorld } from './question.ts'

export interface CopilotTokenWorld extends Pick<QuestionWorld, 'ask' | 'log'> {
  machine: MachineText
  /** `config.yml`'s path. */
  path: string
  /** This process's environment — where `LINGTAI_COPILOT_GITHUB_TOKEN` would be. */
  env: NodeJS.ProcessEnv
  /** Whether there is a terminal to ask at. */
  interactive: boolean
  /** Opens a browser at a URL; false when none could be. */
  open: (url: string) => Promise<boolean>
}

const COPILOT_TOKEN_URL = sandboxFactsOf('copilot')?.credentialSteps?.url ?? ''

/** `copilotTokenState` over this world's file; a read that threw is `unreadable`, never *not set*. */
export const stateOf = (
  world: Pick<CopilotTokenWorld, 'machine' | 'path' | 'env'>,
): ReturnType<typeof copilotTokenState> => {
  try {
    return copilotTokenState(world.env, world.path, world.machine.read(world.path))
  } catch {
    return { unreadable: `${world.path} could not be read, so copilot.github_token is unknown` }
  }
}

/** `lingtai token copilot`: runs whenever asked. Exit code 0 saved or kept, 1 refused. */
export const copilotTokenCommand = (world: CopilotTokenWorld): Effect.Effect<0 | 1, unknown> =>
  Effect.gen(function* () {
    world.log(heading('token copilot'))
    world.log('')
    const state = stateOf(world)
    if ('unreadable' in state) {
      world.log(`${symbol.fail()} ${state.unreadable} — fix it and run this again`)
      return 1 as const
    }
    if (!world.interactive) {
      printCredentialSteps(world, 'copilot')
      world.log(`${symbol.fail()} this needs a terminal — or set copilot.github_token in ~/.lingtai/config.yml by hand`)
      return 1 as const
    }
    const where: [string, string][] = [
      ...(state.environment
        ? [['environment', 'LINGTAI_COPILOT_GITHUB_TOKEN, which a run reads first'] as [string, string]]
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
    return yield* copilotTokenFlow(world)
  })

/** The flow `lingtai token copilot` runs once it has decided to: the steps, the browser, the paste, the write. Exit code 0 saved or skipped, 1 refused. */
export const copilotTokenFlow = (world: CopilotTokenWorld): Effect.Effect<0 | 1, unknown> =>
  Effect.gen(function* () {
    printCredentialSteps(world, 'copilot')
    const browser = yield* Effect.tryPromise(() =>
      world.ask('', { message: 'open it in your browser? (yes / no)', defaultValue: 'yes', choices: ['yes', 'no'] }),
    )
    if (browser === 'no') {
      world.log(`open ${COPILOT_TOKEN_URL}`)
    } else if (!(yield* Effect.tryPromise(() => world.open(COPILOT_TOKEN_URL)))) {
      world.log(`no browser could be opened here — open ${COPILOT_TOKEN_URL}`)
    }
    const pasted = yield* Effect.tryPromise(() =>
      world.ask('', {
        message:
          'a fine-grained personal access token (github_pat_…) with the Copilot Requests account permission (leave empty to skip)',
        defaultValue: '',
        secret: true,
      }),
    )
    if (pasted === null || pasted.trim() === '') {
      world.log('skipped — nothing was changed')
      return 0 as const
    }
    return yield* setCopilotTokenEffect(world.machine, world.path, Redacted.make(pasted), world.env).pipe(
      Effect.map((done) => {
        world.log(`${symbol.pass()} saved copilot.github_token`)
        const lines = [
          ...keyValues([['file', world.path]]),
          ...(done.environmentWins ? [copilotEnvironmentWinsSentence("this process's")] : []),
        ]
        for (const line of under(lines)) world.log(line)
        return 0 as const
      }),
      Effect.catch((refused) => {
        world.log(`${symbol.fail()} ${refused.say} — nothing was written`)
        return Effect.succeed(1 as const)
      }),
    )
  })

/** The live world for `lingtai token copilot`. */
export const liveCopilotTokenWorld = (
  base: Pick<CopilotTokenWorld, 'ask' | 'log' | 'machine' | 'interactive' | 'open'>,
  env: NodeJS.ProcessEnv = process.env,
): CopilotTokenWorld => ({ ...base, path: join(stateDir(env), 'config.yml'), env })
