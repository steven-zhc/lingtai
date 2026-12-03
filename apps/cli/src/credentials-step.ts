/**
 * The credentials step of `lingtai init` and `lingtai add` (#1613, ADR 0125 §9): once the recipe is written and the
 * project registered, for each runtime the recipe runs whose credential is missing, ask *set it up now?* and on yes
 * run that runtime's own flow (`lingtai token <runtime>`) in the same terminal.
 *
 * Run just before the card is drawn, so that:
 * - a Ctrl+C in a browser sign-in cannot undo the recipe or the registration — both are written already;
 * - the machine's add lock is released (a sign-in under it would keep the board's Add waiting);
 * - doctor, which draws the card's `next`, reads the credential as it now is.
 *
 * It asks nothing without a terminal and nothing under `--defaults`, never asks about a credential that is set,
 * and never refuses: a no, an empty paste or a failed flow leaves the card's `next` naming the command.
 */
import { join } from 'node:path'

import { runnableEnv } from '@lingtai/agent-env'
import { codexAuthEffect } from '@lingtai/agent/auth'
import { stateDir } from '@lingtai/env'
import { paint } from '@lingtai/env/colour'
import {
  type CredentialRuntime,
  type CredentialState,
  credentialRuntimesOf,
  type MachineText,
  missingCredentials,
} from '@lingtai/setup'
import { Effect } from 'effect'

import { claudeTokenFlow, liveSetupTokenRun, stateOf as claudeStateOf } from './claude-token.ts'
import { codexLoginFlow, liveCodexLogin } from './codex-token.ts'
import { copilotTokenFlow, stateOf as copilotStateOf } from './copilot-token.ts'
import { stoppedAtQuestion } from './prompt.ts'
import { questionEffect, type QuestionWorld } from './question.ts'

/** What a flow is handed: a world whose `ask` names the command, and what stops it when its child is ended by a signal. */
export type FlowWorld = Pick<QuestionWorld, 'ask' | 'log'> & { interrupted: () => Error }

/** One runtime's credential: how to read it, and the flow that sets it. Neither is a `…Command`: the command asks *keep it?* first. */
export interface CredentialPort {
  state: () => Effect.Effect<CredentialState>
  /** The flow, handed a world whose `ask` already names the command and says what is kept on a Ctrl+C. */
  flow: (world: FlowWorld) => Effect.Effect<unknown, unknown>
}

export interface CredentialsWorld extends Pick<QuestionWorld, 'ask' | 'log'> {
  /** Whether there is a terminal to ask at. */
  interactive: boolean
  /** `lingtai init` or `lingtai add` — the command a Ctrl+C names. */
  command: 'lingtai init' | 'lingtai add'
  ports: Record<CredentialRuntime, CredentialPort>
}

const TOKEN_COMMAND: Record<CredentialRuntime, string> = {
  'claude-code': 'lingtai token claude',
  copilot: 'lingtai token copilot',
  codex: 'lingtai token codex',
}

const NAME: Record<CredentialRuntime, string> = {
  'claude-code': 'the Claude Code token',
  copilot: 'the Copilot token',
  codex: 'the Codex sign-in',
}

/** Why a credential is offered; the Copilot one is chosen by whether the token is a classic one. */
const REASON = (runtime: CredentialRuntime, state: CredentialState): string => {
  if (runtime === 'claude-code')
    return 'this recipe runs Claude Code in the sandbox, which needs a long-lived token, and none is set'
  if (runtime === 'copilot')
    return state === 'classic'
      ? 'the Copilot token is a classic `ghp_` token, which Copilot ignores'
      : 'this recipe runs Copilot in the sandbox, which needs a GitHub token, and none is set'
  return 'this recipe runs Codex, and it is not signed in'
}

/** What a Ctrl+C at a question here leaves: the project is added and its recipe written — never *Nothing was written*. */
const keptFor = (runtime: CredentialRuntime): string =>
  `the project is added and its recipe is written; run \`${TOKEN_COMMAND[runtime]}\` to set it up`

