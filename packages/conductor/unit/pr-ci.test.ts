import { readFileSync } from 'node:fs'

import { type CiCheck, type CiFailure, flakyOn, prStepRows, prStream, reducePr, ticketStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { EventStore } from '@lingtai/event-store/store'
import { type GitHub, GitHubFailed, PermissionDenied, type PullState } from '@lingtai/github'
import { recordPrClosed, recordPrFixOpening, recordPrInProgress, requestPrRetry } from '@lingtai/project'
/**
 * The `ci` and `ready` steps (#1339): a fake `CiProvider` drives the step through every verdict, and the step code
 * imports nothing from the one adapter.
 */
import { submitPr } from '@lingtai/project/test/submit'
import type { Recipe } from '@lingtai/recipe'
import { Effect, Fiber } from 'effect'
import { TestClock } from 'effect/testing'
import { describe, expect, it, vi } from 'vitest'

// Every `ciVerdict` call is recorded, and still answers: the timeout test reads the `pushedAt` the step handed it.
const verdictCalls = vi.hoisted(() => [] as { pushedAt: Date }[])
vi.mock('@lingtai/domain', async (original) => {
  const domain = await original<typeof import('@lingtai/domain')>()
  return {
    ...domain,
    ciVerdict: (input: Parameters<typeof domain.ciVerdict>[0]) => {
      verdictCalls.push({ pushedAt: input.pushedAt })
      return domain.ciVerdict(input)
    },
  }
})

import type { CiProviderShape } from '../src/ci.ts'
import { ciTimeoutDetail, IN_PROGRESS_STEPS, type PrPorts, servePr } from '../src/pr.ts'

/** `sync` and `build` are `pr-sync.test.ts`'s: the steps this file is about are the ones from `push` on. */
const STEPS = IN_PROGRESS_STEPS.filter((s) => ['push', 'open', 'ci', 'ready'].includes(s.name))

const recipeWith = (ci?: Record<string, unknown>) =>
  ({
    mode: 'team',
    branch: { main: 'main', personal: 'lingtai-team' },
    steps: { claim: [] },
    source: { tickets: 'github', assignee: { login: 'steven-zhc', take: 'mine' } },
    ...(ci ? { pr: { ci } } : {}),
  }) as unknown as Recipe
const FROZEN = 'f'.repeat(40)
const REF = 'refs/heads/lingtai-team-pr-1'
const check = (name: string, state: CiCheck['state']): CiCheck => ({
  name,
  state,
  url: `https://ci/${name}`,
  startedAt: new Date(),
})

interface World {
  checks: CiCheck[]
  detect: 'configured' | 'none'
  draft: boolean
  pullHead: string
  pullState?: 'open' | 'closed'
  pullStates?: ('open' | 'closed')[]
  pullHeads?: string[]
  checksBySha?: Record<string, CiCheck[]>
  observedShas: string[]
  marked: string[]
  readFails: boolean
  markFails: boolean
  observed: number
  /** Answers a `git` call before the default does; undefined passes it on. */
  git?: (args: readonly string[]) => { code: number; stdout: string } | undefined
  gitCalls?: (readonly string[])[]
  /** A provider that can re-run: `rerun` is called with these checks; `rerunFails` is its failure's reason. */
  canRerun?: boolean
  rerunCalls?: (readonly CiCheck[])[]
  rerunFails?: string
  /** A provider that can read logs: `failureOf` is this, and `failureCalls` counts what it was asked. */
  failureOf?: (check: CiCheck) => Effect.Effect<CiFailure | null, Error>
  failureCalls?: string[]
  /** The fake issue tracker: what is stored, and how `createIssue` and `listIssuesSince` answer. */
  issues: {
    stored: { number: number; title: string; body: string; labels: string[]; assignees: string[] }[]
    creates: number
    /** `lost`: the issue is stored and the answer is a failure; `refused`: nothing is stored; `denied`: a permission. */
    createMode?: 'lost' | 'refused' | 'denied'
    listFails?: string
    /** Runs once the issue is stored, before `createIssue` answers: another process acting while the create is in flight. */
    afterStore?: () => Promise<unknown>
  }
}

async function frozen(): Promise<EventStore> {
  const store = createMemoryEventStore()
  await store.append(ticketStream('lingtai', '1'), 0, [
    {
      type: 'TicketDiscovered',
      actor: 'conductor',
      data: { project: 'lingtai', source: 'github-issue', externalRef: '1', title: 't', kind: 'bug', labels: [] },
    },
    { type: 'TicketLanded', actor: 'conductor', data: { mergeCommit: 'm1', base: 'lingtai-team' } },
  ])
  await Effect.runPromise(submitPr('lingtai', 'team', 'human:steven', store))
  await Effect.runPromise(
    recordPrInProgress(
      'lingtai',
      1,
      {
        branch: 'lingtai-team',
        main: 'main',
        frozenSha: FROZEN,
        prBranch: 'lingtai-team-pr-1',
        tickets: [{ ticket: '1', mergeCommit: 'm1', title: 't' }],
      },
      store,
    ),
  )
  return store
}

const ports = (store: EventStore, w: World, recipe: Recipe): PrPorts => {
  const provider: CiProviderShape = {
    capabilities: { trigger: 'on-push', canRerun: w.canRerun === true, canReadLogs: w.failureOf !== undefined },
    ...(w.failureOf === undefined
      ? {}
      : {
          failureOf: (c: CiCheck) => {
            w.failureCalls?.push(c.name)
            return w.failureOf!(c)
          },
        }),
    ...(w.canRerun === true
      ? {
          rerun: (checks: readonly CiCheck[]) => {
            w.rerunCalls?.push(checks)
            return Effect.sleep('10 millis').pipe(
              Effect.andThen(w.rerunFails === undefined ? Effect.void : Effect.fail(new Error(w.rerunFails))),
            )
          },
        }
      : {}),
    detect: () => Effect.succeed(w.detect),
    start: () => Effect.void,
    observe: (sha) => {
      w.observed++
      w.observedShas.push(sha)
      return w.readFails
        ? Effect.fail(new Error('the read failed'))
        : Effect.succeed({ checks: w.checksBySha?.[sha] ?? w.checks })
    },
  }
  const github = {
    findOpenPull: () =>
      Effect.succeed([
        {
          number: 7,
          nodeId: 'PR_7',
          url: 'https://github.com/o/r/pull/7',
          headRef: 'lingtai-team-pr-1',
          headSha: FROZEN,
          state: 'open',
          draft: true,
        },
      ]),
    getPull: () =>
      Effect.succeed({
        state: w.pullStates?.shift() ?? w.pullState ?? 'open',
        merged: false,
        mergeCommitSha: null,
        headSha: w.pullHeads?.shift() ?? w.pullHead,
        updatedAt: 'x',
        draft: w.draft,
      } satisfies PullState),
    listIssuesSince: () =>
      w.issues.listFails === undefined
        ? Effect.succeed([...w.issues.stored])
        : Effect.fail(new GitHubFailed(500, 'issues', w.issues.listFails)),
    createIssue: (input: { title: string; body: string; labels: readonly string[]; assignees?: readonly string[] }) =>
      Effect.suspend(() => {
        w.issues.creates++
        if (w.issues.createMode === 'refused') return Effect.fail(new GitHubFailed(422, 'issues', 'Validation Failed'))
        if (w.issues.createMode === 'denied')
          return Effect.fail(new PermissionDenied(new GitHubFailed(403, 'issues', 'no'), 'issues', 'write'))
        const issue = {
          number: 100 + w.issues.stored.length,
          title: input.title,
          body: input.body,
          labels: [...input.labels],
          assignees: [...(input.assignees ?? [])],
        }
        w.issues.stored.push(issue)
        const answer =
          w.issues.createMode === 'lost'
            ? Effect.fail(new GitHubFailed(0, 'issues', 'timed out'))
            : Effect.succeed(issue)
        const hook = w.issues.afterStore
        return hook === undefined ? answer : Effect.flatMap(Effect.promise(hook), () => answer)
      }),
    markReadyForReview: (id: string) =>
      w.markFails ? Effect.fail(new GitHubFailed(0, '/graphql', 'boom')) : Effect.sync(() => void w.marked.push(id)),
  } as unknown as GitHub
  return {
    store,
    recipe: () => Effect.succeed(recipe),
    fetch: () => Effect.void,
    merge: () => Effect.succeed({ kind: 'failed', text: 'this test never merges' }),
    sweep: () => Effect.void,
    build: () => Effect.succeed({ kind: 'unknown', why: 'this test never builds' }),
    checkedOut: () => Effect.succeed(null),
    projects: () => Effect.succeed(['lingtai']),
    tickets: () => Effect.fail(new Error('none')),
    github: () => Effect.succeed(github),
    facts: (_p, tickets) => Effect.succeed(tickets.map((ticket) => ({ ticket, open: true, spend: 0 }))),
    git: (_p, args) => {
      w.gitCalls?.push(args)
      const said = w.git?.(args)
      if (said !== undefined) return Effect.succeed({ ...said, stderr: '' })
      return Effect.succeed({ code: 0, stdout: args[0] === 'rev-parse' ? `${FROZEN}\n` : '', stderr: '' })
    },
    remote: (_p, args) =>
      Effect.succeed({ code: 0, stdout: args[0] === 'ls-remote' ? `${FROZEN}\t${REF}` : '', stderr: '' }),
    ci: () => Effect.succeed(recipe.pr?.ci?.provider === 'none' ? null : provider),
  }
}

const aWorld = (checks: CiCheck[]): World => ({
  checks,
  detect: 'configured',
  draft: true,
  pullHead: FROZEN,
  marked: [],
  observedShas: [],
  readFails: false,
  markFails: false,
  observed: 0,
  issues: { stored: [], creates: 0 },
})
const serve = (p: PrPorts) => Effect.runPromise(servePr(p, 'lingtai', 1, STEPS))
const types = async (store: EventStore) =>
  (await store.read(prStream('lingtai', 1))).map((e) => e.type).filter((t) => t !== 'PrDraftTicketAdded')

describe('the ci and ready steps', () => {
  it('five green checks: PrChecked green, the mutation with the draft’s node id, then PrOpened', async () => {
    const store = await frozen()
    const w = aWorld(['a', 'b', 'c', 'd', 'e'].map((n) => check(n, 'success')))
    await serve(ports(store, w, recipeWith()))
    expect(await types(store)).toEqual([
      'PrSubmitRequested',
      'PrInProgress',
      'PrPushed',
      'PrDraftOpened',
      'PrCiFollowing',
      'PrChecked',
      'PrOpened',
    ])
    expect(w.marked).toEqual(['PR_7'])
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.status).toBe('in-review')
    expect(prStepRows(['ready'], s)).toEqual([{ step: 'ready', status: 'done', headSha: FROZEN }])
  })

  it('a PR closed by hand after CI went green is not recorded In review', async () => {
    const store = await frozen()
    const w = aWorld([check('a', 'success')])
    // open while ci reads, closed when ready looks just before the mutation
    w.pullStates = ['open']
    w.pullState = 'closed'
    w.draft = true
    await serve(ports(store, w, recipeWith()))
    expect(await types(store)).toContain('PrChecked')
    expect(await types(store)).not.toContain('PrOpened')
    expect(w.marked).toEqual([])
  })

  it('a running check appends nothing and is read again on the next serve', async () => {
    const store = await frozen()
    const w = aWorld([check('a', 'running')])
    const p = ports(store, w, recipeWith())
    await serve(p)
    expect(await types(store)).toEqual([
      'PrSubmitRequested',
      'PrInProgress',
      'PrPushed',
      'PrDraftOpened',
      'PrCiFollowing',
    ])
    w.checks = [check('a', 'success')]
    await serve(p)
    expect((await types(store)).slice(-2)).toEqual(['PrChecked', 'PrOpened'])
  })

  it('a red run waits on ci-red naming the failing check, and a retry after it turns green goes on', async () => {
    const store = await frozen()
    const w = aWorld([check('unit', 'success'), check('e2e / chromium', 'failure')])
    const p = ports(store, w, recipeWith())
    await serve(p)
    let s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.status).toBe('waiting')
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })
    expect(s.wait?.detail).toContain('e2e / chromium')
    expect(w.marked).toEqual([])
    // Nothing is appended by serving it again: a waiting PR is not walked.
    await serve(p)
    expect((await types(store)).filter((t) => t === 'PrChecked')).toHaveLength(1)

    // *Check again*: the PR goes through In progress again and the checks are read afresh.
    w.checks = [check('unit', 'success'), check('e2e / chromium', 'success')]
    await Effect.runPromise(
      requestPrRetry({ project: 'lingtai', n: 1, mode: 'team', codeHost: 'github' }, { by: 'human:steven' }, store),
    )
    await serve(p)
    s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.status).toBe('in-review')
    const events = await store.read(prStream('lingtai', 1))
    expect(events.map((e) => e.type)).not.toContain('PrHeadAdopted')
    const because = events.filter((e) => e.type === 'PrInProgress').map((e) => (e.data as { because: string }).because)
    expect(because.at(-1)).toBe('retry')
    const checked = events.filter((e) => e.type === 'PrChecked')
    expect(checked.map((e) => (e.data as { verdict: string }).verdict)).toEqual(['red', 'green'])
  })

  it('no check started within 30 minutes waits on ci-none-started', async () => {
    const store = await frozen()
    const w = aWorld([])
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.adjust(Date.now() + 31 * 60_000)
        yield* servePr(ports(store, w, recipeWith()), 'lingtai', 1, STEPS)
      }).pipe(Effect.provide(TestClock.layer())),
    )
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-none-started' })
  })

  it('a check running past the recipe’s timeout waits on ci-timeout', async () => {
    const store = await frozen()
    const w = aWorld([check('a', 'running')])
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.adjust(Date.now() + 2 * 3_600_000)
        yield* servePr(ports(store, w, recipeWith()), 'lingtai', 1, STEPS)
      }).pipe(Effect.provide(TestClock.layer())),
    )
    expect(reducePr(await store.read(prStream('lingtai', 1))).wait).toMatchObject({ reason: 'ci-timeout' })
  })

  it('a failed read appends nothing', async () => {
    const store = await frozen()
    const w = aWorld([])
    w.readFails = true
    await serve(ports(store, w, recipeWith()))
    expect(await types(store)).toEqual([
      'PrSubmitRequested',
      'PrInProgress',
      'PrPushed',
      'PrDraftOpened',
      'PrCiFollowing',
    ])
  })

  it('pr.ci.provider none is PrCiSkipped and the walk goes on to ready', async () => {
    const store = await frozen()
    const w = aWorld([])
    await serve(ports(store, w, recipeWith({ provider: 'none' })))
    expect((await types(store)).slice(-2)).toEqual(['PrCiSkipped', 'PrOpened'])
    expect(w.observed).toBe(0)
  })

  it('detect answering none is PrCiSkipped', async () => {
    const store = await frozen()
    const w = aWorld([])
    w.detect = 'none'
    await serve(ports(store, w, recipeWith()))
    expect((await types(store)).slice(-2)).toEqual(['PrCiSkipped', 'PrOpened'])
  })

  it('a PR already out of draft is not marked again, and a mutation that fails appends no PrOpened', async () => {
    const ready = await frozen()
    const w = aWorld([check('a', 'success')])
    w.draft = false
    await serve(ports(ready, w, recipeWith()))
    expect(w.marked).toEqual([])
    expect((await types(ready)).at(-1)).toBe('PrOpened')

    const failing = await frozen()
    const f = aWorld([check('a', 'success')])
    f.markFails = true
    await serve(ports(failing, f, recipeWith())).catch(() => undefined)
    expect(await types(failing)).not.toContain('PrOpened')
  })

  it('a head that moved before ready goes back to ci on the new head, and green there marks it ready', async () => {
    const store = await frozen()
    const B = 'b'.repeat(40)
    const w = aWorld([check('a', 'success')])
    w.pullHeads = [FROZEN]
    w.pullHead = B
    await serve(ports(store, w, recipeWith()))
    expect(w.observedShas).toEqual([FROZEN, B])
    expect(w.marked).toEqual(['PR_7'])
    const all = await store.read(prStream('lingtai', 1))
    expect(all.filter((e) => e.type === 'PrCiFollowing').map((e) => (e.data as { headSha: string }).headSha)).toEqual([
      FROZEN,
      B,
    ])
    const s = reducePr(all)
    expect(s.status).toBe('in-review')
    expect(s.checks?.headSha).toBe(B)
    expect(all.some((e) => e.type === 'PrWaiting')).toBe(false)
  })

  it('a head that moved and is red waits ci-red naming the new head', async () => {
    const store = await frozen()
    const B = 'b'.repeat(40)
    const w = aWorld([check('a', 'success')])
    w.checksBySha = { [B]: [check('e2e', 'failure')] }
    w.pullHeads = [FROZEN]
    w.pullHead = B
    await serve(ports(store, w, recipeWith()))
    expect(w.marked).toEqual([])
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red', headSha: B })
    expect(s.wait?.detail).toContain(B.slice(0, 7))
  })

  it('ci follows the pull request’s head and not the frozen target', async () => {
    const store = await frozen()
    const B = 'b'.repeat(40)
    const w = aWorld([check('a', 'running')])
    w.pullHead = B
    await serve(ports(store, w, recipeWith()))
    expect(w.observedShas).toEqual([B])
    expect(reducePr(await store.read(prStream('lingtai', 1))).following).toBe(B)
  })

  it('the step code imports nothing from the one adapter', () => {
    const source = readFileSync(new URL('../src/pr.ts', import.meta.url), 'utf8')
    expect(source).not.toMatch(/ci-github-actions/)
    const iface = readFileSync(new URL('../src/ci.ts', import.meta.url), 'utf8')
    expect(iface).not.toMatch(/ci-github-actions/)
  })
})

