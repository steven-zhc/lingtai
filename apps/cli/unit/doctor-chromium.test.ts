import type { ChromiumInstaller } from '@lingtai/verify/playwright'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { chromiumRow } from '../src/doctor.ts'

const fake = (installed: boolean, exported = false): ChromiumInstaller => ({
  installed: Effect.succeed(installed),
  install: Effect.void,
  where: Effect.succeed({ path: '/h/.lingtai/browsers', revision: '1234', exported }),
})
const loaded = Effect.void

describe('doctor: the chromium row', () => {
  it('is ok and says where and which revision when installed', async () => {
    const r = await Effect.runPromise(chromiumRow(fake(true), loaded))
    expect(r.status).toBe('ok')
    expect(r.detail).toContain('/h/.lingtai/browsers')
    expect(r.detail).toContain('1234')
  })
  it('names PLAYWRIGHT_BROWSERS_PATH when a person exported it', async () => {
    const r = await Effect.runPromise(chromiumRow(fake(true, true), loaded))
    expect(r.detail).toContain('PLAYWRIGHT_BROWSERS_PATH')
  })
  it('is info, never fail, and fixes with lingtai verify install when not installed', async () => {
    const r = await Effect.runPromise(chromiumRow(fake(false), loaded))
    expect(r.status).toBe('info')
    expect(r.fix).toBe('lingtai verify install')
  })
  it('is info with lingtai upgrade when playwright-core is missing, and never asks the installer', async () => {
    let asked = false
    const spy: ChromiumInstaller = { ...fake(true), installed: Effect.sync(() => ((asked = true), true)) }
    const r = await Effect.runPromise(chromiumRow(spy, Effect.fail(new Error('missing'))))
    expect(r.status).toBe('info')
    expect(r.fix).toBe('lingtai upgrade')
    expect(asked).toBe(false)
  })
})
