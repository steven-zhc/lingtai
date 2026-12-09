/** `verify` on a `brief` ticket with no cases reads the acceptance agent's reason from the log (#1676). */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import { makeVerifyAction, type VerifyPortDeps, type VerifyCasesRead } from '../src/verify-action.ts'

const context = { runId: 'pass-abc', cwd: '/tmp/wt', env: {}, fixRoundsLeft: 2 } as unknown as ActionContext

function build(read: VerifyCasesRead, brief: boolean | null, declinedReason?: () => Effect.Effect<string | null>) {
  const deps: VerifyPortDeps = {
    readCases: () => Effect.succeed(read),
    run: () => Effect.die('the cases must not run'),
    brief,
    ...(declinedReason === undefined ? {} : { declinedReason }),
    attemptCases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    issue: '58',
  }
  return makeVerifyAction({ name: 'verify', environment: 'web' }, deps)
}

describe('verify with no cases (#1676)', () => {
  it('a brief ticket fills the reason from the record', async () => {
    const result = await Effect.runPromise(
      build({ _tag: 'Absent' }, true, () => Effect.succeed('nothing to see')).run(context),
    )
    expect(result.verdict).toBe('passed')
    expect(result.acceptance?.why).toBe('no-cases')
    expect(result.acceptance?.reason).toBe('nothing to see')
    expect(result.evidence).toContain('no acceptance cases: nothing to see')
  })

  it.each([
    ['absent', undefined],
    ['null', () => Effect.succeed(null)],
  ])('with the record %s the reason is null and the evidence says so', async (_name, declined) => {
    const result = await Effect.runPromise(build({ _tag: 'Absent' }, true, declined).run(context))
    expect(result.acceptance?.reason).toBeNull()
    expect(result.evidence).toContain('no reason is recorded')
  })

  it('a spec ticket without cases fails and reads no reason', async () => {
    let asked = 0
    const result = await Effect.runPromise(
      build({ _tag: 'Absent' }, null, () => Effect.sync(() => (asked++, 'x'))).run(context),
    )
    expect(result.verdict).toBe('failed')
    expect(asked).toBe(0)
  })

  it('never reads the record where cases exist', async () => {
    let asked = 0
    await Effect.runPromise(
      build({ _tag: 'Text', text: '# 58: t\n\n## a\ncheck: nope\n' }, true, () =>
        Effect.sync(() => (asked++, 'x')),
      ).run(context),
    )
    expect(asked).toBe(0)
  })

  it("never reads a path other than the attempt's own, and stops where it cannot be told", async () => {
    const reads: string[] = []
    const deps = (attemptCases: string | null): VerifyPortDeps => ({
      readCases: (path) => {
        reads.push(path)
        return Effect.succeed({ _tag: 'Absent' })
      },
      run: () => Effect.die('the cases must not run'),
      brief: null,
      attemptCases: () => Effect.succeed(attemptCases),
      issue: '58',
    })
    const absent = await Effect.runPromise(
      makeVerifyAction({ name: 'verify', environment: 'web' }, deps('tickets/{{issue}}/cases.md')).run(context),
    )
    expect(absent.verdict).toBe('failed')
    expect(reads).toEqual(['tickets/58/cases.md'])
    reads.length = 0
    const unknown = await Effect.runPromise(
      makeVerifyAction({ name: 'verify', environment: 'web' }, deps(null)).run(context),
    )
    expect(unknown.verdict).not.toBe('passed')
    expect(reads).toEqual([])
  })
})