describe('check identity', () => {
  it('a successful check sharing a failing check’s name is not flagged failing', async () => {
    const store = await frozen()
    const w = aWorld([
      { name: 'test', state: 'success', url: 'https://ci/ok' },
      { name: 'test', state: 'failure', url: 'https://ci/bad' },
    ])
    await serve(ports(store, w, recipeWith()))
    const e = (await store.read(prStream('lingtai', 1))).find((x) => x.type === 'PrChecked')!
    const rows = (e.data as { checks: { url: string; failing?: boolean }[] }).checks
    expect(rows.map((r) => [r.url, r.failing === true])).toEqual([
      ['https://ci/ok', false],
      ['https://ci/bad', true],
    ])
  })
})

describe('a head that moves while it is observed', () => {
  it('a red on the old head records nothing, and the next serve observes the new head', async () => {
    const store = await frozen()
    const B = 'b'.repeat(40)
    const w = aWorld([check('e2e', 'failure')])
    w.checksBySha = { [B]: [check('e2e', 'success')] }
    // The first look (to follow) sees A; the look after observing sees B.
    w.pullHeads = [FROZEN, B]
    w.pullHead = B
    const p = ports(store, w, recipeWith())
    await serve(p)
    expect((await types(store)).includes('PrWaiting')).toBe(false)
    expect((await types(store)).includes('PrChecked')).toBe(false)
    await serve(p)
    expect(w.observedShas).toContain(B)
    expect(reducePr(await store.read(prStream('lingtai', 1))).status).toBe('in-review')
  })

  it('a detect project fetches the mirror before reading the workflows', async () => {
    const store = await frozen()
    const w = aWorld([check('a', 'success')])
    const calls: string[] = []
    const p = ports(store, w, recipeWith({ provider: 'detect' }))
    const fetch = p.fetch
    await serve({
      ...p,
      fetch: (project) => {
        calls.push('fetch')
        return fetch(project)
      },
      ci: (...args) =>
        p.ci!(...args).pipe(
          Effect.map((c) => ({
            ...c!,
            detect: (h) => {
              calls.push('detect')
              return c!.detect(h)
            },
          })),
        ),
    })
    expect(calls.indexOf('fetch')).toBeLessThan(calls.indexOf('detect'))
    expect(w.observed).toBeGreaterThan(0)
  })
})

