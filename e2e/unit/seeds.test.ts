import { parsePayload, reduceAttempt, reduceTicket, rerunHeadOf, savedHeadOf, ticketStream } from '@lingtai/domain'
/** The seeds against the memory store: the history a seed states is one the record functions can reach. */
import { allowedResolutions } from '@lingtai/domain/wait'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { landingsInFlight, listPrs, readDraft } from '@lingtai/project'
import { parseSeedMd } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { rerunStepFirstAmongSavedWork } from '../../apps/board/src/lib/saved-fix-work.ts'
import { argsOf, attemptArgs, landingArgs, prTakenArgs, projectArgs, ticketArgs } from '../seeds/lib/args.ts'
import { projectNamed } from '../seeds/lib/main.ts'
import { NeedsFirst, attempt, homeOf, landing, prHistory, project, ticket } from '../seeds/lib/seeds.ts'
import { NotThere, answerOf, exitCodeOf } from '../seeds/lib/answer.ts'
import { attemptTaken, landingTaken, prHistoryTaken, projectTaken, ticketTaken } from '../seeds/lib/taken.ts'
import { wait, waitArgs, waitTaken } from '../seeds/wait/wait.ts'

type Store = ReturnType<typeof createMemoryEventStore>
const recipes: string[] = []
/** A project's ticket table as `source.tickets: db` keeps it: numbered from 1, per project, in the order opened. */
const envOf = (store: Store) => {
  const opened = new Map<string, number>()
  return {
    store,
    recipe: (p: string) => Effect.sync(() => void recipes.push(p)),
    nextTicket: (p: string) => Effect.sync(() => (opened.get(p) ?? 0) + 1),
    openTicket: (p: string) => Effect.sync(() => opened.set(p, (opened.get(p) ?? 0) + 1).get(p)!),
  }
}
const go = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e)
const taken = (store: Store) => ({ store, hasRecipe: () => true })
/** `prHistory` makes no project of its own: the project seed runs first, as the chain does. */
const run = (_name: string, args: { project: string } & Record<string, unknown>) => {
  const store = createMemoryEventStore()
  const env = envOf(store)
  return {
    store,
    done: go(project({ project: args.project }, env).pipe(Effect.andThen(prHistory(args as never, env)))),
  }
}

describe('prHistory', () => {
  it('reads PR 1 merged, PR 2 closed, and PR 2 ticket handed back to the draft', async () => {
    const { store, done } = run('prHistory', { project: 'demo', merged: [1], closed: [2] })
    await done
    const prs = await Effect.runPromise(listPrs('demo', store))
    expect(prs.map((p) => [p.n, p.status])).toEqual([
      [1, 'merged'],
      [2, 'closed'],
      [3, 'draft'],
    ])
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket)).toEqual(['2'])
    expect(recipes).toContain('demo')
  })

  it('keeps every ticket a closed PR handed back when a later PR is closed', async () => {
    const { store, done } = run('prHistory', { project: 'demo', closed: [1, 2] })
    await done
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket).sort()).toEqual(['1', '2'])
  })

  it('accepts a closed PR whose tickets a later merged PR took', async () => {
    const { store, done } = run('prHistory', { project: 'demo', closed: [1], merged: [2] })
    await done
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket)).toEqual([])
  })

  it('fails by name when a record function refuses', async () => {
    const { done } = run('prHistory', { project: 'twice', merged: [1, 1] })
    await expect(done).rejects.toThrow(/prHistory/)
  })
})

