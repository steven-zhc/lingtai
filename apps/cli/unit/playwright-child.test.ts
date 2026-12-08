import { describe, expect, it } from 'vitest'

import { isPlaywrightDownloadChild } from '../src/playwright-child.ts'

const script = '/v/node_modules/playwright-core/lib/entry/oopBrowserDownload.js'

describe('Playwright download child', () => {
  it('is recognised only in a SEA, forked with IPC, running that script', () => {
    expect(isPlaywrightDownloadChild(true, true, [script])).toBe(true)
    expect(isPlaywrightDownloadChild(false, true, [script])).toBe(false)
    expect(isPlaywrightDownloadChild(true, false, [script])).toBe(false)
    expect(isPlaywrightDownloadChild(true, true, ['verify', 'install'])).toBe(false)
    expect(isPlaywrightDownloadChild(true, true, [])).toBe(false)
  })
})
