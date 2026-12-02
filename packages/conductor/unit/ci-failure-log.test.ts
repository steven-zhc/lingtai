/** `failureOfLog` (#1609): fixtures shaped as a job's log is — an ISO timestamp per line, raw ANSI, `##[group]Run`. */
import { describe, expect, it } from 'vitest'

import { MAX_EXCERPT_CHARS, failureOfLog } from '../src/ci-failure-log.ts'

const ts = (lines: readonly string[]): string => lines.map((l) => `2026-12-01T10:00:00.1234567Z ${l}`).join('\n') + '\n'
const esc = '\u001b'

const vitestLog = ts([
  '##[group]Run actions/checkout@v4',
  '##[endgroup]',
  '##[group]Run pnpm test:integration --project integration',
  `${esc}[36m$ vitest run${esc}[39m`,
  '',
  ` ${esc}[41m${esc}[1m FAIL ${esc}[22m${esc}[49m  integration  apps/cli/integration/doctor.test.ts > doctor > is red when …`,
  `${esc}[31mAssertionError: expected 'warn' to be 'fail' // Object.is equality${esc}[39m`,
  '',
  ' ❯ apps/cli/integration/doctor.test.ts:697:24',
  '    695|   x',
  '',
  ' FAIL  integration  apps/cli/integration/other.test.ts > other',
  'Error: boom',
  ' ❯ apps/cli/integration/other.test.ts:10:5',
  '',
  ' Test Files  2 failed | 80 passed (82)',
  '      Tests  4 failed | 1254 passed | 3 skipped (1261)',
  '##[error]Process completed with exit code 1.',
  '##[group]Post job cleanup.',
  'post-job line',
])

describe('failureOfLog', () => {
  it('reads vitest: the FAIL lines, error, ❯ location and the two summary lines, with no ANSI or timestamp', () => {
    const { command, excerpt } = failureOfLog(vitestLog, 'test')
    expect(command).toBe('pnpm test:integration --project integration')
    expect(excerpt.split('\n')).toEqual([
      ' ' + ' FAIL   integration  apps/cli/integration/doctor.test.ts > doctor > is red when …',
      "AssertionError: expected 'warn' to be 'fail' // Object.is equality",
      ' ❯ apps/cli/integration/doctor.test.ts:697:24',
      ' FAIL  integration  apps/cli/integration/other.test.ts > other',
      'Error: boom',
      ' ❯ apps/cli/integration/other.test.ts:10:5',
      ' Test Files  2 failed | 80 passed (82)',
      '      Tests  4 failed | 1254 passed | 3 skipped (1261)',
    ])
    expect(excerpt).not.toContain(esc)
    expect(excerpt).not.toContain('2026-12-01')
    expect(excerpt).not.toContain('post-job')
  })

  it("keeps the summary when vitest's own ##[error] lines come before the step's", () => {
    const log = ts([
      '##[group]Run pnpm test',
      ' FAIL  unit  a.test.ts > a',
      'Error: x',
      ' ❯ a.test.ts:1:2',
      '##[error]a.test.ts:1:2 Error: x',
      ' Test Files  1 failed (1)',
      '      Tests  1 failed (1)',
      '##[error]Process completed with exit code 1.',
    ])
    const { excerpt } = failureOfLog(log)
    expect(excerpt).toContain('Test Files  1 failed (1)')
    expect(excerpt).toContain('Tests  1 failed (1)')
  })

  it('reads tsc, bare and in pnpm recursive form', () => {
    const log = ts([
      '##[group]Run pnpm typecheck',
      'src/a.ts(1,2): error TS2322: Type x',
      'packages/github typecheck: src/b.ts(3,4): error TS2345: Type y',
      'noise',
      '##[error]Process completed with exit code 2.',
    ])
    expect(failureOfLog(log).excerpt.split('\n')).toEqual([
      'src/a.ts(1,2): error TS2322: Type x',
      'packages/github typecheck: src/b.ts(3,4): error TS2345: Type y',
    ])
  })

  it('reads another log as the section: 60 lines ending at the ##[error], no post-job lines', () => {
    const body = Array.from({ length: 100 }, (_, i) => `line ${i}`)
    const log = ts(['##[group]Run make', ...body, '##[error]Process completed with exit code 1.', 'post-job'])
    const lines = failureOfLog(log).excerpt.split('\n')
    expect(lines).toHaveLength(60)
    expect(lines.at(-1)).toBe('##[error]Process completed with exit code 1.')
    expect(lines[0]).toBe('line 41')
  })

  it('with no ##[error] reads the last 60 lines of the whole log', () => {
    const log = ts(Array.from({ length: 100 }, (_, i) => `line ${i}`))
    const { command, excerpt } = failureOfLog(log)
    expect(command).toBeNull()
    expect(excerpt.split('\n')).toHaveLength(60)
    expect(excerpt.split('\n').at(-1)).toBe('line 99')
  })

  it('past 40 lines ends … and N more', () => {
    const fails = Array.from({ length: 30 }, (_, i) => [
      ` FAIL  u  t${i}.test.ts > t`,
      'Error: e',
      ` ❯ t${i}.test.ts:1:1`,
    ]).flat()
    const log = ts(['##[group]Run pnpm test', ...fails, '##[error]Process completed with exit code 1.'])
    const lines = failureOfLog(log).excerpt.split('\n')
    expect(lines.length).toBeLessThanOrEqual(40)
    expect(lines.at(-1)).toMatch(/^… and \d+ more failing tests$/)
    const errors = Array.from({ length: 50 }, (_, i) => `a.ts(${i + 1},1): error TS1: x`)
    const tsc = failureOfLog(ts(['##[group]Run tsc', ...errors, '##[error]Process completed with exit code 2.']))
    expect(tsc.excerpt.split('\n')).toHaveLength(40)
    expect(tsc.excerpt.split('\n').at(-1)).toBe('… and 11 more errors')
  })

  it('is never over 4 000 characters, dropping whole lines', () => {
    const wide = 'x'.repeat(390)
    const log = ts([
      '##[group]Run make',
      ...Array.from({ length: 60 }, () => wide),
      '##[error]Process completed with exit code 1.',
    ])
    const { excerpt } = failureOfLog(log)
    expect(excerpt.length).toBeLessThanOrEqual(MAX_EXCERPT_CHARS)
    expect(excerpt.split('\n').every((l) => l === wide || l.startsWith('##[error]'))).toBe(true)
    expect(excerpt.split('\n').at(-1)).toMatch(/^##\[error\]/)
  })

  it('cuts a line over 400 characters with …', () => {
    const { excerpt } = failureOfLog(ts(['y'.repeat(900)]))
    expect(excerpt).toBe('y'.repeat(400) + '…')
  })

  it('reads CRLF as LF and drops a leading BOM', () => {
    const lf = ts(['##[group]Run make', 'boom', '##[error]Process completed with exit code 1.'])
    const crlf = '﻿' + lf.replace(/\n/g, '\r\n')
    expect(failureOfLog(crlf)).toEqual(failureOfLog(lf))
    expect(failureOfLog(crlf).excerpt).not.toContain('\r')
  })

  it('an empty log has an empty excerpt', () => {
    expect(failureOfLog('').excerpt).toBe('')
  })
})
