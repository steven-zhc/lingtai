/**
 * **A `tooling` line is filed, and the search comes first** (#1826, 0108 §25). Over the in-memory `Tickets`.
 */
import type { Recipe } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { Tickets } from '../src/ticket-store.ts'
import { fileTooling, isLingtai, LINGTAI_REPOSITORY, type ToolingLine, toolingKey } from '../src/tooling-filing.ts'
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
    now: new Date('2026-12-16T01:00:00Z'),
  })
  return { tickets, created, options }
}

const run = <A>(e: Effect.Effect<A, Error>) => Effect.runPromise(e)

describe('filing a tooling line (#1826)', () => {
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
      listIssuesSince: () => Promise.reject(new Error('GitHub is down')),
    }
    await expect(run(fileTooling(options({ tickets: searching }), line()))).rejects.toThrow(/GitHub is down/)
    const creating: Tickets = { ...tickets, createIssue: () => Promise.reject(new Error('422')) }
    await expect(run(fileTooling(options({ tickets: creating }), line()))).rejects.toThrow(/422/)
    expect(await tickets.listIssuesSince(new Date(0))).toHaveLength(0)
  })
})
