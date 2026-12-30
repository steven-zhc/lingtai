/**
 * #1878: a `given:` line through the loop, over a fake shell that answers each command's stdout. Lingtai calls
 * `taken-if:` → `run:` → `taken-if:` of each seed, parents first, and reads the last stdout line; the only model call of
 * a line is the params call.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type ModelAnswer } from '../src/ports.ts'
import { type SeedLoopDeps, TCP_SENTENCE, chainOf, makeSeedPort, makeSeedProof } from '../src/seed-loop.ts'
import type { Seed as SeedEntry } from '../src/seeds.ts'

const seed: SeedEntry = {
  name: 'ticket',
  description: 'a ticket on the board',
  params: { title: 'the ticket title' },
  optional: [],
  oneOf: [],
  needs: [],
  repeats: null,
  body: 'Makes a ticket.',
  dir: '/repo/e2e/seeds/ticket',
  run: 'make {run:dir}/x --title "$title"',
  takenIf: 'check "$title" on {port:web}',
  takenWhen: null,
}

const json = (o: unknown): string => `${JSON.stringify(o)}\n`
const taken = (t: boolean, message = ''): string => json({ taken: t, message })
const made = (message = ''): string => json({ made: true, message })
const isError = (message: string): string => json({ is_error: true, message })

type Ran = { stdout?: string; exitCode?: number | null; timedOut?: boolean; log?: string }
type Call = { command: string; cwd: string; params: Record<string, string>; timeoutMs: number }

/** A shell that answers each command by `answer`, which sees the seed's params as the environment. */
const harness = (
  answer: (command: string, call: Call) => Ran,
  over: Partial<SeedLoopDeps> = {},
  seeds: SeedEntry[] = [seed],
  paramsAnswer: unknown = { ticket: { title: 'Foundation' } },
) => {
  const asked: { callId: string; model: string }[] = []
  const spent: { costUsd: number | null; model: string }[] = []
  const calls: Call[] = []
  const log: string[] = []
  const events: unknown[] = []
  let clock = 1_000
  const deps: SeedLoopDeps = {
    model: {
      ask: (q) =>
        Effect.sync((): ModelAnswer => {
          asked.push({ callId: q.callId, model: q.model })
          return { answer: paramsAnswer, costUsd: 0.01, failure: null }
        }),
    },
    spent: (r) => Effect.sync(() => void spent.push({ costUsd: r.costUsd, model: r.model })),
    seedModel: 'claude-haiku-5-5',
    runStamp: 'stamp',
    signal: new AbortController().signal,
    seeds: Effect.succeed({ seeds, refused: [] }),
    vars: { dir: '/run/dir', ports: { web: 47811 } },
    tcp: false,
    timeout: { ms: 120_000, label: '2m' },
    shell: (command, o) =>
      Effect.sync(() => {
        const call = { command, cwd: o.cwd, params: { ...o.params }, timeoutMs: o.timeoutMs }
        calls.push(call)
        const r = answer(command, call)
        if (r.log !== undefined) o.onOutput(r.log)
        return {
          exitCode: r.exitCode === undefined ? 0 : r.exitCode,
          timedOut: r.timedOut ?? false,
          stdout: r.stdout ?? '',
        }
      }),
    log: (t) => void log.push(t),
    report: (e) => void events.push(e),
    now: () => clock,
    ...over,
  }
  return {
    deps,
    port: makeSeedPort(deps),
    asked,
    spent,
    calls,
    events,
    log,
    text: () => log.join(''),
    tick: (ms: number) => void (clock += ms),
  }
}

const outcome = (h: ReturnType<typeof harness>, name = 'ticket', sentence = 'a ticket called Foundation') =>
  Effect.runPromise(h.port(name, sentence).pipe(Effect.result))

const failure = (r: Awaited<ReturnType<typeof outcome>>) =>
  (r as { failure: { _tag: string; message: string } }).failure

