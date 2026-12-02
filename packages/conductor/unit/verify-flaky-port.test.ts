import { flakyClaim } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { verifyFlakyPortOf } from '../src/flaky-port.ts'

const ask = {
  scriptPath: 'e2e/tickets/1648.md',
  environment: 'web',
  red: [{ name: 'A closed PR', line: 3, status: 'failed' as const, message: null, steps: [] }],
}
const named = { file: ask.scriptPath, claim: flakyClaim(`${ask.scriptPath} > A closed PR`, 'verify: web') }

const answer = (reads: {
  diff: readonly string[] | null
  backlog: readonly { file: string; claim: string }[] | null
}) =>
  Effect.runPromise(
    verifyFlakyPortOf({
      diffPaths: () => (reads.diff === null ? Effect.fail('no diff') : Effect.succeed(reads.diff)),
      backlog: () => (reads.backlog === null ? Effect.fail('no backlog') : Effect.succeed(reads.backlog)),
    })(ask),
  )

describe('a script’s red then green (0108 §17, #1648)', () => {
  it('is red when the script is in this diff', async () => {
    expect(await answer({ diff: [ask.scriptPath], backlog: [named] })).toMatchObject({ passed: false })
  })
  it('is red when the use case was never named flaky before', async () => {
    expect(await answer({ diff: ['src/a.ts'], backlog: [] })).toMatchObject({ passed: false })
  })
  it('is red when a read could not be made', async () => {
    expect(await answer({ diff: null, backlog: [named] })).toMatchObject({ passed: false })
    expect(await answer({ diff: ['src/a.ts'], backlog: null })).toMatchObject({ passed: false })
  })
  it('passes, filing the use case, when it is outside the diff and already named', async () => {
    const got = await answer({ diff: ['src/a.ts'], backlog: [named] })
    expect(got).toMatchObject({ passed: true })
    expect(got.passed && got.findings[0]).toMatchObject({ claim: named.claim, severity: 'minor', line: 3 })
  })
})
