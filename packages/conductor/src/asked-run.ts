/**
 * **A command the agent asks Lingtai to run, by name** (#1848).
 *
 * The implement agent runs in the sandbox, so it cannot run a project's own test command when that command starts a
 * local service. It asks over the hook socket instead (`lingtai-hook run <name>`), and this is the answer: the
 * recipe's `build:` `run:` action of that name, run on the host in the agent's worktree, as the build runs it (#1843).
 *
 * **Only a name.** The request carries nothing else, so the command line, the timeout and the environment are all the
 * recipe's. A name the recipe does not declare at `build:` — a `proposed:` one, a `merge:` one — is refused with the
 * list that may be asked for, and nothing runs.
 *
 * `makeProcessAction(...).run` is not used: it brings the flaky rerun, which is the build's judgement and not the
 * agent's, and it answers with a verdict where the agent asked for an exit code. The options are the ones it builds.
 */
import { type CommandRunner, commandEffect } from '@lingtai/actions'
import type { RunReply } from '@lingtai/agent'
import { type StepAction, parseDuration } from '@lingtai/recipe'
import { Effect } from 'effect'

/** The default `timeout:` of a `run:` action, per the recipe schema. */
const DEFAULT_TIMEOUT = '15m'

/**
 * How long the asking command waits beyond the action's own timeout. The server enforces the timeout; the client only
 * stops waiting, so it has to outlast it by enough to hear the server say so.
 */
export const CLIENT_GRACE_MS = 30_000

/** The longest a foreground Bash tool call of Claude Code may run. */
export const BASH_TOOL_MAX_MS = 600_000

/** A `build:` action the agent may ask for. */
export interface Askable {
  readonly name: string
  readonly run: string
  readonly timeoutLabel: string
  readonly timeoutMs: number
  readonly env: readonly string[]
}

/** The `run:` actions at `build:`, in declared order. Nothing at `proposed:` or `merge:`, which the agent has no business starting. */
export function askable(build: readonly StepAction[]): Askable[] {
  const found: Askable[] = []
  for (const action of build) {
    if (!('run' in action)) continue
    const timeoutLabel = action.timeout ?? DEFAULT_TIMEOUT
    found.push({
      name: action.name,
      run: action.run,
      timeoutLabel,
      timeoutMs: parseDuration(timeoutLabel),
      env: action.env ?? [],
    })
  }
  return found
}

export interface AskedRunOptions {
  /** The agent's worktree. */
  readonly cwd: string
  /** `recipe.steps.build`. */
  readonly build: readonly StepAction[]
  /** `envForExtension`: the six carried names plus the ones the action declared, and nothing else's. */
  readonly envFor: (declared: readonly string[]) => Record<string, string>
  /** What spawns the command. Absent, `commandEffect`; a test hands one that records its options. */
  readonly command?: CommandRunner
}

/** The handler `HookServerOptions.runDeclared` takes. */
export function askedRun(options: AskedRunOptions): (name: string) => Effect.Effect<RunReply> {
  const spawn = options.command ?? commandEffect
  return (name) =>
    Effect.gen(function* () {
      const declared = askable(options.build)
      const action = declared.find((candidate) => candidate.name === name)
      if (action === undefined) {
        return {
          ran: false as const,
          reason:
            declared.length === 0
              ? `${name} is not a command you can ask for — this project declares no command you can ask for`
              : `${name} is not a command you can ask for. You may ask for: ${declared.map((d) => d.name).join(', ')}`,
        }
      }
      const outcome = yield* spawn({
        run: action.run,
        timeoutMs: action.timeoutMs,
        timeoutLabel: action.timeoutLabel,
        cwd: options.cwd,
        env: options.envFor(action.env),
        ownGroup: true,
      })
      return {
        ran: true as const,
        exitCode: outcome.exitCode,
        timedOut: outcome.timedOut,
        output: outcome.evidence,
      }
    })
}

/** A word safe in `sh`. */
function quoted(text: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", `'\\''`)}'`
}

/** What the brief needs to write the command that asks. */
export interface AskWiring {
  readonly socketPath: string
  readonly runId: string
  readonly hookBinary: string
}

/** The whole command line that asks for one name, bound included. The environment is in the text: Bash may not pass it on. */
export function askCommand(wiring: AskWiring, action: Askable): string {
  return [
    `LINGTAI_HOOK_SOCKET=${quoted(wiring.socketPath)}`,
    `LINGTAI_HOOK_RUN_ID=${quoted(wiring.runId)}`,
    `LINGTAI_HOOK_RUN_TIMEOUT_MS=${action.timeoutMs + CLIENT_GRACE_MS}`,
    quoted(wiring.hookBinary),
    'run',
    quoted(action.name),
  ].join(' ')
}

/**
 * The paragraph that tells the agent which names it may ask for and the command that asks. Never empty: a project
 * with none is told so, which is the answer to *can I run my tests outside the sandbox*.
 */
export function askedBrief(build: readonly StepAction[], wiring: AskWiring): string {
  const names = askable(build)
  if (names.length === 0)
    return '**Commands you can ask Lingtai to run:** this project declares no command you can ask for.'
  const reachable = names.filter((action) => action.timeoutMs + CLIENT_GRACE_MS <= BASH_TOOL_MAX_MS)
  const tooLong = names.filter((action) => !reachable.includes(action))
  return [
    '**Commands you can ask Lingtai to run.** Your sandbox cannot start a local service, so a command that needs ' +
      'one cannot go green here. Lingtai will run the commands this recipe declares at `build:` on the host, in ' +
      'your worktree, and hand you the exit code and the output the build would keep. You may ask for these names ' +
      'and no others:',
    '',
    '```',
    ...reachable.map((action) => `# ${action.name}: ${action.run}\n${askCommand(wiring, action)}`),
    '```',
    '',
    "Run the line as it is, from your Bash tool, in the foreground. Set the Bash tool's timeout to the " +
      '`LINGTAI_HOOK_RUN_TIMEOUT_MS` in the line, and never send it to the background: if the tool stops waiting, ' +
      "Lingtai stops the command. The answer is the command's output, ending with a line " +
      "`lingtai-hook: <name> exited <code>`, and the exit code is the command's own. **An answer without that " +
      'line means nothing ran**, whatever the exit code. One at a time: a second request while one runs is refused. ' +
      'A command you edit (a `package.json` script) is the command that runs.',
    ...(tooLong.length === 0
      ? []
      : [
          '',
          `Not askable from here, because its limit is longer than your Bash tool allows: ${tooLong.map((a) => a.name).join(', ')}.`,
        ]),
  ].join('\n')
}
