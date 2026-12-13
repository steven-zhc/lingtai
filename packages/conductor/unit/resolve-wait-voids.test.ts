/**
 * #1763, 0108 §5, §9: `Approve` on a fixer's dispute voids the findings it named, in the same append as the resolution.
 * Checked against `createMemoryEventStore()` — no filesystem, no network (0060 §1).
 */
import { reduceTicket, standingRefusal, reduceAttempt, ticketStream, voidedOn, waitsOf } from '@lingtai/domain'
import type { Action } from '@lingtai/domain'
import {
  aClaim,
  anAttempt,
  anAttemptRef,
  aTriaged,
  aTriageStart,
  aWait,
  aWaitId,
  anOutcome,
} from '@lingtai/domain/test/events'
import { makeStream } from '@lingtai/domain/test/support'
import { grantCriterion } from '@lingtai/domain/wait'
import type { EventStore } from '@lingtai/event-store'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { describe, expect, it } from 'vitest'

import { memoryTickets } from '../test/memory-tickets.ts'
import { resolveWaitHolding } from '../test/promise-faces.ts'

const PROJECT = 'lingtai'
const HEAD = '609d8894ba009144cde199b064788d6df839cf57'

const finding = (claim: string, severity: 'blocker' | 'major' | 'minor' = 'major') => ({
  file: 'src/a.ts',
  line: 3,
  claim,
  failureScenario: `${claim} breaks`,
  severity,
})
const seed = finding('a seed with needs cannot take a trial')
const other = finding('another blocker', 'blocker')

/** `review`, refused with `findings` on HEAD. */
const refusedReview = (findings: readonly ReturnType<typeof finding>[]): Action => ({
  plugin: 'agent',
  name: 'review',
  onSha: HEAD,
  evidence: 'refused',
  yields: 'verdict',
  result: { _tag: 'Completed', assessment: { verdict: 'refused', findings: [...findings] } },
})

async function disputed(issue: number, refusal: readonly ReturnType<typeof finding>[]) {
  const store = createMemoryEventStore()
  const ticketId = ticketStream(PROJECT, issue)
  const item = makeStream(ticketId)
  const run = anAttempt(`pass-${issue}`)
  const waitId = aWaitId()
  await store.append(ticketId, 0, [
    ...aClaim(item, run.runId),
    ...aWait(
      item,
      {
        _tag: 'ProposedEscalated',
        run: anAttemptRef(run.runId),
        proposal: {
          _tag: 'FixerDisagrees',
          said: 'finding 1: out of scope',
          disputed: [{ finding: seed, why: 'out of scope' }],
        },
        because: { _tag: 'NotAsked' },
      },
      waitId,
    ),
  ])
  await store.append(run.runId, 0, [
    ...run.aStepEnded(anOutcome('review', 0, [refusedReview(refusal)])),
    run.event('RunProposedCompletion', { headSha: HEAD }),
    run.event('RunRefsPublished', {
      branch: `agent/${issue}`,
      arm: `agent/${issue}-attempt-1`,
      headSha: HEAD,
      armSha: HEAD,
      branchCarries: true,
      outcome: 'published',
      detail: null,
    }),
  ])
  const approve = (selected: EventStore = store) =>
    resolveWaitHolding(
      {
        ticketId,
        issue,
        waitId,
        resolution: { _tag: 'Approve', onSha: HEAD },
        by: 'human:steven',
        note: 'the finding is outside this ticket',
        client: { refSha: async () => HEAD },
        store: selected,
      },
      ticketId,
    )
  return { store, ticketId, run, waitId, approve }
}

