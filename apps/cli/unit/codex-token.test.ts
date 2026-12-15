import { RUNTIME_SANDBOX_FACTS } from '@lingtai/agent/sandbox-facts'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type CodexLoginRun, type CodexStatus, type CodexTokenWorld, codexTokenCommand } from '../src/codex-token.ts'

const FIRST = RUNTIME_SANDBOX_FACTS.codex.credentialSteps!.lines[0]!

function world(opts: { statuses?: CodexStatus[]; ended?: CodexLoginRun; interactive?: boolean; again?: string } = {}) {
  const transcript: string[] = []
  const statuses = [...(opts.statuses ?? [])]
  const calls = { status: 0, login: 0 }
  const w: CodexTokenWorld = {
    ask: (_p, shape) => {
      transcript.push(`ask:${shape?.message ?? ''}`)
      return Promise.resolve(opts.again ?? 'no')
    },
    log: (line) => transcript.push(`log:${line}`),
    interactive: opts.interactive ?? true,
    status: () =>
      Effect.sync(() => {
        calls.status += 1
        return statuses.shift() ?? { state: 'did-not-start', detail: 'no output' }
      }),
    login: () => {
      calls.login += 1
      transcript.push('login')
      return Promise.resolve(opts.ended ?? { code: 0 })
    },
  }
  return { w, transcript, calls }
}

const out = { state: 'signed-out', detail: 'Not logged in' } as const
const inn = { state: 'signed-in', detail: 'Logged in using ChatGPT' } as const
const go = (w: CodexTokenWorld) => Effect.runPromise(codexTokenCommand(w))
const at = (t: string[], part: string) => t.findIndex((l) => l.includes(part))

describe('lingtai token codex', () => {
  // Plain text is what these assert; the terminal this runs in must not decide it.
  beforeEach(() => {
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('FORCE_COLOR', '')
    vi.stubEnv('TERM', 'xterm-256color')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('prints the steps, runs codex login, and says signed in when the status reads so', async () => {
    const x = world({ statuses: [out, inn] })
    expect(await go(x.w)).toBe(0)
    expect(at(x.transcript, FIRST)).toBeLessThan(x.transcript.indexOf('login'))
    expect(x.transcript[0]).toBe('log:token codex')
    expect(x.transcript.at(-3)).toBe('log:✓ signed in')
    expect(x.transcript).toContain('log:  status   Logged in using ChatGPT')
    expect(x.transcript.at(-1)).toMatch(/^log: {2}kept in {2}.*CODEX_HOME/)
  })

  it('says not signed in, whatever codex login exited with, when the status does not agree', async () => {
    const x = world({ statuses: [out, out], ended: { code: 0 } })
    expect(await go(x.w)).toBe(1)
    expect(x.transcript.at(-1)).toContain('✗ not signed in')
    const y = world({ statuses: [inn, inn], again: 'yes', ended: { code: 1 } })
    expect(await go(y.w)).toBe(1)
    expect(y.transcript.at(-1)).toContain('not signed in')
    const z = world({ statuses: [inn, inn], again: 'yes', ended: { code: null } })
    expect(await go(z.w)).toBe(1)
    expect(z.transcript.at(-1)).toContain('not signed in')
  })

  it('names codex when it is not installed, exit 1, and runs nothing', async () => {
    const x = world({ statuses: [{ state: 'not-installed', detail: 'spawn codex ENOENT' }] })
    expect(await go(x.w)).toBe(1)
    expect(x.transcript.join('\n')).toContain('`codex` is not installed')
    expect(at(x.transcript, FIRST)).toBeGreaterThanOrEqual(0)
    expect(at(x.transcript, FIRST)).toBeLessThan(at(x.transcript, 'is not installed'))
    expect(x.calls.login).toBe(0)
    const gone = world({ statuses: [out], ended: { missing: true } })
    expect(await go(gone.w)).toBe(1)
    expect(gone.transcript.at(-1)).toContain('`codex` is not installed')
  })

  it('asks before signing in again when already signed in', async () => {
    const no = world({ statuses: [inn] })
    expect(await go(no.w)).toBe(0)
    expect(no.calls.login).toBe(0)
    expect(no.transcript.join('\n')).toContain('kept in')
    expect(at(no.transcript, 'sign in again?')).toBeGreaterThanOrEqual(0)
    const yes = world({ statuses: [inn, inn], again: 'yes' })
    expect(await go(yes.w)).toBe(0)
    expect(yes.calls.login).toBe(1)
  })

  it('without a terminal prints the steps, refuses, and probes nothing', async () => {
    const x = world({ interactive: false })
    expect(await go(x.w)).toBe(1)
    expect(x.transcript[2]).toContain(FIRST)
    expect(x.transcript.at(-2)).toBe('log:✗ this needs a terminal')
    expect(x.transcript.at(-1)).toMatch(/^log:next: .*codex login/)
    expect(x.calls).toEqual({ status: 0, login: 0 })
  })
})
