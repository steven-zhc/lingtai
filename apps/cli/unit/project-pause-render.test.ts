/** pause and resume drawn through output.ts (#1795), on fixed rows. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type PauseRow, pauseLines, resumeLines } from '../src/project-pause.ts'

const ESC = String.fromCharCode(27)
const strip = (s: string): string => s.replace(new RegExp(`${ESC}\\[[0-9;]*m`, 'g'), '')

const fresh: PauseRow[] = [{ project: 'lingtai', state: 'paused', by: 'human:a' }]
const mixed: PauseRow[] = [
  ...fresh,
  { project: 'other', state: 'paused', by: 'human:b', since: new Date('2026-12-14T01:02:03.000Z') },
]
const resumed: PauseRow[] = [{ project: 'lingtai', state: 'resumed' }]

const saved = { NO_COLOR: process.env['NO_COLOR'], FORCE_COLOR: process.env['FORCE_COLOR'], TERM: process.env['TERM'] }
afterEach(() => {
  for (const k of Object.keys(saved) as (keyof typeof saved)[]) {
    const v = saved[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})

const all = (): string[][] => [
  pauseLines(fresh),
  pauseLines(mixed),
  resumeLines(resumed, null),
  resumeLines(resumed, 'because'),
]

describe('plain mode', () => {
  beforeEach(() => {
    process.env['NO_COLOR'] = '1'
    delete process.env['FORCE_COLOR']
  })
  it('has no escape codes, no leading space, and a closing ✓ line', () => {
    for (const lines of all()) {
      for (const l of lines) {
        expect(l).not.toContain(`${ESC}[`)
        expect(l.startsWith(' ')).toBe(false)
      }
    }
    expect(pauseLines(fresh).at(-1)).toMatch(/^✓ paused/)
    expect(resumeLines(resumed, null).at(-1)).toBe('✓ resumed')
  })
  it('gives the four-column header only when a row is already paused', () => {
    expect(pauseLines(fresh)[0]).toBe('PROJECT  STATE')
    expect(pauseLines(mixed)[0]).toMatch(/^PROJECT\s+STATE\s+BY\s+SINCE$/)
  })
  it('folds into key/value blocks on a narrow terminal', () => {
    expect(pauseLines(mixed, { columns: 10 })[0]).toMatch(/^PROJECT\s+lingtai$/)
  })
})

describe('colour on', () => {
  beforeEach(() => {
    delete process.env['NO_COLOR']
    process.env['FORCE_COLOR'] = '1'
    process.env['TERM'] = 'xterm'
  })
  it('paints paused held and the clock muted, and strips to the plain text', () => {
    const lines = pauseLines(mixed)
    expect(lines.join('\n')).toContain(`${ESC}[35m`)
    expect(lines.join('\n')).toContain(`${ESC}[2m`)
    process.env['NO_COLOR'] = '1'
    delete process.env['FORCE_COLOR']
    expect(lines.map(strip)).toEqual(pauseLines(mixed))
  })
})
