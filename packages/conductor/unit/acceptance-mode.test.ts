/**
 * The acceptance mode labelled at `admit` (0132 §8, #1657): the rule, a label already there winning, the
 * additive write and its record, and a step that no label can fail.
 */
import type { EventStore } from '@lingtai/event-store'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { bodiesFor, type AttemptPorts } from '../src/attempt-steps.ts'
import {
  BRIEF_LABEL,
  OWN_LABELS,
  SPEC_LABEL,
  acceptanceModeOf,
  foreignLabels,
  hasUseCases,
  labelsFor,
} from '../src/labels.ts'
import { addLabelsEffect, admitAcceptanceEffect, briefAfterAdmit } from '../src/tell.ts'

const WITH = '| a |\n\n## Use cases\n\n### One\nSomething a person does.\n'
const WITHOUT = '| a |\n\nJust prose.\n'

describe('acceptanceModeOf', () => {
  it('is brief for a bug, whatever the body says', () => {
    expect(acceptanceModeOf({ kind: 'bug', body: WITH, labels: [] })).toEqual({
      mode: 'brief',
      by: 'rule',
      found: [],
      reason: 'bug',
    })
  })

  it('is brief without a Use cases section, spec with one', () => {
    expect(acceptanceModeOf({ kind: 'feature', body: WITHOUT, labels: [] })).toMatchObject({
      mode: 'brief',
      reason: 'no-use-cases',
    })
    expect(acceptanceModeOf({ kind: 'feature', body: WITH, labels: [] })).toMatchObject({
      mode: 'spec',
      by: 'rule',
      reason: 'use-cases',
    })
    expect(acceptanceModeOf({ kind: null, body: WITH, labels: [] }).mode).toBe('spec')
  })

  it('does not count a ### heading or an indented example as the section', () => {
    expect(hasUseCases('### Use cases\n')).toBe(false)
    expect(hasUseCases('    ## Use cases\n')).toBe(false)
    expect(hasUseCases('x\n## use cases  \n')).toBe(true)
  })

  it("lets a label win over the rule, and names it as the label's", () => {
    expect(acceptanceModeOf({ kind: 'bug', body: WITHOUT, labels: [SPEC_LABEL] })).toEqual({
      mode: 'spec',
      by: 'label',
      found: ['spec'],
      reason: null,
    })
    expect(acceptanceModeOf({ kind: 'feature', body: WITH, labels: ['Lingtai:Brief'] }).mode).toBe('brief')
  })

  it('takes spec when both labels are there, and says both were found', () => {
    expect(acceptanceModeOf({ kind: 'bug', body: WITH, labels: [BRIEF_LABEL, SPEC_LABEL] })).toMatchObject({
      mode: 'spec',
      by: 'label',
      found: ['spec', 'brief'],
    })
  })

  it('keeps both labels out of OWN_LABELS, so a whole-set write carries them through', () => {
    expect(OWN_LABELS.has(SPEC_LABEL)).toBe(false)
    expect(OWN_LABELS.has(BRIEF_LABEL)).toBe(false)
    expect(labelsFor('running')).not.toContain(SPEC_LABEL)
    expect(foreignLabels([SPEC_LABEL, BRIEF_LABEL, 'lingtai:working'])).toEqual([SPEC_LABEL, BRIEF_LABEL])
  })
})

describe('addLabelsEffect', () => {
  it('adds, and records labels-added as IssueUpdated', async () => {
    const store = createMemoryEventStore()
    const added: string[][] = []
    const told = await Effect.runPromise(
      addLabelsEffect({
        store,
        github: { addLabels: async (_n, labels) => void added.push([...labels]) },
        ticketId: 'ticket-lingtai-7',
        labels: [BRIEF_LABEL],
      }),
    )
    expect(told).toEqual({ recorded: 'IssueUpdated' })
    expect(added).toEqual([[BRIEF_LABEL]])
    const events = await store.read('ticket-lingtai-7')
    expect(events.map((e) => e.type)).toEqual(['IssueUpdated'])
    expect(events[0]!.data).toMatchObject({ change: 'labels-added', detail: BRIEF_LABEL })
  })

  it('records a refusal as IssueUpdateFailed and does not throw', async () => {
    const store = createMemoryEventStore()
    const told = await Effect.runPromise(
      addLabelsEffect({
        store,
        github: { addLabels: async () => Promise.reject(new Error('403')) },
        ticketId: 'ticket-lingtai-7',
        labels: [SPEC_LABEL],
      }),
    )
    expect(told.recorded).toBe('IssueUpdateFailed')
    const events = await store.read('ticket-lingtai-7')
    expect(events[0]).toMatchObject({ type: 'IssueUpdateFailed', data: { change: 'labels-added', error: '403' } })
  })
})

