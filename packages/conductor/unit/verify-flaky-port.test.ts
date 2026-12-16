import { flakyClaim } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { verifyFlakyPortOf } from '../src/flaky-port.ts'

const ask = {
  casesPath: 'tickets/1648/cases.md',
  environment: 'web',
  red: [{ name: 'A closed PR', line: 3, status: 'failed' as const, message: null, steps: [] }],
}
const claim = flakyClaim(`${ask.casesPath} > A closed PR`, 'verify: web')

const answer = (diff: readonly string[] | null) =>
  Effect.runPromise(
    verifyFlakyPortOf({
      diffPaths: () => (diff === null ? Effect.fail('no diff') : Effect.succeed(diff)),
    })(ask),
  )

describe('the cases’ red then green (0108 §17, #1648)', () => {
  it('is red when the cases are in this diff', async () => {
    expect(await answer([ask.casesPath])).toMatchObject({ passed: false })
  })
  it('is red when only the translation beside the cases is in this diff', async () => {
    // cases.md is already on base; the ticket adds or corrects cases.steps.json, which is what the runner runs.
    expect(await answer(['tickets/1648/cases.steps.json'])).toMatchObject({ passed: false })
  })
  it('is red when the diff could not be read', async () => {
    expect(await answer(null)).toMatchObject({ passed: false })
  })
  it('passes, filing one finding per red use case, when the cases are outside the diff', async () => {
    const got = await answer(['src/a.ts'])
    expect(got).toMatchObject({ passed: true })
    expect(got.passed && got.findings).toHaveLength(1)
    expect(got.passed && got.findings[0]).toMatchObject({ claim, severity: 'minor', line: 3 })
  })
})
