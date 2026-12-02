import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EventsPanel, WholePanel } from '../src/app/ticket-panels.tsx'

const task = vi.hoisted(() => ({
  loadTicketTab: vi.fn(),
  loadTicketAnswer: vi.fn(),
  loadTicketHead: vi.fn(),
}))

vi.mock('@/lib/task', async (importOriginal) => ({ ...(await importOriginal<object>()), ...task }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found')
  },
}))

const params = Promise.resolve({ project: 'lingtai', n: '7' })
const search = (q: Record<string, string>) => Promise.resolve(q)
const HEAD = { project: 'lingtai', ref: '7', title: 't', kind: 'bug', labels: [], url: null, compareUrl: null }

beforeEach(() => {
  vi.resetAllMocks()
  task.loadTicketHead.mockResolvedValue(HEAD)
  task.loadTicketAnswer.mockResolvedValue({
    found: true,
    askedGitHub: true,
    title: 't',
    labels: [],
    url: null,
    body: 'x',
    problem: null,
  })
  task.loadTicketTab.mockResolvedValue({ taskId: 'ticket-lingtai-7', ticket: HEAD, events: [] })
})

/** Only what the ticket stream is turned into rows by (`loadTicketTab`) and what GitHub is asked (`loadTicketAnswer`). */
const reads = () => ({ rows: task.loadTicketTab.mock.calls.length, github: task.loadTicketAnswer.mock.calls.length })

describe('opening the whole ticket or its events reads only then (#1653)', () => {
  it('reads nothing with no parameter, in either panel', async () => {
    expect(await WholePanel({ params, searchParams: search({}) })).toBeNull()
    expect(await EventsPanel({ params, searchParams: search({}) })).toBeNull()
    expect(await WholePanel({ params, searchParams: search({ events: '1' }) })).toBeNull()
    expect(await EventsPanel({ params, searchParams: search({ whole: '1' }) })).toBeNull()
    expect(reads()).toEqual({ rows: 0, github: 0 })
    expect(task.loadTicketHead).not.toHaveBeenCalled()
  })

  it('turns the ticket stream into rows with events=1, and does not ask GitHub', async () => {
    expect(await EventsPanel({ params, searchParams: search({ events: '1' }) })).not.toBeNull()
    expect(reads()).toEqual({ rows: 1, github: 0 })
  })

  it('asks for the issue with whole=1, and turns no stream into rows', async () => {
    expect(await WholePanel({ params, searchParams: search({ whole: '1' }) })).not.toBeNull()
    expect(reads().rows).toBe(0)
    expect(reads().github).toBe(1)
  })

  it('is a 404 for an id that is not a ticket, where it is opened', async () => {
    await expect(
      WholePanel({ params: Promise.resolve({ project: 'lingtai', n: 'x' }), searchParams: search({ whole: '1' }) }),
    ).rejects.toThrow('not found')
  })
})
