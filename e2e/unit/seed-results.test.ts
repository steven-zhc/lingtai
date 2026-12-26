import { ticketStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { attemptTakenWithResults as attemptTaken } from '../seeds/attempt/results-taken.ts'
import { attemptWithResults } from '../seeds/attempt/results-arg.ts'
import { attemptWithResultsSeed, withResults } from '../seeds/attempt/results.ts'
import { attemptEvents, longWorktree } from '../seeds/lib/attempt.ts'
import { project, ticket } from '../seeds/lib/seeds.ts'

/**
 * `results: yes` on the `attempt` seed (#1961): what the log says of it. The files it writes under the run's `verify/`
 * are the disk half, which is integration by 0060 §1 and is witnessed by the e2e acceptance run, not here.
 */
const go = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e)

const seeded = async (args: { until?: 'review' | 'implement'; red?: 'build'; results?: 'yes' }) => {
  const store = createMemoryEventStore()
  const env = {
    store,
    recipe: () => Effect.void,
    nextTicket: () => Effect.succeed(1),
    openTicket: () => Effect.succeed(1),
  }
  await go(project({ project: 'demo' }, env))
  await go(ticket({ project: 'demo', number: '1', title: 'Results' }, env))
  // The events the `attempt` seed appends, without its disk half: no file is written here (0060 §1).
  const claim = (await store.read(ticketStream('demo', '1'))).find((e) => e.type === 'TicketClaimed')!
  const runId = (claim.data as { runId: string }).runId
  await store.append(
    runId,
    0,
    (args.results === 'yes' ? withResults : (e: ReturnType<typeof attemptEvents>) => e)(
      attemptEvents(runId, {
      project: 'demo',
      ticket: '1',
      worktree: longWorktree('/h', 'demo', '1'),
      evidence: 'the step went red',
      until: args.until ?? null,
      red: args.red ?? null,
    }),
    ),
  )
  return store
}

const buildActions = async (store: Awaited<ReturnType<typeof seeded>>) => {
  const claim = (await store.read(ticketStream('demo', '1'))).find((e) => e.type === 'TicketClaimed')!
  const rows = await store.read((claim.data as { runId: string }).runId)
  const build = rows.map((e) => (e.data as any).outcome).find((o) => o?.step === 'build')
  return (build?.actions ?? []) as { plugin: string; onSha: string; result: any }[]
}

describe('the attempt seed with results', () => {
  it('logs an accepted verify action on the build step, on the attempt’s head', async () => {
    const actions = await buildActions(await seeded({ until: 'review', results: 'yes' }))
    expect(actions.map((a) => a.plugin)).toEqual(['run', 'verify'])
    expect(actions[1]!.onSha).toBe(actions[0]!.onSha)
    expect(actions[1]!.result.assessment.verdict).toBe('accepted')
  })

  it('logs a refused verify action under --red build, so the use cases are red beside the red build', async () => {
    const actions = await buildActions(await seeded({ red: 'build', results: 'yes' }))
    expect(actions.map((a) => [a.plugin, a.result.assessment.verdict])).toEqual([
      ['run', 'refused'],
      ['verify', 'refused'],
    ])
  })

  it('logs no verify action without results, so the ticket has no Use cases chip', async () => {
    const actions = await buildActions(await seeded({ until: 'review' }))
    expect(actions.map((a) => a.plugin)).toEqual(['run'])
  })

  it('reads --results yes as a flag, and refuses any other value', () => {
    expect(attemptWithResults(['--project', 'demo', '--ticket', '1', '--until', 'review', '--results', 'yes'])).toMatchObject({
      results: 'yes',
    })
    expect(attemptWithResults(['--project', 'demo', '--ticket', '1', '--until', 'review', '--results', ''])).not.toHaveProperty(
      'results',
    )
    expect(attemptWithResults(['--project', 'demo', '--ticket', '1', '--until', 'review', '--results', 'no'])).toHaveProperty(
      'refused',
    )
  })

  it('is taken only where the log and the disk both say so', async () => {
    const store = await seeded({ until: 'review', results: 'yes' })
    const asked = { project: 'demo', ticket: '1', until: 'review' as const, results: 'yes' as const }
    const there = { store, hasRecipe: () => true, hasResults: () => true }
    expect(await go(attemptTaken(asked, there))).toHaveLength(1)
    await expect(go(attemptTaken(asked, { ...there, hasResults: () => false }))).rejects.toThrow(/allure-results/)
    // Asked for none, the verify action in the log is not what was asked.
    await expect(go(attemptTaken({ ...asked, results: undefined }, there))).rejects.toThrow(/logged a verify action/)
    const plain = await seeded({ until: 'review' })
    await expect(go(attemptTaken(asked, { store: plain, hasRecipe: () => true }))).rejects.toThrow(
      /did not log a verify action/,
    )
  })

  it('is not taken for --results yes on an attempt that stopped before build, which logged no verify action', async () => {
    const store = await seeded({ until: 'implement' })
    const asked = { project: 'demo', ticket: '1', until: 'implement' as const, results: 'yes' as const }
    await expect(
      go(attemptTaken(asked, { store, hasRecipe: () => true, hasResults: () => true })),
    ).rejects.toThrow(/never reached build/)
  })
})

describe('a second seed for the same ticket', () => {
  it('is refused before it touches the disk, so the first one’s published results stay', async () => {
    const store = await seeded({ until: 'review', results: 'yes' })
    // A home no write can reach: had the seed written before it asked who owns the stream, the error would be the disk's.
    await expect(
      go(
        attemptWithResultsSeed(
          { project: 'demo', ticket: '1', until: 'review', results: 'yes', home: '/nonexistent/lingtai-home' },
          { store, recipe: () => Effect.void, nextTicket: () => Effect.succeed(1), openTicket: () => Effect.succeed(1) },
        ),
      ),
    ).rejects.toThrow(/already has events; nothing was written/)
  })
})

describe('writing the results directory', () => {
  it('never deletes a directory another invocation published, though it checked first and found none', async () => {
    const { mkdtemp, mkdir, writeFile, readFile } = await import('node:fs/promises')
    const { tmpdir } = await import('node:os')
    const { join } = await import('node:path')
    const { writeResults, RESULTS_DIR } = await import('../seeds/attempt/results.ts')
    const home = await mkdtemp(join(tmpdir(), 'seed-results-'))
    const dir = join(home, 'runs', 'demo', 'r1', RESULTS_DIR)
    // A is mid-publish: B's check ran before this existed. A leftover that is not whole must also be left as found.
    await mkdir(join(dir, 'allure-results'), { recursive: true })
    await writeFile(join(dir, 'allure-results', 'keep.txt'), 'A')
    await expect(go(writeResults(home, 'demo', 'r1'))).rejects.toThrow(/not whole/)
    expect(await readFile(join(dir, 'allure-results', 'keep.txt'), 'utf8')).toBe('A')
  })
})