const rejecting = (): EventStore => {
  const store = createMemoryEventStore()
  return { ...store, append: async () => Promise.reject(new Error('conflict')) } as EventStore
}

describe('addLabelsEffect when the audit append fails', () => {
  it('does not say IssueUpdated for an event that does not exist', async () => {
    const store = rejecting()
    const told = await Effect.runPromise(
      addLabelsEffect({
        store,
        github: { addLabels: async () => {} },
        ticketId: 'ticket-lingtai-7',
        labels: [SPEC_LABEL],
      }),
    )
    expect(told.recorded).toBeNull()
    expect(told).toHaveProperty('error')
    expect(told).toHaveProperty('wrote', true)
  })

  it('does not say IssueUpdateFailed for a failure record that did not land', async () => {
    const store = rejecting()
    const told = await Effect.runPromise(
      addLabelsEffect({
        store,
        github: { addLabels: async () => Promise.reject(new Error('403')) },
        ticketId: 'ticket-lingtai-7',
        labels: [SPEC_LABEL],
      }),
    )
    expect(told.recorded).toBeNull()
  })
})

describe('admitAcceptanceEffect reads the ticket at admit', () => {
  const issue = (labels: string[], body = WITH) => ({ body, labels: labels.map((name) => ({ name })) })

  it('lets a label a person added after the claim win, and writes nothing', async () => {
    const store = createMemoryEventStore()
    const added: string[][] = []
    const told = await Effect.runPromise(
      admitAcceptanceEffect({
        store,
        github: {
          getIssue: async () => issue([BRIEF_LABEL]) as never,
          addLabels: async (_n, l) => void added.push([...l]),
        },
        ticketId: 'ticket-lingtai-7',
        kind: 'feature',
      }),
    )
    expect(told).toMatchObject({ decided: { mode: 'brief', by: 'label', found: ['brief'] }, write: null })
    expect(added).toEqual([])
  })

  it('decides nothing when the ticket cannot be read', async () => {
    const told = await Effect.runPromise(
      admitAcceptanceEffect({
        store: createMemoryEventStore(),
        github: {
          getIssue: async () => Promise.reject(new Error('down')),
          addLabels: async () => {
            throw new Error('must not write')
          },
        },
        ticketId: 'ticket-lingtai-7',
        kind: 'feature',
      }),
    )
    expect(told).toEqual({ unread: true, error: 'down' })
    // The claim read `brief`; admit's read failed and recorded an unknown mode: `verify` must not still see `brief` (#1658).
    expect(briefAfterAdmit(told!)).toBeNull()
  })

  it('is brief for verify only where admit decided brief', () => {
    const decided = (mode: 'brief' | 'spec') =>
      ({ decided: { mode, by: 'label', found: [mode], reason: null }, write: null }) as never
    expect(briefAfterAdmit(decided('brief'))).toBe(true)
    expect(briefAfterAdmit(decided('spec'))).toBe(false)
  })

  it('says unrecorded, not failed, when the label landed and its audit append did not', async () => {
    const added: string[][] = []
    const told = await Effect.runPromise(
      admitAcceptanceEffect({
        store: rejecting(),
        github: {
          getIssue: async () => issue([]) as never,
          addLabels: async (_n, l) => void added.push([...l]),
        },
        ticketId: 'ticket-lingtai-7',
        kind: 'feature',
      }),
    )
    expect(added).toEqual([[SPEC_LABEL]])
    expect(told).toMatchObject({ decided: { by: 'rule', mode: 'spec' }, write: 'unrecorded' })
    expect(told).toHaveProperty('error')
  })

  it('says failed when GitHub refused the label', async () => {
    const told = await Effect.runPromise(
      admitAcceptanceEffect({
        store: rejecting(),
        github: {
          getIssue: async () => issue([]) as never,
          addLabels: async () => Promise.reject(new Error('403')),
        },
        ticketId: 'ticket-lingtai-7',
        kind: 'feature',
      }),
    )
    expect(told).toMatchObject({ write: 'failed' })
  })
})

describe('admit', () => {
  it('passes whether the mode port finishes, dies, or is absent', async () => {
    const run = (port?: () => Effect.Effect<void>) =>
      Effect.runPromise(
        bodiesFor((port ? { admitMode: port } : {}) as unknown as AttemptPorts).admit(undefined as never),
      )
    expect(await run()).toEqual({ ending: 'passed' })
    expect(await run(() => Effect.void)).toEqual({ ending: 'passed' })
    expect(await run(() => Effect.die(new Error('label write blew up')))).toEqual({ ending: 'passed' })
  })
})
