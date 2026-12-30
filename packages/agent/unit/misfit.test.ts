/** Ending a Claude Code call at the first answer that does not fit (#1994). */
import type { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ACT_SCHEMA } from '../../verify/src/run.ts'
import { claudeCodeRun } from '../src/claude-code.ts'
import type { RunRequest } from '../src/runtime.ts'
import { fits, repair, trimKeys } from '../src/schema-fit.ts'

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return {
    ...real,
    readFileSync: ((path: unknown, ...rest: unknown[]) =>
      path === '/wiring/settings.json'
        ? '{}'
        : (real.readFileSync as (...a: unknown[]) => unknown)(path, ...rest)) as typeof real.readFileSync,
  }
})

const PID = 4242
const SCHEMA = {
  type: 'object',
  properties: {
    claims: { type: 'array', items: { type: 'string' } },
    doubts: {
      type: 'array',
      items: {
        type: 'object',
        properties: { nearest_words: { type: 'string' } },
        required: ['nearest_words'],
        additionalProperties: false,
      },
    },
  },
  required: ['claims', 'doubts'],
}

const call = (input: unknown) =>
  JSON.stringify({
    type: 'assistant',
    message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_01PP', name: 'StructuredOutput', input }] },
    parent_tool_use_id: null,
  })
const refusal = JSON.stringify({
  type: 'user',
  message: {
    role: 'user',
    content: [
      {
        type: 'tool_result',
        tool_use_id: 'toolu_01PP',
        is_error: true,
        content: "Output does not match required schema: /doubts/0: must have required property 'nearest_words'",
      },
    ],
  },
  parent_tool_use_id: null,
})
const receipt = JSON.stringify({
  type: 'result',
  subtype: 'success',
  is_error: false,
  result: 'ok',
  total_cost_usd: 0.03,
  num_turns: 1,
})

const stubChild = () =>
  Object.assign(new EventEmitter(), {
    pid: PID,
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    kill: vi.fn(),
  })

const request = (over: Partial<RunRequest> = {}): RunRequest => ({
  runId: 'r1',
  cwd: '/tmp',
  prompt: 'p',
  settingsPath: '/wiring/settings.json',
  env: {},
  limits: { wallMs: 60_000 },
  outputSchema: SCHEMA,
  ...over,
})

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

const run = async (over: Partial<RunRequest>, lines: string[], after: 'gone' | 'receipt') => {
  const child = stubChild()
  const signals: Array<NodeJS.Signals | 0> = []
  let gone = false
  const promise = Effect.runPromise(
    claudeCodeRun(
      {
        spawn: (() => child) as unknown as typeof spawn,
        signal: (_pid, sig) => {
          signals.push(sig)
          if (gone) throw Object.assign(new Error('no such process'), { code: 'ESRCH' })
        },
      },
      request(over),
    ),
  )
  await vi.advanceTimersByTimeAsync(10)
  for (const l of lines) child.stdout.write(`${l}\n`)
  await vi.advanceTimersByTimeAsync(10)
  if (after === 'gone') {
    gone = true
  } else {
    child.stdout.write(`${receipt}\n`)
    child.emit('close', 0)
  }
  await vi.advanceTimersByTimeAsync(1_000)
  return { outcome: await promise, signals }
}

