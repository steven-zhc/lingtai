/**
 * `firstUsableDiscussAgent` (#1615): the first of claude-code, codex, copilot a discussion can run on, over
 * injected probes and token states. Nothing here spawns a runtime.
 */
import type { AuthStatus } from '@lingtai/agent'
import {
  discussAgentsOf,
  firstUsableDiscussAgent,
  type FirstUsablePorts,
  unrunnableSentence,
  usableDiscussAgents,
} from '@lingtai/setup'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

type State = AuthStatus['state'] | 'throws'

const status = (state: AuthStatus['state']): AuthStatus =>
  ({ state, loggedIn: state === 'signed-in', detail: state, method: null }) as AuthStatus

const ok = { environment: false, file: true, usable: true }
const copilotOk = { environment: false, file: true, usable: true, classic: false }

function ports(
  states: Partial<Record<'claude-code' | 'codex' | 'copilot', State>>,
  over: Partial<FirstUsablePorts> = {},
): FirstUsablePorts & { probed: string[] } {
  const probed: string[] = []
  return {
    sandboxed: true,
    probed,
    probe: (id) => {
      probed.push(id)
      const state = states[id] ?? 'not-installed'
      return state === 'throws' ? Effect.die('boom') : Effect.succeed(status(state))
    },
    claudeToken: () => ok,
    copilotToken: () => copilotOk,
    ...over,
  }
}

const run = (p: FirstUsablePorts) => Effect.runPromise(firstUsableDiscussAgent(p))

describe('firstUsableDiscussAgent', () => {
  it('takes claude-code first when it is usable, and probes nothing else', async () => {
    const p = ports({ 'claude-code': 'signed-in', codex: 'signed-in' })
    expect(await run(p)).toEqual({ agent: 'claude-code' })
    expect(p.probed).toEqual(['claude-code'])
  })

  it('takes codex when claude-code is signed out', async () => {
    expect(await run(ports({ 'claude-code': 'signed-out', codex: 'signed-in' }))).toEqual({ agent: 'codex' })
  })

  it('takes codex when claude has no token, without spawning claude', async () => {
    const p = ports(
      { 'claude-code': 'signed-in', codex: 'signed-in' },
      { claudeToken: () => ({ ...ok, usable: false }) },
    )
    expect(await run(p)).toEqual({ agent: 'codex' })
    expect(p.probed).toEqual(['codex'])
  })

  it('takes copilot last, when its token is fine-grained', async () => {
    expect(await run(ports({ copilot: 'signed-in' }))).toEqual({ agent: 'copilot' })
  })

  it('refuses a classic copilot token', async () => {
    const found = await run(ports({ copilot: 'signed-in' }, { copilotToken: () => ({ ...copilotOk, classic: true }) }))
    expect(found).toMatchObject({ none: 'none-usable' })
  })

  it('on a host that cannot sandbox only claude-code can be usable, by its probe alone', async () => {
    const p = ports(
      { 'claude-code': 'signed-in', codex: 'signed-in' },
      { sandboxed: false, claudeToken: () => ({ ...ok, usable: false }) },
    )
    expect(await run(p)).toEqual({ agent: 'claude-code' })
    const q = ports({ codex: 'signed-in', copilot: 'signed-in' }, { sandboxed: false })
    expect(await run(q)).toMatchObject({ none: 'none-usable' })
    expect(q.probed).toEqual(['claude-code'])
  })

  it('none usable names one reason per runtime', async () => {
    const found = await run(ports({ 'claude-code': 'signed-out', codex: 'not-installed', copilot: 'signed-out' }))
    expect(found).toMatchObject({ none: 'none-usable' })
    expect('reasons' in found && found.reasons).toHaveLength(3)
  })

  it('a probe that does not start, or a defect, is unreadable and never falls back to claude-code', async () => {
    expect(await run(ports({ 'claude-code': 'did-not-start' }))).toMatchObject({ none: 'unreadable' })
    expect(await run(ports({ 'claude-code': 'throws', codex: 'throws', copilot: 'throws' }))).toMatchObject({
      none: 'unreadable',
    })
  })

  it('an unreadable token state is unreadable, a thrown port too', async () => {
    const found = await run(
      ports(
        {},
        {
          claudeToken: () => ({ unreadable: 'config.yml could not be read' }),
          copilotToken: () => {
            throw new Error('x')
          },
        },
      ),
    )
    expect(found).toMatchObject({ none: 'unreadable' })
  })

  it('a copilot secret that cannot be read is unreadable, never a probe of the host login', async () => {
    const throwing = ports(
      { copilot: 'signed-in' },
      {
        copilotSecret: () => {
          throw new Error('config.yml changed')
        },
      },
    )
    expect(await run(throwing)).toMatchObject({ none: 'unreadable' })
    expect(throwing.probed).not.toContain('copilot')
    expect(await run(ports({ copilot: 'signed-out' }, { copilotSecret: () => undefined }))).toMatchObject({
      none: 'unreadable',
    })
  })

  it('a later usable runtime still wins over an earlier unreadable one', async () => {
    expect(await run(ports({ 'claude-code': 'did-not-start', codex: 'signed-in' }))).toEqual({ agent: 'codex' })
  })

  it('words the two failures differently, and names the three commands for none-usable', async () => {
    const none = await run(ports({}))
    const unreadable = await run(ports({ 'claude-code': 'did-not-start' }))
    if (!('none' in none) || !('none' in unreadable)) throw new Error('expected failures')
    expect(unrunnableSentence(none)).toContain('lingtai token claude, codex login, or lingtai token copilot')
    expect(unrunnableSentence(unreadable)).toContain('could not read which runtime is signed in')
  })
})

describe('usableDiscussAgents, the same rule read whole for setup (#1616)', () => {
  const none = { ...ok, usable: false }
  const noCopilot = { ...copilotOk, usable: false }

  it('says a failed read where nothing is usable, as firstUsableDiscussAgent does', async () => {
    const p = ports({ codex: 'throws' }, { claudeToken: () => none, copilotToken: () => noCopilot })
    expect(await run(p)).toMatchObject({ none: 'unreadable' })
    expect(await Effect.runPromise(usableDiscussAgents(p))).toMatchObject({ usable: [], unreadable: true })
  })

  it('is not a failed read when every runtime says no', async () => {
    const found = await Effect.runPromise(usableDiscussAgents(ports({ 'claude-code': 'signed-out' })))
    expect(found).toMatchObject({ usable: [], unreadable: false })
  })

  it('reads the host check it is handed: a host that cannot sandbox offers claude-code and never codex', async () => {
    const make = (sandboxed: boolean) =>
      ports({ 'claude-code': 'signed-in', codex: 'signed-in' }, { sandboxed, claudeToken: () => none })
    const cannot = await Effect.runPromise(discussAgentsOf({ answer: Effect.die('no srt') }, make))
    expect(cannot.usable).toEqual(['claude-code'])
    // The discussion's own rule, over the same host and credentials, picks the same runtime.
    expect(await run(make(false))).toEqual({ agent: 'claude-code' })
    const can = await Effect.runPromise(discussAgentsOf({ answer: Effect.void }, make))
    expect(can.usable).toEqual(['codex'])
  })
})
