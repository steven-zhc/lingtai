import type { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

/**
 * The pure half of the Claude Code adapter: `usageFromModelUsage` (#316) and
 * `claudeClose` (#369).
 *
 * Everything that spawns a process is in `integration/claude-code.test.ts`,
 * which `pnpm test` does not run (see `unit/codex.test.ts`'s header for why).
 * Neither function needs a process: `usageFromModelUsage` reads the
 * `modelUsage` object a real receipt already carries, and `claudeClose` is
 * the close handler's decision, pulled out so a unit test can reach it.
 */
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { claudeClose, createClaudeCodeRuntime, spawnEnvFor, usageFromModelUsage } from '../src/claude-code.ts'
import type { RunOutcome } from '../src/runtime.ts'

describe('usageFromModelUsage', () => {
  it('is absent where the receipt carried no modelUsage at all', () => {
    // Never `[]` — an empty bill is a different fact from *this runtime did
    // not say*, and the difference is the whole of #198.
    expect(usageFromModelUsage(undefined)).toBeUndefined()
  })

  /**
   * A real receipt — `claude -p "reply ok" --model claude-sonnet-5
   * --output-format json` (claude-code 2.1.285, captured 2026-10-03; see
   * `doc/rate-card.md`'s note on its 2026-10-03 row for the full line).
   * Claude Code reports no reasoning count of its own, so `reasoning` is
   * never set here.
   */
  it("reads one entry per model, keyed by the receipt's own model id", () => {
    const usage = usageFromModelUsage({
      'claude-sonnet-5': {
        inputTokens: 2,
        outputTokens: 19,
        cacheReadInputTokens: 24352,
        cacheCreationInputTokens: 39338,
      },
    })
    expect(usage).toEqual([
      {
        model: 'claude-sonnet-5',
        tokens: { fresh: 2, output: 19, cacheRead: 24352, cacheWrite: 39338 },
      },
    ])
  })

  /**
   * **One entry per model billed, not one entry for the model the recipe
   * asked for.** A call that billed a second, smaller model would otherwise
   * have that model's tokens priced at the first model's rate.
   */
  it('keeps two billed models as two entries rather than reducing them together', () => {
    const usage = usageFromModelUsage({
      'claude-opus-5-5': { inputTokens: 2, outputTokens: 4 },
      'claude-haiku-4-5': { inputTokens: 100, outputTokens: 1 },
    })
    expect(usage).toHaveLength(2)
    expect(usage).toContainEqual({ model: 'claude-opus-5-5', tokens: { fresh: 2, output: 4 } })
    expect(usage).toContainEqual({ model: 'claude-haiku-4-5', tokens: { fresh: 100, output: 1 } })
  })

  it('leaves a field absent rather than zero where the entry never reported it', () => {
    const usage = usageFromModelUsage({ 'claude-sonnet-5': { inputTokens: 2 } })
    expect(usage).toEqual([{ model: 'claude-sonnet-5', tokens: { fresh: 2 } }])
  })

  /**
   * **A model key whose entry carries none of the four recognised fields is
   * dropped, not recorded as a present, all-zero bill.** `ClaudeModelUsage`'s
   * fields are all optional and hand-written, so a renamed or re-nested
   * receipt shape must not silently turn into `{model, tokens: {}}` — the
   * exact inversion `codexUsage`'s `hasTokens` guard refuses on the other
   * adapter.
   */
  it('drops a model entry whose tokens recognised none of the four fields', () => {
    expect(usageFromModelUsage({ 'claude-sonnet-5': {} })).toBeUndefined()
  })

  it('keeps a recognised entry and drops an unrecognised one from the same receipt', () => {
    const usage = usageFromModelUsage({
      'claude-sonnet-5': { inputTokens: 2 },
      'claude-haiku-4-5': {},
    })
    expect(usage).toEqual([{ model: 'claude-sonnet-5', tokens: { fresh: 2 } }])
  })
})

describe('claudeClose', () => {
  const closed = (over: Partial<{ exitCode: number | null; stderr: string; stdout: string }> = {}) => ({
    exitCode: 0,
    stderr: '',
    stdout: '',
    ...over,
  })

  it('answers null — no failure — on a clean result', () => {
    const parsed = { is_error: false, num_turns: 3, total_cost_usd: 0.1 }
    expect(claudeClose(parsed, closed({ exitCode: 0 }), { turns: 150 })).toBeNull()
  })

  it("is out-of-turns on error_max_turns, carrying the recipe's bound and the cost", () => {
    const parsed = { subtype: 'error_max_turns', is_error: true, num_turns: 300, total_cost_usd: 12.9 }
    const result = claudeClose(parsed, closed({ exitCode: 1 }), { turns: 150 })

    expect(result?.kind).toBe('out-of-turns')
    expect(result?.detail).toContain('300 turns')
    expect(result?.detail).toContain('150')
    expect(result?.detail).toContain('$12.90')
  })

  /**
   * **The one new case** (`#369`). Measured on the shipped bundle:
   * `error_max_structured_output_retries` used to fall through to
   * `neverStarted`'s three facts and land as `crash` — right by accident,
   * since `#89` moved `error_max_turns` off that same path for being the
   * wrong word rather than a wrong verdict. This is the runtime answering
   * `--json-schema` the way `error_max_turns` answers `--max-turns`.
   */
  it('is no-structured-answer on error_max_structured_output_retries, not crash', () => {
    const parsed = {
      subtype: 'error_max_structured_output_retries',
      is_error: true,
      num_turns: 3,
      total_cost_usd: 0.08,
    }
    const result = claudeClose(parsed, closed({ exitCode: 1 }), { turns: 40 })

    expect(result?.kind).toBe('no-structured-answer')
    expect(result?.detail).toContain('3 turns')
    expect(result?.detail).toContain('$0.08')
  })

  it('is still crash for an ordinary error subtype, and never-started for the zero-turn one', () => {
    const ordinary = claudeClose(
      { subtype: 'error_during_execution', is_error: true, num_turns: 12, total_cost_usd: 0.41 },
      closed({ exitCode: 1 }),
      { turns: 40 },
    )
    expect(ordinary?.kind).toBe('crash')

    const quota = claudeClose(
      { subtype: 'error_during_execution', is_error: true, num_turns: 0, total_cost_usd: 0 },
      closed({ exitCode: 1 }),
      { turns: 40 },
    )
    expect(quota?.kind).toBe('never-started')
  })

  it('is crash with no receipt at all, quoting whatever the process said', () => {
    const result = claudeClose(null, closed({ exitCode: 1, stderr: 'claude: command not found' }), {
      turns: 40,
    })

    expect(result?.kind).toBe('crash')
    expect(result?.detail).toContain('command not found')
  })
})

/**
 * `spawnEnvFor` — the one place `#492` sets
 * `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`, so no unit test needs a process to
 * pin it.
 */
describe('spawnEnvFor', () => {
  it('sets the variable when the request env is empty', () => {
    expect(spawnEnvFor({})).toEqual({ CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1' })
  })

  it("overrides a request env that said the variable was '0'", () => {
    expect(spawnEnvFor({ CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '0' })).toEqual({
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    })
  })

  it('passes every other key through unchanged', () => {
    expect(spawnEnvFor({ PATH: '/usr/bin', LINGTAI_RUN_ID: 'pass-1' })).toEqual({
      PATH: '/usr/bin',
      LINGTAI_RUN_ID: 'pass-1',
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    })
  })

  it("adds exactly one key — the input's own keys plus this one", () => {
    const input = { PATH: '/usr/bin', LINGTAI_RUN_ID: 'pass-1' }
    expect(Object.keys(spawnEnvFor(input)).sort()).toEqual(
      [...Object.keys(input), 'CLAUDE_CODE_DISABLE_BACKGROUND_TASKS'].sort(),
    )
  })
})

/**
 * `--max-budget-usd`, through `invocation()` — the argv `run` would spawn,
 * without spawning it (`#370`). Mirrors `--max-turns`, which is always there.
 */
describe("argsFor's --max-budget-usd", () => {
  const invocable = {
    runId: 'pass-1',
    cwd: '/tmp/tree',
    settingsPath: '/state/runs/run-1/settings.json',
    env: {},
    limits: { turns: 150, wallMs: 3_600_000 },
  }

  it('is absent where the recipe declared no dollar ceiling', () => {
    const { args } = createClaudeCodeRuntime().invocation!(invocable)
    expect(args).not.toContain('--max-budget-usd')
    expect(args).toContain('--max-turns')
  })

  it('carries the figure where the recipe declared one', () => {
    const { args } = createClaudeCodeRuntime().invocation!({
      ...invocable,
      limits: { ...invocable.limits, usd: 12 },
    })
    expect(args[args.indexOf('--max-budget-usd') + 1]).toBe('12')
  })
})

describe('argsFor with turns unbounded (#547)', () => {
  it('omits --max-turns where the request carries no turns', () => {
    const { args } = createClaudeCodeRuntime().invocation!({
      runId: 'pass-1',
      cwd: '/tmp/tree',
      settingsPath: '/state/runs/run-1/settings.json',
      env: {},
      limits: { wallMs: 3_600_000 },
    })
    expect(args).not.toContain('--max-turns')
  })
})

describe('a stopped run signals its whole process group (#606)', () => {
  const PID = 4242

  const harness = () => {
    const child = Object.assign(new EventEmitter(), {
      pid: PID,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn(),
    })
    const calls: Array<[number, NodeJS.Signals | 0]> = []
    let groupGone = false
    let esrchOn: NodeJS.Signals | 0 | undefined
    const runtime = createClaudeCodeRuntime({
      spawn: (() => child) as unknown as typeof spawn,
      signal: (pid, sig) => {
        calls.push([pid, sig])
        if (groupGone || sig === esrchOn) throw Object.assign(new Error('no such process'), { code: 'ESRCH' })
      },
    })
    const controller = new AbortController()
    let outcome: RunOutcome | undefined
    const started = Effect.runPromise(
      runtime.run({
        runId: 'r1',
        cwd: '/tmp',
        prompt: 'p',
        settingsPath: '/tmp/s.json',
        env: {},
        limits: { wallMs: 1_000 },
        signal: controller.signal,
      }),
    ).then((o) => (outcome = o))
    return {
      child,
      calls,
      controller,
      started,
      outcome: () => outcome,
      goneAfter: () => (groupGone = true),
      esrchOn: (sig: NodeJS.Signals | 0) => (esrchOn = sig),
    }
  }

  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('resolves only once the group is gone, though the CLI has closed', async () => {
    const h = harness()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.calls).toEqual([[-PID, 'SIGTERM']])

    h.child.emit('exit', null, 'SIGTERM')
    h.child.emit('close', null)
    await vi.advanceTimersByTimeAsync(4_000)
    expect(h.outcome()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.calls).toContainEqual([-PID, 'SIGKILL'])
    expect(h.outcome()).toBeUndefined()

    h.goneAfter()
    await vi.advanceTimersByTimeAsync(200)
    await h.started
    expect(h.outcome()?.failure?.kind).toBe('timeout')
    expect(h.child.kill).not.toHaveBeenCalled()
  })

  it('treats ESRCH on the SIGTERM as already gone', async () => {
    const h = harness()
    h.esrchOn('SIGTERM')
    await vi.advanceTimersByTimeAsync(1_000)
    await h.started
    expect(h.calls).toEqual([[-PID, 'SIGTERM']])
    expect(h.outcome()?.failure?.kind).toBe('timeout')
  })

  it('does the same for an abort', async () => {
    const h = harness()
    h.controller.abort()
    expect(h.calls).toEqual([[-PID, 'SIGTERM']])
    h.goneAfter()
    await vi.advanceTimersByTimeAsync(100)
    await h.started
    expect(h.outcome()?.failure?.kind).toBe('aborted')
  })

  it('stops waiting after the hard kill and says the group survived', async () => {
    const h = harness()
    await vi.advanceTimersByTimeAsync(1_000 + 5_000 + 100)
    await h.started
    expect(h.outcome()?.failure?.detail).toContain('still alive after SIGKILL')
  })

  it('leaves a clean run alone', async () => {
    const h = harness()
    h.child.stdout.write(
      JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: 'ok', num_turns: 1 }) + '\n',
    )
    h.child.emit('close', 0)
    await h.started
    expect(h.calls).toEqual([])
    expect(h.outcome()?.failure).toBeNull()
  })
})

