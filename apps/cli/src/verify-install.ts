import { type ChromiumInstaller, ensureChromium, loadPlaywright, realInstaller } from '@lingtai/verify/playwright'
/**
 * `lingtai verify install` (#1720): Chromium into `<LINGTAI_HOME>/browsers` ahead of the first run that needs it.
 * The same step `launchBrowser` takes; idempotent, so a second run downloads nothing and says where it is.
 */
import { Effect } from 'effect'

const say = (line: string): void => void process.stderr.write(`${line}\n`)

export const verifyInstallWith = (
  installer: ChromiumInstaller,
  out: (line: string) => void = say,
): Effect.Effect<number> =>
  Effect.gen(function* () {
    const downloaded = yield* ensureChromium(installer, out)
    const where = yield* installer.where
    if (!downloaded)
      out(
        `Chromium ${where.revision} is already installed in ${where.path}${where.exported ? ' (PLAYWRIGHT_BROWSERS_PATH)' : ''}.`,
      )
    return 0
  }).pipe(
    Effect.catch((e: Error) =>
      Effect.sync(() => {
        out(e.message)
        return 2
      }),
    ),
  )

export const verifyInstall = (): Effect.Effect<number> =>
  loadPlaywright.pipe(
    Effect.flatMap(() => verifyInstallWith(realInstaller)),
    Effect.catch((e: Error) =>
      Effect.sync(() => {
        say(e.message)
        return 2
      }),
    ),
  )
