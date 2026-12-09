import { describe, expect, it } from 'vitest'

import { playwrightDownloadChildScript } from '../src/playwright-child.ts'

const script = '/v/node_modules/playwright-core/lib/entry/oopBrowserDownload.js'
// The flag the binary is built with (`apps/release/src/binary.ts:79`): `fork` puts it before the script.
const flag = '--disable-warning=ExperimentalWarning'

describe('Playwright download child', () => {
  it('is recognised only in a SEA, forked with IPC, running that script', () => {
    expect(playwrightDownloadChildScript(true, true, [script])).toBe(script)
    expect(playwrightDownloadChildScript(false, true, [script])).toBeNull()
    expect(playwrightDownloadChildScript(true, false, [script])).toBeNull()
    expect(playwrightDownloadChildScript(true, true, ['verify', 'install'])).toBeNull()
    expect(playwrightDownloadChildScript(true, true, [])).toBeNull()
  })

  it('skips the binary’s own execArgv ahead of the script', () => {
    expect(playwrightDownloadChildScript(true, true, [flag, script])).toBe(script)
    expect(playwrightDownloadChildScript(true, true, [flag])).toBeNull()
  })
})
