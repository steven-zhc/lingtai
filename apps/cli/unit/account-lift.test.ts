import { reachAccountLimit } from '@lingtai/conductor'
import { Account, accountStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { liftAccount, liftLine } from '../src/account-lift.ts'
import { ACCOUNT_NAMES } from '../src/commands.ts'

const lines = () => {
  const out: string[] = []
  const err: string[] = []
  return { out, err, log: (l: string) => void out.push(l), errLog: (l: string) => void err.push(l) }
}

describe('lingtai account lift', () => {
  it('names the same accounts as Account', () => {
    expect([...ACCOUNT_NAMES]).toEqual(Account.options)
  })

  it('exits 2 and names the runtimes with no runtime, or an unknown one', async () => {
    for (const given of [undefined, 'claude']) {
      const store = createMemoryEventStore()
      const { out, err, log, errLog } = lines()
      expect(await Effect.runPromise(liftAccount(given, 'human:a', { store, log, err: errLog }))).toBe(2)
      expect(out).toEqual([])
      expect(err.join('\n')).toContain('claude-code, codex, copilot, antigravity, github')
    }
  })

  it('exits 0 and appends nothing on an unlimited runtime', async () => {
    const store = createMemoryEventStore()
    const { out, log } = lines()
    expect(await Effect.runPromise(liftAccount('claude-code', 'human:a', { store, log }))).toBe(0)
    expect(out).toEqual(['✓ claude-code is not at its usage limit — nothing to lift'])
    expect(await store.read(accountStream('claude-code'))).toHaveLength(0)
  })

  it('lifts a standing github limit, and refuses gitlab by name', async () => {
    const store = createMemoryEventStore()
    await Effect.runPromise(
      reachAccountLimit(store, 'github', { until: '2026-01-01T05:00:00.000Z', untilFrom: 'backoff', said: '' }),
    )
    const { out, log } = lines()
    expect(await Effect.runPromise(liftAccount('github', 'human:a', { store, log }))).toBe(0)
    expect(out[0]).toContain("github's rate limit lifted by human:a")
    expect(await store.read(accountStream('github'))).toHaveLength(2)
    const refused = lines()
    expect(
      await Effect.runPromise(liftAccount('gitlab', 'human:a', { store, log: refused.log, err: refused.errLog })),
    ).toBe(2)
    expect(refused.out).toEqual([])
    expect(refused.err.join('\n')).toContain('✗ unknown account "gitlab"')
  })

  it('lifts a standing limit', async () => {
    const store = createMemoryEventStore()
    await Effect.runPromise(
      reachAccountLimit(store, 'codex', { until: '2026-01-01T05:00:00.000Z', untilFrom: 'backoff', said: '' }),
    )
    const { out, log } = lines()
    expect(await Effect.runPromise(liftAccount('codex', 'human:a', { store, log }))).toBe(0)
    expect(out[0]).toContain("codex's usage limit lifted by human:a")
    expect(await store.read(accountStream('codex'))).toHaveLength(2)
  })
})

describe('liftLine in plain mode', () => {
  const saved = process.env['NO_COLOR']
  beforeEach(() => {
    process.env['NO_COLOR'] = '1'
  })
  afterEach(() => {
    if (saved === undefined) delete process.env['NO_COLOR']
    else process.env['NO_COLOR'] = saved
  })
  it('draws each verdict with its glyph and no escape codes', () => {
    const accounts = 'claude-code, codex, copilot, antigravity, github'
    expect(liftLine({ kind: 'unknown', given: undefined })).toBe(`✗ no account named — accounts: ${accounts}`)
    expect(liftLine({ kind: 'unknown', given: 'x' })).toBe(`✗ unknown account "x" — accounts: ${accounts}`)
    expect(liftLine({ kind: 'not-limited', account: 'codex', limit: 'usage limit', by: 'h' })).toBe(
      '✓ codex is not at its usage limit — nothing to lift',
    )
    expect(liftLine({ kind: 'lifted', account: 'codex', limit: 'usage limit', by: 'h' })).toBe(
      "✓ codex's usage limit lifted by h — projects that use it take work again at the next look",
    )
  })
})
