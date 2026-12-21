import type { ProjectState } from '@lingtai/domain'
import { eventStore, type EventStore } from '@lingtai/event-store'
/**
 * Convergence: GitHub is brought into line without anything being replayed.
 *
 * The test #69 asked for, in the shape it asked for: **fail a label write, run
 * reconcile, assert GitHub matches the log.** The failure is recorded as
 * `IssueUpdateFailed` exactly as `tell.ts` records it, and nothing between that
 * and the reconcile remembers the call — the pass has to work it out from
 * `labelsFor` and the work item's own state, which is the whole argument the
 * outbox was deleted on.
 *
 * The second property is the one that makes it convergence rather than retry:
 * an issue somebody fixed by hand gets no write at all.
 */
import type { GitHubClient, Issue } from '@lingtai/github'
import { Effect } from 'effect'
import { beforeAll, describe, expect, it } from 'vitest'

import { convergeIssuesEffect, findIssueDriftEffect } from '../src/index.ts'

const findIssueDrift = (options: Parameters<typeof findIssueDriftEffect>[0]) =>
  Effect.runPromise(findIssueDriftEffect(options))
const convergeIssues = (options: Parameters<typeof convergeIssuesEffect>[0]) =>
  Effect.runPromise(convergeIssuesEffect(options))

const PROJECT = `esctest${crypto.randomUUID().slice(0, 6)}`
const created = new Set<string>()
let store: EventStore

const project: ProjectState = {
  project: PROJECT,
  owner: 'steven-zhc',
  base: 'main',
  configHash: 'seeded',
  fromSha: '0'.repeat(40),
  refused: null,
  paused: null,
  removed: null,
  recipe: null,
  sandboxObserved: null,
  highestPr: null,
  hosted: new Map(),
  version: 1,
  lastSeq: null,
}

/** GitHub, as a mutable set of labels plus a record of what was asked of it. */
function fakeGitHub(start: { labels: string[]; state?: 'open' | 'closed' }) {
  const world = { labels: [...start.labels], state: start.state ?? ('open' as 'open' | 'closed') }
  const writes: string[] = []
  const github = {
    getIssue: async (n: number): Promise<Issue> => ({
      number: n,
      title: 'a ticket',
      body: '',
      labels: world.labels.map((name) => ({ name, color: null })),
      state: world.state,
      url: `https://example.invalid/${n}`,
      dependencies: { blockedBy: 0, totalBlockedBy: 0 },
      assignees: [],
      milestone: null,
      parent: null,
      subIssues: null,
    }),
    setLabels: async (_n: number, labels: readonly string[]) => {
      world.labels = [...labels]
      writes.push(`setLabels ${[...labels].sort().join(',')}`)
    },
    closeIssue: async () => {
      world.state = 'closed'
      writes.push('close')
    },
    comment: async () => {
      writes.push('comment')
      return { id: 1 }
    },
  } as unknown as GitHubClient
  return { github, world, writes }
}

async function seed(stream: string, events: { type: string; data: unknown }[]): Promise<void> {
  created.add(stream)
  await store.append(
    stream,
    0,
    events.map((e) => ({ type: e.type, actor: 'conductor', data: e.data as never })),
  )
}

beforeAll(async () => {
  store = eventStore
}, 120_000)