describe('a refused answer', () => {
  const lines = [call({ claims: [], doubts: [{ ' nearest_words': 'stand out' }] }), refusal]

  it('ends the group and fails with no cost when asked to end', async () => {
    const { outcome, signals } = await run({ onMisfit: 'end' }, lines, 'gone')
    expect(signals[0]).toBe('SIGTERM')
    expect(outcome.failure?.kind).toBe('no-structured-answer')
    expect(outcome.failure?.detail).toContain('nearest_words')
    expect(outcome.costUsd).toBeNull()
  })

  it('repairs a name with a space when asked to', async () => {
    const { outcome, signals } = await run({ onMisfit: 'repair' }, lines, 'gone')
    expect(signals[0]).toBe('SIGTERM')
    expect(outcome.failure).toBeNull()
    expect(outcome.structured).toEqual({ claims: [], doubts: [{ nearest_words: 'stand out' }] })
    expect(outcome.costUsd).toBeNull()
  })

  it('fails when the repair would not fit', async () => {
    const bad = [call({ doubts: [{ ' nearest_words': 'x' }] }), refusal]
    const { outcome } = await run({ onMisfit: 'repair' }, bad, 'gone')
    expect(outcome.failure?.kind).toBe('no-structured-answer')
  })

  it('fails when the input is not JSON', async () => {
    const { outcome } = await run({ onMisfit: 'repair' }, [call('{broken'), refusal], 'gone')
    expect(outcome.failure?.kind).toBe('no-structured-answer')
  })

  it('runs on to its receipt without onMisfit', async () => {
    const { outcome, signals } = await run({}, lines, 'receipt')
    expect(signals).toEqual([])
    expect(outcome.costUsd).toBe(0.03)
    expect(outcome.failure).toBeNull()
  })

  it('ignores an error for another call', async () => {
    const other = refusal.replace('toolu_01PP', 'toolu_other')
    const { signals } = await run({ onMisfit: 'end' }, [call({}), other], 'receipt')
    expect(signals).toEqual([])
  })
})

describe('schema-fit', () => {
  it('trims at every depth and says when two keys become one', () => {
    expect(trimKeys({ a: [{ ' b': 1 }] })).toEqual({ value: { a: [{ b: 1 }] }, changed: true, collided: false })
    expect(trimKeys({ a: 1, ' a': 2 }).collided).toBe(true)
  })

  it('does not repair two keys that would become one', () => {
    expect(repair({ claims: [], doubts: [], ' claims': [] }, SCHEMA).repaired).toBe(false)
  })

  it('does not repair a missing required key', () => {
    expect(repair({ ' claims': [] }, SCHEMA).repaired).toBe(false)
  })

  it('does not repair a value of the wrong type', () => {
    expect(repair({ ' claims': 'x', doubts: [] }, SCHEMA).repaired).toBe(false)
  })

  it('does not repair against a schema with a keyword it does not know', () => {
    const schema = { type: 'object', properties: { a: { type: 'string', minLength: 1 } } }
    expect(fits({ a: 'x' }, schema)).toBe('unknown-keyword')
    expect(repair({ ' a': 'x' }, schema).repaired).toBe(false)
  })

  it('does not repair input that is not an object', () => {
    expect(repair('{broken', SCHEMA).repaired).toBe(false)
    expect(repair(undefined, SCHEMA).repaired).toBe(false)
  })

  it('repairs an answer to ACT_SCHEMA, and a null ref stays valid', () => {
    const r = repair({ ' action': 'click', ref: null, reason: 'x' }, ACT_SCHEMA)
    expect(r).toEqual({ repaired: true, value: { action: 'click', ref: null, reason: 'x' } })
  })
})

describe('schema-fit, reviewer cases', () => {
  it('keeps a __proto__ key as data and detects its collision', () => {
    const t = trimKeys(JSON.parse('{" a":1,"__proto__":{"injected":true}}'))
    expect(Object.keys(t.value as object)).toEqual(['a', '__proto__'])
    expect(Object.getPrototypeOf(t.value)).toBe(Object.prototype)
    expect(trimKeys(JSON.parse('{"__proto__":1," __proto__":2}')).collided).toBe(true)
    const schema = {
      type: 'object',
      properties: { a: { type: 'integer' } },
      required: ['a'],
      additionalProperties: false,
    }
    expect(repair(JSON.parse('{" a":1,"__proto__":{"injected":true}}'), schema).repaired).toBe(false)
  })

  it('reads every sub-schema for unknown keywords, whatever the answer holds', () => {
    const schema = {
      type: 'object',
      properties: { a: { type: 'array', items: { type: 'string', minLength: 1 } } },
      required: ['a'],
    }
    expect(fits({ a: [] }, schema)).toBe('unknown-keyword')
    expect(repair({ ' a': [] }, schema).repaired).toBe(false)
    expect(fits({}, { properties: { b: { pattern: 'x' } } })).toBe('unknown-keyword')
    expect(fits({}, { additionalProperties: { pattern: 'x' } })).toBe('unknown-keyword')
  })

  it('compares enum values by structure, not key order', () => {
    expect(repair({ ' b': 2, a: 1 }, { type: 'object', enum: [{ a: 1, b: 2 }] }).repaired).toBe(true)
  })
})
