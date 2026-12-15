import { afterEach, describe, expect, it, vi } from 'vitest'

import { countLine, noAppLine, notReplayedLine, replayedLine, skippedLine } from '../src/end.ts'
import { symbol } from '../src/output.ts'

afterEach(() => vi.unstubAllEnvs())

describe('end replay layout', () => {
  it('draws item lines and the count two columns in, with no escape codes in plain mode', () => {
    vi.stubEnv('NO_COLOR', '1')
    const lines = [
      skippedLine('p#1', 'p'),
      replayedLine('p', 2, 'landed', 'origin/main'),
      notReplayedLine('p', 3, 'boom'),
      countLine(1),
    ]
    for (const line of lines) {
      expect(line).toMatch(/^ {2}\S/)
      expect(line).not.toContain('\u001b')
    }
    expect(lines[1]).toBe('  ✓ p#2: end resolved for landed from the recipe at origin/main')
    expect(lines[3]).toBe('  1 replayed')
  })

  it('starts the refusal flush with ✗', () => {
    vi.stubEnv('NO_COLOR', '1')
    expect(noAppLine().startsWith('✗ no GitHub App configured')).toBe(true)
  })

  it('takes the ✗ from symbol.fail with colour on', () => {
    vi.stubEnv('NO_COLOR', '')
    vi.stubEnv('FORCE_COLOR', '1')
    expect(noAppLine().startsWith(symbol.fail())).toBe(true)
  })
})