describe('a given: line calls taken-if: → run: → taken-if:', () => {
  it('a seed that is already taken is skipped: run: is never called', async () => {
    const h = harness(() => ({ stdout: taken(true, 'ticket Foundation is there') }))
    const r = await outcome(h)
    expect(r._tag).toBe('Success')
    expect(h.calls.map((c) => c.command)).toEqual(['check "$title" on 47811'])
    expect(h.events).toContainEqual({ kind: 'skipped', seed: 'ticket' })
    expect(h.text()).toContain('ticket: skipped (taken)')
    expect(h.text()).toContain('[ticket taken-if] answer: {"taken":true,"message":"ticket Foundation is there"}')
  })

  it('not taken → made → taken: three calls in that order, each in the seed’s directory with the placeholders expanded', async () => {
    const order: string[] = []
    const h = harness((command) => {
      order.push(command.startsWith('make') ? 'run' : 'taken-if')
      if (command.startsWith('make')) return { stdout: made('opened #3') }
      return { stdout: order.length === 1 ? taken(false, 'absent') : taken(true, 'there') }
    })
    const r = await outcome(h)
    expect(r._tag).toBe('Success')
    expect(order).toEqual(['taken-if', 'run', 'taken-if'])
    expect(h.calls.map((c) => c.command)).toEqual([
      'check "$title" on 47811',
      'make /run/dir/x --title "$title"',
      'check "$title" on 47811',
    ])
    expect(h.calls.every((c) => c.cwd === '/repo/e2e/seeds/ticket')).toBe(true)
    expect(h.events).toContainEqual({ kind: 'took', seed: 'ticket' })
    expect(h.text()).toContain('[ticket run] answer: {"made":true,"message":"opened #3"}')
  })

  it('made, then taken-if: says it is not there: the seed did not take, with both messages', async () => {
    const h = harness((c) => ({ stdout: c.startsWith('make') ? made('opened') : taken(false, 'still absent') }))
    const r = await outcome(h)
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toContain('made: opened; taken-if: still absent')
  })

  it('the answer is read from the last stdout line, whatever came before it and whatever the exit code was', async () => {
    const h = harness((c) => ({
      stdout: c.startsWith('make') ? `building…\n${made('ok')}\n\n` : `noise\n${taken(c === '' ? false : true)}`,
      exitCode: 7,
    }))
    expect((await outcome(h))._tag).toBe('Success')
  })

  it('makes no model call besides the params call, and bills that one', async () => {
    const h = harness((c) => ({
      stdout: c.startsWith('make') ? made() : h.calls.length === 1 ? taken(false) : taken(true),
    }))
    await outcome(h)
    expect(h.asked).toEqual([{ callId: 'verify:stamp:seed:1:params', model: 'claude-haiku-5-5' }])
    expect(h.spent).toEqual([{ costUsd: 0.01, model: 'claude-haiku-5-5' }])
  })
})

describe('params are environment variables', () => {
  it('a seed whose taken-if: reads os.environ["title"] is skipped on a second given: for the same title', async () => {
    const db = new Set<string>()
    // Neither command names `$title`: a Python or Node seed reads it from the environment, so a gate that wanted the
    // shell reference would run the line twice.
    const reads: SeedEntry = { ...seed, run: 'make {run:dir}/x', takenIf: 'check on {port:web}' }
    const h = harness(
      (command, call) => {
        // The commands read their param from the environment, as a Python or Node seed does.
        const title = call.params['title']!
        if (command.startsWith('make')) {
          db.add(title)
          return { stdout: made(`made ${title}`) }
        }
        return { stdout: taken(db.has(title), db.has(title) ? 'there' : 'absent') }
      },
      {},
      [reads],
    )
    expect((await outcome(h))._tag).toBe('Success')
    expect(h.calls.map((c) => c.command.split(' ')[0])).toEqual(['check', 'make', 'check'])
    const before = h.calls.length
    expect((await outcome(h))._tag).toBe('Success')
    // The second line: one call, `taken-if:`, and it is skipped.
    expect(h.calls.slice(before).map((c) => c.command.split(' ')[0])).toEqual(['check'])
    expect(h.text()).toContain('ticket: skipped (taken)')
    expect(h.calls.every((c) => c.params['title'] === 'Foundation')).toBe(true)
  })

  it('a different title is not taken', async () => {
    const db = new Set<string>(['Other'])
    const h = harness((command, call) =>
      command.startsWith('make')
        ? (db.add(call.params['title']!), { stdout: made() })
        : { stdout: taken(db.has(call.params['title']!)) },
    )
    await outcome(h)
    expect(h.calls.map((c) => c.command.split(' ')[0])).toEqual(['check', 'make', 'check'])
  })
})

