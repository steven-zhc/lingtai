import { describe, expect, it } from 'vitest'

import { type Finding, reportedLines } from '../src/reconcile.ts'

const finding = (over: Partial<Finding>): Finding => ({
  stream: 'task_view',
  expected: 'at the head — 10',
  actual: '4, 6 behind since never',
  action: 'reported',
  path: '',
  ...over,
})

describe('reportedLines', () => {
  it('gives a lagging projection one line naming it and saying reported', () => {
    const lines = reportedLines([finding({})])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('task_view')
    expect(lines[0]).toContain('reported')
    expect(lines[0]).toContain('6 behind')
  })

  it('gives a release that lost the race and became reported one line', () => {
    const f = finding({ stream: 'run-1', action: 'released' })
    f.action = 'reported'
    f.actual += ' (claimed again before it could be released)'
    const lines = reportedLines([f])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('claimed again')
  })

  it('does not print released, removed or converged findings a second time', () => {
    expect(
      reportedLines([
        finding({ action: 'released' }),
        finding({ action: 'removed' }),
        finding({ action: 'converged' }),
      ]),
    ).toEqual([])
  })

  it('prints nothing for no findings', () => {
    expect(reportedLines([])).toEqual([])
  })
})
