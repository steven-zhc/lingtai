/**
 * #1105. A discussion never throws into the loop, and the run log is deleted on every exit.
 *
 * `answerDiscussion` reaches the filesystem, the mirror and the runtime; each is replaced here, so
 * what is under test is the order and the exits: an `ask` that dies is a crash the discussion
 * records, the log's `close('delete')` still runs, and the loop's port (`answerOutstandingQueued`
 * over it) does not fail.
 */
import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({ closed: [] as string[], store: null as unknown, runtimes: [] as string[] }))

vi.mock('node:fs/promises', async (importActual) => ({
  ...(await importActual<typeof import('node:fs/promises')>()),
  mkdir: async () => undefined,
  rm: async () => undefined,
  writeFile: async () => undefined,
  utimes: async () => undefined,
}))
vi.mock('@lingtai/agent', async (importActual) => {
  const { Effect: E } = await import('effect')
  return {
    ...(await importActual<typeof import('@lingtai/agent')>()),
    openRunLogEffect: () =>
      E.succeed({
        note: () => {},
        close: (how: string) =>
          E.sync(() => {
            world.closed.push(how)
          }),
      }),
    createRuntime: (agent: string) => {
      world.runtimes.push(agent)
      return {
        capabilities: {},
        run: () => E.die(new Error('boom')),
      }
    },
  }
})
vi.mock('@lingtai/project', async (importActual) => ({
  ...(await importActual<typeof import('@lingtai/project')>()),
  readProjectEffect: () => Effect.succeed(null),
}))
vi.mock('@lingtai/conductor/projects', async (importActual) => ({
  ...(await importActual<typeof import('@lingtai/conductor/projects')>()),
  currentRecipe: async () => {
    throw new Error('unreachable: no project is registered')
  },
}))
vi.mock('@lingtai/repo', async (importActual) => ({
  ...(await importActual<typeof import('@lingtai/repo')>()),
  refShaEffect: () => Effect.succeed(null),
  listAtEffect: () => Effect.succeed({ paths: [], truncated: false }),
  readAtEffect: () => Effect.succeed(null),
}))
vi.mock('@lingtai/event-store', async (importActual) => {
  const { createMemoryEventStore } = await import('@lingtai/event-store/memory')
  const eventStore = createMemoryEventStore()
  world.store = eventStore
  return { ...(await importActual<typeof import('@lingtai/event-store')>()), eventStore }
})

import type { AuthStatus } from '@lingtai/agent'
import { chatStream, type DiscussionRequest } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'
import type { SandboxApi } from '@lingtai/sandbox'
import { type FirstUsablePorts } from '@lingtai/setup'

import { answerDiscussion, answerOutstandingQueued } from '../src/discuss.ts'

/**
 * The sandbox decision this file tests: the host can sandbox, so `DISCUSSION_SANDBOX` decides `sandboxed`.
 * `undefined` as `answerDiscussion`'s service means the real host, so every call passes this instead.
 * `readHost` still runs: a relative or unset `HOME` or `TMPDIR` would still be read and refuse.
 */
const sandboxedHost = Effect.succeed<SandboxApi>({
  hostCanSandbox: Effect.void,
  wrap: () => Effect.succeed({ argv: ['/w'], env: {}, commandId: 'c' }),
  refusedConnections: () => Effect.succeed({ kind: 'unreadable', why: 'unused' } as never),
  policyOf: () => {
    throw new Error('unused')
  },
  fingerprintOf: () => 'fp',
})

const request = (): DiscussionRequest => ({
  chatId: crypto.randomUUID(),
  ticketId: 'ticket-lingtai-1',
  attempt: null,
  question: 'why?',
  by: 'human:test',
})

/** Claude Code is signed in with a token: what every case here ran on before an absent agent was resolved. */
const claudeUsable = (sandboxed: boolean): FirstUsablePorts => ({
  sandboxed,
  probe: () => Effect.succeed({ state: 'signed-in', loggedIn: true, detail: 'ok', method: null } as AuthStatus),
  claudeToken: () => ({ environment: false, file: true, usable: true }),
  copilotToken: () => ({ unreadable: 'unused' }),
})

describe('answerDiscussion', () => {
  it('deletes the run log and logs the crash once when the runtime dies', async () => {
    world.closed.length = 0
    const lines: string[] = []

    await Effect.runPromise(answerDiscussion(request(), (line) => lines.push(line), sandboxedHost, claudeUsable))

    expect(world.closed).toEqual(['delete'])
    expect(lines.filter((l) => l.includes('crash — boom'))).toHaveLength(1)
    expect(lines.some((l) => l.includes('did not answer'))).toBe(true)
    expect(lines.some((l) => l.includes('failed:'))).toBe(false)
  })

  it("does not fail the loop's port, and still deletes the log", async () => {
    world.closed.length = 0
    const req = request()
    const lines: string[] = []

    const out = await Effect.runPromise(
      answerOutstandingQueued({
        log: (line) => lines.push(line),
        control: () => Effect.succeed({ discussions: [req] } as never),
        answer: (r, l) => answerDiscussion(r, l, sandboxedHost, claudeUsable),
      }),
    )

    expect(out).toEqual({ answered: 1, heldBack: 0 })
    expect(world.closed).toEqual(['delete'])
  })
})

describe('answerDiscussion, an absent discuss.agent (#1615)', () => {
  const only =
    (id: 'claude-code' | 'codex' | 'copilot', probed: string[] = []) =>
    (sandboxed: boolean): FirstUsablePorts => ({
      sandboxed,
      probe: (probe) => {
        probed.push(probe)
        const signedIn = probe === id
        return Effect.succeed({
          state: signedIn ? 'signed-in' : 'signed-out',
          loggedIn: signedIn,
          detail: 'x',
          method: null,
        } as AuthStatus)
      },
      claudeToken: () => ({ environment: false, file: false, usable: false }),
      copilotToken: () => ({ environment: false, file: false, usable: false, classic: false }),
    })
  const eventsOf = async (chatId: string) =>
    (await (world.store as EventStore).read(chatStream(chatId))).map((e) => (e as unknown as { type: string }).type)

  it('with only Codex usable dispatches codex', async () => {
    world.runtimes.length = 0
    const lines: string[] = []
    await Effect.runPromise(answerDiscussion(request(), (l) => lines.push(l), sandboxedHost, only('codex')))
    expect(world.runtimes.length).toBeGreaterThan(0)
    expect(new Set(world.runtimes)).toEqual(new Set(['codex']))
    expect(lines.some((l) => l.includes('codex (first usable)'))).toBe(true)
  })

  it('with none usable records a failed answer naming the three commands and starts no run', async () => {
    world.runtimes.length = 0
    const req = request()
    await Effect.runPromise(answerDiscussion(req, () => {}, sandboxedHost, only('antigravity' as never)))
    expect(world.runtimes).toEqual([])
    const events = await eventsOf(req.chatId)
    expect(events).toEqual(['DiscussionAsked', 'DiscussionAnswered'])
    const answered = (await (world.store as EventStore).read(chatStream(req.chatId))).at(-1) as unknown as {
      payload?: { failure?: string }
      data?: { failure?: string }
    }
    const failure = answered.payload?.failure ?? answered.data?.failure
    expect(failure).toContain('lingtai token claude, codex login, or lingtai token copilot')
  })
})