describe('is_error is never read as not taken', () => {
  it('from the first taken-if:: the line stops with its message and run: is not called', async () => {
    const h = harness(() => ({ stdout: isError('HTTP 429 from the store') }))
    const r = await outcome(h)
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toContain('taken-if answered is_error: HTTP 429 from the store')
    expect(h.calls).toHaveLength(1)
  })

  it('from run:: the line stops with its message and taken-if: is not called again', async () => {
    const h = harness((c) => ({
      stdout: c.startsWith('make') ? isError('the project seed has not run') : taken(false),
    }))
    const r = await outcome(h)
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toContain('run answered is_error: the project seed has not run')
    expect(h.calls).toHaveLength(2)
  })

  it('from the second taken-if::the line stops with its message', async () => {
    const h = harness((c) => ({
      stdout: c.startsWith('make') ? made() : h.calls.length === 1 ? taken(false) : isError('store would not open'),
    }))
    const r = await outcome(h)
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toContain('taken-if answered is_error: store would not open')
  })

  it('a last line that is not JSON is is_error quoting it, cut', async () => {
    const h = harness(() => ({ stdout: `fine\n${'x'.repeat(500)}\n` }))
    const r = await outcome(h)
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toContain('not JSON')
    expect(failure(r).message).toContain('x'.repeat(200))
    expect(failure(r).message).not.toContain('x'.repeat(201))
    expect(h.calls).toHaveLength(1)
  })

  it('a JSON line with neither taken, made nor is_error is is_error; so is a command that printed nothing', async () => {
    const h = harness(() => ({ stdout: json({ ok: true }) }))
    expect(failure(await outcome(h)).message).toContain('{"ok":true}')
    const none = harness(() => ({ stdout: '', exitCode: 1 }))
    expect(failure(await outcome(none)).message).toContain('printed no answer')
  })

  it('a command killed at the timeout is is_error', async () => {
    const h = harness(() => ({ timedOut: true, stdout: taken(true) }))
    const r = await outcome(h)
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toContain('killed at the timeout')
  })
})

