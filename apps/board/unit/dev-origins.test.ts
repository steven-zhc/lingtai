import { describe, expect, it } from 'vitest'

import config from '../next.config.ts'

describe('the dev origins the board allows (#1981)', () => {
  it('names the two loopback addresses and nothing wider', () => {
    expect(config.allowedDevOrigins).toEqual(['127.0.0.1', '[::1]'])
  })

  it('writes the IPv6 literal the way a URL parser reports its hostname', () => {
    expect(new URL('http://[::1]:17820').hostname).toBe('[::1]')
  })
})