describe('a red head is read once (0131 §6 item 2)', () => {
  const withId = (name: string, state: CiCheck['state']): CiCheck => ({ ...check(name, state), id: `id-${name}` })
  const failure: CiFailure = {
    job: 'unit',
    step: 'Run tests',
    command: 'pnpm test',
    annotations: [{ path: 'a.ts', line: 3, message: 'boom' }],
    excerpt: 'FAIL a.ts',
  }
  const world = (checks: CiCheck[]): World => ({ ...aWorld(checks), failureCalls: [] })
  const reads = async (store: EventStore) =>
    (await store.read(prStream('lingtai', 1))).filter((e) => e.type === 'PrCiFailureRead')

  it('two failing checks, one read and one 403: one event before the red PrChecked, the wait is ci-red', async () => {
    const store = await frozen()
    const w = world([withId('unit', 'failure'), withId('e2e', 'failure')])
    w.failureOf = (c) =>
      c.name === 'unit'
        ? Effect.succeed(failure)
        : Effect.fail(new Error('Resource not accessible by integration: the token needs the actions permission'))
    const p = ports(store, w, recipeWith())
    await serve(p)
    const t = await types(store)
    expect(t.slice(t.indexOf('PrCiFailureRead'))).toEqual(['PrCiFailureRead', 'PrChecked', 'PrWaiting'])
    const [read] = await reads(store)
    expect(read?.data).toEqual({
      headSha: FROZEN,
      checks: [
        { name: 'unit', url: 'https://ci/unit', failure },
        { name: 'e2e', url: 'https://ci/e2e', unread: expect.stringContaining('actions') },
      ],
    })
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.failureRead?.headSha).toBe(FROZEN)
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })

    // A later sweep, *Check again* and a restarted conductor (a fresh serve over the same log) read nothing again.
    await Effect.runPromise(
      requestPrRetry({ project: 'lingtai', n: 1, mode: 'team', codeHost: 'github' }, { by: 'human:steven' }, store),
    )
    await serve(p)
    await serve(ports(store, w, recipeWith()))
    expect(w.failureCalls).toEqual(['unit', 'e2e'])
    expect(await reads(store)).toHaveLength(1)
  })

  it('null from failureOf is unread, a provider that cannot read logs records every row unread', async () => {
    const store = await frozen()
    const w = world([withId('e2e', 'failure')])
    w.failureOf = () => Effect.succeed(null)
    await serve(ports(store, w, recipeWith()))
    expect((await reads(store))[0]?.data).toMatchObject({ checks: [{ name: 'e2e', unread: 'no log for this check' }] })

    const blind = await frozen()
    await serve(ports(blind, world([withId('e2e', 'failure')]), recipeWith()))
    expect((await reads(blind))[0]?.data).toMatchObject({
      checks: [{ name: 'e2e', unread: 'this CI cannot read its logs' }],
    })
  })

  it('a check over the time bound is unread with the time reason, and the next ones are not called', async () => {
    const store = await frozen()
    const w = world([withId('a', 'failure'), withId('b', 'failure'), withId('c', 'failure'), withId('d', 'failure')])
    w.failureOf = () => Effect.never
    const p = ports(store, w, recipeWith())
    await Effect.runPromise(
      Effect.gen(function* () {
        const fiber = yield* Effect.forkChild(servePr(p, 'lingtai', 1, STEPS))
        yield* Effect.yieldNow
        yield* TestClock.adjust('10 minutes')
        yield* Effect.yieldNow
        yield* Fiber.await(fiber)
      }).pipe(Effect.provide(TestClock.layer())),
    )
    const data = (await reads(store))[0]?.data as { checks: { name: string; unread?: string }[] }
    expect(data.checks.map((c) => c.unread)).toEqual(Array(4).fill('not read: the time for reading ran out'))
    expect(w.failureCalls).toEqual(['a', 'b', 'c'])
  })
})

