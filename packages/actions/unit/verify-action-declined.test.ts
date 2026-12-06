/** `verify` on a `brief` ticket with no script reads the acceptance agent's reason from the log (#1676). */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import { makeVerifyAction, type VerifyPortDeps, type VerifyScriptRead } from '../src/verify-action.ts'

const context = { runId: 'pass-abc', cwd: '/tmp/wt', env: {}, fixRoundsLeft: 2 } as unknown as ActionContext

function build(read: VerifyScriptRead, brief: boolean | null, declinedReason?: () => Effect.Effect<string | null>) {
  const deps: VerifyPortDeps = {
    readScript: () => Effect.succeed(read),
    run: () => Effect.die('the script must not run'),
    brief,
    ...(declinedReason === undefined ? {} : { declinedReason }),
    cases: 'e2e/cases/{{issue}}.md',
    issue: '58',
  }
  return makeVerifyAction({ name: 'verify', environment: 'web' }, deps)
}

describe('verify with no script (#1676)', () => {
  it('a brief ticket fills the reason from the record', async () => {
    const result = await Effect.runPromise(
      build({ _tag: 'Absent' }, true, () => Effect.succeed('nothing to see')).run(context),
    )
    expect(result.verdict).toBe('passed')
    expect(result.acceptance?.why).toBe('no-script')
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

  it('a spec ticket without a script fails and reads no reason', async () => {
    let asked = 0
    const result = await Effect.runPromise(
      build({ _tag: 'Absent' }, null, () => Effect.sync(() => (asked++, 'x'))).run(context),
    )
    expect(result.verdict).toBe('failed')
    expect(asked).toBe(0)
  })

  it('never reads the record where a script exists', async () => {
    let asked = 0
    await Effect.runPromise(
      build({ _tag: 'Text', text: '# 58: t\n\n## a\ncheck: nope\n' }, true, () =>
        Effect.sync(() => (asked++, 'x')),
      ).run(context),
    )
    expect(asked).toBe(0)
  })

  it("reads the attempt's retired default when the cases path is absent, for spec and brief alike", async () => {
    const OLD = 'e2e/tickets/58.md'
    const reads: string[] = []
    const deps = (brief: boolean | null): VerifyPortDeps => ({
      readScript: (path) => {
        reads.push(path)
        return Effect.succeed(
          path === OLD ? { _tag: 'Text', text: '# 58: t\n\n## a\ncheck: nope\n' } : { _tag: 'Absent' },
        )
      },
      run: () => Effect.die('stop after the read'),
      brief,
      cases: 'e2e/cases/{{issue}}.md',
      attemptCases: () => Effect.succeed(['e2e/cases/{{issue}}.md', 'e2e/tickets/{{issue}}.md']),
      issue: '58',
    })
    for (const brief of [null, true]) {
      reads.length = 0
      await Effect.runPromise(makeVerifyAction({ name: 'verify', environment: 'web' }, deps(brief)).run(context)).catch(
        () => undefined,
      )
      expect(reads).toEqual(['e2e/cases/58.md', OLD])
    }
  })
})
