import type { ChromiumInstaller } from '@lingtai/verify/playwright'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { verifyInstallWith } from '../src/verify-install.ts'
import { plainLines } from '../src/verify-print.ts'

const where = { revision: '1234', path: '/b/chromium', exported: false }

const run = async (installer: ChromiumInstaller) => {
  const log: string[] = []
  const err: string[] = []
  const code = await Effect.runPromise(
    verifyInstallWith(installer, { log: (l) => log.push(l), err: (l) => err.push(l), ink: plainLines.ink }),
  )
  return { code, log: log.join('\n'), err: err.join('\n') }
}

describe('verify install', () => {
  it('says what it downloaded under a heading, with the progress on stderr', async () => {
    let present = false
    const r = await run({
      installed: Effect.sync(() => present),
      install: Effect.sync(() => {
        present = true
      }),
      where: Effect.succeed(where),
    })
    expect(r.code).toBe(0)
    expect(r.log).toContain('verify install\n  ✓ Chromium 1234 installed in /b/chromium')
    expect(r.err).toContain('downloading it to /b/chromium')
  })

  it('says where it already is, and that the exported path was used', async () => {
    const r = await run({
      installed: Effect.succeed(true),
      install: Effect.die('must not download'),
      where: Effect.succeed({ ...where, exported: true }),
    })
    expect(r.code).toBe(0)
    expect(r.log).toContain('✓ Chromium 1234 is already installed in /b/chromium (PLAYWRIGHT_BROWSERS_PATH)')
    expect(r.err).toBe('')
  })

  it('writes a failure to stdout with ✗, exit 2, and not to stderr', async () => {
    const r = await run({
      installed: Effect.succeed(false),
      install: Effect.fail(new Error('no network')),
      where: Effect.succeed(where),
    })
    expect(r.code).toBe(2)
    expect(r.log).toContain('  ✗ Chromium could not be downloaded: no network')
    expect(r.err).not.toContain('could not be downloaded')
  })
})
