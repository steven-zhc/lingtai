/**
 * #1698: a `given:` line through the loop, with a fake model and a fake shell: a command run, its output fed back,
 * `done` ending it, each bound ending it with the bound named, and one `spent` after every `ask`.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type ModelAnswer } from '../src/ports.ts'
import {
  SEED_MAX_TURNS,
  SEED_SYSTEM,
  chainOf,
  SEED_OUTPUT_TAIL,
  type SeedLoopDeps,
  TCP_SENTENCE,
  makeSeedPort,
} from '../src/seed-loop.ts'
import type { Seed as SeedEntry } from '../src/seeds.ts'

const seed: SeedEntry = {
  name: 'prHistory',
  description: 'a project with merged PRs',
  params: { count: 'how many PRs' },
  optional: [],
  oneOf: [],
  needs: [],
  repeats: null,
  body: 'Write {run:dir}/state.json, then POST to http://127.0.0.1:{port:web}/seed.',
  dir: '/repo/e2e/seeds/prHistory',
  taken: null,
}

type Reply = { done?: boolean; command?: string; note?: string; cost?: number | null; none?: string; advance?: number }
type Run = { exitCode?: number | null; timedOut?: boolean; output?: string; advance?: number }

const harness = (
  replies: Reply[],
  runs: Run[] = [],
  over: Partial<SeedLoopDeps> = {},
  seeds: SeedLoopDeps['seeds'] = Effect.succeed({ seeds: [seed], refused: [] }),
  paramsAnswer: unknown = { prHistory: { count: '1' } },
) => {
  const paramsRef = { value: paramsAnswer }
  const paramCalls: { prompt: string; callId: string; model: string; schema: unknown }[] = []
  const asked: { prompt: string; callId: string; model: string }[] = []
  const spent: { costUsd: number | null; model: string }[] = []
  const commands: { command: string; cwd: string; timeoutMs: number }[] = []
  const log: string[] = []
  let clock = 1_000
  let ask = 0
  let run = 0
  const deps: SeedLoopDeps = {
    model: {
      ask: (q) =>
        Effect.sync((): ModelAnswer => {
          // The params call is the line's first; the replies are the turns' alone.
          if (q.callId.endsWith(':params')) {
            paramCalls.push({ prompt: q.prompt, callId: q.callId, model: q.model, schema: q.schema })
            return { answer: paramsRef.value, costUsd: 0.01, failure: null }
          }
          asked.push({ prompt: q.prompt, callId: q.callId, model: q.model })
          const r = replies[Math.min(ask, replies.length - 1)]!
          ask += 1
          clock += r.advance ?? 0
          if (r.none !== undefined) return { answer: null, costUsd: r.cost ?? null, failure: r.none }
          return {
            answer: { done: r.done ?? false, command: r.command ?? '', note: r.note ?? '' },
            costUsd: r.cost === undefined ? 0.01 : r.cost,
            failure: null,
          }
        }),
    },
    spent: (r) => Effect.sync(() => void spent.push({ costUsd: r.costUsd, model: r.model })),
    seedModel: 'claude-haiku-5-5',
    runStamp: 'stamp',
    signal: new AbortController().signal,
    seeds,
    vars: { dir: '/run/dir', ports: { web: 47811 } },
    tcp: false,
    timeout: { ms: 120_000, label: '2m' },
    shell: (command, o) =>
      Effect.sync(() => {
        commands.push({ command, cwd: o.cwd, timeoutMs: o.timeoutMs })
        const r = runs[Math.min(run, runs.length - 1)] ?? {}
        run += 1
        clock += r.advance ?? 0
        if (r.output !== undefined) o.onOutput(r.output)
        return { exitCode: r.exitCode === undefined ? 0 : r.exitCode, timedOut: r.timedOut ?? false }
      }),
    log: (t) => void log.push(t),
    now: () => clock,
    ...over,
  }
  return {
    deps,
    port: makeSeedPort(deps),
    asked,
    paramCalls,
    paramsRef,
    spent,
    commands,
    log,
    text: () => log.join(''),
  }
}

const outcome = (h: ReturnType<typeof harness>, name = 'prHistory', sentence = 'one merged PR') =>
  Effect.runPromise(h.port(name, sentence).pipe(Effect.result))

describe('a given: line through the loop', () => {
  it('runs the command in the seed’s directory, feeds its output back, and ends on done', async () => {
    const h = harness(
      [
        { command: 'ls', note: 'look' },
        { command: 'curl -s http://127.0.0.1:47811/seed', note: 'post' },
        { done: true, note: 'one merged PR exists' },
      ],
      [{ output: 'a.txt\n' }, { output: '{"ok":true}', exitCode: 0 }],
    )
    const r = await outcome(h)
    expect(r._tag).toBe('Success')
    expect(h.commands.map((c) => c.command)).toEqual(['ls', 'curl -s http://127.0.0.1:47811/seed'])
    expect(h.commands.every((c) => c.cwd === '/repo/e2e/seeds/prHistory')).toBe(true)
    expect(h.asked).toHaveLength(3)
    // The second prompt has the first command, its exit code and its output; the third has both.
    expect(h.asked[0]!.prompt).not.toContain('$ ls')
    expect(h.asked[1]!.prompt).toContain('$ ls\nexit code 0\noutput:\na.txt')
    expect(h.asked[2]!.prompt).toContain('$ curl -s http://127.0.0.1:47811/seed\nexit code 0')
    expect(h.asked[2]!.prompt).toContain('{"ok":true}')
  })

  it('gives the model the SEED.md body and the sentence with the placeholders expanded, and the seed model', async () => {
    const h = harness([{ done: true }], [], { seedModel: 'claude-sonnet-5-5' })
    await outcome(h, 'prHistory', 'a PR at {run:dir}/x on {port:web}')
    const p = h.asked[0]!.prompt
    expect(p).toContain('Write /run/dir/state.json, then POST to http://127.0.0.1:47811/seed.')
    expect(p).toContain('a PR at /run/dir/x on 47811')
    expect(p).toContain('Params chosen, each the environment variable of its name in every command:\n- count: 1')
    expect(h.asked[0]!.model).toBe('claude-sonnet-5-5')
  })

  it('names each call by the run, the line and the turn', async () => {
    const h = harness([{ command: 'true' }, { done: true }])
    await outcome(h)
    await outcome(h)
    expect(h.asked.map((a) => a.callId)).toEqual([
      'verify:stamp:seed:1:prHistory:1',
      'verify:stamp:seed:1:prHistory:2',
      // The fake's replies run on across lines, so the second line is answered `done` at its first turn.
      'verify:stamp:seed:2:prHistory:1',
    ])
    expect(h.paramCalls.map((a) => a.callId)).toEqual(['verify:stamp:seed:1:params', 'verify:stamp:seed:2:params'])
  })

  it('a non-zero exit before done is fed back, not a failure', async () => {
    const h = harness(
      [{ command: 'false' }, { command: 'true' }, { done: true }],
      [{ exitCode: 3, output: 'boom' }, { exitCode: 0 }],
    )
    expect((await outcome(h))._tag).toBe('Success')
    expect(h.asked[1]!.prompt).toContain('exit code 3\noutput:\nboom')
  })

  it('done after a final command that exited non-zero is the seed not taking', async () => {
    const h = harness([{ command: 'false' }, { done: true }], [{ exitCode: 2 }])
    const r = await outcome(h)
    expect(r._tag).toBe('Failure')
    expect((r as { failure: Error }).failure.message).toBe(
      'the seed did not take: the model said done, but the last command exited 2',
    )
  })

  it('an answer of null is the model’s failure, named', async () => {
    const h = harness([{ none: 'timeout: the call took too long' }])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe(
      'the seed did not take: the model did not answer: timeout: the call took too long',
    )
    expect(h.commands).toEqual([])
  })

  it('an answer outside the schema ends the line', async () => {
    const h = harness([])
    h.deps.model.ask = () => Effect.succeed({ answer: { wrong: 1 }, costUsd: 0.01, failure: null })
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toContain('outside the schema')
  })
})

describe('optional params and one-of groups', () => {
  const alt: SeedEntry = {
    ...seed,
    params: { until: 'a commit', red: 'a test', note: 'a note' },
    optional: ['until', 'red', 'note'],
    oneOf: [['until', 'red']],
  }
  const run = (answer: unknown) => {
    const h = harness([{ done: true }], [], {}, Effect.succeed({ seeds: [alt], refused: [] }), answer)
    return { h, r: outcome(h) }
  }

  it('the prompt marks optional params and the group, and drops the description clause', async () => {
    const { h, r } = run({ prHistory: { until: 'abc' } })
    await r
    const prompt = h.paramCalls[0]!.prompt
    expect(prompt).toContain('- until (optional):')
    expect(prompt).toContain('One of: until, red')
    expect(prompt).not.toContain('instead of another')
    expect(prompt).not.toContain('says what happens when it is left out')
  })

  it('an answer setting both of a group is outside the schema, naming them', async () => {
    const { r } = run({ prHistory: { until: 'abc', red: 'x' } })
    const out = (await r) as { failure: Error }
    expect(out.failure.message).toContain('outside the schema')
    expect(out.failure.message).toContain('until, red')
  })

  it('an answer setting both is asked for again once, told which, and a corrected one passes', async () => {
    const h = harness([{ done: true }], [], {}, Effect.succeed({ seeds: [alt], refused: [] }))
    const answers = [{ prHistory: { until: 'review', red: 'build' } }, { prHistory: { until: 'review' } }]
    const prompts: string[] = []
    const turns = h.deps.model.ask
    h.deps.model.ask = (q) => {
      if (!q.callId.endsWith(':params')) return turns(q)
      prompts.push(q.prompt)
      return Effect.succeed({ answer: answers[prompts.length - 1], costUsd: 0.01, failure: null })
    }
    const out = (await outcome(h)) as { failure?: Error }
    expect(out.failure).toBeUndefined()
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('until, red')
  })

  it('a one-of member named like an inherited property is not set by the others', async () => {
    const inherited: SeedEntry = {
      ...alt,
      params: { constructor: 'x', red: 'y' },
      optional: ['constructor', 'red'],
      oneOf: [['constructor', 'red']],
    }
    const h = harness([{ done: true }], [], {}, Effect.succeed({ seeds: [inherited], refused: [] }), {
      prHistory: { red: 'build' },
    })
    const out = (await outcome(h)) as { failure?: Error }
    expect(out.failure).toBeUndefined()
  })

  it('an answer setting neither passes, with both empty', async () => {
    const { h, r } = run({ prHistory: {} })
    const out = (await r) as { failure?: Error }
    expect(out.failure).toBeUndefined()
    expect(h.log.join('')).toContain('until is empty')
  })
})

describe('the bounds', () => {
  it('20 turns: 20 model calls, 20 commands, and the line says so', async () => {
    const h = harness([{ command: 'sleep 0', cost: 0.001 }])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe(`the seed did not take: ${SEED_MAX_TURNS} turns`)
    expect(h.asked).toHaveLength(20)
    expect(h.commands).toHaveLength(20)
  })

  it('a done on turn 20 is a call that counts and is accepted', async () => {
    const replies: Reply[] = Array.from({ length: 19 }, () => ({ command: 'true', cost: 0.001 }))
    const h = harness([...replies, { done: true, cost: 0.001 }])
    expect((await outcome(h))._tag).toBe('Success')
    expect(h.asked).toHaveLength(20)
  })

  it('the environment’s timeout: checked before each model call, named as the environment writes it', async () => {
    const h = harness([{ command: 'sleep 100' }, { command: 'never' }], [{ advance: 121_000 }])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe('the seed did not take: 2m')
    expect(h.asked).toHaveLength(1)
    expect(h.commands).toHaveLength(1)
  })

  it('each command gets the time left on the line', async () => {
    const h = harness([{ command: 'a' }, { command: 'b' }, { done: true }], [{ advance: 30_000 }, {}])
    await outcome(h)
    expect(h.commands.map((c) => c.timeoutMs)).toEqual([120_000, 90_000])
  })

  it('a command killed at the timeout is logged as that, and the line ends at the next check', async () => {
    const h = harness(
      [{ command: 'sleep 1000' }, { command: 'next' }],
      [{ timedOut: true, exitCode: null, advance: 120_000 }],
    )
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe('the seed did not take: 2m')
    expect(h.text()).toContain('killed at the timeout')
  })

  it('$0.50: the call that reaches it ends the line, and its command is not run', async () => {
    const h = harness([
      { command: 'one', cost: 0.3 },
      { command: 'two', cost: 0.3 },
    ])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe('the seed did not take: $0.50')
    expect(h.asked).toHaveLength(2)
    expect(h.commands.map((c) => c.command)).toEqual(['one'])
  })

  it('a done on the call that crossed $0.50 is not a success: the line exceeded its dollars', async () => {
    const h = harness([
      { command: 'one', cost: 0.3 },
      { done: true, cost: 0.3 },
    ])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe('the seed did not take: $0.50')
    // The params call is billed too, and counts against no seed's $0.50.
    expect(h.spent).toHaveLength(3)
  })

  it('a done that arrives after the environment’s timeout is not a success, and starts nothing', async () => {
    const h = harness([{ command: 'one' }, { done: true, advance: 121_000 }])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe('the seed did not take: 2m')
    expect(h.asked).toHaveLength(2)
  })

  it('a command proposed after the deadline is not started with a token timeout', async () => {
    const h = harness([{ command: 'late', advance: 121_000 }])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe('the seed did not take: 2m')
    expect(h.commands).toHaveLength(0)
  })

  it('an unpriced call adds nothing, says so in the log, and the turn bound still holds', async () => {
    const h = harness([{ command: 'x', cost: null }])
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe('the seed did not take: 20 turns')
    expect(h.text()).toContain('[turn 1] model call: unpriced')
  })

  it('an abort stops before the next command', async () => {
    const abort = new AbortController()
    const h = harness([{ command: 'one' }, { command: 'two' }], [{}], { signal: abort.signal })
    h.deps.shell = (command, o) =>
      Effect.sync(() => {
        h.commands.push({ command, cwd: o.cwd, timeoutMs: o.timeoutMs })
        abort.abort()
        return { exitCode: 0, timedOut: false }
      })
    const r = await Effect.runPromise(makeSeedPort(h.deps)('prHistory', 's').pipe(Effect.result))
    expect((r as { failure: Error }).failure.message).toBe('interrupted')
    expect(h.commands).toHaveLength(1)
  })
})

describe('the bill', () => {
  it('calls spent exactly once after every ask, with the seed model and the call’s cost', async () => {
    const h = harness([
      { command: 'a', cost: 0.02 },
      { command: 'b', cost: null },
      { done: true, cost: 0.03 },
    ])
    await outcome(h)
    expect(h.asked).toHaveLength(3)
    expect(h.spent).toEqual([
      { costUsd: 0.01, model: 'claude-haiku-5-5' },
      { costUsd: 0.02, model: 'claude-haiku-5-5' },
      { costUsd: null, model: 'claude-haiku-5-5' },
      { costUsd: 0.03, model: 'claude-haiku-5-5' },
    ])
  })

  it('bills the call that failed, and the one whose answer was null', async () => {
    const h = harness([{ none: 'crash: x', cost: 0.01 }])
    await outcome(h)
    expect(h.spent).toHaveLength(h.asked.length + h.paramCalls.length)
  })
})

describe('the seeds', () => {
  it('a name with no seed fails with that, and no model is asked', async () => {
    const h = harness([{ done: true }])
    const r = await outcome(h, 'nope')
    expect((r as { failure: Error }).failure.message).toBe('no seed named "nope" under verify.seeds')
    expect(h.asked).toEqual([])
  })

  it('a seed readSeeds refused fails with the reason', async () => {
    const h = harness(
      [{ done: true }],
      [],
      {},
      Effect.succeed({ seeds: [], refused: [{ dir: '/s/prHistory/', reason: 'SEED.md has no frontmatter' }] }),
    )
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe(
      'the seed "prHistory" was refused: SEED.md has no frontmatter',
    )
    expect(h.asked).toEqual([])
  })

  it('a list that cannot be read fails every line, asking nothing', async () => {
    const h = harness([{ done: true }], [], {}, Effect.fail({ message: 'EACCES' }))
    const a = await outcome(h)
    const b = await outcome(h)
    for (const r of [a, b]) {
      expect((r as { failure: Error }).failure.message).toBe('the seeds could not be read: EACCES')
    }
    expect(h.asked).toEqual([])
  })

  it('reads the seeds once', async () => {
    let reads = 0
    const h = harness(
      [{ done: true }],
      [],
      {},
      Effect.sync(() => {
        reads += 1
        return { seeds: [seed], refused: [] }
      }),
    )
    await outcome(h)
    await outcome(h)
    expect(reads).toBe(1)
  })
})

describe('seeds.log', () => {
  it('holds the seed, the sentence, each command, its whole output, its exit code and the final note, in order', async () => {
    const big = 'x'.repeat(SEED_OUTPUT_TAIL * 2)
    const h = harness([{ command: 'build' }, { done: true, note: 'it exists' }], [{ output: big, exitCode: 0 }])
    await outcome(h, 'prHistory', 'one merged PR on {port:web}')
    const text = h.text()
    expect(text).toContain('=== given: prHistory one merged PR on 47811')
    expect(text.indexOf('$ build')).toBeLessThan(text.indexOf(big))
    expect(text.indexOf(big)).toBeLessThan(text.indexOf('exit code 0'))
    expect(text.indexOf('exit code 0')).toBeLessThan(text.indexOf('done: it exists'))
    // The whole output, though the prompt carries only its tail.
    expect(h.asked[1]!.prompt.length).toBeLessThan(big.length)
    expect(h.asked[1]!.prompt).toContain('truncated')
  })

  it('is written as the output arrives: each chunk is its own entry', async () => {
    const h = harness([{ command: 'x' }, { done: true }])
    h.deps.shell = (_c, o) =>
      Effect.sync(() => {
        o.onOutput('one\n')
        expect(h.log.at(-1)).toBe('one\n')
        o.onOutput('two\n')
        expect(h.log.at(-1)).toBe('two\n')
        return { exitCode: 0, timedOut: false }
      })
    await Effect.runPromise(makeSeedPort(h.deps)('prHistory', 's'))
  })
})

describe('a /tcp port', () => {
  it('says so in seeds.log and in the result of a line that took', async () => {
    const h = harness([{ done: true }], [], { tcp: true })
    const r = await outcome(h)
    expect(r).toMatchObject({ _tag: 'Success', success: { note: TCP_SENTENCE } })
    expect(h.text()).toContain(TCP_SENTENCE)
    expect(TCP_SENTENCE).toBe('every port on this machine was reachable: the environment declares a /tcp port')
  })

  it('appends it to a failed line’s message', async () => {
    const h = harness([{ command: 'x', cost: 0.6 }], [], { tcp: true })
    const r = await outcome(h)
    expect((r as { failure: Error }).failure.message).toBe(`the seed did not take: $0.50\n${TCP_SENTENCE}`)
  })

  it('is absent without one', async () => {
    const h = harness([{ done: true }])
    expect(await outcome(h)).toMatchObject({ success: { note: null } })
    expect(h.text()).not.toContain('/tcp')
  })
})

describe('a repeated given: is told from its earlier call by the number in the log and the message (#1825)', () => {
  it('writes each call its own number under its header, and the failed one names its own', async () => {
    const h = harness([{ command: 'x', cost: 0.6 }, { done: true }], [{ output: 'first' }], { logPath: '/r/seeds.log' })
    const first = await outcome(h, 'prHistory', 'one merged PR')
    const second = await outcome(h, 'prHistory', 'one merged PR')
    expect((first as { failure: Error }).failure.message).toMatch(/\nseed invocation: [0-9a-f-]{36}-1$/)
    expect(second._tag).toBe('Success')
    const text = h.text()
    expect(text).toMatch(/=== given: prHistory one merged PR\nseed invocation: [0-9a-f-]{36}-1\n/)
    expect(text).toMatch(/=== given: prHistory one merged PR\nseed invocation: [0-9a-f-]{36}-2\n/)
  })

  it("names a recreated port's first call differently from the first port's, over the same log", async () => {
    const a = harness([{ done: true }], [], { logPath: '/r/seeds.log' })
    const b = harness([{ command: 'x', cost: 0.6 }, { done: true }], [{ output: 'first' }], { logPath: '/r/seeds.log' })
    await outcome(a, 'prHistory', 'one merged PR')
    const failed = await outcome(b, 'prHistory', 'one merged PR')
    const named = /seed invocation: (\S+)$/m.exec((failed as { failure: Error }).failure.message)![1]!
    expect(a.text()).not.toContain(named)
  })
})

describe('taken-if:, cookies and which failures are red (#1699)', () => {
  const withTaken = (taken: SeedEntry['taken']) =>
    Effect.succeed({ seeds: [{ ...seed, taken }], refused: [] }) as SeedLoopDeps['seeds']
  const tag = (r: Awaited<ReturnType<typeof outcome>>) =>
    r._tag === 'Failure' ? (r.failure as { _tag: string })._tag : r._tag

  it('taken-if: runs its command expanded, in the seed’s directory, and exit 0 is taken even after a failed last command', async () => {
    const h = harness(
      [{ command: 'false' }, { done: true }],
      // This check names no param, so it is no pre-check: the turn, then the post-check.
      [{ exitCode: 2 }, { exitCode: 0, output: 'ok' }],
      {},
      withTaken({ kind: 'if', command: 'test -f {run:dir}/state.json' }),
    )
    const r = await outcome(h)
    expect(r._tag).toBe('Success')
    expect(h.commands[1]).toMatchObject({ command: 'test -f /run/dir/state.json', cwd: '/repo/e2e/seeds/prHistory' })
    expect(h.text()).toContain('[taken-if] $ test -f /run/dir/state.json')
  })

  it('taken-when: a failed last command does not stop the page check (that rule is for seeds with neither)', async () => {
    const h = harness(
      [{ command: 'probe' }, { done: true }],
      [{ exitCode: 3 }],
      {},
      withTaken({ kind: 'when', description: 'the page shows Ann' }),
    )
    expect(await outcome(h)).toMatchObject({ _tag: 'Success', success: { takenWhen: { maxUsd: 0.5 } } })
  })

  it('taken-if: exiting non-zero is red, with the output and the path of seeds.log', async () => {
    const h = harness(
      [{ done: true }],
      [{ exitCode: 1, output: 'no such row' }],
      { logPath: '/results/seeds.log' },
      withTaken({ kind: 'if', command: 'check' }),
    )
    const r = await outcome(h)
    expect(tag(r)).toBe('SeedNotTaken')
    const message = (r as { failure: Error }).failure.message
    expect(message).toContain('exited 1')
    expect(message).toContain('no such row')
    expect(message).toMatch(/\nseeds\.log: \/results\/seeds\.log\nseed invocation: [0-9a-f-]{36}-1$/)
  })

  it('taken-if: killed at the timeout is red', async () => {
    const h = harness(
      [{ done: true }],
      [{ exitCode: null, timedOut: true }],
      {},
      withTaken({ kind: 'if', command: 'sleep 9' }),
    )
    expect(tag(await outcome(h))).toBe('SeedNotTaken')
  })

  it('taken-if: killed by the interruption is broken (interrupted), not red', async () => {
    const ctl = new AbortController()
    const h = harness([{ done: true }], [], { signal: ctl.signal }, withTaken({ kind: 'if', command: 'x' }))
    h.deps.shell = () =>
      Effect.sync(() => {
        ctl.abort()
        return { exitCode: null, timedOut: false }
      })
    const r = await Effect.runPromise(makeSeedPort(h.deps)('prHistory', 's').pipe(Effect.result))
    expect(tag(r)).toBe('SeedFailed')
    expect((r as { failure: Error }).failure.message).toBe('interrupted')
  })

  it('returns the cookies read from cookies.txt and the taken-when: text, expanded', async () => {
    const jar = '127.0.0.1\tFALSE\t/\tFALSE\t0\tsid\tabc\n'
    const h = harness(
      [{ done: true }],
      [],
      { readRunFile: () => Effect.succeed(jar) },
      withTaken({ kind: 'when', description: 'port {port:web} shows Ann' }),
    )
    const r = await outcome(h)
    expect(r).toMatchObject({
      _tag: 'Success',
      success: {
        cookies: [{ name: 'sid', value: 'abc', expires: -1 }],
        // A taken-when is prose, so its params are said beside it rather than written into it.
        takenWhen: { description: 'port 47811 shows Ann (params: count="1")', maxUsd: 0.5 },
      },
    })
  })

  it('a missing cookies.txt is no cookies; one that does not parse is red; one that cannot be read is broken', async () => {
    const missing = harness([{ done: true }], [], { readRunFile: () => Effect.succeed(null) })
    expect(await outcome(missing)).toMatchObject({ _tag: 'Success', success: { cookies: [], takenWhen: null } })
    const bad = harness([{ done: true }], [], { readRunFile: () => Effect.succeed('a\tb\n') })
    expect(tag(await outcome(bad))).toBe('SeedNotTaken')
    const denied = harness([{ done: true }], [], { readRunFile: () => Effect.fail({ message: 'EACCES' }) })
    expect(tag(await outcome(denied))).toBe('SeedFailed')
  })

  it('bounds and the model not answering are red; unreadable seeds, refused seeds and an interruption are broken', async () => {
    expect(tag(await outcome(harness([{ command: 'x' }], [{}])))).toBe('SeedNotTaken')
    expect(tag(await outcome(harness([{ none: 'refused' }])))).toBe('SeedNotTaken')
    expect(tag(await outcome(harness([{ done: true }], [], {}, Effect.fail({ message: 'EIO' }))))).toBe('SeedFailed')
    expect(tag(await outcome(harness([{ done: true }], [], {}, Effect.succeed({ seeds: [], refused: [] }))))).toBe(
      'SeedFailed',
    )
    const ctl = new AbortController()
    ctl.abort()
    expect(tag(await outcome(harness([{ done: true }], [], { signal: ctl.signal })))).toBe('SeedFailed')
  })
})

// --- the chain (#1758) -------------------------------------------------------------------------------------

const chainSeeds = (): SeedEntry[] => [
  {
    name: 'project',
    description: 'a project',
    params: { project: 'the project name' },
    optional: [],
    oneOf: [],
    needs: [],
    repeats: null,
    body: 'make --project "$project"',
    dir: '/repo/e2e/seeds/project',
    taken: { kind: 'if', command: 'taken --project "$project"' },
  },
  {
    name: 'ticket',
    description: 'a ticket',
    params: { title: 'the title' },
    optional: [],
    oneOf: [],
    needs: ['project'],
    repeats: null,
    body: 'make --title "$title"',
    dir: '/repo/e2e/seeds/ticket',
    taken: { kind: 'if', command: 'taken --title "$title"' },
  },
  {
    name: 'attempt',
    description: 'an attempt',
    params: {},
    optional: [],
    oneOf: [],
    needs: ['ticket'],
    repeats: null,
    body: 'make attempt',
    dir: '/repo/e2e/seeds/attempt',
    taken: { kind: 'when', description: 'the attempt page' },
  },
]

const chainParams = (project: string, title = 't') => ({ project: { project }, ticket: { title }, attempt: {} })

/**
 * A shell that remembers what `make …` made: `taken …` exits 0 for what was made and 1 for what was not.
 * Every command it is sent is in `sent`, with the directory it ran in.
 */