describe('what is broken and what is red', () => {
  it('a shell that cannot run is the environment’s failure, and an interruption is broken, not red', async () => {
    const h = harness(() => ({}), {
      shell: () => Effect.fail({ _tag: 'SeedFailed', message: 'no sandbox here' } as never),
    })
    expect(failure(await outcome(h))).toMatchObject({
      _tag: 'SeedFailed',
      message: expect.stringContaining('no sandbox here'),
    })

    const ctl = new AbortController()
    const stopped = harness(() => (ctl.abort(), { stdout: taken(true) }), { signal: ctl.signal })
    const r = await outcome(stopped)
    expect(failure(r)._tag).toBe('SeedFailed')
    expect(failure(r).message).toContain('interrupted')
  })

  it('the environment’s deadline binds the whole line, the params call included, and each command gets the time left', async () => {
    const h = harness(() => ({ stdout: taken(true) }))
    h.deps.model.ask = () =>
      Effect.sync(
        (): ModelAnswer => (h.tick(130_000), { answer: { ticket: { title: 'x' } }, costUsd: 0, failure: null }),
      )
    const r = await outcome(h)
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toContain('2m')
    expect(h.calls).toEqual([])

    const left = harness(() => ({ stdout: taken(true) }))
    await outcome(left)
    expect(left.calls[0]!.timeoutMs).toBe(120_000)
  })

  it('a name with no seed, a refused seed, and an unreadable list fail without asking a model', async () => {
    const none = harness(() => ({}))
    expect(failure(await outcome(none, 'nope')).message).toBe('no seed named "nope" under verify.seeds')
    const refused = harness(() => ({}), {
      seeds: Effect.succeed({ seeds: [], refused: [{ dir: '/s/ticket/', reason: 'the frontmatter has no run:' }] }),
    })
    expect(failure(await outcome(refused)).message).toBe('the seed "ticket" was refused: the frontmatter has no run:')
    const unread = harness(() => ({}), { seeds: Effect.fail({ message: 'EACCES' }) })
    expect(failure(await outcome(unread)).message).toBe('the seeds could not be read: EACCES')
    for (const h of [none, refused, unread]) expect(h.asked).toEqual([])
  })

  it('a /tcp port is said in seeds.log, in the result and on a failure', async () => {
    const h = harness(() => ({ stdout: taken(true) }), { tcp: true })
    const r = await outcome(h)
    expect((r as { success: { note: string } }).success.note).toBe(TCP_SENTENCE)
    expect(h.text()).toContain(TCP_SENTENCE)
    const bad = harness(() => ({ stdout: isError('x') }), { tcp: true })
    expect(failure(await outcome(bad)).message).toContain(TCP_SENTENCE)
  })

  it('the log holds every command’s whole output, both streams, then its exit code and its answer', async () => {
    const h = harness(() => ({ stdout: taken(true), log: 'warning on stderr\n', exitCode: 3 }))
    await outcome(h)
    const text = h.text()
    expect(text).toContain('[ticket taken-if] $ check "$title" on 47811')
    expect(text.indexOf('warning on stderr')).toBeLessThan(text.indexOf('[ticket taken-if] exit code 3'))
    expect(text.indexOf('exit code 3')).toBeLessThan(text.indexOf('[ticket taken-if] answer:'))
  })

  it('a log is told one line from another by its number', async () => {
    const h = harness(() => ({ stdout: isError('x') }), {
      logPath: '/runs/seeds.log',
    })
    const a = await outcome(h)
    const b = await outcome(h)
    const idOf = (r: Awaited<ReturnType<typeof outcome>>) => /invocation: (\S+)/i.exec(failure(r).message)?.[1]
    expect(failure(a).message).toContain('seeds.log: /runs/seeds.log')
    expect(idOf(a)).toBeDefined()
    expect(idOf(b)).toBeDefined()
    expect(idOf(a)).not.toBe(idOf(b))
  })
})

describe('the params call', () => {
  const alt: SeedEntry = {
    ...seed,
    params: { until: 'a commit', red: 'a test', note: 'a note' },
    optional: ['until', 'red', 'note'],
    oneOf: [['until', 'red']],
  }
  const inline = (answer: unknown) => harness(() => ({ stdout: taken(true) }), {}, [alt], answer)

  it('an answer setting both of a one-of group is asked for again once, then refused naming them', async () => {
    const h = inline({ ticket: { until: 'abc', red: 'x' } })
    const r = await outcome(h)
    expect(failure(r).message).toContain('outside the schema')
    expect(failure(r).message).toContain('until, red')
    expect(h.asked.map((a) => a.callId)).toEqual(['verify:stamp:seed:1:params', 'verify:stamp:seed:1:2:params'])
    expect(h.spent).toHaveLength(2)
  })

  it('an answer setting neither passes, with both empty, and the log says so', async () => {
    const h = inline({ ticket: {} })
    expect((await outcome(h))._tag).toBe('Success')
    expect(h.text()).toContain('until is empty')
    expect(h.calls[0]!.params).toEqual({ until: '', red: '', note: '' })
  })

  it('a params call that answers nothing, or outside the schema, is the line not taken, and no seed runs', async () => {
    const h = harness(() => ({ stdout: taken(true) }))
    h.deps.model.ask = () => Effect.succeed({ answer: null, costUsd: 0.01, failure: 'timeout' })
    expect(failure(await outcome(h)).message).toContain('the model did not choose the params: timeout')
    const wrong = harness(() => ({ stdout: taken(true) }), {}, [seed], { ticket: { nope: 'x' } })
    expect(failure(await outcome(wrong)).message).toContain('outside the schema')
    expect(h.calls).toEqual([])
    expect(wrong.calls).toEqual([])
  })
})

