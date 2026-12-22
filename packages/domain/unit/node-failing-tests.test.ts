import { describe, expect, it } from 'vitest'

import { failingTestsOf, flakyVerdict } from '../src/index.ts'

const block = (loc: string, name: string, ms = ' (1.5ms)') =>
  [`test at ${loc}`, `✖ ${name}${ms}`, '  Error: boom', ''].join('\n')
const summary = (fail: number) =>
  [
    'ℹ tests 9',
    'ℹ suites 3',
    'ℹ pass 5',
    `ℹ fail ${fail}`,
    'ℹ cancelled 0',
    'ℹ duration_ms 99',
    '',
    '✖ failing tests:',
    '',
  ].join('\n')
const tree = '✖ Book Routes (3ms)\n  ✖ Create (1ms)\n'
const run = (fail: number, ...blocks: string[]) => `${tree}${summary(fail)}\n${blocks.join('\n')}`

describe('failingTestsOf on node --test output (#1920)', () => {
  it('names a complete section, ignoring the tree above the summary', () => {
    const out = run(2, block('test/a.mjs:3:1', 'Routes'), block('test/a.mjs:5:3', 'Create'))
    expect(failingTestsOf(out)).toEqual(['test/a.mjs > Routes', 'test/a.mjs > Create'])
  })

  it('is null for the ticket evidence, where the summary was elided', () => {
    const out = [
      '> node --test',
      '…15170 characters elided here; the start and the end are kept…',
      block('test/routes/book.test.mjs:194:11', 'Book Create Routes', ' (0.03ms)'),
    ].join('\n')
    expect(failingTestsOf(out)).toBeNull()
  })

  it('is null with fewer blocks than the fail count', () => {
    expect(failingTestsOf(run(3, block('a.mjs:1:1', 'x'), block('a.mjs:2:1', 'y')))).toBeNull()
  })

  it('names 4 fails with 5 blocks (a cancelled test has a block but is not a fail)', () => {
    const blocks = ['a', 'b', 'c', 'd', 'e'].map((n, i) => block(`a.mjs:${i + 1}:1`, n, n === 'e' ? '' : ' (1ms)'))
    expect(failingTestsOf(run(4, ...blocks))).toHaveLength(5)
  })

  it('is null when an elision line follows the summary', () => {
    const out = `${summary(1)}\n…900 characters elided here; the start and the end are kept…\n${block('a.mjs:1:1', 'x')}`
    expect(failingTestsOf(out)).toBeNull()
  })

  it('makes file:// and absolute paths relative to cwd, and is null outside it', () => {
    const inside = run(1, block('file:///w/tree/test/a.mjs:1:1', 'x'))
    expect(failingTestsOf(inside, '/w/tree')).toEqual(['test/a.mjs > x'])
    expect(failingTestsOf(run(1, block('/w/tree/test/a.mjs:1:1', 'x')), '/w/tree')).toEqual(['test/a.mjs > x'])
    expect(failingTestsOf(run(1, block('/other/a.mjs:1:1', 'x')), '/w/tree')).toBeNull()
    expect(failingTestsOf(inside)).toBeNull()
    expect(failingTestsOf(run(1, block('[eval]:1:1', 'x')), '/w/tree')).toBeNull()
  })
})

describe('node --test paths and invocations (#1920)', () => {
  it('normalizes relative paths and is null for one that climbs out', () => {
    expect(failingTestsOf(run(1, block('./test/../test/a.mjs:1:1', 'x')))).toEqual(['test/a.mjs > x'])
    expect(failingTestsOf(run(1, block('../changed.test.mjs:1:31', 'x')))).toBeNull()
    expect(failingTestsOf(run(1, block('/w/tree/../x/a.mjs:1:1', 'x')), '/w/tree')).toBeNull()
  })

  it('reads every invocation, not only the last', () => {
    const out = [run(1, block('changed.test.mjs:1:1', 'a')), run(1, block('unchanged.test.mjs:1:1', 'b'))].join('\n')
    expect(failingTestsOf(out)).toEqual(['changed.test.mjs > a', 'unchanged.test.mjs > b'])
    const v = flakyVerdict({ command: 'x', first: out, diffPaths: ['changed.test.mjs'] })
    expect(v.passed).toBe(false)
  })

  it('holds each invocation to its own count, and a passing one adds nothing', () => {
    const ok = `${tree.replace(/✖/g, '✔')}${summary(0).split('\n').slice(0, -3).join('\n')}\n`
    expect(failingTestsOf([run(2, block('a.mjs:1:1', 'a')), run(1, block('b.mjs:1:1', 'b'))].join('\n'))).toBeNull()
    expect(failingTestsOf([ok, run(1, block('b.mjs:1:1', 'b'))].join('\n'))).toEqual(['b.mjs > b'])
  })
})

describe('node --test report boundaries and fail 0 (#1920)', () => {
  const ok = `${tree.replace(/✖/g, '✔')}${summary(0).split('\n').slice(0, -3).join('\n')}\n`
  it('is null when a fail 0 invocation failed on a coverage threshold', () => {
    const cov = `${ok}\nError: 66.67% line coverage does not meet threshold of 100%\n`
    expect(failingTestsOf([run(1, block('a.mjs:1:1', 'a')), cov].join('\n'))).toBeNull()
    const cancelled = ok.replace('ℹ cancelled 0', 'ℹ cancelled 1')
    expect(failingTestsOf([run(1, block('a.mjs:1:1', 'a')), cancelled].join('\n'))).toBeNull()
  })
  it('is null when a coverage threshold failed beside a failing-tests header', () => {
    const cov = `${run(0, block('a.mjs:1:1', 'hook'))}\nError: 66.67% line coverage does not meet threshold of 100%.\n`
    expect(failingTestsOf([run(1, block('u.mjs:1:1', 'u')), cov].join('\n'))).toBeNull()
  })
  it("does not read the next invocation's test title as a coverage complaint", () => {
    const titled = run(1, block('b.mjs:1:1', 'rejects values below threshold'))
    const out = [`${ok}`, `✖ rejects values below threshold (1ms)\n${titled}`].join('\n')
    expect(failingTestsOf(out)).toEqual(['b.mjs > rejects values below threshold'])
  })
  it("keeps the next invocation's tree out of an earlier finding", () => {
    const out = [run(1, block('first.mjs:1:1', 'one')), run(1, block('second.mjs:1:1', 'two'))].join('\n')
    const v = flakyVerdict({ command: 'x', first: out, diffPaths: ['src/x.ts'] })
    expect(v.passed).toBe(true)
    if (v.passed) {
      expect(v.findings[0]!.failureScenario).toContain('Error: boom')
      expect(v.findings[0]!.failureScenario).not.toContain('Book Routes')
    }
  })
})

describe('flakyVerdict on node --test output', () => {
  const first = run(1, block('test/a.mjs:3:1', 'Routes'))
  it('lets it through when the file is not in the diff, with the block as the finding body', () => {
    const v = flakyVerdict({ command: 'node --test', first, diffPaths: ['src/x.ts'] })
    expect(v.passed).toBe(true)
    if (v.passed) expect(v.findings[0]!.failureScenario).toContain('Error: boom')
  })
  it('is red when the file is in the diff', () => {
    expect(flakyVerdict({ command: 'node --test', first, diffPaths: ['test/a.mjs'] }).passed).toBe(false)
  })
})
