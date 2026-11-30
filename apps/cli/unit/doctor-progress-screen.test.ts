import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { doctorProgress, oraSpinner } from '../src/steps.ts'

/** A terminal screen: lines and a cursor, with the cursor methods ora calls on its stream. */
const screen = () => {
  const lines: string[] = ['']
  let row = 0
  let col = 0
  const put = (s: string): void => {
    for (const ch of s) {
      if (ch === '\n') {
        row++
        col = 0
        while (lines.length <= row) lines.push('')
      } else if (ch === '\r') col = 0
      else {
        const l = (lines[row] ?? '').padEnd(col)
        lines[row] = l.slice(0, col) + ch + l.slice(col + 1)
        col++
      }
    }
  }
  const stream = () =>
    ({
      isTTY: true,
      columns: 80,
      write: (s: string) => (put(s), true),
      cursorTo: (x: number) => void (col = x),
      moveCursor: (_dx: number, dy: number) => void (row = Math.max(0, row + dy)),
      clearLine: () => void (lines[row] = ''),
      on: () => undefined,
      once: () => undefined,
      removeListener: () => undefined,
    }) as unknown as NodeJS.WriteStream
  return { lines, stream }
}

describe('doctorProgress on a modelled screen', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const run = (other: 'none' | 'hooked' | 'unhooked') => {
    const s = screen()
    const err = s.stream()
    const p = doctorProgress({
      stdout: { isTTY: true },
      stderr: { isTTY: true, ...({ hasColors: () => true } as object) },
      json: false,
      spinner: () => oraSpinner(err),
    })
    p.onProgress({ phase: 'start', label: 'Node', done: 0 } as never)
    if (other === 'hooked') err.write('typed\n')
    if (other === 'unhooked') s.stream().write('typed\n')
    vi.advanceTimersByTime(500)
    p.onProgress({ phase: 'start', label: 'Docker', done: 1 } as never)
    p.clear()
    s.stream().write('CARD\n')
    return s.lines.map((l) => l.trimEnd())
  }
  it('leaves nothing when nothing else writes, or when the write goes through ora', () => {
    expect(run('none')).toEqual(['CARD', ''])
    expect(run('hooked')).toEqual(['typed', 'CARD', ''])
  })
  it('leaves no frame when a writer ora cannot see writes during the first step', () => {
    expect(run('unhooked')).toEqual(['typed', 'CARD', ''])
  })
  it('clears a spinner that was started', () => {
    const s = screen()
    const err = s.stream()
    const p = doctorProgress({ stdout: { isTTY: true }, stderr: err, json: false, spinner: () => oraSpinner(err) })
    p.onProgress({ phase: 'start', label: 'Node', done: 0 } as never)
    p.onProgress({ phase: 'start', label: 'Docker', done: 1 } as never)
    expect(s.lines[0]).toContain('checking Docker')
    p.clear()
    expect(s.lines.map((l) => l.trimEnd())).toEqual([''])
  })
})