describe('ticket and attempt', () => {
  const chain = async () => {
    const store = createMemoryEventStore()
    const env = envOf(store)
    await go(project({ project: 'demo' }, env))
    return { store, env }
  }
  const ended = async (store: Store, n: string) => {
    const claim = (await store.read(ticketStream('demo', n))).find((e) => e.type === 'TicketClaimed')!
    const rows = await store.read((claim.data as { runId: string }).runId)
    return { rows, ended: rows.filter((e) => e.type === 'StepEnded').map((e) => (e.data as any).outcome) }
  }

  it('reads ticket 1 through review back as five accepted steps and an open proposed', async () => {
    const { store, env } = await chain()
    await go(ticket({ project: 'demo', number: '1', title: 'Waiting' }, env))
    await go(attempt({ project: 'demo', ticket: '1', until: 'review', home: '/h' }, env))
    const { rows, ended: steps } = await ended(store, '1')
    expect(steps.map((o) => o.step)).toEqual(['admit', 'prepared', 'implement', 'build', 'review'])
    expect(steps.every((o) => o.actions.every((a: any) => a.result.assessment?.verdict !== 'refused'))).toBe(true)
    const last = rows[rows.length - 1]!
    expect([last.type, (last.data as any).step]).toEqual(['StepStarted', 'proposed'])
    expect(steps[0].actions[0].evidence.length).toBeGreaterThan(100)
    // The claim is the ticket seed's alone: the attempt wrote none.
    expect((await store.read(ticketStream('demo', '1'))).filter((e) => e.type === 'TicketClaimed')).toHaveLength(1)
  })

  it('reads ticket 1 red at build back with its evidence exactly as given and its worktree', async () => {
    const { store, env } = await chain()
    await go(ticket({ project: 'demo', number: '1', title: '', kind: '' }, env))
    await go(
      attempt({ project: 'demo', ticket: '1', red: 'build', evidence: 'x y\nz', worktree: '/w/p', home: '/h' }, env),
    )
    const { rows, ended: steps } = await ended(store, '1')
    expect(steps.map((o) => o.step)).toEqual(['admit', 'prepared', 'implement', 'build'])
    expect(steps[3].actions[0].evidence).toBe('x y\nz')
    expect(steps[3].actions[0].result.assessment.verdict).toBe('refused')
    expect(steps[0].actions[0].evidence).toBe('/w/p')
    expect(rows[rows.length - 1]!.type).toBe('StepEnded')
    const claim = (await store.read(ticketStream('demo', '1'))).find((e) => e.type === 'TicketClaimed')!
    expect(claim.data).toMatchObject({ title: null, kind: 'feature', runId: expect.stringMatching(/^pass-/) })
  })

  it('leaves the step after an until step begun', async () => {
    const { store, env } = await chain()
    await go(ticket({ project: 'demo', number: '1' }, env))
    await go(attempt({ project: 'demo', ticket: '1', until: 'admit', home: '/h' }, env))
    const { rows } = await ended(store, '1')
    expect(rows.map((e) => e.type)).toEqual(['RunStarted', 'StepStarted', 'StepEnded', 'StepStarted'])
    expect((rows[3]!.data as any).step).toBe('prepared')
  })

  it('refuses a number the table would not give next, before it opens or claims anything', async () => {
    const { store, env } = await chain()
    const e = await go(Effect.flip(ticket({ project: 'demo', number: '201' }, env)))
    expect(e.message).toMatch(/the next one is 1, not 201; ask for 1/)
    expect(await store.read(ticketStream('demo', '201'))).toEqual([])
    await go(ticket({ project: 'demo', number: '1' }, env))
    await go(ticket({ project: 'demo', number: '2' }, env))
    expect((await go(Effect.flip(ticket({ project: 'demo', number: '2' }, env)))).message).toMatch(/next one is 3/)
  })

  it('refuses with the seed to run first when the parent is absent', async () => {
    const store = createMemoryEventStore()
    const env = envOf(store)
    const t = await go(Effect.flip(ticket({ project: 'demo', number: '1' }, env)))
    expect(t).toBeInstanceOf(NeedsFirst)
    expect(t.message).toMatch(/run the project seed first/)
    const p = await go(Effect.flip(prHistory({ project: 'demo', merged: [1] }, env)))
    expect(p).toBeInstanceOf(NeedsFirst)
    await go(project({ project: 'demo' }, env))
    const a = await go(Effect.flip(attempt({ project: 'demo', ticket: '1', until: 'review', home: '/h' }, env)))
    expect(a).toBeInstanceOf(NeedsFirst)
    expect(a.message).toMatch(/run the ticket seed first/)
  })

  it('answers each taken check as not taken on an empty store, and taken after its seed', async () => {
    const empty = taken(createMemoryEventStore())
    const no = (e: Effect.Effect<unknown, Error>) => go(Effect.flip(e))
    expect((await no(projectTaken({ project: 'demo' }, empty))).message).toBe('project demo is not registered')
    // An absent row is `NotThere`, the one failure a check answers `taken: false` for.
    expect(await no(projectTaken({ project: 'demo' }, empty))).toBeInstanceOf(NotThere)
    await no(ticketTaken({ project: 'demo', number: '1' }, empty))
    await no(attemptTaken({ project: 'demo', ticket: '1', until: 'review' }, empty))
    await no(prHistoryTaken({ project: 'demo', merged: [], closed: [] }, empty))

    const { store, env } = await chain()
    const t = taken(store)
    await go(projectTaken({ project: 'demo' }, t))
    // Registered but nothing else yet: still not taken, and without a crash.
    await no(ticketTaken({ project: 'demo', number: '1' }, t))
    await no(prHistoryTaken({ project: 'demo', merged: [], closed: [] }, t))
    await go(ticket({ project: 'demo', number: '1', title: 'T' }, env))
    await go(ticketTaken({ project: 'demo', number: '1', title: 'T' }, t))
    await no(ticketTaken({ project: 'demo', number: '1', title: 'Other' }, t))
    await no(attemptTaken({ project: 'demo', ticket: '1', until: 'review' }, t))
    await go(attempt({ project: 'demo', ticket: '1', until: 'review', home: '/h' }, env))
    await go(attemptTaken({ project: 'demo', ticket: '1', until: 'review' }, t))
    await no(attemptTaken({ project: 'demo', ticket: '1', until: 'build' }, t))
    await no(attemptTaken({ project: 'demo', ticket: '1', red: 'build' }, t))
    await go(ticket({ project: 'demo', number: '2' }, env))
    await go(attempt({ project: 'demo', ticket: '2', red: 'review', evidence: 'bad', home: '/h' }, env))
    await go(attemptTaken({ project: 'demo', ticket: '2', red: 'review', evidence: 'bad' }, t))
    await no(attemptTaken({ project: 'demo', ticket: '2', red: 'review', evidence: 'other' }, t))
    await no(attemptTaken({ project: 'demo', ticket: '2', red: 'build' }, t))
    await go(prHistory({ project: 'demo', merged: [1], closed: [2] }, env))
    await go(prHistoryTaken({ project: 'demo', merged: [1], closed: [2] }, t))
    await go(prHistoryTaken({ project: 'demo', merged: [], closed: [] }, t))
    // PR 1 and PR 2 each landed a ticket of their own, numbered after the two above.
    expect((await Effect.runPromise(readDraft('demo', store))).map((d) => d.ticket)).toEqual(['4'])
    await no(prHistoryTaken({ project: 'demo', merged: [2], closed: [] }, t))
    await no(waitTaken({ project: 'demo', ticket: '2' }, t))
  })
})

