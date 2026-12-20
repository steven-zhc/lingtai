import { Effect, Exit } from 'effect'
import { describe, expect, it } from 'vitest'

import { announced, elapsedText } from '../src/environment.ts'

const stepping = (...times: number[]) => {
  const rest = [...times]
  return () => rest.shift() ?? 0
}

describe('announced', () => {
  it('says the line before, runs, then says how long it took, unbracketed', async () => {
    const said: string[] = []
    const out = await Effect.runPromise(
      announced(
        'setup: pip install',
        'setup',
        Effect.sync(() => said.push('ran')).pipe(Effect.as(7)),
        (l) => said.push(l),
        stepping(1_000, 242_337),
      ),
    )
    expect(out).toBe(7)
    expect(said).toEqual(['setup: pip install', 'ran', 'setup done in 4m 01s'])
  })

  it('says no done line when the step fails, and the failure comes back', async () => {
    const said: string[] = []
    const exit = await Effect.runPromiseExit(
      announced('$ x', 'x', Effect.fail('boom'), (l) => said.push(l), stepping(0, 5)),
    )
    expect(said).toEqual(['$ x'])
    expect(Exit.isFailure(exit)).toBe(true)
  })

  it('says no done line when the step returns a failure as a value', async () => {
    const said: string[] = []
    const out = await Effect.runPromise(
      announced(
        '$ exit 7',
        'install',
        Effect.succeed({ ok: false }),
        (l) => said.push(l),
        stepping(0, 5),
        (r) => r.ok,
      ),
    )
    expect(out).toEqual({ ok: false })
    expect(said).toEqual(['$ exit 7'])
  })

  it('formats under a minute with a decimal', () => {
    expect(elapsedText(12_340)).toBe('12.3s')
    expect(elapsedText(60_000)).toBe('1m 00s')
  })
})