describe('a red head is re-run once (0131 §6)', () => {
  const withId = (name: string, state: CiCheck['state']): CiCheck => ({ ...check(name, state), id: `id-${name}` })
  const rerunWorld = (checks: CiCheck[]): World => ({ ...aWorld(checks), canRerun: true, rerunCalls: [] })
  const events = async (store: EventStore) => store.read(prStream('lingtai', 1))
  const state = async (store: EventStore) => reducePr(await events(store))
  // Event times are the wall clock's: let it move on, so two appends never share a millisecond.
  const later = () => new Promise<void>((done) => setTimeout(done, 5))

  it('red, re-run, green: PrCiRerun and no PrChecked red; green is recorded and the head was flaky', async () => {
    const store = await frozen()
    const w = rerunWorld([withId('unit', 'success'), withId('e2e', 'failure'), check('status', 'failure')])
    const p = ports(store, w, recipeWith())
    await serve(p)
    expect(w.rerunCalls).toHaveLength(1)
    expect(w.rerunCalls?.[0]?.map((c) => c.name)).toEqual(['e2e'])
    const t = await types(store)
    expect(t.at(-1)).toBe('PrCiRerun')
    expect(t).not.toContain('PrChecked')
    let s = await state(store)
    expect(s.status).toBe('in-progress')
    expect(s.ciReruns[FROZEN]).toMatchObject({ checks: ['e2e'], refused: null })
    expect(flakyOn(s)).toBeNull()

    w.checks = [withId('unit', 'success'), withId('e2e', 'success'), check('status', 'success')]
    await serve(p)
    s = await state(store)
    expect(s.status).toBe('in-review')
    expect((await types(store)).filter((x) => x === 'PrChecked')).toHaveLength(1)
    expect(s.checks?.verdict).toBe('green')
    expect(prStepRows(['ci'], s)).toEqual([{ step: 'ci', status: 'done', headSha: FROZEN }])
    expect(flakyOn(s)).toEqual(['e2e'])
    expect(w.rerunCalls).toHaveLength(1)
  })

  it('red again after the re-run: PrChecked red and the ci-red wait, with rerun called once in all', async () => {
    const store = await frozen()
    const w = rerunWorld([withId('e2e', 'failure')])
    const p = ports(store, w, recipeWith())
    await serve(p)
    await serve(p)
    const s = await state(store)
    expect(s.status).toBe('waiting')
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })
    expect(s.wait?.detail).not.toContain('not re-run')
    expect((await types(store)).filter((x) => x === 'PrChecked')).toHaveLength(1)

    // *Check again* walks the same head again and does not re-run it a second time.
    await Effect.runPromise(
      requestPrRetry({ project: 'lingtai', n: 1, mode: 'team', codeHost: 'github' }, { by: 'human:steven' }, store),
    )
    await serve(p)
    expect(w.rerunCalls).toHaveLength(1)
    expect((await state(store)).wait).toMatchObject({ reason: 'ci-red' })
  })

  it('a re-run the provider refuses is recorded, the red waits with the reason, and a later sweep does not re-run', async () => {
    const store = await frozen()
    const w = rerunWorld([withId('e2e', 'failure')])
    w.rerunFails = 'Resource not accessible by integration'
    const p = ports(store, w, recipeWith())
    await serve(p)
    const s = await state(store)
    expect(s.ciReruns[FROZEN]).toMatchObject({ checks: ['e2e'], refused: 'Resource not accessible by integration' })
    expect(s.status).toBe('waiting')
    expect(s.wait?.reason).toBe('ci-red')
    expect(s.wait?.detail).toContain('— not re-run: Resource not accessible by integration')
    expect((await types(store)).filter((x) => x === 'PrCiRerun')).toHaveLength(1)

    await Effect.runPromise(
      requestPrRetry({ project: 'lingtai', n: 1, mode: 'team', codeHost: 'github' }, { by: 'human:steven' }, store),
    )
    await serve(p)
    expect(w.rerunCalls).toHaveLength(1)
    expect((await state(store)).wait?.detail).toContain('— not re-run: Resource not accessible by integration')
    // A green after a refused re-run is a person's, not flaky.
    w.checks = [withId('e2e', 'success')]
    await Effect.runPromise(
      requestPrRetry({ project: 'lingtai', n: 1, mode: 'team', codeHost: 'github' }, { by: 'human:steven' }, store),
    )
    await serve(p)
    expect(flakyOn(await state(store))).toBeNull()
  })

  it('a provider that cannot re-run, or only commit statuses failing: today’s behaviour, no PrCiRerun', async () => {
    const none = await frozen()
    await serve(ports(none, aWorld([withId('e2e', 'failure')]), recipeWith()))
    expect(await types(none)).not.toContain('PrCiRerun')
    expect((await state(none)).wait).toMatchObject({ reason: 'ci-red' })

    const statuses = await frozen()
    const w = rerunWorld([check('status', 'failure')])
    await serve(ports(statuses, w, recipeWith()))
    expect(w.rerunCalls).toEqual([])
    expect(await types(statuses)).not.toContain('PrCiRerun')
    expect((await state(statuses)).wait).toMatchObject({ reason: 'ci-red' })
  })

  it('a new head gets its own one re-run', async () => {
    const store = await frozen()
    const B = 'b'.repeat(40)
    const w = rerunWorld([withId('e2e', 'failure')])
    const p = ports(store, w, recipeWith())
    await serve(p)
    expect(w.rerunCalls).toHaveLength(1)
    w.pullHead = B
    await serve(p)
    expect(w.rerunCalls).toHaveLength(2)
    expect(Object.keys((await state(store)).ciReruns).sort()).toEqual([B, FROZEN].sort())
  })

  it('a check kept from before the re-run does not carry its old start into the timeout', async () => {
    const store = await frozen()
    const old = { ...withId('unit', 'success'), startedAt: new Date(Date.now() - 61 * 60_000) }
    const w = rerunWorld([old, withId('e2e', 'failure')])
    const p = ports(store, w, recipeWith())
    await serve(p)
    expect((await types(store)).at(-1)).toBe('PrCiRerun')
    // The re-run is still running, 61 minutes after `unit` started and moments after the re-run.
    w.checks = [old, withId('e2e', 'running')]
    await serve(p)
    const s = await state(store)
    expect(s.status).toBe('in-progress')
    expect(s.wait).toBeNull()
  })

  it('the timeout counts from the re-run’s time, unless the re-run was refused', async () => {
    const accepted = await frozen()
    const w = rerunWorld([withId('e2e', 'failure')])
    const p = ports(accepted, w, recipeWith())
    await later()
    await serve(p)
    const s = await state(accepted)
    const at = s.ciReruns[FROZEN]!.at
    expect(s.pushedAt!.getTime()).toBeLessThan(at.getTime())
    verdictCalls.length = 0
    await serve(p)
    expect(verdictCalls.at(-1)?.pushedAt).toEqual(at)

    const refused = await frozen()
    const r = rerunWorld([withId('e2e', 'failure')])
    r.rerunFails = 'no'
    const q = ports(refused, r, recipeWith())
    await serve(q)
    await later()
    verdictCalls.length = 0
    await Effect.runPromise(
      requestPrRetry({ project: 'lingtai', n: 1, mode: 'team', codeHost: 'github' }, { by: 'human:steven' }, refused),
    )
    await serve(q)
    // The retry's own `PrCiFollowing` restarted the push clock; the refused re-run's `at` is not what is handed over.
    const after = await state(refused)
    expect(verdictCalls.at(-1)?.pushedAt).toEqual(after.pushedAt)
    expect(verdictCalls.at(-1)?.pushedAt).not.toEqual(after.ciReruns[FROZEN]!.at)
  })
})