const chain: SeedEntry[] = [
  {
    ...seed,
    name: 'project',
    params: { project: 'the project' },
    dir: '/s/project',
    run: 'make-project',
    takenIf: 'check-project',
  },
  { ...seed, name: 'ticket', needs: ['project'], dir: '/s/ticket', run: 'make-ticket', takenIf: 'check-ticket' },
  {
    ...seed,
    name: 'attempt',
    needs: ['ticket'],
    params: {},
    dir: '/s/attempt',
    run: 'make-attempt',
    takenIf: 'check-attempt',
    takenWhen: 'the board shows the attempt for {port:web}',
  },
]
const chainAnswer = { project: { project: 'shop' }, ticket: { title: 'first' }, attempt: {} }

describe('chainOf', () => {
  it('a chain of one, a chain of three, and a diamond that runs its base once, parents first', () => {
    expect(chainOf('project', chain).map((s) => s.name)).toEqual(['project'])
    expect(chainOf('attempt', chain).map((s) => s.name)).toEqual(['project', 'ticket', 'attempt'])
    const diamond: SeedEntry[] = [
      { ...seed, name: 'base' },
      { ...seed, name: 'left', needs: ['base'] },
      { ...seed, name: 'right', needs: ['base'] },
      { ...seed, name: 'top', needs: ['left', 'right'] },
    ]
    expect(chainOf('top', diamond).map((s) => s.name)).toEqual(['base', 'left', 'right', 'top'])
  })
})

