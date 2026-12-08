import { createRequire } from 'node:module'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type ChromiumInstaller,
  ChromiumMissing,
  type CoreBundle,
  browsersPath,
  ensureChromium,
  launchFailure,
  makeLoadPlaywright,
} from '../src/playwright.ts'

const fake = (opts: { present?: boolean; fail?: string } = {}) => {
  let present = opts.present ?? false
  const calls = { install: 0 }
  const installer: ChromiumInstaller = {
    installed: Effect.sync(() => present),
    install: Effect.gen(function* () {
      calls.install++
      yield* Effect.sleep('10 millis')
      if (opts.fail !== undefined) return yield* Effect.fail(new Error(opts.fail))
      present = true
    }),
    where: Effect.succeed({ path: '/x/browsers', revision: '1', exported: false }),
  }
  return { installer, calls }
}

describe('ensureChromium', () => {
  it('installs once when missing, and says so before and after', async () => {
    const { installer, calls } = fake()
    const lines: string[] = []
    await Effect.runPromise(ensureChromium(installer, (l) => void lines.push(l)))
    expect(calls.install).toBe(1)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('/x/browsers')
  })
  it('does not install when present', async () => {
    const { installer, calls } = fake({ present: true })
    await Effect.runPromise(ensureChromium(installer))
    expect(calls.install).toBe(0)
  })
  it('a failed install is ChromiumMissing with the cause and the command', async () => {
    const { installer } = fake({ fail: 'getaddrinfo ENOTFOUND' })
    const e = await Effect.runPromise(Effect.flip(ensureChromium(installer)))
    expect(e).toBeInstanceOf(ChromiumMissing)
    expect(e.message).toContain('ENOTFOUND')
    expect(e.message).toContain('lingtai verify install')
  })
  it('two started together install once', async () => {
    const { installer, calls } = fake()
    await Effect.runPromise(Effect.all([ensureChromium(installer), ensureChromium(installer)], { concurrency: 2 }))
    expect(calls.install).toBe(1)
  })
})

describe('the browsers path', () => {
  it('is <LINGTAI_HOME>/browsers unless exported', () => {
    expect(browsersPath({ LINGTAI_HOME: '/h' })).toEqual({ path: '/h/browsers', exported: false })
    expect(browsersPath({ LINGTAI_HOME: '/h', PLAYWRIGHT_BROWSERS_PATH: '/mine' })).toEqual({
      path: '/mine',
      exported: true,
    })
  })
  it('is set before playwright-core is first required', async () => {
    const env: NodeJS.ProcessEnv = { LINGTAI_HOME: '/h' }
    let seen: string | undefined
    await Effect.runPromise(
      makeLoadPlaywright(env, () => {
        seen = env['PLAYWRIGHT_BROWSERS_PATH']
        return {}
      }),
    )
    expect(seen).toBe('/h/browsers')
  })
})

describe("Playwright's installer, as the adapter reads it", () => {
  it('has the registry namespace shape the adapter calls (pinned to playwright-core 1.65.2)', () => {
    const c = createRequire(import.meta.url)('playwright-core/lib/coreBundle') as CoreBundle
    expect(typeof c.registry.registry.resolveBrowsers).toBe('function')
    expect(typeof c.registry.registry.install).toBe('function')
    expect(typeof c.registry.registry.findExecutable).toBe('function')
    expect(typeof c.registry.browserDirectoryToMarkerFilePath).toBe('function')
    const found = c.registry.registry.resolveBrowsers(['chromium'], {})
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((e) => typeof e.directory === 'string')).toBe(true)
  })
})

describe('a launch that fails', () => {
  it('keeps the whole dependency error and names install-deps', () => {
    const e = launchFailure(
      new Error(
        'browserType.launch: \nHost system is missing dependencies to run browsers.\nFull list of missing libraries:\n    libnss3.so\n',
      ),
    )
    expect(e).toBeInstanceOf(ChromiumMissing)
    expect(e.message).toContain('libnss3.so')
    expect(e.message).toContain('sudo npx playwright install-deps chromium')
  })
  it('names verify install otherwise', () => {
    expect(launchFailure(new Error('boom')).message).toContain('lingtai verify install')
  })
})
