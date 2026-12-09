#!/usr/bin/env node
/**
 * `lingtai` — the entry, and the one door to the one parser, `cli.ts` (`@effect/cli`).
 *
 * **Some commands answer before the rest is imported** (#184, #186): `version`,
 * `upgrade`, `rollback`, `uninstall`, `init` and `add` touch no log, or write the store
 * before they read one, so `cli.ts` is imported lazily and a database nothing has
 * configured yet is never called into by importing it.
 *
 * A dynamic `import()` and not a static one, since a static import is evaluated
 * before a line of this file runs; esbuild keeps it lazy in the CJS bundle.
 */
import { createRequire } from 'node:module'
import { isSea } from 'node:sea'

import { Effect } from 'effect'

import { finishEffect } from './ending.ts'
import { helpCommand, retiredCommand, unknownCommand } from './help.ts'
import { routeOf, versionFlagAsCommand } from './migrated.ts'
import { playwrightDownloadChildScript } from './playwright-child.ts'

const argv = versionFlagAsCommand(process.argv.slice(2))

// Playwright's download child is this same binary inside a SEA: run its script and nothing else (#1720).
const downloadScript = playwrightDownloadChildScript(isSea(), process.send !== undefined, argv)
const downloadChild = downloadScript !== null
if (downloadChild) createRequire(downloadScript)(downloadScript)

const route = downloadChild ? 'child' : routeOf(argv)

switch (route) {
  case 'child':
    break
  case 'effect': {
    void import('./cli.ts')
      .then(({ cli, closeStores }) =>
        // The program's one run (0101 §6). `runPromise` and not `runMain`: `runMain` interrupts the main fiber on
        // SIGINT, and the daemon's first Ctrl+C is a drain that finishes the pass in flight.
        Effect.runPromise(
          finishEffect(cli([...process.argv.slice(0, 2), ...argv]), closeStores, (code) => {
            // The close gave up with its socket still open, which would hold the process past the budget; leave
            // once what is already written is out.
            process.exitCode = code
            process.stdout.write('', () => process.stderr.write('', () => process.exit(code)))
          }),
        ),
      )
      .then((code) => {
        // `init` may have started the board in this process, and its listening
        // socket holds the event loop open past `process.exitCode` (#394 finding
        // 1): a refusal reached after that cannot rely on it. Every refusal of
        // init's is safe to `process.exit` on, and it is never reached on
        // success, which is what "the board keeps running in this terminal"
        // promises. Not the rule for every command — `doctor --json` may still
        // be writing to a pipe.
        if (code !== 0 && argv[0] === 'init') process.exit(code)
        process.exitCode = code
      })
      .catch(reportEnding)
    break
  }
  case 'help':
    // From the definitions alone (0121 §8): no project, no log, no network.
    process.exitCode = helpCommand(argv)
    break
  case 'seed-shell':
    // One command under srt in this process, which ends it: nothing of the CLI is loaded (#1698).
    void import('@lingtai/sandbox/seed-shell-child')
      .then(({ runSeedShell }) => runSeedShell(argv[1]!, argv[2]!))
      .catch(reportEnding)
    break
  case 'retired':
    process.exitCode = retiredCommand(argv)
    break
  case 'unknown':
    process.exitCode = unknownCommand(argv[0]!)
    break
  default:
    route satisfies never
}

/**
 * Every ending is a sentence, not a stack trace.
 *
 * The commands report their own refusals and return an exit code, but anything
 * that *throws* went straight to Node — which printed a stack, a file path and
 * a version banner over the one line that mattered.
 *
 * The stack is still there for the errors that are bugs rather than refusals;
 * it just has to be asked for.
 *
 * A promise and not a top-level `await`: `pnpm build` bundles this file to CJS
 * for a SEA (#183), and CJS has no top-level `await`.
 */
function reportEnding(err: unknown): void {
  const error = err as Error
  console.error(error.message || String(err))
  if (process.env['LINGTAI_DEBUG']) console.error(error.stack)
  else console.error('\n(LINGTAI_DEBUG=1 for the stack)')
  process.exitCode = 1
}
