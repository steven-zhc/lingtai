/**
 * What `lingtai __seed-shell <settings.json> <script>` does (0132 §12, #1698): one command under its own srt, in this
 * process, then exit with the command's status. It is srt's own CLI for the one case Lingtai needs, because a release
 * is one bundled file with srt inside it and no `dist/cli.js` to run, and a standalone executable is not `node`.
 *
 * Its own process, and not `Sandbox.wrap`'s shared instance, because `allowLocalBinding` is read from the
 * configuration srt was initialised with and that instance carries the built-in hosts this shell must not reach.
 *
 * The edge of a host, like `live.ts`: it ends the process. No `async` function and no `Effect.run*` here.
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { constants as osConstants } from 'node:os'

import { SandboxManager } from '@anthropic-ai/sandbox-runtime'

type Config = Parameters<typeof SandboxManager.initialize>[0]

const die = (message: string): never => {
  process.stderr.write(`Error: ${message}\n`)
  return process.exit(1)
}

/**
 * The status this process exits with for a command that ended with `code` or by `signal`. A command that was ended by a
 * signal did not finish, so it exits as a shell reports it, 128 plus the signal's number, and never 0, which the loop
 * reads as a command that ran to its end.
 */
export const exitStatusOf = (code: number | null, signal: NodeJS.Signals | null): number =>
  signal ? 128 + (osConstants.signals[signal] ?? 1) : (code ?? 0)

/** Reads the settings, wraps `script` in srt and runs it with this process's stdio. Never returns normally. */
export const runSeedShell = (settingsPath: string, script: string): void => {
  let config: Config
  try {
    // The settings are the rules this run asked for: a file that is missing or wrong is a refusal and never a default.
    config = JSON.parse(readFileSync(settingsPath, 'utf8')) as Config
  } catch (e) {
    return die(`${settingsPath} could not be read: ${e instanceof Error ? e.message : String(e)}`)
  }
  let child: ReturnType<typeof spawn> | undefined
  const interrupted = new AbortController()
  const interrupt = (signal: NodeJS.Signals): void => {
    if (child === undefined) interrupted.abort(new Error(`interrupted by ${signal}`))
    else child.kill(signal)
  }
  process.on('SIGINT', () => interrupt('SIGINT'))
  process.on('SIGTERM', () => interrupt('SIGTERM'))
  SandboxManager.initialize(config)
    .then(() => SandboxManager.wrapWithSandbox(script, undefined, undefined, interrupted.signal))
    .then((wrapped) => {
      interrupted.signal.throwIfAborted()
      child = spawn(wrapped, { shell: true, stdio: 'inherit' })
      child.on('exit', (code, signal) => {
        SandboxManager.cleanupAfterCommand()
        if (signal) process.stderr.write(`Process killed by signal: ${signal}\n`)
        process.exit(exitStatusOf(code, signal))
      })
      child.on('error', (e) => die(`Failed to execute command: ${e.message}`))
    })
    .catch((e: unknown) => die(e instanceof Error ? e.message : String(e)))
}