describe('a red that survives the re-run opens a pr-fix, once per head (0131 §6 item 3)', () => {
  const withId = (name: string, state: CiCheck['state']): CiCheck => ({ ...check(name, state), id: `id-${name}` })
  const failure: CiFailure = {
    job: 'unit',
    step: 'Run tests',
    command: 'pnpm test',
    annotations: [{ path: 'a.ts', line: 3, message: 'boom' }],
    excerpt: 'FAIL a.ts ``` <!-- x -->',
  }
  const world = (checks: CiCheck[]): World => ({ ...aWorld(checks), failureCalls: [] })
  const read = (checks: CiCheck[]): World => ({ ...world(checks), failureOf: () => Effect.succeed(failure) })
  const marker = `<!-- lingtai:pr-fix pr=1 head=${FROZEN} -->`
  const events = async (store: EventStore, ...kinds: string[]) =>
    (await store.read(prStream('lingtai', 1))).filter((e) => kinds.includes(e.type))
  const again = (store: EventStore) =>
    Effect.runPromise(
      requestPrRetry({ project: 'lingtai', n: 1, mode: 'team', codeHost: 'github' }, { by: 'human:steven' }, store),
    )

  it('every check read: PrFixOpening, one create with the label, the assignee and the marker, PrFixOpened; a second sweep creates nothing', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    const p = ports(store, w, recipeWith())
    await serve(p)
    const t = await types(store)
    expect(t.slice(t.indexOf('PrCiFailureRead'))).toEqual([
      'PrCiFailureRead',
      'PrChecked',
      'PrFixOpening',
      'PrFixOpened',
      'PrWaiting',
    ])
    expect(w.issues.creates).toBe(1)
    const [issue] = w.issues.stored
    expect(issue?.labels).toEqual(['lingtai:pr-fix'])
    expect(issue?.assignees).toEqual(['steven-zhc'])
    expect(issue?.body.trimEnd().endsWith(marker)).toBe(true)
    expect(issue?.body).toContain('## CI failure')
    expect(issue?.body).toContain('| **Problem** | CI is red on PR #7')
    expect(issue?.body).toContain('FAIL a.ts')
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.prFixes[FROZEN]).toMatchObject({ marker, issue: 100 })
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })

    await again(store)
    await serve(p)
    await serve(ports(store, w, recipeWith()))
    expect(w.issues.creates).toBe(1)
    expect(await events(store, 'PrFixOpening', 'PrFixOpened')).toHaveLength(2)
  })

  it('a create that times out after the issue exists is found by its marker: PrFixOpened with that number, no second create', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    w.issues.createMode = 'lost'
    await serve(ports(store, w, recipeWith()))
    expect(w.issues.creates).toBe(1)
    const [opened] = await events(store, 'PrFixOpened')
    expect(opened?.data).toEqual({ headSha: FROZEN, issue: 100 })
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.wait?.reason).toBe('ci-red')
    expect(s.wait?.detail).not.toContain('could not')
  })

  it('a log that stopped between the two events is found by marker on the next serve, with no second create', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    // The append of PrFixOpened is lost once: the process died after the create and before the record.
    let lost = true
    const dying: EventStore = {
      ...store,
      append: (stream, expected, batch) => {
        if (lost && batch.some((e) => e.type === 'PrFixOpened')) {
          lost = false
          return Promise.reject(new Error('the process died'))
        }
        return store.append(stream, expected, batch)
      },
    }
    await serve(ports(dying, w, recipeWith()))
    expect(await events(store, 'PrFixOpening')).toHaveLength(1)
    expect(await events(store, 'PrFixOpened')).toHaveLength(0)
    expect(w.issues.creates).toBe(1)

    await again(store)
    await serve(ports(store, w, recipeWith()))
    expect(w.issues.creates).toBe(1)
    expect(await events(store, 'PrFixOpening')).toHaveLength(1)
    const [opened] = await events(store, 'PrFixOpened')
    expect(opened?.data).toEqual({ headSha: FROZEN, issue: 100 })
  })

  it('a create the host refuses, with nothing found, waits on ci-red naming the failure, and Check again tries once more', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    w.issues.createMode = 'refused'
    await serve(ports(store, w, recipeWith()))
    let s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.status).toBe('waiting')
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })
    expect(s.wait?.detail).toContain('could not open the pr-fix')
    expect(await events(store, 'PrFixOpened')).toHaveLength(0)

    w.issues.createMode = undefined
    await again(store)
    await serve(ports(store, w, recipeWith()))
    s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.prFixes[FROZEN]?.issue).toBe(100)
    expect(s.wait).toMatchObject({ reason: 'ci-red' })
    expect(w.issues.creates).toBe(2)
    expect(await events(store, 'PrFixOpening')).toHaveLength(1)
  })

  it('a look that fails creates nothing, waits on ci-red naming the failure, and Check again opens the pr-fix', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    w.issues.listFails = 'rate limited'
    await serve(ports(store, w, recipeWith()))
    let s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.status).toBe('waiting')
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })
    expect(s.wait?.detail).toContain('could not look for an existing pr-fix')
    expect(w.issues.creates).toBe(0)

    w.issues.listFails = undefined
    await again(store)
    await serve(ports(store, w, recipeWith()))
    s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.prFixes[FROZEN]?.issue).toBe(100)
    expect(w.issues.creates).toBe(1)
  })

  it('a PR closed while the create is in flight still records the issue that was created', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    w.issues.afterStore = () => Effect.runPromise(recordPrClosed('lingtai', 1, { headSha: FROZEN }, store))
    await serve(ports(store, w, recipeWith()))
    expect(w.issues.creates).toBe(1)
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.status).toBe('closed')
    expect(s.prFixes[FROZEN]?.issue).toBe(100)
    expect(await events(store, 'PrFixOpened')).toHaveLength(1)
  })

  it('a denied create keeps the ci-red reason', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    w.issues.createMode = 'denied'
    await serve(ports(store, w, recipeWith()))
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.status).toBe('waiting')
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })
    expect(s.wait?.detail).toContain('could not open the pr-fix')
    // Not retried by the sweep: the wait ends the walk until Check again.
    const creates = w.issues.creates
    await serve(ports(store, w, recipeWith()))
    expect(w.issues.creates).toBe(creates)
  })

  it('one unread check: no PrFixOpening, no create, and the wait names the check and its reason', async () => {
    const store = await frozen()
    const w = world([withId('unit', 'failure'), withId('e2e', 'failure')])
    w.failureOf = (c) => (c.name === 'unit' ? Effect.succeed(failure) : Effect.succeed(null))
    await serve(ports(store, w, recipeWith()))
    expect(await events(store, 'PrFixOpening')).toHaveLength(0)
    expect(w.issues.creates).toBe(0)
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.wait?.reason).toBe('ci-red')
    expect(s.wait?.detail).toContain('no pr-fix opened: e2e: ')
  })

  it('a project whose tickets are not GitHub issues opens nothing and says why', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    const recipe = { ...recipeWith(), source: { tickets: 'db' } } as unknown as Recipe
    await serve(ports(store, w, recipe))
    expect(await events(store, 'PrFixOpening')).toHaveLength(0)
    expect(w.issues.creates).toBe(0)
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.wait?.detail).toContain("this project's tickets are not GitHub issues")
  })

  it('an intent already recorded for the head is not recorded again', async () => {
    const store = await frozen()
    const w = read([withId('unit', 'failure')])
    await serve(ports(store, w, recipeWith()))
    const second = await Effect.runPromise(
      recordPrFixOpening('lingtai', 1, { headSha: FROZEN, marker }, store).pipe(Effect.orElseSucceed(() => 'failed')),
    )
    expect(second).toBe(false)
    expect(await events(store, 'PrFixOpening')).toHaveLength(1)
  })

  // Seeds the PR's log with pr-fixes opened for other heads (what #1635 appends), before the red head is served.
  const seed = async (store: EventStore, entries: { head: string; issue: number | null }[]) => {
    for (const { head, issue } of entries) {
      const last = (await store.read(prStream('lingtai', 1))).length
      await store.append(prStream('lingtai', 1), last, [
        {
          type: 'PrFixOpening',
          actor: 'conductor',
          data: { headSha: head, marker: `<!-- lingtai:pr-fix pr=1 head=${head} -->` },
        },
        ...(issue === null
          ? []
          : [{ type: 'PrFixOpened' as const, actor: 'conductor' as const, data: { headSha: head, issue } }]),
      ])
    }
  }

  it('two pr-fixes already opened for other heads: a third red opens nothing and the wait names both tickets (0131 §6 item 4)', async () => {
    const store = await frozen()
    await seed(store, [
      { head: 'aaaaaaa1', issue: 41 },
      { head: 'bbbbbbb2', issue: 42 },
    ])
    const w = read([withId('unit', 'failure')])
    await serve(ports(store, w, recipeWith()))
    expect(await events(store, 'PrFixOpening')).toHaveLength(2)
    expect(await events(store, 'PrFixOpened')).toHaveLength(2)
    expect(w.issues.creates).toBe(0)
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.wait).toMatchObject({ step: 'ci', reason: 'ci-red' })
    expect(s.wait?.detail).toContain('Lingtai opened two pr-fixes and CI is still red')
    expect(s.wait?.detail).toContain('#41')
    expect(s.wait?.detail).toContain('#42')
  })

  it('an intent without its number counts as one, and a head that holds the second intent still creates it', async () => {
    const store = await frozen()
    await seed(store, [
      { head: 'aaaaaaa1', issue: 41 },
      { head: FROZEN, issue: null },
    ])
    const w = read([withId('unit', 'failure')])
    await serve(ports(store, w, recipeWith()))
    expect(w.issues.creates).toBe(1)
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.prFixes[FROZEN]?.issue).toBe(100)
  })

  it('one opened and one intent without a number on other heads count two', async () => {
    const store = await frozen()
    await seed(store, [
      { head: 'aaaaaaa1', issue: 41 },
      { head: 'bbbbbbb2', issue: null },
    ])
    const w = read([withId('unit', 'failure')])
    await serve(ports(store, w, recipeWith()))
    expect(w.issues.creates).toBe(0)
    const s = reducePr(await store.read(prStream('lingtai', 1)))
    expect(s.wait?.detail).toContain('#41')
    expect(s.wait?.detail).toContain('bbbbbbb')
    expect(s.wait?.detail).toContain('number was not recorded')
  })
})

