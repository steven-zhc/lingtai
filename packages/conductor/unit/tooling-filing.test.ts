/**
 * **A `tooling` line is filed, and the search comes first** (#1826, 0108 §25). Over the in-memory `Tickets`.
 */
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { Tickets } from '../src/ticket-store.ts'
import {
  fileTooling,
  isLingtai,
  isSameFailure,
  LINGTAI_REPOSITORY,
  type ToolingLine,
  toolingKey,
} from '../src/tooling-filing.ts'
import { memoryTickets } from '../test/memory-tickets.ts'

const recipe = {
  source: { kinds: ['bug', 'feature'], assignee: { login: 'steven-zhc', take: 'mine' } },
  steps: { claim: [] },
} as unknown as Recipe

const line = (over: Partial<ToolingLine> = {}): ToolingLine => ({
  line: 12,
  sentence: 'open the board with closed="none"',
  translation: 'do: open /board?closed=none',
  useCase: 'A board with nothing closed',
  caseKey: 'kboard',
  environment: 'web',
  part: 'seed',
  quote: 'taken-if: refused closed="none"',
  read: 'closed="none" as a missing value',
  expected: 'the seed to accept it',
  ...over,
})

function setup() {
  const tickets = memoryTickets({ now: () => new Date('2026-12-16T00:00:00Z') })
  const created: Parameters<Tickets['createIssue']>[0][] = []
  const spy: Tickets = {
    ...tickets,
    createIssue: (input) => {
      created.push(input)
      return tickets.createIssue(input)
    },
  }
  const options = (over: { repository?: string | null; tickets?: Tickets } = {}) => ({
    tickets: over.tickets ?? spy,
    recipe,
    repository: over.repository === undefined ? 'acme/shop' : over.repository,
    attempt: '1821',
    retryWaitMs: 0,
  })
  return { tickets, created, options }
}

const run = <A>(e: Effect.Effect<A, Error>) => Effect.runPromise(e)

