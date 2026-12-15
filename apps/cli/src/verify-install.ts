import { type ChromiumInstaller, ensureChromium, loadPlaywright, realInstaller } from '@lingtai/verify/playwright'
/**
 * `lingtai verify install` (#1720): Chromium into `<LINGTAI_HOME>/browsers` ahead of the first run that needs it.
 * The same step `launchBrowser` takes; idempotent, so a second run downloads nothing and says where it is.
 *
 * The download's progress is stderr's; the heading and the verdict are stdout's (0121 §3).
 */
import { Effect } from 'effect'

import { type Ink, heading, symbol, under } from './output.ts'
import { livePrint } from './verify-print.ts'

/** Where `verify install` writes: the verdict to `log`, the download's progress to `err`. */
export interface InstallWorld {
  log: (line: string) => void
  err: (line: string) => void
  ink: Ink
}

export const verifyInstallWith = (installer: ChromiumInstaller, world: InstallWorld): Effect.Effect<number> => {
  const verdict = (line: string): void => world.log([heading('verify install', world.ink), ...under([line])].join('\n'))
  return Effect.gen(function* () {
    const downloaded = yield* ensureChromium(installer, world.err)
    const where = yield* installer.where
    verdict(
      downloaded
        ? `${symbol.pass(world.ink)} Chromium ${where.revision} installed in ${where.path}`
        : `${symbol.pass(world.ink)} Chromium ${where.revision} is already installed in ${where.path}${where.exported ? ' (PLAYWRIGHT_BROWSERS_PATH)' : ''}`,
    )
    return 0
  }).pipe(
    Effect.catch((e: Error) =>
      Effect.sync(() => {
        verdict(`${symbol.fail(world.ink)} ${e.message}`)
        return 2
      }),
    ),
  )
}

const liveWorld = (): InstallWorld => ({
  log: (line) => void process.stdout.write(`${line}\n`),
  err: (line) => void process.stderr.write(`${line}\n`),
  ink: livePrint().out.ink,
})

export const verifyInstall = (): Effect.Effect<number> => {
  const world = liveWorld()
  return loadPlaywright.pipe(
    Effect.flatMap(() => verifyInstallWith(realInstaller, world)),
    Effect.catch((e: Error) =>
      Effect.sync(() => {
        world.log(
          `${heading('verify install', world.ink)}\n${under([`${symbol.fail(world.ink)} ${e.message}`]).join('\n')}`,
        )
        return 2
      }),
    ),
  )
}
