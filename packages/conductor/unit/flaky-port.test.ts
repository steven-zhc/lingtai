import type { FlakyAsk } from '@lingtai/actions'
import { flakyClaim } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { flakyPortOf, type FlakyReads } from '../src/flaky-port.ts'

const ENTRY = 'src/a.test.ts > does a thing'
const OUTPUT = [` FAIL  ${ENTRY}`, ' Test Files  1 failed (3)'].join('\n')
const COMMAND = 'pnpm test'
const outcome = (evidence: string) => ({ ok: false, evidence, timedOut: false, durationMs: 1, exitCode: 1 })
const ask: FlakyAsk = {
  step: 'build' as const,
  action: 'check',
  command: COMMAND,
  first: outcome(OUTPUT),
  second: outcome(''),
}

function reads(over: Partial<FlakyReads> = {}): FlakyReads {
  return {
    diffPaths: () => Effect.succeed(['src/other.ts']),
    head: () => Effect.succeed('f'.repeat(40)),
    ...over,
  }
}
const answer = (r: FlakyReads, a = ask) => Effect.runPromise(flakyPortOf(r)(a))

describe('flakyPortOf', () => {
  it("passes the check's cwd to the reader (#1920)", async () => {
    const node = ['ℹ fail 1', '✖ failing tests:', 'test at file:///w/t/test/a.mjs:1:1', '✖ x (1ms)'].join('\n')
    const r = await answer(reads(), { ...ask, cwd: '/w/t', first: outcome(node) })
    expect(r.passed && r.findings.map((f) => f.file)).toEqual(['test/a.mjs'])
    expect((await answer(reads(), { ...ask, first: outcome(node) })).passed).toBe(false)
  })

  it('a red then green outside the diff passes with no base event and no backlog row (#1696)', async () => {
    const r = await answer(reads())
    expect(r.passed).toBe(true)
    expect(r.passed && r.findings.map((f) => f.claim)).toEqual([flakyClaim(ENTRY, COMMAND)])
  })

  it('a diff read that fails answers red', async () => {
    expect((await answer(reads({ diffPaths: () => Effect.fail(new Error('x')) }))).passed).toBe(false)
    expect((await answer(reads({ diffPaths: () => Effect.succeed(null) }))).passed).toBe(false)
  })

  it('a head read that fails is not a reason for red', async () => {
    const r = await answer(reads({ head: () => Effect.fail(new Error('x')) }))
    expect(r.passed).toBe(true)
  })

  it('reads nothing when the tests cannot be named', async () => {
    let touched = false
    const r = await answer(
      reads({
        diffPaths: () => {
          touched = true
          return Effect.succeed([])
        },
      }),
      { ...ask, first: outcome('tsc error') },
    )
    expect(r.passed).toBe(false)
    expect(touched).toBe(false)
  })
})