describe('ciTimeoutDetail', () => {
  it('with nothing missing reads as it always did', () => {
    expect(ciTimeoutDetail('5cfe961', { missing: [], pending: ['a'] }, 'https://x')).toBe(
      "the checks on 5cfe961 did not finish within the recipe's timeout",
    )
  })
  it('names the checks that never reported', () => {
    expect(
      ciTimeoutDetail('5cfe961', { missing: ['integration (sqlite)', 'integration (postgres)'], pending: [] }, null),
    ).toBe('required checks never reported on 5cfe961: integration (sqlite), integration (postgres)')
  })
  it('puts missing first, then the pending ones, then the link', () => {
    expect(ciTimeoutDetail('5cfe961', { missing: ['x'], pending: ['check'] }, 'https://u')).toBe(
      "required checks never reported on 5cfe961: x; still running past the recipe's timeout: check — see the runs: https://u",
    )
  })
  describe('a head that conflicts with main (#1768)', () => {
    const MAIN = '9'.repeat(40)
    const git =
      (ancestor: number, mergeTree: { code: number; stdout: string }) =>
      (args: readonly string[]): { code: number; stdout: string } | undefined => {
        if (args[0] === 'rev-parse') return { code: 0, stdout: `${args[2]?.includes('probe-main') ? MAIN : FROZEN}\n` }
        if (args[0] === 'merge-base') return { code: ancestor, stdout: '' }
        if (args[0] === 'merge-tree') return mergeTree
        return undefined
      }
    const conflict = { code: 1, stdout: `${'t'.repeat(40)}\0a.ts\0b/c.ts\0\0CONFLICT (content)\0` }
    // `sync` is not among this file's steps, so the walk after the restart stops at its own guard.
    const servedWith = async (w: World, recipe = recipeWith()) => {
      const store = await frozen()
      w.gitCalls = []
      await serve(ports(store, w, recipe))
      return store
    }

    it('records the conflict and starts In progress again before CI is followed', async () => {
      const w = { ...aWorld([]), git: git(1, conflict) }
      const store = await servedWith(w)
      const seen = await types(store)
      const at = seen.indexOf('PrMainConflicted')
      expect(at).toBeGreaterThan(-1)
      expect(seen[at + 1]).toBe('PrInProgress')
      expect(seen.slice(0, at)).not.toContain('PrCiFollowing')
      const events = await store.read(prStream('lingtai', 1))
      const found = events.find((e) => e.type === 'PrMainConflicted')!
      expect(found.data).toEqual({ mainCommit: MAIN, head: FROZEN, paths: ['a.ts', 'b/c.ts'] })
      const again = events.filter((e) => e.type === 'PrInProgress').at(-1)!
      expect(again.data).toMatchObject({ because: 'main-conflict' })
      expect(reducePr(events).syncOwed).toBeNull()
      expect(w.gitCalls!.some((a) => a[0] === 'merge-tree' && a.includes('--write-tree'))).toBe(true)
    })

    it('still triggers with pr.ci.provider: none', async () => {
      const w = { ...aWorld([]), git: git(1, conflict) }
      const store = await servedWith(w, recipeWith({ provider: 'none' }))
      expect(await types(store)).toContain('PrMainConflicted')
    })

    it('behind main without a conflict goes on as before', async () => {
      const w = { ...aWorld([check('a', 'success')]), git: git(1, { code: 0, stdout: `${'t'.repeat(40)}\n` }) }
      const store = await servedWith(w)
      const seen = await types(store)
      expect(seen).not.toContain('PrMainConflicted')
      expect(seen).toContain('PrOpened')
    })

    it('a merge-tree that fails records nothing and the step is asked again', async () => {
      const w = { ...aWorld([check('a', 'success')]), git: git(1, { code: 128, stdout: '' }) }
      const store = await servedWith(w)
      const seen = await types(store)
      expect(seen).not.toContain('PrMainConflicted')
      expect(seen).not.toContain('PrCiFollowing')
      expect(seen.filter((t) => t === 'PrInProgress')).toHaveLength(1)
    })
  })
})