describe('a chain through the port', () => {
  /** What exists: a seed's check says yes once its `make-` ran (or it was there already). */
  const world = (there: Set<string>) => (command: string) => {
    if (command.startsWith('make-')) {
      there.add(command.slice(5))
      return { stdout: made(command) }
    }
    return { stdout: taken(there.has(command.slice(6))) }
  }

  it('asks once for every seed’s params, runs parents first, and says what became of each seed', async () => {
    const there = new Set<string>()
    const h = harness(world(there), {}, chain, chainAnswer)
    const r = await outcome(h, 'attempt', 'a ticket in shop')
    expect(r._tag).toBe('Success')
    expect(h.asked).toHaveLength(1)
    expect(h.text()).toContain('=== chain: project → ticket → attempt')
    expect(h.text()).toContain('params project: project="shop"')
    expect(h.text()).toContain('params attempt: (none)')
    expect(h.calls.map((c) => c.command)).toEqual([
      'check-project',
      'make-project',
      'check-project',
      'check-ticket',
      'make-ticket',
      'check-ticket',
      'check-attempt',
      'make-attempt',
      'check-attempt',
    ])
    expect(h.calls.filter((c) => c.cwd === '/s/ticket').every((c) => c.params['title'] === 'first')).toBe(true)
    expect(h.events).toEqual([
      { kind: 'chain', names: ['project', 'ticket', 'attempt'] },
      { kind: 'params', seed: 'project', params: { project: 'shop' } },
      { kind: 'params', seed: 'ticket', params: { title: 'first' } },
      { kind: 'params', seed: 'attempt', params: {} },
      { kind: 'took', seed: 'project' },
      { kind: 'took', seed: 'ticket' },
      // The lowest seed ends in taken-when, which the runner checks after the port returns: not said to have taken here.
    ])
    // The lowest seed's taken-when: is handed to the runner, expanded, and costs no model call of the port's own.
    const takenWhen = (r as { success: { takenWhen: { description: string; usd: number } } }).success.takenWhen
    expect(takenWhen.description).toBe('the board shows the attempt for 47811')
    expect(takenWhen.usd).toBe(0)
  })

  it('a parent that is already taken is skipped, and nothing else of it runs', async () => {
    const there = new Set<string>(['project'])
    const h = harness(world(there), {}, chain, chainAnswer)
    expect((await outcome(h, 'attempt', 's'))._tag).toBe('Success')
    expect(h.calls.filter((c) => c.cwd === '/s/project').map((c) => c.command)).toEqual(['check-project'])
    expect(h.text()).toContain('project: skipped (taken)')
    expect(h.text()).toContain('ticket: took')
  })

  it('a needed seed whose run: is_error names itself and the seed that needs it', async () => {
    const h = harness(
      (c) =>
        c === 'make-ticket'
          ? { stdout: isError('project shop is not registered; run the project seed first') }
          : { stdout: taken(c === 'check-project') },
      {},
      chain,
      chainAnswer,
    )
    const r = await outcome(h, 'attempt', 's')
    expect(failure(r)._tag).toBe('SeedNotTaken')
    expect(failure(r).message).toContain('"ticket", which "attempt" needs')
    expect(failure(r).message).toContain('run the project seed first')
    expect(h.calls.some((c) => c.cwd === '/s/attempt')).toBe(false)
  })

  it('a lowest seed that is skipped still hands its taken-when: to the runner', async () => {
    const there = new Set<string>(['project', 'ticket', 'attempt'])
    const h = harness(world(there), {}, chain, chainAnswer)
    const r = await outcome(h, 'attempt', 's')
    expect((r as { success: { takenWhen: unknown } }).success.takenWhen).not.toBeNull()
    expect(h.events).toContainEqual({ kind: 'skipped', seed: 'attempt' })
  })
})

describe('a proof of a seed (#1879) is the line with its lowest seed proved, not made', () => {
  it('makes one params call, then calls only the commands the five steps name', async () => {
    const rows = new Set<string>()
    const h = harness((command, c) =>
      command.startsWith('make')
        ? (rows.add(c.params['title']!), { stdout: made() })
        : { stdout: taken(rows.has(c.params['title']!)) },
    )
    const r = await Effect.runPromise(
      makeSeedProof({ ...h.deps, nonce: () => 'abc' })('ticket', 'a ticket called Foundation').pipe(Effect.result),
    )
    expect(r._tag).toBe('Success')
    expect(h.asked).toHaveLength(1)
    expect(h.calls.map((c) => c.params['title'])).toEqual(['Foundation', 'Foundation', 'Foundation', 'Foundationabc'])
    expect(h.text()).toContain('ticket: proven')
  })

  it('a wrong answer fails as not taken, with the step', async () => {
    const h = harness(() => ({ stdout: taken(true) }))
    const r = await Effect.runPromise(makeSeedProof(h.deps)('ticket', 'a ticket called Foundation').pipe(Effect.result))
    expect(failure(r as never)._tag).toBe('SeedNotTaken')
    expect(failure(r as never).message).toMatch(/^step 1 — taken-if/)
  })
})

