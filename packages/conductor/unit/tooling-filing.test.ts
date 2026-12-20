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
  seedAtFault,
  seedBody,
  toolingBody,
  LINGTAI_REPOSITORY,
  type ToolingLine,
  toolingKey,
  toolingTitle,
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
  stepIndex: 0,
  environment: 'web',
  part: 'seed',
  quote: 'taken-if: refused closed="none"',
  read: 'closed="none" as a missing value',
  expected: 'the seed to accept it',
  seedLog: null,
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
    const { tickets, created, options } = setup()
    const quote = 'no such table: users'
    // Lingtai's own repository, so that the runner's failure is opened here: the runner's ticket has to exist for the seed's
    // filing to have something it could wrongly take.
    const lingtai = options({ repository: LINGTAI_REPOSITORY })
    const runner = await run(
      fileTooling(
        lingtai,
        line({ part: 'runner', quote, translation: 'given: seed users', read: 'the seed result', line: 3 }),
      ),
    )
    expect(runner.ticket).not.toBeNull()
    expect(created).toHaveLength(1)
    created.length = 0
    const seed = await run(fileTooling(lingtai, line({ part: 'seed', quote })))
    expect(created).toHaveLength(1)
    expect(seed.ticket).not.toBeNull()
    expect(seed.ticket).not.toBe(runner.ticket)
    // the runner's ticket was searched, found to be another part's, and left alone
    expect(tickets.commentBodies(Number(runner.ticket))).toHaveLength(0)
    // a hand-written body naming two parts is evidence of neither
    expect(isSameFailure(`the seed and the runner both said: ${quote}`, { part: 'seed', quote })).toBe(false)
    expect(isSameFailure(`the seed said: ${quote}`, { part: 'seed', quote })).toBe(true)
    expect(isSameFailure(`- Tooling part: \`runner\`\nthe seed said ${quote}`, { part: 'seed', quote })).toBe(false)
  })

  it("reads a hand-written body's part from its sentence about the quote, not from every word in it (#1826)", async () => {
    const quote = 'no such table: users'
    const body = `The seed refused with "${quote}". The runner only relays the refusal; fix the seed.`
    expect(isSameFailure(body, { part: 'seed', quote })).toBe(true)
    expect(isSameFailure(body, { part: 'runner', quote })).toBe(false)
    // the same through the filing: the existing bug is commented on and none is opened beside it
    const { tickets, created, options } = setup()
    const old = await tickets.createIssue({ title: 'seed refuses', body, labels: ['bug'] })
    created.length = 0
    const blocked = await run(fileTooling(options(), line({ part: 'seed', quote })))
    expect(created).toHaveLength(0)
    expect(blocked.ticket).toBe(String(old.number))
    expect(tickets.commentBodies(old.number)).toHaveLength(1)
    // the quote's own full stop is not the end of the sentence, and the part is the quote's sentence's alone
    const dotted = 'file not found: seed.sql. The runner then said nothing.'
    expect(
      isSameFailure(`The runner printed "${dotted}" and the seed is fine.`, { part: 'runner', quote: dotted }),
    ).toBe(false)
    expect(
      isSameFailure(`A seed said "${dotted}". Meanwhile the runner is unrelated.`, { part: 'seed', quote: dotted }),
    ).toBe(true)
    // a quote that ends in a full stop ends its sentence there: the next sentence's part is not this one's
    const stopped = 'no such table: users.'
    const handWritten = `The seed refused with "${stopped}" The runner only relays the refusal; fix the seed.`
    expect(isSameFailure(handWritten, { part: 'seed', quote: stopped })).toBe(true)
    expect(isSameFailure(handWritten, { part: 'runner', quote: stopped })).toBe(false)
    const again = setup()
    const first = await again.tickets.createIssue({ title: 'seed refuses', body: handWritten, labels: ['bug'] })
    again.created.length = 0
    const blockedAgain = await run(fileTooling(again.options(), line({ part: 'seed', quote: stopped })))
    expect(again.created).toHaveLength(0)
    expect(blockedAgain.ticket).toBe(String(first.number))
    expect(again.tickets.commentBodies(first.number)).toHaveLength(1)
    // the same for every delimiter a body is written in: typographic quotes, a backtick span, single quotes, brackets
    for (const [open, close] of [
      ['“', '”'],
      ['`', '`'],
      ['‘', '’'],
      ['(', ')'],
      ['«', '»'],
    ] as const) {
      const written = `The seed refused with ${open}${stopped}${close} The runner only relays the refusal; fix the seed.`
      expect(isSameFailure(written, { part: 'seed', quote: stopped }), written).toBe(true)
      expect(isSameFailure(written, { part: 'runner', quote: stopped }), written).toBe(false)
      const styled = setup()
      const existing = await styled.tickets.createIssue({ title: 'seed refuses', body: written, labels: ['bug'] })
      styled.created.length = 0
      const filed = await run(fileTooling(styled.options(), line({ part: 'seed', quote: stopped })))
      expect(styled.created, written).toHaveLength(0)
      expect(filed.ticket).toBe(String(existing.number))
      expect(styled.tickets.commentBodies(existing.number)).toHaveLength(1)
    }
    // a sentence naming none falls back to the one part the body names
    expect(isSameFailure(`Error: "${quote}". Seen in the seed log.`, { part: 'seed', quote })).toBe(true)
    expect(isSameFailure(`Error: "${quote}". Seen in the seed and runner logs.`, { part: 'seed', quote })).toBe(false)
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

  it('files and searches `bug` whatever kinds the queue takes (#1826)', async () => {
    const { tickets, created, options } = setup()
    const only = { ...recipe, source: { ...recipe.source, kinds: ['feature'] } } as unknown as Recipe
    const old = await tickets.createIssue({
      title: 'x',
      body: 'the seed said: taken-if: refused closed="none"',
      labels: ['bug'],
    })
    created.length = 0
    expect(await run(fileTooling({ ...options(), recipe: only }, line()))).toMatchObject({ ticket: String(old.number) })
    expect(created).toHaveLength(0)
    const fresh = setup()
    await run(fileTooling({ ...fresh.options(), recipe: only }, line()))
    expect(fresh.created[0]).toMatchObject({ labels: ['bug', 'lingtai:hold'] })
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

describe('the title of a filed tooling line (#1841)', () => {
  const e1832 =
    "The seed's make step and its taken check agree on the admit worktree, so a long worktree path on the admit row makes the check pass."
  const e1833 =
    "The attempt seed makes the red build step with the given evidence on the ticket's existing attempt, or the ticket seed leaves no attempt for it to collide with."

  it('states what should be true, in lower case, cut at a clause', () => {
    expect(toolingTitle('seed', e1832)).toBe(
      "fix(seed): the seed's make step and its taken check agree on the admit worktree",
    )
  })
  it('cuts a long clause at the last whole word', () => {
    expect(toolingTitle('seed', e1833)).toBe(
      'fix(seed): the attempt seed makes the red build step with the given evidence on',
    )
  })
  it('keeps the case of an acronym, a path or a backticked identifier', () => {
    expect(toolingTitle('seed', 'URL parsing keeps the query.')).toBe('fix(seed): URL parsing keeps the query')
    expect(toolingTitle('runner', 'make.ts runs once')).toBe('fix(runner): make.ts runs once')
    expect(toolingTitle('seed', '`taken-if` accepts closed="none"')).toBe('fix(seed): `taken-if` accepts closed="none"')
  })
  it('drops a trailing full stop and stays within 80 characters', () => {
    expect(toolingTitle('seed', 'The seed accepts it.')).toBe('fix(seed): the seed accepts it')
    for (const e of [e1832, e1833, 'word '.repeat(60), 'x'.repeat(200)]) {
      expect(toolingTitle('translation', e).length).toBeLessThanOrEqual(80)
    }
  })
  it('is the title fileTooling opens', async () => {
    const { created, options } = setup()
    const l = line({ expected: e1832 })
    await run(fileTooling(options(), l))
    expect(created[0]?.title).toBe(toolingTitle(l.part, l.expected))
  })
})

describe("a seed line is the project's own seed (#1883)", () => {
  const quote = 'no book "Foundation" by Asimov, Isaac is listed at /catalog/books'
  const log = [
    '=== given: bookinstance a copy of the book Foundation',
    '=== chain: author → book → bookinstance',
    '[author taken-if] $ node taken.mjs 62491',
    '[author taken-if] answer: {"taken":true}',
    '[book taken-if] $ node taken.mjs 62492',
    `[book taken-if] answer: {"taken":false,"message":"${quote}"}`,
  ].join('\n')
  const chain = line({
    sentence: 'given: bookinstance a copy of the book Foundation',
    quote,
    seedLog: log,
    environment: 'web',
  })

  it("names the seed whose call the quote stands under, and the step's seed in the command", () => {
    const name = seedAtFault(log, quote)
    expect(name).toBe('book')
    const body = seedBody(chain, '1821', 'e2e/seeds', name)
    expect(body).toContain('`e2e/seeds/book/`')
    expect(body).toContain("lingtai seed run 'a copy of the book Foundation' --name bookinstance --env web --here")
    expect(body).toContain('five answers')
    expect(body).not.toContain('pnpm')
  })

  it('reads the last call, over collapsed whitespace', () => {
    const spaced = '[a run] $ x\nthe  quote\n[b run] $ y\nthe\n quote'
    expect(seedAtFault(spaced, 'the quote')).toBe('b')
  })

  it("falls back to the step's seed on a cut log, and to a seed of the project's with no given: step", () => {
    expect(seedAtFault(`output only\n${quote}`, quote)).toBeNull()
    const cut = seedBody(chain, '1821', 'e2e/seeds', null)
    expect(cut).toContain('`e2e/seeds/bookinstance/`')
    const none = seedBody(line({ sentence: 'do: open /', seedLog: null }), '1821', 'e2e/seeds', null)
    expect(none).toContain("a seed of the project's")
    expect(none).toContain('`seeds.log`')
    expect(none).not.toContain('--name')
  })

  it('tries the local seed with --here, and quotes an environment name with a space', () => {
    const body = seedBody({ ...chain, environment: 'web local' }, '1', 'e2e/seeds', 'book')
    expect(body).toContain("--env 'web local' --here")
  })

  it('quotes a sentence with a single quote', () => {
    const body = seedBody(line({ sentence: 'given: s it\'s "x" $y' }), '1', 'e2e/seeds', 's')
    expect(body).toContain(`'it'\\''s "x" $y'`)
  })

  it('files the seed body, carries the seed on the record, and leaves translation and runner bodies as they were', async () => {
    const { created, options } = setup()
    const blocked = await run(fileTooling(options(), chain))
    expect(blocked.seed).toBe('book')
    expect(created[0]!.body).toContain('`e2e/seeds/book/`')
    expect(created[0]!.body).not.toContain('pnpm')
    const t = setup()
    const l = line({ part: 'runner', quote: 'runner said no' })
    await run(fileTooling(t.options({ repository: LINGTAI_REPOSITORY }), l))
    expect(t.created[0]!.body.startsWith(toolingBody(l, '1821').trimEnd())).toBe(true)
  })

  it('still finds a ticket opened with the old body', () => {
    expect(isSameFailure(toolingBody(chain, '9'), chain)).toBe(true)
    expect(isSameFailure(toolingBody(chain, '9'), { ...chain, part: 'runner' })).toBe(false)
    expect(isSameFailure(seedBody(chain, '9', 'e2e/seeds', 'book'), chain)).toBe(true)
  })
})

describe('a given: line says it runs its seed, not that its translation could not be read (#1887)', () => {
  const given = line({ sentence: 'given: users two users exist', translation: null })

  it('says so in the generic body and in the seed body', () => {
    for (const body of [toolingBody(given, '1821'), seedBody(given, '1821', 'e2e/seeds', null)]) {
      expect(body).toContain('not translated: a `given:` step runs its seed, `users`')
      expect(body).not.toContain('could not be read')
    }
  })

  it('does not show a leftover translation for a given: step', () => {
    const body = toolingBody({ ...given, translation: 'do: LEFTOVER-ENTRY' }, '1821')
    expect(body).toContain('not translated')
    expect(body).not.toContain('LEFTOVER-ENTRY')
  })

  it('keeps `could not be read` for a translated step with no translation', () => {
    expect(toolingBody(line({ translation: null }), '1821')).toContain('(the translation could not be read)')
  })
})