describe('wait', () => {
  const chain = async (shape: Parameters<typeof attempt>[0] extends infer A ? Partial<A> : never) => {
    const store = createMemoryEventStore()
    const env = envOf(store)
    await go(project({ project: 'demo' }, env))
    await go(ticket({ project: 'demo', number: '1' }, env))
    await go(attempt({ project: 'demo', ticket: '1', home: '/h', ...shape } as never, env))
    return { store, env }
  }
  const claimOf = async (store: Store) =>
    (await store.read(ticketStream('demo', '1'))).find((e) => e.type === 'TicketClaimed')!.data as { runId: string }

  it('leaves the ticket blocked on a person, with the five decisions a red build allows', async () => {
    const { store, env } = await chain({ red: 'build', evidence: 'build failed: 3 tests' })
    await go(wait({ project: 'demo', ticket: '1' }, env))
    const { runId } = await claimOf(store)
    const state = reduceTicket(await store.read(ticketStream('demo', '1')))
    expect(state.lifecycle).toMatchObject({ status: 'blocked' })
    const reason = (state.lifecycle as any).reason ?? (state.lifecycle as any).wait?.reason
    expect(reason).toMatchObject({
      _tag: 'ProposedEscalated',
      run: { runId },
      proposal: { _tag: 'BuildRed', output: 'build failed: 3 tests' },
    })
    const tags = allowedResolutions(reason)
    expect(tags).toEqual(['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close', 'FixRefusal', 'RedoStep'])
    expect(rerunStepFirstAmongSavedWork(tags)).toEqual([
      'FixRefusal',
      'RedoStep',
      'StartNewAttempt',
      'EditBodyAndStartNewAttempt',
      'Close',
    ])
  })

  it('routes on the pass stream naming the red StepEnded, without repeating its output', async () => {
    const { store, env } = await chain({ red: 'build' })
    await go(wait({ project: 'demo', ticket: '1' }, env))
    const { runId } = await claimOf(store)
    const rows = await store.read(runId)
    const red = rows.filter((e) => e.type === 'StepEnded').at(-1)!
    const routed = rows.at(-1)!
    expect(routed.type).toBe('ProposalRouted')
    const data = routed.data as any
    expect(data.offer.ended).toEqual({ version: red.version, action: 'test' })
    expect(data.offer.proposal).toEqual({ _tag: 'BuildRed' })
    expect(parsePayload('ProposalRouted', data)).toEqual(data)
    expect(data.decision._tag).toBe('Escalated')
    // The publish a stop makes before asking a person: without a saved head the page draws *cannot continue* cards.
    expect(rows.at(-2)!.type).toBe('RunRefsPublished')
    const state = reduceAttempt(rows)
    expect(savedHeadOf(state)).toMatchObject({ _tag: 'Saved', ref: 'agent/1' })
    expect(rerunHeadOf(state)).toMatchObject({ atRef: 'agent/1' })
  })

  it('refuses each attempt it cannot make a build-red wait of, naming the case', async () => {
    const refusal = async (shape: Record<string, unknown>) => {
      const { env } = await chain(shape)
      const e = await go(Effect.flip(wait({ project: 'demo', ticket: '1' }, env)))
      expect(e).toBeInstanceOf(NeedsFirst)
      return e.message
    }
    expect(await refusal({ until: 'review' })).toMatch(/still running at proposed/)
    expect(await refusal({ red: 'review' })).toMatch(/red review/)
    const store = createMemoryEventStore()
    const env = envOf(store)
    await go(project({ project: 'demo' }, env))
    expect((await go(Effect.flip(wait({ project: 'demo', ticket: '1' }, env)))).message).toMatch(/ticket seed first/)
    await go(ticket({ project: 'demo', number: '1' }, env))
    expect((await go(Effect.flip(wait({ project: 'demo', ticket: '1' }, env)))).message).toMatch(/no attempt/)
  })

  it('refuses a second wait and a reason that is not the red evidence', async () => {
    const { env } = await chain({ red: 'build', evidence: 'e1' })
    const other = await go(Effect.flip(wait({ project: 'demo', ticket: '1', reason: 'else' }, env)))
    expect(other.message).toMatch(/reason is the red build's own evidence/)
    await go(wait({ project: 'demo', ticket: '1', reason: 'e1' }, env))
    const twice = await go(Effect.flip(wait({ project: 'demo', ticket: '1' }, env)))
    expect(twice).toBeInstanceOf(NeedsFirst)
    expect(twice.message).toMatch(/already routed/)
  })

  it('answers not taken before the seed and taken after it', async () => {
    const { store, env } = await chain({ red: 'build', evidence: 'e1' })
    const t = taken(store)
    await go(Effect.flip(waitTaken({ project: 'demo', ticket: '1' }, t)))
    await go(wait({ project: 'demo', ticket: '1' }, env))
    await go(waitTaken({ project: 'demo', ticket: '1' }, t))
    await go(waitTaken({ project: 'demo', ticket: '1', reason: 'e1' }, t))
    await go(Effect.flip(waitTaken({ project: 'demo', ticket: '1', reason: 'other' }, t)))
    expect(waitArgs(['--project', 'demo', '--ticket', '1', '--reason', ''])).toEqual({ project: 'demo', ticket: '1' })
    expect(waitArgs(['--project', 'demo'])).toHaveProperty('refused')
  })
})

describe('the seed flags', () => {
  it('treats an empty value as absent and requires exactly one of until and red', () => {
    expect(
      attemptArgs([
        '--project',
        'demo',
        '--ticket',
        '201',
        '--until',
        'review',
        '--red',
        '',
        '--evidence',
        '',
        '--worktree',
        '',
      ]),
    ).toEqual({
      project: 'demo',
      ticket: '201',
      until: 'review',
    })
    expect(
      attemptArgs(['--project', 'demo', '--ticket', '2', '--until', '', '--red', 'build', '--evidence', 'e']),
    ).toEqual({
      project: 'demo',
      ticket: '2',
      red: 'build',
      evidence: 'e',
    })
    expect(attemptArgs(['--project', 'demo', '--ticket', '2', '--until', 'build', '--red', 'build'])).toHaveProperty(
      'refused',
    )
    expect(attemptArgs(['--project', 'demo', '--ticket', '2', '--until', '', '--red', ''])).toHaveProperty('refused')
    expect(attemptArgs(['--project', 'demo', '--ticket', '2', '--red', 'implement'])).toHaveProperty('refused')
    expect(attemptArgs(['--project', 'demo', '--ticket', '2', '--until', 'proposed'])).toHaveProperty('refused')
  })

  it('reads the ticket and pr-history flags, a list in one value split on spaces and commas', () => {
    expect(ticketArgs(['--project', 'demo', '--number', '201', '--title', ''])).toEqual({
      project: 'demo',
      number: '201',
    })
    expect(ticketArgs(['--project', 'demo'])).toHaveProperty('refused')
    expect(prTakenArgs(['--project', 'demo', '--merged', '1 3,5', '--closed', ''])).toEqual({
      project: 'demo',
      merged: [1, 3, 5],
      closed: [],
    })
    expect(prTakenArgs(['--project', 'demo', '--merged', 'x'])).toHaveProperty('refused')
  })
})

describe('the entry', () => {
  it('refuses to run without E2E_HOME', () => {
    expect(homeOf({})).toEqual({ refused: expect.stringContaining('E2E_HOME is not set') })
    expect(homeOf({ E2E_HOME: '' })).toHaveProperty('refused')
    expect(homeOf({ E2E_HOME: '/t/home' })).toBe('/t/home')
    expect(homeOf({ LINGTAI_HOME: '/t/home' })).toHaveProperty('refused')
  })

  it('has a SEED.md the reader accepts in each seed directory', async () => {
    const { readdirSync, readFileSync, existsSync } = await import('node:fs')
    const root = new URL('../seeds/', import.meta.url)
    const dirs = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/SEED.md`, root)))
      .map((d) => d.name)
    for (const name of dirs) {
      const seed = parseSeedMd(`/seeds/${name}`, readFileSync(new URL(`${name}/SEED.md`, root), 'utf8'))
      expect(seed).not.toHaveProperty('reason')
      expect((seed as { run: string }).run).not.toBe('')
      expect((seed as { takenIf: string }).takenIf).not.toBe('')
    }
  })
})

describe('argsOf', () => {
  it('reads the fields the JSON carried', () => {
    expect(argsOf(['--project', 'demo', '--merged', '1', '--closed', '2', '--closed', '4'])).toEqual({
      project: 'demo',
      merged: [1],
      closed: [2, 4],
    })
    expect(projectArgs(['--project', 'demo'])).toEqual({ project: 'demo' })
  })

  it('refuses an unknown flag, a bad number and a missing project by name', () => {
    expect(argsOf(['--project', 'demo', '--nope', '1'])).toHaveProperty('refused')
    expect(argsOf(['--project', 'demo', '--merged', 'x'])).toEqual({ refused: expect.stringContaining('--merged') })
    expect(argsOf(['--project', 'demo', '--closed', '0'])).toHaveProperty('refused')
    expect(argsOf(['--merged', '1'])).toEqual({ refused: expect.stringContaining('--project') })
  })
})

describe('projectNamed', () => {
  it('attributes an invocation to the project parseArgs would use: the last one', () => {
    expect(projectNamed(['--project', 'alpha', '--project', 'beta', '--unknown', '1'])).toBe('beta')
    expect(projectNamed(['--project=alpha', '--project', 'beta'])).toBe('beta')
    expect(projectNamed(['--project', 'alpha', '--project=beta'])).toBe('beta')
    expect(projectNamed(['--merged', '1'])).toBeNull()
  })
})

describe('landing', () => {
  const upTo = async (until: 'review' | 'build' | null, red?: 'build') => {
    const store = createMemoryEventStore()
    const env = envOf(store)
    await go(project({ project: 'demo' }, env))
    await go(ticket({ project: 'demo', number: '1' }, env))
    if (until !== null || red) {
      await go(attempt({ project: 'demo', ticket: '1', ...(red ? { red } : { until: until! }), home: '/h' }, env))
    }
    return { store, env }
  }
  const runId = async (store: Store) =>
    ((await store.read(ticketStream('demo', '1'))).find((e) => e.type === 'TicketClaimed')!.data as any).runId as string

  it('lands the ticket through the chain and leaves no attempt open', async () => {
    const { store, env } = await upTo('review')
    await go(landing({ project: 'demo', ticket: '1' }, env))
    const rows = await store.read(ticketStream('demo', '1'))
    expect(reduceTicket(rows).lifecycle.status).toBe('landed')
    expect(rows[rows.length - 1]!.type).toBe('TicketLanded')
    expect(rows.some((e) => e.type === 'TicketReleased' || e.type === 'EndActionsResolved')).toBe(false)
    const state = reduceAttempt(await store.read(await runId(store)))
    expect(state.step).toBeNull()
    expect(state.lifecycle.status).toBe('finished')
    expect(state.receipt).not.toBeNull()
    expect(state.steps['merge:land the branch']?.verdict).toBe('passed')
    expect(await go(landingsInFlight('demo', 'lingtai-base', store))).toEqual([])
  })

  it('refuses an attempt that is not waiting at proposed, and writes nothing', async () => {
    for (const [until, red] of [
      ['build', undefined],
      [null, 'build'],
    ] as const) {
      const { store, env } = await upTo(until, red)
      const before = (await store.read(await runId(store))).length
      expect(await go(Effect.flip(landing({ project: 'demo', ticket: '1' }, env)))).toBeInstanceOf(NeedsFirst)
      expect((await store.read(await runId(store))).length).toBe(before)
      expect(reduceTicket(await store.read(ticketStream('demo', '1'))).lifecycle.status).not.toBe('landed')
    }
  })

  it('refuses a second landing by name', async () => {
    const { env } = await upTo('review')
    await go(landing({ project: 'demo', ticket: '1' }, env))
    expect((await go(Effect.flip(landing({ project: 'demo', ticket: '1' }, env)))).message).toMatch(/already landed/)
  })

  it('is taken only after it ran, and the attempt seed stays taken', async () => {
    const { store, env } = await upTo('review')
    const t = taken(store)
    const a = { project: 'demo', ticket: '1' }
    await go(Effect.flip(landingTaken(a, t)))
    await go(attemptTaken({ ...a, until: 'review' }, t))
    await go(landing(a, env))
    await go(landingTaken(a, t))
    expect(await go(attemptTaken({ ...a, until: 'review' }, t))).toEqual([expect.stringMatching(/; landed$/)])
    await go(Effect.flip(attemptTaken({ ...a, until: 'build' }, t)))
  })

  it('parses its flags', () => {
    expect(landingArgs(['--project', 'demo', '--ticket', '1'])).toEqual({ project: 'demo', ticket: '1' })
    expect(landingArgs(['--project', 'demo'])).toHaveProperty('refused')
  })
})

describe('what a seed command prints (#1878)', () => {
  const line = (command: 'run' | 'taken-if', result: Parameters<typeof answerOf>[1]) =>
    JSON.parse(answerOf(command, result)) as Record<string, unknown>

  it('run: made on success, with the message', () => {
    expect(line('run', { ok: true, message: 'ticket demo#1' })).toEqual({ made: true, message: 'ticket demo#1' })
  })

  it('taken-if: taken on success', () => {
    expect(line('taken-if', { ok: true, message: 'project demo' })).toEqual({ taken: true, message: 'project demo' })
  })

  it('a NotThere is taken: false from a check and never is_error', () => {
    expect(line('taken-if', { ok: false, error: new NotThere('project demo is not registered') })).toEqual({
      taken: false,
      message: 'project demo is not registered',
    })
  })

  it('NeedsFirst is is_error, and its message names the seed to run first', () => {
    const a = line('run', { ok: false, error: new NeedsFirst('project demo is not registered; run the project seed first') })
    expect(a).toEqual({ is_error: true, message: 'project demo is not registered; run the project seed first' })
  })

  it('any other failure is is_error, and from a check it is never taken: false (the 429 bug)', () => {
    expect(line('taken-if', { ok: false, error: new Error('EIO: the store would not open') })).toEqual({
      is_error: true,
      message: 'EIO: the store would not open',
    })
    expect(line('taken-if', { ok: false, error: 'a thrown string' })).toEqual({ is_error: true, message: 'a thrown string' })
    // A run: collision (the data is already there) is a failure of the seed, not an absence.
    expect(line('run', { ok: false, error: new NotThere('x') })).toHaveProperty('is_error', true)
  })

  it('a check that cannot read the store fails with something that is not NotThere', async () => {
    const broken = { store: { read: () => Promise.reject(new Error('EIO')) } as unknown as Store, hasRecipe: () => true }
    const exit = await Effect.runPromiseExit(ticketTaken({ project: 'demo', number: '1' }, broken))
    expect(exit._tag).toBe('Failure')
    const cause = exit._tag === 'Failure' ? exit.cause : null
    const errors = cause === null ? [] : cause.reasons.map((r) => ('error' in r ? r.error : 'defect' in r ? r.defect : r))
    expect(errors.some((e) => e instanceof NotThere)).toBe(false)
  })

  it('is one line, and its exit code is 0 for taken and made, 1 for is_error', () => {
    const lines = [
      answerOf('run', { ok: true, message: 'a\nb' }),
      answerOf('taken-if', { ok: false, error: new NotThere('x') }),
      answerOf('run', { ok: false, error: new Error('x') }),
    ]
    for (const l of lines) expect(l).not.toContain('\n')
    expect(lines.map(exitCodeOf)).toEqual([0, 0, 1])
  })
})
