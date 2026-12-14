import { describe, expect, it } from 'vitest'

import { noRunLog } from '../src/attach.ts'
import type { Ink } from '../src/output.ts'

const keys = ['pass', 'fail', 'signal', 'accent', 'muted', 'warn'] as const
const mk = (f: (t: string) => string): Ink => Object.fromEntries(Object.keys(paintKeys()).map((k) => [k, f])) as Ink
function paintKeys(): Record<string, true> {
  return Object.fromEntries(keys.map((k) => [k, true]))
}
const plain = mk((t) => t)
const coloured = mk((t) => `\u001b[1m${t}\u001b[0m`)
const strip = (s: string): string => s.replaceAll('\u001b[1m', '').replaceAll('\u001b[0m', '')

const logs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ runId: `pass-${i}`, project: i % 2 ? 'lingtai' : 'x' }))

describe('noRunLog', () => {
  it('lists the logs as a table in a section', () => {
    expect(noRunLog('pass-9', logs(2), { ink: plain })).toEqual([
      '✗ no run log for pass-9',
      'Either the run landed — a log is deleted when its diff reaches the base branch — or the id is not one.',
      '',
      'Logs that are here, newest first',
      '  RUN     PROJECT',
      '  pass-0  x',
      '  pass-1  lingtai',
    ])
  })

  it('says how many more when the list is cut', () => {
    const lines = noRunLog('a', logs(23), { ink: plain })
    expect(lines.at(-1)).toBe('  … and 3 more')
  })

  it('is the same text with colour', () => {
    const a = noRunLog('a', logs(3), { ink: plain })
    expect(noRunLog('a', logs(3), { ink: coloured }).map(strip)).toEqual(a)
  })

  it('falls back to key/value blocks on a narrow terminal, still indented', () => {
    const lines = noRunLog('a', logs(2), { ink: plain, columns: 10 })
    expect(lines.slice(3)).toEqual([
      'Logs that are here, newest first',
      '  RUN      pass-0',
      '  PROJECT  x',
      '',
      '  RUN      pass-1',
      '  PROJECT  lingtai',
    ])
  })

  it('has no section when there are no logs', () => {
    expect(noRunLog('a', [], { ink: plain })).toEqual([
      '✗ no run log for a',
      'Either the run landed — a log is deleted when its diff reaches the base branch — or the id is not one.',
      'There are no run logs on this machine.',
    ])
  })
})