export const credentialsStep =
  (world: CredentialsWorld) =>
  (
    recipe: Parameters<typeof credentialRuntimesOf>[0],
    flags: Readonly<Record<string, string>>,
  ): Effect.Effect<boolean, unknown> =>
    Effect.gen(function* () {
      // Whether a flow ran: the card's runtime facts were read before it and may be stale after.
      let ran = false
      // First, before anything is read: `liveAsk` answers null with no terminal, and that would be a refusal.
      if (!world.interactive || flags['defaults'] !== undefined) return false
      const states: Partial<Record<CredentialRuntime, CredentialState>> = {}
      for (const runtime of credentialRuntimesOf(recipe)) {
        const state = yield* world.ports[runtime].state()
        states[runtime] = state
        if (typeof state === 'object' && state.unknown !== '') world.log(paint.muted(state.unknown))
      }
      for (const runtime of missingCredentials(recipe, states)) {
        const port = world.ports[runtime]
        // Two setups at once may both have offered; the one that is second finds it set.
        const now = yield* port.state()
        if (now !== 'missing' && now !== 'classic') continue
        // A Ctrl+C — at one of the flow's questions or in its child — is the one failure that stops the step.
        let stopped = false
        const asking: FlowWorld = {
          log: world.log,
          ask: (prompt, shape) =>
            world
              .ask(
                prompt,
                shape === undefined
                  ? shape
                  : {
                      ...shape,
                      command: shape.command ?? world.command,
                      kept: shape.kept ?? keptFor(runtime),
                    },
              )
              .catch((err: unknown) => {
                stopped = true
                throw err
              }),
          interrupted: () => {
            stopped = true
            return new Error(stoppedAtQuestion({ kept: keptFor(runtime), command: world.command }))
          },
        }
        world.log(paint.muted(REASON(runtime, now)))
        const answered = yield* questionEffect(asking, {
          name: NAME[runtime],
          flag: `\`${TOKEN_COMMAND[runtime]}\``,
          given: null,
          prompt: `set up ${NAME[runtime]} now? (yes / no)`,
          fallback: 'yes',
          choices: ['yes', 'no'],
          kept: keptFor(runtime),
          command: world.command,
        })
        if ('refused' in answered || answered.answer !== 'yes') continue
        // The answer took as long as a person took to give it: another setup may have finished this sign-in meanwhile.
        const still = yield* port.state()
        if (still !== 'missing' && still !== 'classic') continue
        // Success is the credential being set afterwards, which doctor reads; a failed flow has said why itself, and
        // one that failed outright leaves the other runtimes and the card to go on.
        ran = true
        yield* port
          .flow(asking)
          .pipe(
            Effect.catch((err) =>
              stopped
                ? Effect.fail(err)
                : Effect.sync(() =>
                    world.log(
                      paint.fail(
                        `${NAME[runtime]} could not be set up: ${(err as Error)?.message || String(err)} — run \`${TOKEN_COMMAND[runtime]}\``,
                      ),
                    ),
                  ),
            ),
          )
      }
      return ran
    })

/** What the live step is built from. */
export interface LiveCredentialsBase extends Pick<QuestionWorld, 'ask' | 'log'> {
  interactive: boolean
  machine: MachineText
  /** Opens a browser at a URL; false when none could be. */
  open: (url: string) => Promise<boolean>
}

/** The step over the real readers and flows, for `command`. */
export const liveCredentialsStep = (
  base: LiveCredentialsBase,
  command: CredentialsWorld['command'],
  env: NodeJS.ProcessEnv = process.env,
) => {
  const path = join(stateDir(env), 'config.yml')
  const files = { machine: base.machine, path, env }
  return credentialsStep({
    ask: base.ask,
    log: base.log,
    interactive: base.interactive,
    command,
    ports: {
      'claude-code': {
        state: () =>
          Effect.sync((): CredentialState => {
            const s = claudeStateOf(files)
            return 'unreadable' in s ? { unknown: s.unreadable } : s.usable ? 'set' : 'missing'
          }),
        flow: (w) => claudeTokenFlow({ ...w, ...files, run: liveSetupTokenRun(), interactive: base.interactive }),
      },
      copilot: {
        state: () =>
          Effect.sync((): CredentialState => {
            const s = copilotStateOf(files)
            if ('unreadable' in s) return { unknown: s.unreadable }
            return !s.usable ? 'missing' : s.classic ? 'classic' : 'set'
          }),
        flow: (w) => copilotTokenFlow({ ...w, ...files, interactive: base.interactive, open: base.open }),
      },
      codex: {
        state: () =>
          // The environment doctor asks in (`runnableEnv`, which has no `CODEX_HOME`), so both read one login.
          codexAuthEffect('codex', runnableEnv({})).pipe(
            // `did-not-start` and `not-installed` are unknown, never signed out: doctor's runtime row speaks for them.
            // The empty sentence says nothing: the card has nothing to add to what the doctor row says.
            Effect.map((s): CredentialState =>
              s.state === 'signed-in' ? 'set' : s.state === 'signed-out' ? 'missing' : { unknown: '' },
            ),
          ),
        flow: (w) =>
          codexLoginFlow({
            ...w,
            interactive: base.interactive,
            status: () => codexAuthEffect('codex', runnableEnv({})),
            // Written where it is read: the same environment as `status`, so `CODEX_HOME` never splits the two.
            login: () => liveCodexLogin(runnableEnv({})),
          }),
      },
    },
  })
}