describe('filing a tooling line (#1826)', () => {
  it('comments on an open bug somebody filed by hand, with no marker, long ago, naming the same part and quote', async () => {
    const { tickets, created, options } = setup()
    const old = await tickets.createIssue({
      title: 'seed refuses closed="none"',
      body: 'The seed said: taken-if:   refused closed="none"\nThis is a seed bug.',
      labels: ['bug'],
    })
    created.length = 0
    const blocked = await run(fileTooling(options(), line()))
    expect(created).toHaveLength(0)
    expect(blocked).toMatchObject({ ticket: String(old.number), environment: 'web' })
    expect(tickets.commentBodies(old.number)).toHaveLength(1)
  })

  it('does not match an open bug that names another part, another quote, or has no bug label', async () => {
    const { tickets, created, options } = setup()
    await tickets.createIssue({ title: 'a', body: 'the runner said: taken-if: refused closed="none"', labels: ['bug'] })
    await tickets.createIssue({ title: 'b', body: 'the seed said: something else', labels: ['bug'] })
    await tickets.createIssue({
      title: 'c',
      body: 'the seed said: taken-if: refused closed="none"',
      labels: ['feature'],
    })
    created.length = 0
    await run(fileTooling(options(), line()))
    expect(created).toHaveLength(1)
  })

  it("does not take another part's ticket for this one's, though it holds the same words (#1826)", async () => {
    const { created, options } = setup()
    const quote = 'no such table: users'
    const runner = await run(
      fileTooling(
        options(),
        line({ part: 'runner', quote, translation: 'given: seed users', read: 'the seed result', line: 3 }),
      ),
    )
    created.length = 0
    const seed = await run(fileTooling(options(), line({ part: 'seed', quote })))
    expect(created).toHaveLength(1)
    expect(seed.ticket).not.toBe(runner.ticket)
    // a hand-written body naming two parts is evidence of neither
    expect(isSameFailure(`the seed and the runner both said: ${quote}`, { part: 'seed', quote })).toBe(false)
    expect(isSameFailure(`the seed said: ${quote}`, { part: 'seed', quote })).toBe(true)
    expect(isSameFailure(`- Tooling part: \`runner\`\nthe seed said ${quote}`, { part: 'seed', quote })).toBe(false)
  })

  it('retries a create that met a 503, and opens one ticket', async () => {
    const { tickets, created, options } = setup()
    let calls = 0
    const flaky: Tickets = {
      ...tickets,
      createIssue: (input) => {
        calls++
        return calls === 1 ? Promise.reject(new Error('503')) : tickets.createIssue(input)
      },
    }
    const blocked = await run(fileTooling(options({ tickets: flaky }), line()))
    expect(calls).toBe(2)
    expect(blocked).toMatchObject({ ticket: '1' })
    expect(await tickets.listIssuesSince(new Date(0))).toHaveLength(1)
    void created
  })

  it('a create that landed and whose answer was lost is found on the retry, never opened twice', async () => {
    const { tickets, options } = setup()
    let calls = 0
    const lost: Tickets = {
      ...tickets,
      createIssue: async (input) => {
        calls++
        await tickets.createIssue(input)
        throw new Error('503 after the write')
      },
    }
    const blocked = await run(fileTooling(options({ tickets: lost }), line()))
    expect(calls).toBe(1)
    expect(blocked).toMatchObject({ ticket: '1' })
    expect(await tickets.listIssuesSince(new Date(0))).toHaveLength(1)
  })

  it('opens one held bug, assigned, carrying the evidence and the key, where nothing is open', async () => {
    const { tickets, created, options } = setup()
    const blocked = await run(fileTooling(options(), line()))
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({ labels: ['bug', 'lingtai:hold'], assignees: ['steven-zhc'] })
    expect(created[0]!.body).toContain('**Problem**')
    expect(created[0]!.body).toContain('taken-if: refused closed="none"')
    expect(created[0]!.body).toContain('#1821')
    expect(created[0]!.body).toContain(`<!-- lingtai:finding ${toolingKey('seed', line().quote)} -->`)
    expect(blocked).toMatchObject({ line: 12, ticket: '1', lingtaiIssue: false, part: 'seed' })
    expect((await tickets.getIssue(1)).labels.map((l) => l.name)).toEqual(['bug', 'lingtai:hold'])
  })

  it('comments on an open ticket for the same failure and opens nothing', async () => {
    const { tickets, created, options } = setup()
    await run(fileTooling(options(), line()))
    created.length = 0
    // the same words with different whitespace are the same failure
    const again = await run(fileTooling(options(), line({ quote: 'taken-if:   refused closed="none"', line: 30 })))
    expect(created).toHaveLength(0)
    expect(again).toMatchObject({ ticket: '1', line: 30 })
    expect(tickets.commentBodies(1)).toHaveLength(1)
    expect(tickets.commentBodies(1)[0]).toContain('#1821')
  })

  it('opens a new ticket when the one that matches is closed, or is another failure', async () => {
    const { tickets, created, options } = setup()
    await run(fileTooling(options(), line()))
    await tickets.closeIssue(1, 'completed')
    created.length = 0
    expect(await run(fileTooling(options(), line()))).toMatchObject({ ticket: '2' })
    expect(await run(fileTooling(options(), line({ quote: 'something else entirely' })))).toMatchObject({ ticket: '3' })
    expect(created).toHaveLength(2)
  })

  it("opens nothing for Lingtai's own part in a project that is not Lingtai, and says so", async () => {
    const { created, options } = setup()
    for (const part of ['runner', 'translation'] as const) {
      const blocked = await run(fileTooling(options(), line({ part })))
      expect(blocked).toMatchObject({ ticket: null, url: null, lingtaiIssue: true, part })
    }
    expect(await run(fileTooling(options({ repository: null }), line({ part: 'runner' })))).toMatchObject({
      lingtaiIssue: true,
    })
    expect(created).toHaveLength(0)
  })

  it("files a seed in any project, and Lingtai's own part in Lingtai's", async () => {
    const { created, options } = setup()
    await run(fileTooling(options({ repository: 'acme/shop' }), line({ part: 'seed' })))
    await run(
      fileTooling(options({ repository: LINGTAI_REPOSITORY.toUpperCase() }), line({ part: 'runner', quote: 'r' })),
    )
    expect(created).toHaveLength(2)
    expect(isLingtai('Steven-ZHC/Lingtai')).toBe(true)
    expect(isLingtai(null)).toBe(false)
  })

  it('fails, with nothing created, when the search or the create does', async () => {
    const { tickets, options } = setup()
    const searching: Tickets = {
      ...tickets,
      listOpenIssues: () => Promise.reject(new Error('GitHub is down')),
    }
    await expect(run(fileTooling(options({ tickets: searching }), line()))).rejects.toThrow(/GitHub is down/)
    const unreadable: Tickets = { ...tickets, getIssue: () => Promise.reject(new Error('GitHub is down')) }
    await tickets.createIssue({ title: 'x', body: 'y', labels: ['bug'] })
    await expect(run(fileTooling(options({ tickets: unreadable }), line()))).rejects.toThrow(/GitHub is down/)
    const creating: Tickets = { ...tickets, createIssue: () => Promise.reject(new Error('422')) }
    await expect(run(fileTooling(options({ tickets: creating }), line()))).rejects.toThrow(/422/)
    expect(await tickets.listIssuesSince(new Date(0))).toHaveLength(1)
  })
})