describe('convergeIssues', () => {
  /** #69's test, verbatim: fail a label write, reconcile, GitHub matches the log. */
  it('brings an issue whose label write failed back into line, without replaying it', async () => {
    const stream = `ticket-${PROJECT}-1`
    await seed(stream, [
      { type: 'TicketClaimed', data: { runId: `pass-${PROJECT}-1`, worker: 'w', title: 't', kind: 'bug' } },
      // Exactly what `tell.ts` writes when GitHub refuses. Nothing else about
      // the call survives — no body, no attempt count, no queue row.
      { type: 'IssueUpdateFailed', data: { project: PROJECT, issue: '1', change: 'labels', error: '503 from GitHub' } },
    ])

    // Somebody else's label is on the issue and must survive; ours is missing.
    const { github, world, writes } = fakeGitHub({ labels: ['bug'] })

    const { converged } = await convergeIssues({
      store,
      projects: [project],
      clients: new Map([[PROJECT, github]]),
    })

    expect(world.labels.sort()).toEqual(['bug', 'lingtai:working'])
    expect(writes).toEqual(['setLabels bug,lingtai:working'])
    expect(converged.map((d) => d.change)).toEqual(['labels'])

    // And the log now says so, which is how doctor's check goes quiet — by the
    // log agreeing with itself, not by anything being marked resolved.
    const types = (await store.read(stream)).map((e) => e.type)
    expect(types.at(-1)).toBe('IssueUpdated')
    expect(await findIssueDrift({ store, projects: [project], clients: new Map([[PROJECT, github]]) })).toEqual([])
  }, 60_000)

  /**
   * The difference between convergence and retry, as an assertion. The log
   * still records a failure; GitHub is already right; nothing is written.
   */
  it('writes nothing when somebody already fixed the issue by hand', async () => {
    const stream = `ticket-${PROJECT}-2`
    await seed(stream, [
      { type: 'TicketClaimed', data: { runId: `pass-${PROJECT}-2`, worker: 'w', title: 't', kind: 'bug' } },
      { type: 'IssueUpdateFailed', data: { project: PROJECT, issue: '2', change: 'labels', error: '503 from GitHub' } },
    ])

    const { github, writes } = fakeGitHub({ labels: ['bug', 'lingtai:working'] })
    const { divergences, converged } = await convergeIssues({
      store,
      projects: [project],
      clients: new Map([[PROJECT, github]]),
    })

    expect(divergences).toEqual([])
    expect(converged).toEqual([])
    expect(writes).toEqual([])
  }, 60_000)

  /** A comment cannot be recomputed, so it is reported and left alone. */
  it('reports a lost comment and does not re-send it', async () => {
    const stream = `ticket-${PROJECT}-3`
    await seed(stream, [
      { type: 'TicketClaimed', data: { runId: `pass-${PROJECT}-3`, worker: 'w', title: 't', kind: 'bug' } },
      { type: 'IssueUpdated', data: { project: PROJECT, issue: '3', change: 'labels', detail: 'lingtai:working' } },
      {
        type: 'IssueUpdateFailed',
        data: { project: PROJECT, issue: '3', change: 'comment', error: '503 from GitHub' },
      },
    ])

    const { github, writes } = fakeGitHub({ labels: ['bug', 'lingtai:working'] })
    const { divergences, converged } = await convergeIssues({
      store,
      projects: [project],
      clients: new Map([[PROJECT, github]]),
    })

    expect(divergences.map((d) => d.change)).toEqual(['comment'])
    expect(converged).toEqual([])
    // The point: no comment was posted. Re-sending would be replay wearing
    // convergence's clothes.
    expect(writes).toEqual([])
  }, 60_000)

  /**
   * The commonest drift there is, and the one that was invisible.
   *
   * Nothing failed here: the label write **succeeded**, and then the item was
   * released. `labelsFor` wants nothing for a released item, so `wanted` was
   * empty, so the candidate was skipped and the `lingtai:working` it is still
   * wearing was never read. Found for real when a run was killed mid-flight —
   * the release landed, reconcile ran, and it walked straight past the label.
   */
  it('clears a label it put on and no longer wants, with nothing having failed', async () => {
    const stream = `ticket-${PROJECT}-5`
    await seed(stream, [
      { type: 'TicketClaimed', data: { runId: `pass-${PROJECT}-5`, worker: 'w', title: 't', kind: 'bug' } },
      { type: 'IssueUpdated', data: { project: PROJECT, issue: '5', change: 'labels', detail: 'lingtai:working' } },
      { type: 'TicketReleased', data: { runId: `pass-${PROJECT}-5`, reason: 'killed', cause: null } },
    ])

    const { github, world, writes } = fakeGitHub({ labels: ['bug', 'lingtai:working'] })
    const { converged } = await convergeIssues({
      store,
      projects: [project],
      clients: new Map([[PROJECT, github]]),
    })

    expect(converged.map((d) => d.change)).toEqual(['labels'])
    expect(world.labels).toEqual(['bug'])
    expect(writes).toEqual(['setLabels bug'])
  }, 60_000)

  /** A landed item should be carrying no Lingtai label, and a stale one is drift. */
  it('clears a label the log says should be gone', async () => {
    const stream = `ticket-${PROJECT}-4`
    await seed(stream, [
      { type: 'TicketClaimed', data: { runId: `pass-${PROJECT}-4`, worker: 'w', title: 't', kind: 'bug' } },
      { type: 'TicketLanded', data: { mergeCommit: 'a'.repeat(40), base: 'main' } },
      { type: 'IssueUpdateFailed', data: { project: PROJECT, issue: '4', change: 'labels', error: '503' } },
    ])

    const { github, world } = fakeGitHub({ labels: ['bug', 'lingtai:working'] })
    await convergeIssues({ store, projects: [project], clients: new Map([[PROJECT, github]]) })

    expect(world.labels).toEqual(['bug'])
  }, 60_000)
})
