/**
 * The ACP runtime, against a scripted agent that speaks newline-delimited JSON-RPC
 * over in-memory streams — no real `copilot`, no process, no socket (0060 §1).
 * `spawn`, the hook socket and the group signal are the three things injected.
 */
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

import { parseImplementOutcome } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { ACP_PROFILES, COPILOT_PROFILE } from '../src/acp-session.ts'
import {
  acpFailure,
  acpRun,
  COPILOT_CAPABILITIES,
  createToolLedger,
  withReplyShape,
  type AcpOptions,
} from '../src/acp.ts'
import { classifyAcpSession } from '../src/auth.ts'
import { missingToFailClosed, type RunRequest } from '../src/runtime.ts'

type Json = Record<string, any>

/** One scripted agent: what it was sent, and a way to say things to the client. */
interface Agent {
  received: Json[]
  notify(method: string, params: unknown): void
  /** Asks the client something and resolves with its answer. */
  ask(method: string, params: unknown): Promise<Json>
  respond(id: unknown, result: unknown): void
  fail(id: unknown, code: number, message: string): void
}

type Handler = (message: Json, agent: Agent) => boolean | void

function fakeAgent(handler: Handler) {
  const child = new EventEmitter() as EventEmitter & {
    stdin: PassThrough
    stdout: PassThrough
    stderr: PassThrough
    pid: number
  }
  child.stdin = new PassThrough()
  child.stdout = new PassThrough()
  child.stderr = new PassThrough()
  child.pid = 4242
  const waiting = new Map<number, (answer: Json) => void>()
  let nextId = 1000
  const write = (message: unknown) =>
    child.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...(message as object) })}\n`)
  const agent: Agent = {
    received: [],
    notify: (method, params) => write({ method, params }),
    ask: (method, params) =>
      new Promise((resolve) => {
        const id = nextId++
        waiting.set(id, resolve)
        write({ id, method, params })
      }),
    respond: (id, result) => write({ id, result }),
    fail: (id, code, message) => write({ id, error: { code, message } }),
  }
  let buffer = ''
  child.stdin.on('data', (chunk: Buffer) => {
    buffer += chunk.toString('utf8')
    for (let nl = buffer.indexOf('\n'); nl !== -1; nl = buffer.indexOf('\n')) {
      const line = buffer.slice(0, nl)
      buffer = buffer.slice(nl + 1)
      if (line.trim() === '') continue
      const message = JSON.parse(line) as Json
      if (message['method'] === undefined && waiting.has(message['id'])) {
        waiting.get(message['id'])!(message)
        continue
      }
      agent.received.push(message)
      if (handler(message, agent) === true) continue
      if (message['method'] === 'initialize')
        agent.respond(message['id'], { protocolVersion: 1, agentCapabilities: {} })
      else if (message['method'] === 'session/new') agent.respond(message['id'], { sessionId: 's1' })
      else if (message['method'] === 'session/set_model') agent.respond(message['id'], {})
    }
  })
  return { child, agent }
}

interface Harness {
  options: AcpOptions
  hook: { events: string[]; payloads: Json[] }
  signals: string[]
  agent: Agent
  child: ReturnType<typeof fakeAgent>['child']
  request(overrides?: Partial<RunRequest>): RunRequest
}

function harness(handler: Handler, hookFails = false): Harness {
  const { child, agent } = fakeAgent(handler)
  const hook = { events: [] as string[], payloads: [] as Json[] }
  const signals: string[] = []
  const options: AcpOptions = {
    binary: 'copilot',
    spawn: (() => child as unknown as ChildProcess) as AcpOptions['spawn'] & object,
    hook: (_socket, _runId, payload) => {
      hook.payloads.push(payload as Json)
      hook.events.push(`hook:${(payload as Json)['hook_event_name']}`)
      return hookFails ? Promise.reject(new Error('ENOENT')) : Promise.resolve({ allow: true })
    },
    signalGroup: (_child, signal) => {
      signals.push(signal)
    },
    cancelWaitMs: 20,
    killWaitMs: 20,
  }
  const log: string[] = []
  return {
    options,
    hook,
    signals,
    agent,
    child,
    request: (overrides = {}) =>
      ({
        runId: 'r1',
        cwd: '/work/tree',
        prompt: 'do the thing',
        settingsPath: '/x/settings.json',
        env: { LINGTAI_HOOK_SOCKET: '/tmp/hook.sock', LINGTAI_HOOK_RUN_ID: 'r1' },
        limits: { wallMs: 5_000 },
        log: { note: (label: string, detail?: string) => void log.push(`${label}: ${detail ?? ''}`) },
        ...overrides,
      }) as RunRequest,
  }
}

const run = (h: Harness, request: RunRequest = h.request()) => Effect.runPromise(acpRun(h.options, request))

/** The whole of a good turn: a permission, an edit, a read, some words. */
const goodTurn: Handler = (message, agent) => {
  if (message['method'] !== 'session/prompt') return
  const sessionId = message['params']['sessionId']
  const update = (u: unknown) => agent.notify('session/update', { sessionId, update: u })
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hel' }, messageId: 'm1' })
  update({
    sessionUpdate: 'tool_call',
    toolCallId: 't1',
    title: 'Edit a.ts',
    kind: 'edit',
    status: 'pending',
    locations: [{ path: '/work/tree/a.ts' }],
  })
  void agent
    .ask('session/request_permission', {
      sessionId,
      toolCall: { toolCallId: 't1', title: 'Edit a.ts' },
      options: [
        { optionId: 'no', name: 'Reject', kind: 'reject_once' },
        { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
      ],
    })
    .then((answer) => {
      agent.received.push({ answered: answer['result'] })
      update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' })
      update({
        sessionUpdate: 'tool_call',
        toolCallId: 't2',
        title: 'Read b.ts',
        kind: 'read',
        status: 'completed',
        rawInput: { path: '/work/tree/b.ts' },
      })
      update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'lo' }, messageId: 'm1' })
      agent.respond(message['id'], { stopReason: 'end_turn' })
    })
  return true
}

describe('a run that succeeds', () => {
  it('answers a permission request allow-once, records the edit, and sends UserPromptSubmit before the prompt', async () => {
    const h = harness((message, agent) => {
      if (message['method'] === 'session/prompt') h.hook.events.push('session/prompt')
      return goodTurn(message, agent)
    })
    const outcome = await run(h)

    expect(outcome.failure).toBeNull()
    expect(outcome.text).toBe('hello')
    expect(outcome.turns).toBe(2)
    expect(outcome.costUsd).toBeNull()
    expect(outcome.sessionId).toBe('s1')

    // *Allow once*, never the reject that was listed first.
    expect(h.agent.received.find((m) => m['answered'])?.['answered']).toEqual({
      outcome: { outcome: 'selected', optionId: 'yes' },
    })

    // UserPromptSubmit precedes session/prompt; the edit is recorded the way Claude Code's `Edit` is.
    expect(h.hook.events.indexOf('hook:UserPromptSubmit')).toBeLessThan(h.hook.events.indexOf('session/prompt'))
    const edit = h.hook.payloads.find((p) => p['tool_name'] === 'Edit')
    expect(edit).toMatchObject({
      hook_event_name: 'PostToolUse',
      tool_input: { file_path: '/work/tree/a.ts' },
    })
    // A read is traced under a name the server's mutation map does not match.
    expect(h.hook.payloads.find((p) => p['tool_name'] === 'acp:read')).toBeDefined()
    expect(h.signals).toEqual(['SIGKILL'])
  })

  it('notes each permission in the run log', async () => {
    const notes: string[] = []
    const h = harness(goodTurn)
    const request = h.request({ log: { note: (l: string, d?: string) => void notes.push(`${l}: ${d}`) } })
    await run(h, request)
    expect(notes).toContain('permission: asked Edit a.ts: allowed')
  })

  it('asks for the output schema in the prompt, to the agent and the hook alike, and only when one is set', async () => {
    const schema = { type: 'object', properties: { findings: { type: 'array' } } }
    const withSchema = harness(goodTurn)
    await run(withSchema, withSchema.request({ outputSchema: schema }))
    const sent = withSchema.agent.received.find((m) => m['method'] === 'session/prompt')?.['params'].prompt[0].text
    expect(sent).toBe(withReplyShape('do the thing', schema))
    expect(sent).toContain('## How to reply')
    expect(sent).toContain(JSON.stringify(schema, null, 1))
    expect(withSchema.hook.payloads.find((p) => p['hook_event_name'] === 'UserPromptSubmit')?.['prompt']).toBe(sent)
    const plain = harness(goodTurn)
    await run(plain)
    expect(plain.agent.received.find((m) => m['method'] === 'session/prompt')?.['params'].prompt[0].text).toBe(
      'do the thing',
    )
    expect(plain.hook.payloads.find((p) => p['hook_event_name'] === 'UserPromptSubmit')?.['prompt']).toBe(
      'do the thing',
    )
  })

  it('sends the model as session/set_model, and nothing when none is set', async () => {
    const withModel = harness(goodTurn)
    expect((await run(withModel, withModel.request({ model: 'gpt-x' }))).failure).toBeNull()
    expect(withModel.agent.received.find((m) => m['method'] === 'session/set_model')?.['params']).toEqual({
      sessionId: 's1',
      modelId: 'gpt-x',
    })
    const without = harness(goodTurn)
    await run(without)
    expect(without.agent.received.some((m) => m['method'] === 'session/set_model')).toBe(false)
  })
})

describe('the outcomes', () => {
  it('-32000 from session/new is never-started, naming copilot login', async () => {
    const h = harness((message, agent) => {
      if (message['method'] !== 'session/new') return
      agent.fail(message['id'], -32000, 'Authentication required')
      return true
    })
    const outcome = await run(h)
    expect(outcome.failure?.kind).toBe('never-started')
    expect(outcome.failure?.detail).toContain('copilot login')
    expect(h.hook.events).toEqual([])
  })

  it('an end_turn whose reply is the failed-turn sentence is a crash with that text', async () => {
    const h = harness((message, agent) => {
      if (message['method'] !== 'session/prompt') return
      agent.notify('session/update', {
        sessionId: 's1',
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: 'Error: Execution failed: Model "gpt-5" is not available.' },
        },
      })
      agent.respond(message['id'], { stopReason: 'end_turn' })
      return true
    })
    const outcome = await run(h)
    expect(outcome.failure).toEqual({
      kind: 'crash',
      detail: 'Error: Execution failed: Model "gpt-5" is not available.',
    })
  })

  it('past the wall: cancel, then SIGTERM, then SIGKILL to the group, and a timeout', async () => {
    const h = harness((message) => {
      if (message['method'] === 'session/prompt') return true // never answered
      return undefined
    })
    const outcome = await run(h, h.request({ limits: { wallMs: 30 } }))
    expect(outcome.failure?.kind).toBe('timeout')
    expect(h.agent.received.some((m) => m['method'] === 'session/cancel')).toBe(true)
    expect(h.signals).toEqual(['SIGTERM', 'SIGKILL'])
  })

  it('a cancelled turn that answers in time is a timeout too, and the group is still ended', async () => {
    const h = harness((message, agent) => {
      if (message['method'] === 'session/prompt') {
        h.child.on('cancel', () => agent.respond(message['id'], { stopReason: 'cancelled' }))
        return true
      }
      if (message['method'] === 'session/cancel') h.child.emit('cancel')
      return undefined
    })
    const outcome = await run(h, h.request({ limits: { wallMs: 30 } }))
    expect(outcome.failure?.kind).toBe('timeout')
    expect(h.signals.at(-1)).toBe('SIGKILL')
  })

  it('a process that exits before the turn ends is a crash carrying its stderr', async () => {
    const h = harness((message) => {
      if (message['method'] !== 'session/prompt') return
      h.child.stderr.write('boom: out of file descriptors\n')
      setTimeout(() => h.child.emit('exit', 1, null), 5)
      return true
    })
    const outcome = await run(h)
    expect(outcome.failure?.kind).toBe('crash')
    expect(outcome.failure?.detail).toContain('boom: out of file descriptors')
  })

  it('a missing hook wiring is a crash and spawns nothing', async () => {
    const h = harness(goodTurn)
    const outcome = await run(h, h.request({ env: {} }))
    expect(outcome.failure?.kind).toBe('crash')
    expect(h.agent.received).toEqual([])
  })
})

describe('an unreachable hook socket', () => {
  it('means session/prompt is never sent, and the run is a crash naming the socket', async () => {
    const h = harness(goodTurn, true)
    const outcome = await run(h)
    expect(outcome.failure?.kind).toBe('crash')
    expect(outcome.failure?.detail).toContain('/tmp/hook.sock')
    expect(h.agent.received.some((m) => m['method'] === 'session/prompt')).toBe(false)
    expect(h.signals).toContain('SIGKILL')
  })
})

describe('a run whose record or protocol failed is not a success', () => {
  it('a PostToolUse the socket cannot take is a crash, though the turn ended end_turn', async () => {
    const h = harness(goodTurn)
    const base = h.options.hook!
    h.options.hook = (socket, runId, payload) =>
      (payload as Json)['hook_event_name'] === 'PostToolUse'
        ? Promise.reject(new Error('EPIPE'))
        : base(socket, runId, payload)
    const outcome = await run(h)
    expect(outcome.failure?.kind).toBe('crash')
    expect(outcome.failure?.detail).toContain('record is incomplete')
  })

  it('a refused PostToolUse is a crash too', async () => {
    const h = harness(goodTurn)
    h.options.hook = (_s, _r, payload) =>
      Promise.resolve(
        (payload as Json)['hook_event_name'] === 'PostToolUse' ? { allow: false, reason: 'no' } : { allow: true },
      )
    expect((await run(h)).failure?.kind).toBe('crash')
  })

  it('a session/update the schema rejects (numeric toolCallId) is a crash', async () => {
    const h = harness((message, agent) => {
      if (message['method'] !== 'session/prompt') return
      agent.notify('session/update', {
        sessionId: 's1',
        update: { sessionUpdate: 'tool_call', toolCallId: 7, title: 'x', kind: 'read' },
      })
      agent.respond(message['id'], { stopReason: 'end_turn' })
      return true
    })
    const outcome = await run(h)
    expect(outcome.failure?.kind).toBe('crash')
    expect(outcome.failure?.detail).toContain('toolCallId')
  })

  it('a tool_call with no title, which the SDK rejects, is a crash though the turn ended', async () => {
    const h = harness((message, agent) => {
      if (message['method'] !== 'session/prompt') return
      agent.notify('session/update', {
        sessionId: 's1',
        update: {
          sessionUpdate: 'tool_call',
          toolCallId: 'e1',
          kind: 'edit',
          status: 'completed',
          locations: [{ path: '/a' }],
        },
      })
      agent.respond(message['id'], { stopReason: 'end_turn' })
      return true
    })
    const outcome = await run(h)
    expect(outcome.failure?.kind).toBe('crash')
    expect(outcome.failure?.detail).toContain('title')
  })

  it('a wall reached while session/new is pending cancels the session and never prompts', async () => {
    const h = harness((message, agent) => {
      if (message['method'] !== 'session/new') return
      setTimeout(() => agent.respond(message['id'], { sessionId: 's1' }), 60)
      return true
    })
    const outcome = await run(h, h.request({ limits: { wallMs: 20 } }))
    expect(outcome.failure?.kind).toBe('timeout')
    expect(h.agent.received.some((m) => m['method'] === 'session/prompt')).toBe(false)
    expect(h.hook.events).toEqual([])
  })
})

describe('the tool ledger', () => {
  it('records an edit once, when it completes, from the location or the raw input', () => {
    const ledger = createToolLedger()
    expect(
      ledger.apply({
        toolCallId: 'a',
        kind: 'edit',
        title: 'Edit',
        status: 'pending',
        rawInput: { file_path: '/x/a' },
      }),
    ).toBeNull()
    const done = ledger.apply({ toolCallId: 'a', status: 'completed' })
    expect(done).toMatchObject({ tool_name: 'Edit', tool_input: { file_path: '/x/a' } })
    expect(ledger.apply({ toolCallId: 'a', status: 'completed' })).toBeNull()
  })

  it('never records a failed edit, or one with no path, as a touched file', () => {
    const ledger = createToolLedger()
    expect(
      ledger.apply({ toolCallId: 'f', kind: 'edit', status: 'failed', locations: [{ path: '/x/f' }] })?.['tool_name'],
    ).toBe('acp:edit')
    expect(ledger.apply({ toolCallId: 'n', kind: 'edit', title: 'Edit', status: 'completed' })?.['tool_name']).toBe(
      'acp:edit',
    )
  })

  it('reports a call that never finished', () => {
    const ledger = createToolLedger()
    ledger.apply({ toolCallId: 'u', kind: 'execute', title: 'npm test', status: 'in_progress' })
    expect(ledger.unfinished()).toEqual(['npm test'])
  })
})

describe('acpFailure', () => {
  it('reads the profile’s failed-turn sentence, and a missing stopReason', () => {
    expect(acpFailure(COPILOT_PROFILE, { stopReason: 'end_turn', text: 'done.' })).toBeNull()
    expect(acpFailure(COPILOT_PROFILE, { stopReason: 'end_turn', text: 'Error: Execution failed: nope' })?.kind).toBe(
      'crash',
    )
    expect(acpFailure(COPILOT_PROFILE, { stopReason: undefined, text: 'done.' })?.kind).toBe('crash')
    expect(acpFailure(COPILOT_PROFILE, { stopReason: 'refusal', text: '' })?.kind).toBe('crash')
  })
})

describe('what copilot declares', () => {
  it('can fail closed, takes no schema, and enforces the wall and turns', () => {
    expect(COPILOT_CAPABILITIES).toMatchObject({
      id: 'copilot',
      hooks: [],
      acceptsOutputSchema: false,
      canFailClosed: true,
      canRewriteToolCall: false,
      enforces: ['wall', 'turns'],
    })
    expect(missingToFailClosed(COPILOT_CAPABILITIES)).toEqual([])
  })

  it('answers sign-in from whether a session opened', () => {
    expect(classifyAcpSession(COPILOT_PROFILE, { kind: 'opened' }).state).toBe('signed-in')
    const out = classifyAcpSession(COPILOT_PROFILE, { kind: 'auth-required' })
    expect(out.state).toBe('signed-out')
    expect(out.detail).toContain('copilot login')
  })
})

describe("usage, by the agent's own meaning", () => {
  const evidence = {
    inputTokens: 105816,
    outputTokens: 794,
    totalTokens: 106610,
    thoughtTokens: 215,
    cachedReadTokens: 89854,
    cachedWriteTokens: 15941,
  }

  it('copilot: fresh is input less both cache figures; no reasoning, no model', () => {
    expect(COPILOT_PROFILE.tokens(evidence)).toEqual({
      tokens: { fresh: 21, cacheRead: 89854, cacheWrite: 15941, output: 794 },
    })
    expect(ACP_PROFILES.copilot).toBe(COPILOT_PROFILE)
  })

  it('a missing or null field stays absent, and leaves fresh absent', () => {
    const { cachedWriteTokens: _w, ...noWrite } = evidence
    expect(COPILOT_PROFILE.tokens(noWrite).tokens).toEqual({ cacheRead: 89854, output: 794 })
    expect(COPILOT_PROFILE.tokens({ ...evidence, cachedReadTokens: null }).tokens).toEqual({
      cacheWrite: 15941,
      output: 794,
    })
  })

  it('a negative fresh is absent, and the three numbers are noted', () => {
    const result = COPILOT_PROFILE.tokens({ ...evidence, inputTokens: 100 })
    expect(result.tokens).toEqual({ cacheRead: 89854, cacheWrite: 15941, output: 794 })
    expect(result.note).toContain('100')
  })

  it('reaches the outcome through the SDK; no usage is []', async () => {
    const h = harness((message, agent) => {
      if (message['method'] !== 'session/prompt') return
      agent.respond(message['id'], { stopReason: 'end_turn', usage: evidence })
      return true
    })
    const outcome = await run(h)
    expect(outcome.usage).toEqual([{ tokens: { fresh: 21, cacheRead: 89854, cacheWrite: 15941, output: 794 } }])
    expect(outcome.costUsd).toBeNull()

    const bare = await run(harness(goodTurn))
    expect(bare.usage).toEqual([])
  })
})

describe('the turn limit', () => {
  const toolCalls =
    (n: number): Handler =>
    (message, agent) => {
      if (message['method'] !== 'session/prompt') return
      const sessionId = message['params']['sessionId']
      for (let i = 0; i < n; i++) {
        agent.notify('session/update', {
          sessionId,
          update: {
            sessionUpdate: 'tool_call',
            toolCallId: `t${i}`,
            title: `Read ${i}`,
            kind: 'read',
            status: 'pending',
          },
        })
      }
      return true
    }

  it('past turns tool calls ends out-of-turns with the group ended', async () => {
    const h = harness(toolCalls(3))
    const outcome = await run(h, h.request({ limits: { wallMs: 5_000, turns: 2 } }))
    expect(outcome.failure?.kind).toBe('out-of-turns')
    expect(outcome.turns).toBe(3)
    expect(h.agent.received.some((m) => m['method'] === 'session/cancel')).toBe(true)
    expect(h.signals).toEqual(['SIGTERM', 'SIGKILL'])
  })

  it('the wall arriving during the turn stop does not rename it', async () => {
    const h = harness(toolCalls(3))
    h.options.cancelWaitMs = 80
    const outcome = await run(h, h.request({ limits: { wallMs: 40, turns: 2 } }))
    expect(outcome.failure?.kind).toBe('out-of-turns')
  })

  it('no turns in the recipe is no limit', async () => {
    const h = harness((message, agent) => {
      const first = toolCalls(3)(message, agent)
      if (message['method'] === 'session/prompt')
        setTimeout(() => agent.respond(message['id'], { stopReason: 'end_turn' }), 20)
      return first
    })
    const outcome = await run(h)
    expect(outcome.failure?.kind).not.toBe('out-of-turns')
  })
})

/** A scripted turn made of the given steps: a chunk (with an optional id) or a tool call. */
type Step = { text: string; messageId?: string } | 'tool'
const saying =
  (steps: Step[]): Handler =>
  (message, agent) => {
    if (message['method'] !== 'session/prompt') return
    const sessionId = message['params']['sessionId']
    const update = (u: unknown) => agent.notify('session/update', { sessionId, update: u })
    steps.forEach((step, i) => {
      if (step === 'tool') {
        update({ sessionUpdate: 'tool_call', toolCallId: `t${i}`, title: 'Read', kind: 'read', status: 'completed' })
      } else {
        update({
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: step.text },
          ...(step.messageId === undefined ? {} : { messageId: step.messageId }),
        })
      }
    })
    agent.respond(message['id'], { stopReason: 'end_turn' })
    return true
  }
const textOf = async (steps: Step[]) => (await run(harness(saying(steps)))).text

describe('message boundaries in the run text', () => {
  it('a tool call between two id-less chunks starts a new paragraph, so a bare outcome is read', async () => {
    const text = await textOf([
      { text: 'All done, I will finish up my laptop assets.' },
      'tool',
      { text: '{"outcome":"Implemented"}' },
    ])
    expect(text).toBe('All done, I will finish up my laptop assets.\n\n{"outcome":"Implemented"}')
    expect(parseImplementOutcome(text)).toEqual({ declared: { _tag: 'Implemented' }, form: 'last-line' })
  })

  it('a tool call before a whole outcome fence leaves the fence on its own lines', async () => {
    const text = await textOf([
      { text: 'Now I will report the commit.' },
      'tool',
      { text: '```outcome\n{"outcome":"Implemented"}\n```' },
    ])
    expect(text).toContain('\n\n```outcome')
    expect(parseImplementOutcome(text)).toEqual({ declared: { _tag: 'Implemented' }, form: 'fence' })
  })

  it('different messageIds with no tool call between are separated', async () => {
    expect(
      await textOf([
        { text: 'one', messageId: 'm1' },
        { text: 'two', messageId: 'm2' },
      ]),
    ).toBe('one\n\ntwo')
  })

  it('the same messageId with a tool call between is not separated', async () => {
    expect(await textOf([{ text: 'hel', messageId: 'm1' }, 'tool', { text: 'lo', messageId: 'm1' }])).toBe('hello')
  })

  it('id-less chunks with no tool call between are one message', async () => {
    expect(await textOf([{ text: 'hel' }, { text: 'lo' }])).toBe('hello')
  })

  it('an empty chunk neither splits nor hides a boundary', async () => {
    expect(await textOf([{ text: 'a' }, 'tool', { text: '' }, { text: 'b' }])).toBe('a\n\nb')
  })

  it('tool calls before the first chunk, in a row, or around text add no leading or doubled separator', async () => {
    expect(await textOf(['tool', 'tool', { text: 'x' }])).toBe('x')
    expect(await textOf([{ text: 'a' }, 'tool', 'tool', { text: 'b' }])).toBe('a\n\nb')
    expect(await textOf([{ text: 'a' }, 'tool'])).toBe('a')
  })
})