describe('the prompt reaches claude on stdin, not in argv (#1629)', () => {
  const drive = async (prompt: string, over: (child: EventEmitter & { stdin: PassThrough }) => void) => {
    const stdin = new PassThrough()
    const child = Object.assign(new EventEmitter(), {
      pid: 4242,
      stdin,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      kill: vi.fn(),
    })
    const written: Buffer[] = []
    stdin.on('data', (d: Buffer) => written.push(d))
    let stdinEnded = false
    stdin.on('end', () => (stdinEnded = true))
    const notes: Array<[string, string]> = []
    let spawnArgs: readonly string[] = []
    let stdio: unknown
    const runtime = createClaudeCodeRuntime({
      spawn: ((_c: string, a: readonly string[], o: { stdio: unknown }) => {
        spawnArgs = a
        stdio = o.stdio
        setImmediate(() => over(child))
        return child
      }) as unknown as typeof spawn,
    })
    const req = {
      runId: 'r1',
      cwd: '/tmp',
      prompt,
      settingsPath: '/tmp/s.json',
      env: {},
      limits: { wallMs: 1_000 },
      log: { note: (k: string, line: string) => void notes.push([k, line]) },
    } as unknown as Parameters<typeof runtime.run>[0]
    const outcome = await Effect.runPromise(runtime.run(req))
    return {
      outcome,
      spawnArgs,
      stdio,
      notes,
      stdinEnded: () => stdinEnded,
      written: () => Buffer.concat(written).toString('utf8'),
      described: runtime.invocation!(req).args,
    }
  }

  it('spawns with a stdin pipe, flags only in argv, and writes the whole prompt then ends it', async () => {
    const r = await drive('fix the thing', (c) => c.emit('close', 0, null))
    expect(r.stdio).toEqual(['pipe', 'pipe', 'pipe'])
    expect(r.spawnArgs).toContain('-p')
    expect(r.spawnArgs).not.toContain('fix the thing')
    expect(r.written()).toBe('fix the thing')
    expect(r.stdinEnded()).toBe(true)
    expect([...r.described]).toEqual([...r.spawnArgs])
    expect(r.described).not.toContain('<prompt: recorded as RunPrompted>')
  })

  it('writes a 200 KB prompt whole', async () => {
    const prompt = 'x'.repeat(200 * 1024)
    const r = await drive(prompt, (c) => c.emit('close', 0, null))
    expect(r.written()).toBe(prompt)
  })

  it('does not throw when the child closes stdin early; the outcome is the child exit', async () => {
    const r = await drive('p', (c) => {
      c.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))
      c.emit('close', 1, null)
    })
    expect(r.outcome.failure?.kind).toBe('crash')
    expect(r.notes.filter(([k]) => k === 'stdin')).toHaveLength(1)
  })
})