/** A value as one single-quoted shell word, as `export` writes it. */
const shellQuote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`

/** What a shell runs once the params are its environment: `"$x"` and `$x` read as the value's own word. */
const asShell = (command: string, params: Readonly<Record<string, string>> = {}): string =>
  command.replace(/"\$([a-z_][a-z0-9_]*)"|\$([a-z_][a-z0-9_]*)/g, (whole, quoted?: string, bare?: string) => {
    const name = (quoted ?? bare)!
    return Object.hasOwn(params, name) ? shellQuote(params[name]!) : whole
  })

const chainHarness = (replies: Reply[], paramsAnswer: unknown, made: Set<string> = new Set()) => {
  const h = harness(replies, [], {}, Effect.succeed({ seeds: chainSeeds(), refused: [] }), paramsAnswer)
  // `command` is what the shell ran with the params set; `raw` is the text Lingtai handed it, never rewritten.
  const sent: { command: string; raw: string; cwd: string; params: Readonly<Record<string, string>> }[] = []
  h.deps.shell = (raw, o) =>
    Effect.sync(() => {
      const command = asShell(raw, o.params)
      sent.push({ command, raw, cwd: o.cwd, params: o.params ?? {} })
      if (command.startsWith('taken ')) {
        return { exitCode: made.has(command.slice('taken '.length)) ? 0 : 1, timedOut: false }
      }
      if (command.startsWith('make ')) made.add(command.slice('make '.length))
      return { exitCode: 0, timedOut: false }
    })
  return { ...h, port: makeSeedPort(h.deps), sent, made }
}

const failureOf = (r: { _tag: string }): string => (r as unknown as { failure: Error }).failure.message

describe('chainOf', () => {
  it('a chain of one, a chain of three, and a diamond that runs its base once, parents first', () => {
    const seeds = chainSeeds()
    expect(chainOf('project', seeds).map((s) => s.name)).toEqual(['project'])
    expect(chainOf('attempt', seeds).map((s) => s.name)).toEqual(['project', 'ticket', 'attempt'])
    const diamond: SeedEntry[] = [
      { ...seeds[0]!, name: 'base' },
      { ...seeds[0]!, name: 'left', needs: ['base'] },
      { ...seeds[0]!, name: 'right', needs: ['base'] },
      { ...seeds[0]!, name: 'top', needs: ['left', 'right'] },
    ]
    expect(chainOf('top', diamond).map((s) => s.name)).toEqual(['base', 'left', 'right', 'top'])
  })
})

describe('a chain through the port', () => {
  it('asks once for every seed’s params, prints the chain and the params, and says what became of each seed', async () => {
    const events: unknown[] = []
    const h = chainHarness(
      [
        { command: "make --project 'shop'" },
        { done: true },
        { command: "make --title 'first'" },
        { done: true },
        { command: 'make attempt' },
        { done: true },
      ],
      chainParams('shop', 'first'),
    )
    h.deps.report = (e) => void events.push(e)
    const r = await Effect.runPromise(makeSeedPort(h.deps)('attempt', 'a ticket in shop').pipe(Effect.result))
    // The first seed's post-check is `taken --project 'shop'`, which `make` has made true by then.
    expect(r._tag).toBe('Success')
    expect(h.paramCalls).toHaveLength(1)
    expect(h.paramCalls[0]!.prompt).toContain('Seed: project')
    expect(h.paramCalls[0]!.prompt).toContain('Seed: attempt')
    expect(h.text()).toContain('=== chain: project → ticket → attempt')
    expect(h.text()).toContain('params project: project="shop"')
    expect(h.text()).toContain('params attempt: (none)')
    expect(events).toEqual([
      { kind: 'chain', names: ['project', 'ticket', 'attempt'] },
      { kind: 'params', seed: 'project', params: { project: 'shop' } },
      { kind: 'params', seed: 'ticket', params: { title: 'first' } },
      { kind: 'params', seed: 'attempt', params: {} },
      { kind: 'took', seed: 'project' },
      { kind: 'took', seed: 'ticket' },
      // The attempt ends in taken-when, which the runner checks after the port returns: not said to have taken here.
    ])
    // Each seed's prompt carries the params chosen for it, and the seed's body as written: the params are not put in.
    expect(h.asked[0]!.prompt).toContain(
      'Params chosen, each the environment variable of its name in every command:\n- project: shop',
    )
    expect(h.asked[0]!.prompt).toContain('make --project "$project"')
    expect(h.asked[2]!.prompt).toContain('- title: first')
  })

  it('a parent whose taken-if holds with its params is skipped: nothing is sent to the shell in its directory after it', async () => {
    const h = chainHarness(
      [{ command: "make --title 't'" }, { done: true }, { command: 'make attempt' }, { done: true }],
      chainParams('shop'),
      new Set(["--project 'shop'"]),
    )
    const r = await Effect.runPromise(h.port('attempt', 's').pipe(Effect.result))
    expect(r._tag).toBe('Success')
    expect(h.sent.filter((c) => c.cwd === '/repo/e2e/seeds/project').map((c) => c.command)).toEqual([
      "taken --project 'shop'",
    ])
    expect(h.text()).toContain('project: skipped (taken)')
    expect(h.text()).toContain('ticket: took')
    // A skip is decided before any turn of that seed: the pre-check is the first thing in the log after the params.
    expect(h.text().indexOf('[taken-if] exit code 0')).toBeLessThan(h.text().indexOf('[ticket turn 1]'))
    expect(h.text()).not.toContain('[project turn')
  })

  it('two lines on one port: the same parent params skip it, different ones run it', async () => {
    const made = new Set<string>()
    const h = chainHarness(
      [
        { command: "make --project 'shop'" },
        { done: true },
        { command: "make --title 'a'" },
        { done: true },
        { command: 'make attempt' },
        { done: true },
        // Second line, the same project: only the ticket and the attempt run.
        { command: "make --title 'b'" },
        { done: true },
        { command: 'make attempt' },
        { done: true },
        // Third line, another project: it runs from the top.
        { command: "make --project 'other'" },
        { done: true },
        { command: "make --title 'c'" },
        { done: true },
        { command: 'make attempt' },
        { done: true },
      ],
      chainParams('shop', 'a'),
      made,
    )
    const run = async (params: unknown) => {
      h.paramsRef.value = params
      h.sent.length = 0
      const r = await Effect.runPromise(h.port('attempt', 's').pipe(Effect.result))
      expect(r._tag).toBe('Success')
      return h.sent.filter((c) => c.command.startsWith('make --project')).map((c) => c.command)
    }
    expect(await run(chainParams('shop', 'a'))).toEqual(["make --project 'shop'"])
    expect(await run(chainParams('shop', 'b'))).toEqual([])
    expect(await run(chainParams('other', 'c'))).toEqual(["make --project 'other'"])
  })

  // LocalLibrary, 2026-12-15: a {param:x} written into the text was quoted by Lingtai, and every author quoted it again.
  it('a param reaches the command as an environment variable: the text runs as written, whatever the value holds', async () => {
    const value = "my shop'; echo x"
    const h = chainHarness([{ done: true }], { project: { project: value } }, new Set())
    await Effect.runPromise(h.port('project', 's').pipe(Effect.result))
    // The pre-check, then the post-check after done: the command as the seed wrote it, the value in its environment.
    expect(h.sent.map((c) => c.raw)).toEqual(Array(2).fill('taken --project "$project"'))
    expect(h.sent.map((c) => c.params)).toEqual(Array(2).fill({ project: value }))
    expect(h.asked[0]!.prompt).toContain('make --project "$project"')
    expect(h.asked[0]!.prompt).toContain(`- project: ${value}`)
  })

  it('a params answer outside the schema is the line not taken, and no seed runs', async () => {
    const bad: unknown[] = [
      'x',
      { project: { project: 'a' } },
      { ...chainParams('a'), ticket: { nope: 'x' } },
      { ...chainParams('a'), ticket: { title: 3 } },
      { ...chainParams('a'), stray: {} },
    ]
    for (const answer of bad) {
      const h = chainHarness([{ done: true }], answer)
      const r = await Effect.runPromise(h.port('attempt', 's').pipe(Effect.result))
      expect(r._tag).toBe('Failure')
      expect(failureOf(r)).toContain('the seed did not take: the params answer was outside the schema')
      expect(h.sent).toEqual([])
      expect(h.asked).toEqual([])
    }
  })

  it('a params call that answers nothing is the line not taken, named', async () => {
    const h = chainHarness([{ done: true }], null)
    h.deps.model.ask = () => Effect.succeed({ answer: null, costUsd: 0.01, failure: 'timeout: slow' })
    const r = await Effect.runPromise(makeSeedPort(h.deps)('attempt', 's').pipe(Effect.result))
    expect(failureOf(r)).toContain('the seed did not take: the model did not choose the params: timeout: slow')
  })

  it('a needed seed that does not take names itself and the seed that needs it', async () => {
    const h = chainHarness([{ command: 'make x' }, { done: true }], chainParams('shop'))
    const r = await Effect.runPromise(h.port('attempt', 's').pipe(Effect.result))
    // `make x` did not make `--project 'shop'`, so the project's own post-check fails.
    expect(failureOf(r)).toContain('the seed did not take: "project", which "ticket" needs: taken-if: taken --project')
    expect(h.sent.some((c) => c.cwd.endsWith('/attempt') || c.cwd.endsWith('/ticket'))).toBe(false)
  })

  it('a declared param left out is empty, and the log says so', async () => {
    const h = chainHarness([{ command: 'make x' }, { done: true }], {
      project: {},
      ticket: { title: 't' },
      attempt: {},
    })
    await Effect.runPromise(h.port('attempt', 's').pipe(Effect.result))
    expect(h.text()).toContain('params project: project is empty')
  })

  // 1A.3, 2026-12-15: "a param the sentence does not call for is left empty" left project="" on every seed,
  // and the project seed's check ran `taken.ts --project ''`.
  it('the params prompt makes up a value for a required param, and leaves an optional one empty rather than none', async () => {
    const h = chainHarness([{ command: 'make x' }, { done: true }], chainParams('shop'))
    await Effect.runPromise(h.port('attempt', 's').pipe(Effect.result))
    const prompt = h.paramCalls[0]!.prompt
    expect(prompt).toMatch(/give every required param a value, and make one up when the sentence names none/i)
    expect(prompt).not.toMatch(/a param the sentence does not call for is left empty/i)
    expect(prompt).not.toMatch(/only two kinds of param may be left empty/i)
    expect(prompt).toMatch(/never a word that stands for nothing/)
  })

  // 1A.3, 2026-12-15: the model retyped a 770-character evidence into its command as 920, and taken-if read 770.
  it('a param the model writes as "$x" in its command is the value Lingtai set, never retyped, and the log shows the command as written', async () => {
    const long = 'abcdefghij'.repeat(60) + "it's"
    const h = chainHarness(
      [{ command: 'make --project "$project"' }, { done: true }, { command: 'make --title "$title"' }, { done: true }],
      { project: { project: 'shop' }, ticket: { title: long } },
    )
    await Effect.runPromise(h.port('ticket', 's').pipe(Effect.result))
    expect(h.sent.map((c) => c.command)).toContain(`make --title ${shellQuote(long)}`)
    expect(h.made.has(`--title ${shellQuote(long)}`)).toBe(true)
    expect(h.text()).toContain('$ make --title "$title"')
    expect(h.text()).toContain('ticket: took')
  })

  // LocalLibrary, 2026-12-15: the book seed, run for "a copy on loan", stopped because it made no copy.
  it('a parent in a chain is told to make only its own part, and the lowest seed is not', async () => {
    const h = chainHarness(
      [{ command: 'make --project "$project"' }, { done: true }, { command: 'make --title "$title"' }, { done: true }],
      { project: { project: 'shop' }, ticket: { title: 't' } },
    )
    await Effect.runPromise(h.port('ticket', 's').pipe(Effect.result))
    expect(h.asked[0]!.prompt).toContain('This seed is one link of a chain: make only what its own instructions make')
    expect(h.asked[0]!.prompt).toContain('ticket runs after it and makes the rest of the state.')
    expect(h.asked.at(-1)!.prompt).not.toContain('This seed is one link of a chain')
    expect(SEED_SYSTEM).toMatch(/Never stop because the seed does not make the whole state of the sentence/)
  })

  it('the shell prompt tells the model each param is an environment variable, written in double quotes', () => {
    expect(SEED_SYSTEM).toMatch(/environment variable of its own name/)
    expect(SEED_SYSTEM).toMatch(/write "\$name", in double quotes, never inside single quotes/)
  })

  // LocalLibrary, 2026-12-15: the book the params named was not there, and the model answered an empty command.
  it('an empty command with a note is the model saying it cannot make the state, and the note is the reason given', async () => {
    const h = chainHarness([{ command: '', note: 'no book titled The Great Gatsby' }], { project: { project: 'shop' } })
    const r = await Effect.runPromise(h.port('project', 's').pipe(Effect.result))
    expect(failureOf(r)).toContain('the model could not make the state: no book titled The Great Gatsby')
  })

  it("the params prompt keeps the chain's shared values the same as the parent's", async () => {
    const h = chainHarness([{ command: 'make x' }, { done: true }], chainParams('shop'))
    await Effect.runPromise(h.port('attempt', 's').pipe(Effect.result))
    const prompt = h.paramCalls[0]!.prompt
    expect(prompt).toMatch(/takes the value given to that parent/)
    expect(prompt).toMatch(/same name as a parent's param takes that param's value/)
    expect(prompt).toMatch(/names the parent seed itself takes the parent's identifier/)
  })

  it("a chain whose answer leaves until empty expands the check with --until '' and the other param as given", async () => {
    const seeds = chainSeeds()
    seeds[2] = {
      ...seeds[2]!,
      params: { until: 'the step it reached', red: 'the step that went red instead of until' },
      taken: { kind: 'if', command: 'taken --until "$until" --red "$red"' },
    }
    const h = chainHarness(
      [
        { command: "make --project 'shop'" },
        { done: true },
        { command: "make --title 't'" },
        { done: true },
        { done: true },
      ],
      {
        project: { project: 'shop' },
        ticket: { title: 't' },
        attempt: { red: 'build' },
      },
    )
    h.deps.seeds = Effect.succeed({ seeds, refused: [] })
    await Effect.runPromise(makeSeedPort(h.deps)('attempt', 's').pipe(Effect.result))
    expect(h.sent.map((c) => c.command)).toContain("taken --until '' --red 'build'")
  })

  it('the named seed is pre-checked too when it ends in taken-if: made already, it is skipped and never run', async () => {
    const h = chainHarness([{ command: 'make x' }], { project: { project: 'shop' } }, new Set(["--project 'shop'"]))
    const r = await Effect.runPromise(h.port('project', 's').pipe(Effect.result))
    expect(r._tag).toBe('Success')
    expect(h.sent.map((c) => c.command)).toEqual(["taken --project 'shop'"])
    expect(h.asked).toEqual([])
    expect(h.text()).toContain('project: skipped (taken)')
    expect(h.text()).not.toContain('project: took')
  })

  it('for a seed that declares params, a taken-if that names none is never a pre-check: it would answer for an earlier line’s data, so the seed runs', async () => {
    const seeds = chainSeeds()
    seeds[0] = { ...seeds[0]!, taken: { kind: 'if', command: 'taken-blind' } }
    const h = chainHarness(
      [{ command: 'make a' }, { done: true }],
      { project: { project: 'second' } },
      new Set(['-blind']),
    )
    h.deps.seeds = Effect.succeed({ seeds, refused: [] })
    h.deps.shell = (command, o) =>
      Effect.sync(() => {
        h.sent.push({ command, raw: command, cwd: o.cwd, params: o.params ?? {} })
        // The blind check holds for whatever the first line made.
        return { exitCode: 0, timedOut: false }
      })
    const r = await Effect.runPromise(makeSeedPort(h.deps)('project', 's').pipe(Effect.result))
    expect(r._tag).toBe('Success')
    // The seed was asked for its turns (`make a` ran), and `taken-blind` ran once, as the post-check.
    expect(h.sent.map((c) => c.command)).toEqual(['make a', 'taken-blind'])
    expect(h.text()).not.toContain('skipped (taken)')
    expect(h.text()).toContain('project: took')
  })

  it('a parameterless seed is pre-checked by a taken-if that names no param: two lines run its base once', async () => {
    const seeds = chainSeeds()
    seeds[0] = { ...seeds[0]!, params: {}, body: 'make base', taken: { kind: 'if', command: 'check-base' } }
    const h = chainHarness(
      [{ command: 'make base' }, { done: true }, { command: "make --title 'a'" }, { done: true }],
      { project: {}, ticket: { title: 'a' } },
    )
    h.deps.seeds = Effect.succeed({ seeds, refused: [] })
    let base = false
    h.deps.shell = (command, o) =>
      Effect.sync(() => {
        h.sent.push({ command, raw: command, cwd: o.cwd, params: o.params ?? {} })
        if (command === 'check-base') return { exitCode: base ? 0 : 1, timedOut: false }
        if (command === 'make base') {
          if (base) return { exitCode: 1, timedOut: false }
          base = true
        }
        return { exitCode: 0, timedOut: false }
      })
    const port = makeSeedPort(h.deps)
    expect((await Effect.runPromise(port('ticket', 's').pipe(Effect.result)))._tag).toBe('Success')
    expect((await Effect.runPromise(port('ticket', 's').pipe(Effect.result)))._tag).toBe('Success')
    expect(h.sent.filter((c) => c.command === 'make base')).toHaveLength(1)
    expect(h.text()).toContain('project: skipped (taken)')
  })

  it('a lowest taken-when seed is said to have taken when the runner calls took(), and not before', async () => {
    const events: unknown[] = []
    const h = chainHarness(
      [
        { command: "make --project 'shop'" },
        { done: true },
        { command: "make --title 'a'" },
        { done: true },
        { command: 'make attempt' },
        { done: true },
      ],
      chainParams('shop', 'a'),
    )
    h.deps.report = (e) => void events.push(e)
    const r = await Effect.runPromise(makeSeedPort(h.deps)('attempt', 's').pipe(Effect.result))
    const when = (r as unknown as { success: { takenWhen: { took: () => void } } }).success.takenWhen
    expect(h.text()).not.toContain('attempt: took')
    when.took()
    expect(h.text()).toContain('attempt: took')
    expect(events).toContainEqual({ kind: 'took', seed: 'attempt' })
  })

  it('a lowest seed ending in taken-when is not said to have taken before the runner checks it', async () => {
    const events: unknown[] = []
    const h = chainHarness(
      [
        { command: "make --project 'shop'" },
        { done: true },
        { command: "make --title 'a'" },
        { done: true },
        { command: 'make attempt' },
        { done: true },
      ],
      chainParams('shop', 'a'),
    )
    h.deps.report = (e) => void events.push(e)
    const r = await Effect.runPromise(makeSeedPort(h.deps)('attempt', 's').pipe(Effect.result))
    expect(r._tag).toBe('Success')
    expect(h.text()).not.toContain('attempt: took')
    expect(events).not.toContainEqual({ kind: 'took', seed: 'attempt' })
    expect(events).toContainEqual({ kind: 'took', seed: 'ticket' })
  })

  it('the deadline binds the whole line: the params call counts against it', async () => {
    const h = chainHarness([{ done: true }], chainParams('shop'))
    const clock = { t: 1_000 }
    h.deps.now = () => clock.t
    h.deps.model.ask = () =>
      Effect.sync(() => {
        clock.t += 121_000
        return { answer: chainParams('shop'), costUsd: 0.01, failure: null }
      })
    const r = await Effect.runPromise(makeSeedPort(h.deps)('attempt', 's').pipe(Effect.result))
    expect(failureOf(r)).toContain('the seed did not take: 2m')
    expect(h.sent).toEqual([])
  })
})

describe('a kind that repeats, asked for twice in one environment (#1875)', () => {
  const copies: SeedEntry = {
    ...seed,
    name: 'copy',
    params: { title: 'the book', imprint: 'which copy' },
    repeats: 'imprint',
    taken: { kind: 'if', command: 'copy-there "$title" "$imprint"' },
  }

  // One environment's rows: `blind` is a check that asks only whether a copy of the title is there.
  const twoLines = async (blind: boolean) => {
    const rows = new Set<string>()
    const events: { kind: string; seed: string }[] = []
    const h = harness(
      [{ command: 'make-copy' }, { done: true }, { command: 'make-copy' }, { done: true }],
      [],
      { report: (e) => void events.push(e as { kind: string; seed: string }) },
      Effect.succeed({ seeds: [copies], refused: [] }),
      { copy: { title: 'Foundation', imprint: 'one' } },
    )
    h.deps.shell = (command, o) =>
      Effect.sync(() => {
        const p = o.params ?? {}
        if (command === 'make-copy') {
          rows.add(`${p['title']}/${p['imprint']}`)
          return { exitCode: 0, timedOut: false }
        }
        const there = blind
          ? [...rows].some((r) => r.startsWith(`${p['title']}/`))
          : rows.has(`${p['title']}/${p['imprint']}`)
        return { exitCode: there ? 0 : 1, timedOut: false }
      })
    const port = makeSeedPort(h.deps)
    expect((await Effect.runPromise(port('copy', 's').pipe(Effect.result)))._tag).toBe('Success')
    h.paramsRef.value = { copy: { title: 'Foundation', imprint: 'two' } }
    expect((await Effect.runPromise(port('copy', 's').pipe(Effect.result)))._tag).toBe('Success')
    return { events, rows }
  }

  it('a check that ignores the param skips the second line, and the port says so', async () => {
    const { events, rows } = await twoLines(true)
    expect(events.filter((e) => e.kind === 'took' || e.kind === 'skipped')).toEqual([
      { kind: 'took', seed: 'copy' },
      { kind: 'skipped', seed: 'copy' },
    ])
    expect([...rows]).toEqual(['Foundation/one'])
  })

  it('a check that names the param takes the second line as a second row', async () => {
    const { events, rows } = await twoLines(false)
    expect(events.filter((e) => e.kind === 'took' || e.kind === 'skipped')).toEqual([
      { kind: 'took', seed: 'copy' },
      { kind: 'took', seed: 'copy' },
    ])
    expect([...rows].sort()).toEqual(['Foundation/one', 'Foundation/two'])
  })
})