describe('an id-less chunk breaks the id comparison', () => {
  it('m1, tool, id-less, m2: the id-less chunk and m2 stay one message', async () => {
    const text = await textOf([
      { text: 'narration', messageId: 'm1' },
      'tool',
      { text: '{"outcome":"Imple' },
      { text: 'mented"}', messageId: 'm2' },
    ])
    expect(text).toBe('narration\n\n{"outcome":"Implemented"}')
    expect(parseImplementOutcome(text)).toEqual({ declared: { _tag: 'Implemented' }, form: 'last-line' })
  })
})

describe('a discussion run (#1614)', () => {
  const discussion = (h: Harness): AcpOptions => ({ ...h.options, discussion: true })

  it('answers every permission request reject-once, calls no hook and needs no socket', async () => {
    const h = harness(goodTurn)
    const notes: string[] = []
    const request = h.request({
      env: {},
      log: { note: (l: string, d?: string) => void notes.push(`${l}: ${d}`) },
    })
    const outcome = await Effect.runPromise(acpRun(discussion(h), request))

    expect(outcome.failure).toBeNull()
    expect(outcome.text).toBe('hello')
    expect(h.agent.received.find((m) => m['answered'])?.['answered']).toEqual({
      outcome: { outcome: 'selected', optionId: 'no' },
    })
    expect(h.hook.payloads).toEqual([])
    expect(notes).toContain('permission: asked Edit a.ts: rejected')
  })

  it('answers cancelled when no reject option is offered', async () => {
    const h = harness((message, agent) => {
      if (message['method'] !== 'session/prompt') return
      const sessionId = message['params']['sessionId']
      void agent
        .ask('session/request_permission', {
          sessionId,
          toolCall: { toolCallId: 't1', title: 'Read' },
          options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }],
        })
        .then((answer) => {
          agent.received.push({ answered: answer['result'] })
          agent.respond(message['id'], { stopReason: 'end_turn' })
        })
      return true
    })
    await Effect.runPromise(acpRun(discussion(h), h.request({ env: {} })))
    expect(h.agent.received.find((m) => m['answered'])?.['answered']).toEqual({ outcome: { outcome: 'cancelled' } })
  })

  it('leaves an implement run as it was: allow-once, and no socket refuses', async () => {
    const h = harness(goodTurn)
    await run(h)
    expect(h.agent.received.find((m) => m['answered'])?.['answered']).toEqual({
      outcome: { outcome: 'selected', optionId: 'yes' },
    })
    const bare = harness(goodTurn)
    const outcome = await run(bare, bare.request({ env: {} }))
    expect(outcome.failure?.detail).toContain('refusing to run unrecorded')
  })
})
