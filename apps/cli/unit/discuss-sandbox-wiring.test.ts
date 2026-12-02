/**
 * #1614, through `answerDiscussion` itself: what the production code hands a runtime, and what it records when a
 * sandbox is refused. Only the edges are replaced (filesystem, run log, project, mirror, runtime, store), so
 * removing the production `sandbox` callback, the fallback log line or the refusal's record turns a test red.
 *
 * The stand-in runtime behaves as the real ones do for a `refused` decision: a `crash` that names the reason,
 * before anything is spawned (`codex-sandbox.ts`, `copilot-sandbox.ts`).
 */
import type { PassSandbox } from '@lingtai/conductor'
import { chatStream } from '@lingtai/domain'
import { DISCUSS_DEFAULTS } from '@lingtai/recipe'
import { mirrorPathFor } from '@lingtai/repo'
import { Effect } from 'effect'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const world = vi.hoisted(() => ({
  agent: 'claude-code',
  pass: null as unknown,
  requests: [] as { sandbox?: { decision: { kind: string; why?: string }; read: string[]; mirror: string } }[],
  toolsAsked: [] as unknown[],
  store: null as unknown as import('@lingtai/event-store').EventStore,
}))

vi.mock('node:fs/promises', async (importActual) => ({
  ...(await importActual<typeof import('node:fs/promises')>()),
  mkdir: async () => undefined,
  rm: async () => undefined,
  writeFile: async () => undefined,
  utimes: async () => undefined,
}))
vi.mock('@lingtai/agent', async (importActual) => {
  const { Effect: E } = await import('effect')
  const outcome = { exitCode: 0, turns: 1, durationMs: 1, costUsd: null, sessionId: '' }
  return {
    ...(await importActual<typeof import('@lingtai/agent')>()),
    openRunLogEffect: () => E.succeed({ note: () => {}, close: () => E.void }),
    createRuntime: (_id: string, options: { tools?: unknown }) => {
      world.toolsAsked.push(options.tools)
      return {
        capabilities: {},
        run: (request: (typeof world.requests)[number]) =>
          E.sync(() => {
            world.requests.push(request)
            const decision = request.sandbox?.decision
            return decision?.kind === 'refused'
              ? {
                  ...outcome,
                  failure: { kind: 'crash', detail: `sandbox required and unavailable on this host: ${decision.why}` },
                  text: null,
                }
              : { ...outcome, failure: null, text: 'no answer worth parsing' }
          }),
      }
    },
  }
})
vi.mock('@lingtai/conductor', async (importActual) => {
  const actual = await importActual<typeof import('@lingtai/conductor')>()
  return {
    ...actual,
    decidePassSandbox: (...args: Parameters<typeof actual.decidePassSandbox>) =>
      world.pass === null ? actual.decidePassSandbox(...args) : Effect.succeed(world.pass as PassSandbox),
  }
})
vi.mock('@lingtai/project', async (importActual) => ({
  ...(await importActual<typeof import('@lingtai/project')>()),
  readProjectEffect: () => Effect.succeed({} as never),
}))
vi.mock('@lingtai/conductor/projects', async (importActual) => ({
  ...(await importActual<typeof import('@lingtai/conductor/projects')>()),
  currentRecipe: async () => ({ recipe: { discuss: { ...DISCUSS_DEFAULTS, agent: world.agent } } }),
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

import type { DiscussionRequest } from '@lingtai/domain'
import { stateDir } from '@lingtai/env'

import { answerDiscussion } from '../src/discuss.ts'

const sandboxed: PassSandbox = { decision: { kind: 'sandboxed', project_additions: {} as never }, service: undefined }
const cannot: PassSandbox = {
  decision: { kind: 'unsandboxed', reason: 'degraded', why: 'no bwrap on this host' },
  service: undefined,
}

const ask = async (agent: string, pass: PassSandbox) => {
  world.agent = agent
  world.pass = pass
  world.requests.length = 0
  world.toolsAsked.length = 0
  const request: DiscussionRequest = {
    chatId: crypto.randomUUID(),
    ticketId: 'ticket-lingtai-1',
    attempt: null,
    question: 'why?',
    by: 'human:test',
  }
  const lines: string[] = []
  await Effect.runPromise(answerDiscussion(request, (line) => lines.push(line)))
  const events = await world.store.read(chatStream(request.chatId))
  const answered = events.find((e) => e.type === 'DiscussionAnswered')
  return { lines, answered: answered?.data as { failure: string | null } | undefined }
}

beforeEach(() => {
  world.pass = null
})

describe('answerDiscussion and the sandbox', () => {
  it.each(['claude-code', 'codex', 'copilot'])(
    'hands %s a sandboxed request, tools: discussion, and the mirror as read-only',
    async (agent) => {
      await ask(agent, sandboxed)
      expect(world.toolsAsked.every((t) => t === 'discussion')).toBe(true)
      expect(world.requests.length).toBeGreaterThan(0)
      for (const request of world.requests) {
        expect(request.sandbox?.decision.kind).toBe('sandboxed')
        expect(request.sandbox?.mirror).toBe(mirrorPathFor('lingtai', stateDir()))
        expect(request.sandbox?.read).toContain(request.sandbox?.mirror)
      }
    },
  )

  it('runs claude-code unwrapped where the host cannot, and the run log says why', async () => {
    const { lines } = await ask('claude-code', cannot)
    expect(world.requests.length).toBeGreaterThan(0)
    expect(world.requests.every((r) => r.sandbox === undefined)).toBe(true)
    expect(lines).toContain('discussion runs unsandboxed: no bwrap on this host; tools: none is its boundary')
  })

  it.each(['codex', 'copilot'])(
    'refuses %s by name where the host cannot, and records the answer as failed with the reason',
    async (agent) => {
      const { answered, lines } = await ask(agent, cannot)
      expect(world.requests.length).toBeGreaterThan(0)
      expect(world.requests.every((r) => r.sandbox?.decision.kind === 'refused')).toBe(true)
      expect(answered?.failure).toContain('sandbox required and unavailable on this host: no bwrap on this host')
      expect(lines.some((l) => l.includes('unsandboxed'))).toBe(false)
    },
  )
})
