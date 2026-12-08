import { describe, expect, it } from 'vitest'

import { checkPlaywrightCore } from '../src/playwright-core.ts'

describe('checkPlaywrightCore', () => {
  it('accepts the pinned version', () => {
    expect(checkPlaywrightCore('1.65.2', '1.65.2')).toBeUndefined()
  })

  it('refuses a different version, naming both', () => {
    expect(checkPlaywrightCore('1.65.2', '1.66.0')).toMatch(/1\.66\.0.*1\.65\.2/)
  })

  it('refuses when verify does not depend on it', () => {
    expect(checkPlaywrightCore(undefined, '1.65.2')).toMatch(/does not depend/)
  })
})
