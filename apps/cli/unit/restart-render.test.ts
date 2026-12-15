/** Restart's refusals and doctor failures, drawn as ✗ things through output.ts (#1794), on fixed input. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { formatFailures, refusalLines, type Refusal } from '../src/restart.ts'

const ESC = String.fromCharCode(27)
const colour = new RegExp(`${ESC}\\[[0-9;]*m`, 'g')
const strip = (s: string): string => s.replace(colour, '')

const refusals: Refusal[] = [
  { name: 'worktree dirty', line: 'the worktree has uncommitted changes', waiver: '--dirty' },
  { name: 'commit not pushed', line: '582a0f8 is not reachable from origin/main', waiver: null },
]
const results = [
  { name: 'db', status: 'fail', detail: 'cannot connect' },
  { name: 'daemon', status: 'fail', detail: 'not running', restartAnswers: true },
  { name: 'fine', status: 'pass', detail: 'ok' },
]

const saved = { NO_COLOR: process.env['NO_COLOR'], FORCE_COLOR: process.env['FORCE_COLOR'], TERM: process.env['TERM'] }
const restore = (k: keyof typeof saved): void => {
  const v = saved[k]
  if (v === undefined) delete process.env[k]
  else process.env[k] = v
}
afterEach(() => {
  restore('NO_COLOR')
  restore('FORCE_COLOR')
  restore('TERM')
})

const drawings = (): string[] => [
  refusalLines('not restarting:', refusals).join('\n'),
  formatFailures(results, 1),
  formatFailures(results.slice(1), 0),
  formatFailures(results.slice(2), 0),
]

describe('plain mode', () => {
  beforeEach(() => {
    process.env['NO_COLOR'] = '1'
  })

  it('has no escape codes and no indent past the second level', () => {
    for (const out of drawings()) {
      expect(out).not.toContain(ESC)
      for (const l of out.split('\n')) expect(l.length - l.trimStart().length).toBeLessThanOrEqual(4)
    }
  })

  it('draws each refusal as a ✗ thing with its reason whole on one line, in order', () => {
    const lines = refusalLines('not restarting:', refusals)
    expect(lines[0]).toBe('not restarting')
    const text = lines.join('\n')
    expect(text).toContain('✗ worktree dirty')
    expect(lines.filter((l) => l.includes(refusals[1]!.line))).toHaveLength(1)
    expect(text.indexOf('worktree dirty')).toBeLessThan(text.indexOf('commit not pushed'))
    expect(text.match(/override/g)).toHaveLength(1)
    expect(text).toContain('--dirty starts in spite of this one')
  })

  it('draws doctor failures with the verdict glyph', () => {
    const failed = formatFailures(results, 1).split('\n')
    expect(failed[0]).toBe('✗ doctor: 1 check(s) FAILED')
    expect(failed.join('\n')).toContain('✗ db')
    expect(failed.join('\n')).toContain('a restart is its remedy')
    expect(formatFailures(results.slice(2), 0)).toBe('✓ doctor: nothing failed')
    expect(formatFailures(results.slice(1), 0).split('\n')[0]).toBe(
      '✓ doctor: nothing failed that this restart does not answer',
    )
  })
})

describe('colour mode', () => {
  it('is the same text, painted', () => {
    process.env['NO_COLOR'] = '1'
    const plain = drawings()
    delete process.env['NO_COLOR']
    process.env['FORCE_COLOR'] = '1'
    process.env['TERM'] = 'xterm'
    const painted = drawings()
    expect(painted.some((p) => p.includes(ESC))).toBe(true)
    expect(painted.map(strip)).toEqual(plain)
  })
})