describe('Approve on a fixer’s dispute (#1763)', () => {
  it('the refusal the fixture builds is a standing one with the findings in it', async () => {
    const { store, run } = await disputed(1763, [seed])
    expect(standingRefusal(reduceAttempt(await store.read(run.runId)))?.findings).toEqual([seed])
  })

  it('appends the resolution and the void in one append, and every finding disputed leaves nothing owed', async () => {
    const { store, ticketId, run, waitId, approve } = await disputed(1764, [seed])
    const before = (await store.read(ticketId)).length
    expect(await approve()).toEqual({ ok: true, ticketId })

    const added = (await store.read(ticketId)).slice(before)
    expect(added.map((e) => e.type)).toEqual(['WaitResolved', 'FindingsVoided'])
    // One append: the two are consecutive versions written together, never one and then the other.
    expect(added[1]!.version).toBe(added[0]!.version + 1)
    expect(waitsOf(await store.read(ticketId)).at(-1)?.resolution).toMatchObject({ _tag: 'Approve', onSha: HEAD })
    expect(added[1]!.data).toMatchObject({
      waitId,
      runId: run.runId,
      by: 'human:steven',
      step: 'review',
      action: 'review',
      onSha: HEAD,
      findings: [{ finding: seed, why: 'out of scope' }],
    })
    const state = reduceTicket(await store.read(ticketId))
    expect(voidedOn(state, run.runId)).toEqual([{ finding: seed, why: 'out of scope' }])
    // Nothing of the standing refusal is left to brief a fixer with, or to seed the next review.
    const refusal = standingRefusal(reduceAttempt(await store.read(run.runId)))!
    expect(
      grantCriterion(waitsOf(await store.read(ticketId)).at(-1)!.reason, refusal, voidedOn(state, run.runId)),
    ).toMatchObject({ findings: [] })
  })

  it('a second press is a repeat: it files nothing twice', async () => {
    const { store, ticketId, approve } = await disputed(1765, [seed])
    expect(await approve()).toEqual({ ok: true, ticketId })
    const events = (await store.read(ticketId)).length
    expect(await approve()).toEqual({ ok: true, ticketId })
    const log = await store.read(ticketId)
    expect(log).toHaveLength(events)
    expect(log.filter((e) => e.type === 'FindingsVoided')).toHaveLength(1)
    expect(log.filter((e) => e.type === 'WaitResolved')).toHaveLength(1)
  })

  it('writes FixRefusal on the rest where an undisputed blocker or major is left, with the void beside it', async () => {
    const { store, ticketId, run, approve } = await disputed(1766, [seed, other])
    const before = (await store.read(ticketId)).length
    expect(await approve()).toMatchObject({ ok: true, ticketId, wrote: 'FixRefusal' })

    const added = (await store.read(ticketId)).slice(before)
    expect(added.map((e) => e.type)).toEqual(['WaitResolved', 'FindingsVoided'])
    expect(waitsOf(await store.read(ticketId)).at(-1)?.resolution).toMatchObject({
      _tag: 'FixRefusal',
      onSha: HEAD,
      ref: 'agent/1766',
    })
    // The grant a person's round depends on is keyed on `FixRefusal`.
    expect(reduceTicket(await store.read(ticketId)).lifecycle).toMatchObject({
      status: 'approved',
      grantRef: 'agent/1766',
    })
    // The brief is the undisputed rest, and says nothing of a decline over what was voided.
    const state = reduceTicket(await store.read(ticketId))
    const refusal = standingRefusal(reduceAttempt(await store.read(run.runId)))!
    const criterion = grantCriterion(
      waitsOf(await store.read(ticketId)).at(-1)!.reason,
      refusal,
      voidedOn(state, run.runId),
    )
    expect(criterion?.findings).toEqual([other])
    expect(criterion?.declined).toBeUndefined()
    // A second press is still a repeat.
    expect(await approve()).toMatchObject({ ok: true, ticketId })
    expect((await store.read(ticketId)).filter((e) => e.type === 'FindingsVoided')).toHaveLength(1)
  })

  it('FixRefusal on a dispute never records triage’s recommended answer as the person’s', async () => {
    const { store, ticketId, waitId } = await disputed(1768, [seed, other])
    const item = makeStream(ticketId)
    await store.append(ticketId, (await store.read(ticketId)).length, [
      ...aTriageStart(item, waitId, 1),
      ...aTriaged(item, waitId, 1, {
        _tag: 'TriageAnswered',
        cause: {
          _tag: 'UndecidedQuestion',
          questions: [
            {
              id: 'q1',
              text: 'Should the finding stand?',
              answers: [
                { id: 'a', text: 'out of scope' },
                { id: 'b', text: 'in scope' },
              ],
              recommended: 'a',
            },
          ],
        },
        summary: 's',
        want: null,
      } as never),
    ])
    const tickets = memoryTickets()
    await tickets.createIssue({ title: 't', body: 'the ticket', labels: [] })
    const before = (await store.read(ticketId)).length
    expect(
      await resolveWaitHolding(
        {
          ticketId,
          issue: 1768,
          waitId,
          resolution: { _tag: 'FixRefusal', onSha: HEAD, ref: '' },
          by: 'human:steven',
          client: { refSha: async () => HEAD },
          store,
          github: tickets,
        },
        ticketId,
      ),
    ).toMatchObject({ ok: true })
    expect((await tickets.getIssue(1)).body).toBe('the ticket')
    const resolved = (await store.read(ticketId)).slice(before).find((e) => e.type === 'WaitResolved')
    expect(resolved?.data).not.toHaveProperty('answers')
  })

  it('an old row that recorded no `disputed` continues as Approve always did, and voids nothing', async () => {
    const store = createMemoryEventStore()
    const ticketId = ticketStream(PROJECT, 1767)
    const item = makeStream(ticketId)
    const run = anAttempt('pass-1767')
    const waitId = aWaitId()
    await store.append(ticketId, 0, [
      ...aClaim(item, run.runId),
      ...aWait(
        item,
        {
          _tag: 'ProposedEscalated',
          run: anAttemptRef(run.runId),
          proposal: { _tag: 'FixerDisagrees', said: 'finding 1: out of scope' },
          because: { _tag: 'NotAsked' },
        },
        waitId,
      ),
    ])
    await store.append(run.runId, 0, [
      ...run.aStepEnded(anOutcome('review', 0, [refusedReview([seed])])),
      run.event('RunProposedCompletion', { headSha: HEAD }),
      run.event('RunRefsPublished', {
        branch: 'agent/1767',
        arm: 'agent/1767-attempt-1',
        headSha: HEAD,
        armSha: HEAD,
        branchCarries: true,
        outcome: 'published',
        detail: null,
      }),
    ])
    expect(
      await resolveWaitHolding(
        {
          ticketId,
          issue: 1767,
          waitId,
          resolution: { _tag: 'Approve', onSha: HEAD },
          by: 'human:steven',
          note: 'it was fine',
          client: { refSha: async () => HEAD },
          store,
        },
        ticketId,
      ),
    ).toEqual({ ok: true, ticketId })
    expect((await store.read(ticketId)).filter((e) => e.type === 'FindingsVoided')).toHaveLength(0)
    expect(waitsOf(await store.read(ticketId)).at(-1)?.resolution).toMatchObject({ _tag: 'Approve' })
  })
})