describe('the params call is given the given: lines before it (#1963)', () => {
  const parent: SeedEntry = { ...seed, name: 'attempt', params: { results: 'yes or no' }, needs: [] }
  const child: SeedEntry = { ...seed, name: 'wait', params: {}, needs: ['attempt'] }
  const both = [parent, child]
  const answers = { attempt: { results: 'yes' }, wait: {} }

  const run = async (before: Parameters<ReturnType<typeof makeSeedPort>>[2]) => {
    const prompts: string[] = []
    const h = harness(
      (command) => ({ stdout: command.startsWith('make') ? made() : taken(true) }),
      {
        model: {
          ask: (q) =>
            Effect.sync((): ModelAnswer => {
              prompts.push(q.prompt)
              return { answer: answers, costUsd: 0, failure: null }
            }),
        },
      },
      both,
    )
    const r = await Effect.runPromise(h.port('wait', 'wait for a person', before).pipe(Effect.result))
    return { r, prompts, h }
  }

  it('the earlier line, its sentence and params are in the prompt, and what it returns names its chain', async () => {
    const first = await run(undefined)
    expect(first.r._tag).toBe('Success')
    expect(first.prompts[0]).not.toContain('ran before this one')
    const ran = (first.r as { success: { ran: unknown } }).success.ran
    expect(ran).toEqual({
      seed: 'wait',
      sentence: 'wait for a person',
      params: { attempt: { results: 'yes' }, wait: {} },
    })
    const second = await run([
      { seed: 'attempt', sentence: 'an attempt that went red', params: { attempt: { results: 'yes' } } },
    ])
    expect(second.prompts[0]).toContain('- attempt — an attempt that went red\n  attempt: results="yes"')
    expect(second.h.text()).toContain('before: attempt (attempt)')
  })

  it('with the parent’s params repeated, its taken-if: says it is there and its run: is not called', async () => {
    const h = harness((command) => ({ stdout: command.startsWith('make') ? made() : taken(true) }), {}, both, answers)
    await Effect.runPromise(h.port('wait', 'wait', []).pipe(Effect.result))
    expect(h.calls.filter((c) => c.command.startsWith('make'))).toHaveLength(0)
  })
})

describe('the params call ends at a misfit and is asked once more (#2002)', () => {
  const misfit: ModelAnswer = { answer: null, costUsd: null, failure: 'no-structured-answer: ended', misfit: true }
  const good: ModelAnswer = { answer: { ticket: { title: 'Foundation' } }, costUsd: 0.01, failure: null }
  const conflict: ModelAnswer = { answer: { ticket: { title: 'Foundation', both: 'x' } }, costUsd: 0.01, failure: null }
  const go = async (replies: ModelAnswer[]) => {
    const seen: { callId: string; misfit?: string }[] = []
    const h = harness((command) => ({ stdout: command.startsWith('make') ? made() : taken(true) }), {
      model: {
        ask: (q) =>
          Effect.sync((): ModelAnswer => {
            seen.push({ callId: q.callId, ...(q.misfit === undefined ? {} : { misfit: q.misfit }) })
            return replies.shift() ?? good
          }),
      },
    })
    const r = await Effect.runPromise(h.port('ticket', 'a ticket called Foundation', undefined).pipe(Effect.result))
    return { r, seen, spent: h.spent }
  }
  it('asks to end, and goes on with the second answer, each call given to spent', async () => {
    const { r, seen, spent } = await go([misfit, good])
    expect(r._tag).toBe('Success')
    expect(seen.map((s) => s.callId)).toEqual(['verify:stamp:seed:1:params', 'verify:stamp:seed:1:2:params'])
    expect(seen.every((s) => s.misfit === 'end')).toBe(true)
    expect(spent).toHaveLength(2)
  })
  it('two misfits end as no answer, and any other failure is not asked again', async () => {
    const two = await go([misfit, misfit, good])
    expect(two.seen).toHaveLength(2)
    expect(two.r._tag).toBe('Failure')
    const mixed = await go([misfit, conflict, good])
    expect(mixed.seen).toHaveLength(2)
    const other = await go([{ answer: null, costUsd: 0, failure: 'timeout' }, good])
    expect(other.seen).toHaveLength(1)
  })
})
