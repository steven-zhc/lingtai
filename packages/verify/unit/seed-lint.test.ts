import { describe, expect, it } from 'vitest'

import { paramExports } from '../src/seed-lint.ts'

describe('paramExports', () => {
  it('is one export line of single-quoted words, whatever a value holds, and nothing when there are none', () => {
    expect(paramExports({ book: 'it\'s "$HOME" `x`', n: '' })).toBe(`export book='it'\\''s "$HOME" \`x\`' n=''; `)
    expect(paramExports({})).toBe('')
  })
})
