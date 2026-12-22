/**
 * The task page, arranged: the answer on the first screen, the rest a record.
 *
 * **Judged by four questions** (#152) — *what* state and how long, *why* in the
 * words of whatever stopped it, *so what* in one sentence, *now what* as the
 * moves — and the page failed it while being complete: the answer was in there,
 * and the reader composed it out of four tickets' sentences.
 *
 * The two snapshots are the arrangement and not the markup: each rank, in the
 * order it is on the page, with the words it holds. **A later ticket that adds
 * a sentence has to say which rank it goes in**, because the snapshot will name
 * it — and a sentence that lands in rank 3 will not fit in one.
 *
 * What is not asserted, said rather than left to be discovered: the pixels.
 * *No scrolling at 1280×800* is a fact about the stylesheet this suite has no
 * browser to measure. What is asserted is the half the markup decides — the
 * moves come before anything that can grow.
 */
import { readFileSync } from 'node:fs'

import type { StepPlan } from '@lingtai/conductor/filter'
import { STEPS, type TicketClaim } from '@lingtai/domain'
import type { Envelope } from '@lingtai/domain'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Every boundary draws its fallback inside `<x-fb>`, so a test can say what is
// drawn *outside* every boundary — which is where a control must be to be usable,
// and to keep an unsent draft, while GitHub has not answered (0118 §2).
vi.mock('../src/app/deferred.tsx', async () => {
  const { isValidElement, createElement } = await import('react')
  return {
    Deferred: ({
      value,
      fallback,
      children,
    }: {
      value: unknown
      fallback: unknown
      children: (v: unknown) => unknown
    }) =>
      typeof (value as { then?: unknown } | null)?.then === 'function'
        ? createElement('x-fb', null, fallback as never)
        : isValidElement(children)
          ? children
          : (children(value) as never),
  }
})

import { AttemptTab } from '../src/app/attempt-tab.tsx'
import { Deferred } from '../src/app/deferred.tsx'
import { TaskBody, UnpushedBanner } from '../src/app/p/[project]/ticket/[n]/layout.tsx'
import type { PlaceView } from '../src/app/place-line.tsx'
import { Ticket } from '../src/app/ticket-tab.tsx'
import { attemptTabPath, ticketPanelPath } from '../src/lib/paths.ts'
import type { OutgoingView } from '../src/lib/prompt.ts'
import { planOf, type PlanView, type QueuedView } from '../src/lib/queued.ts'
import {
  presentAttemptEvents,
  standingOf,
  totalsOf,
  withAnswer,
  type DiscussionView,
  type AttemptView,
  type TaskAnswer,
  type TaskDetail,
  type TicketAnswer,
  type TicketView,
} from '../src/lib/task.ts'

const NOW = new Date('2026-09-14T09:00:00Z')
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterAll(() => {
  vi.useRealTimers()
})

let seq = 0n
function e(streamId: string, type: string, data: unknown, at = '2026-09-14T04:27:00Z'): Envelope {
  seq += 1n
  return { seq, streamId, version: 1, type, schemaVer: 1, data, actor: 'conductor', causation: null, at: new Date(at) }
}

const ITEM = 'ticket-lingtai-147'
const RUN = 'pass-52feebd1-0000-0000-0000-000000000000'
const BASE = 'b'.repeat(40)
const HEAD = 'a4e9df9'.padEnd(40, '0')

/** A `verdict`-yield action, the shape a gate's own check or review declares (#502). */
function verdictAction(name: string, evidence: string, verdict: 'accepted' | 'refused', onSha = HEAD) {
  return {
    plugin: 'run',
    name,
    onSha,
    evidence,
    yields: 'verdict',
    result: { _tag: 'Completed', assessment: { verdict, findings: [] } },
  }
}
const claim: TicketClaim = { runId: RUN, at: new Date('2026-09-14T04:00:00.000Z'), ended: null }

const TICKET: TicketView = {
  project: 'lingtai',
  ref: '147',
  title: 'the reviewer crashes on a reused session id',
  kind: 'bug',
  labels: ['bug'],
  url: 'https://github.com/example/lingtai/issues/147',
  compareUrl: null,
  body: 'The reviewer crashed.',
  found: true,
  askedGitHub: true,
  problem: null,
}

const CRASH = 'the reviewer did not finish (crash): Error: Session ID 1d391e10 is already in use.'

/**
 * The page's two halves, as the layout holds them: the task `loadTask` reduced
 * from the log, and the answer `loadTaskAnswer` reads from GitHub (0118 §2).
 * `ticket` is given whole here and split into the two on the way in.
 */
type Page = TaskDetail & { github: TaskAnswer }

const task = (
  own: Envelope[],
  runs: AttemptView[],
  rest: Partial<Omit<TaskDetail, 'ticket'>> & {
    ticket?: TicketView
    outgoing?: OutgoingView | null
    queued?: QueuedView | null
  } = {},
): Page => {
  const { ticket = TICKET, outgoing = null, queued = null, ...detail } = rest
  const { body, found, askedGitHub, problem, ...base } = ticket
  return {
    taskId: ITEM,
    waiting: { previous: null, next: null },
    inFlight: null,
    startEstimate: null,
    unpushedMirror: null,
    standing: standingOf(own, runs),
    want: null,
    ticket: base,
    runs,
    discussions: [],
    held: null,
    totals: totalsOf(runs),
    spendCurrency: { lag: 0 },
    events: 5,
    ...detail,
    github: {
      ticket: { found, askedGitHub, title: base.title, labels: base.labels, url: base.url, body, problem },
      outgoing,
      queued,
    },
  }
}

/** `ticket-lingtai-147` on 2026-09-14, as the ticket quotes it. */
function blocked(): Page {
  const run = presentAttemptEvents(claim, 1, [
    e(RUN, 'RunStarted', { baseSha: BASE }),
    e(RUN, 'RunProposedCompletion', { headSha: HEAD }),
    e(RUN, 'StepStarted', { step: 'proposed', round: 0 }),
    e(RUN, 'StepEnded', {
      outcome: { step: 'proposed', round: 0, actions: [verdictAction('review', CRASH, 'refused')] },
    }),
    e(RUN, 'RunFinished', { turns: 30, durationMs: 900_000, exitCode: 0 }),
  ])
  const own = [
    e(ITEM, 'TicketClaimed', { runId: RUN }, '2026-09-14T04:00:00Z'),
    e(
      ITEM,
      'WaitStarted',
      {
        // `done`'s round-count narrative and `recommendation`'s custom reading
        // are not on a `WaitReason` (0118 §1 did not carry them) — an accepted
        // loss `wait-words.ts`'s own header documents.
        waitId: 'wait-147',
        reason: {
          _tag: 'CheckRefused',
          run: { runId: RUN },
          step: 'proposed',
          action: 'review',
          evidence: CRASH,
          findings: [],
        },
      },
      '2026-09-14T04:27:00Z',
    ),
  ]
  const outgoing: OutgoingView = {
    text: '#147 — the reviewer crashes on a reused session id\n\nThe reviewer crashed.\n',
    version: 'ticket@1924',
    basedOn: 'ticket@1924',
    attempt: 2,
    edit: null,
    delta: { added: 0, removed: 0 },
    problem: null,
  }
  const discussion: DiscussionView = {
    chatId: 'chat-1',
    attempt: 1,
    waiting: true,
    held: null,
    turns: [
      {
        question: 'did the reviewer run at all?',
        by: 'human:steven',
        at: '2026-09-14T05:00:00.000Z',
        reading: [],
        answer: {
          text: 'No — it crashed on start.',
          failure: null,
          cannot: [],
          read: [],
          proposal: null,
        },
      },
      {
        question: 'so is requeue safe?',
        by: 'human:steven',
        at: '2026-09-14T05:01:00.000Z',
        reading: [],
        answer: null,
      },
    ],
  }
  return task(own, [run], { outgoing, discussions: [discussion] })
}

function running(): Page {
  const run = presentAttemptEvents(claim, 1, [e(RUN, 'RunStarted', { baseSha: BASE })])
  return task([e(ITEM, 'TicketClaimed', { runId: RUN }, '2026-09-14T08:40:00Z')], [run])
}

const NOTHING = task([], []).github

const page = (t: Page, answered: Partial<TicketAnswer> = {}) =>
  renderToStaticMarkup(<TaskBody task={t} github={{ ...t.github, ticket: { ...t.github.ticket, ...answered } }} />)

function moved(resolution: 'Close' | 'StartNewAttempt' | 'EditBodyAndStartNewAttempt', extra: Envelope[] = []): Page {
  const own = [
    e(ITEM, 'TicketClaimed', { runId: RUN }),
    e(ITEM, 'WaitStarted', { waitId: 'wait-147', reason: blocked().standing.reason }),
    ...extra,
    e(ITEM, 'WaitResolved', {
      waitId: 'wait-147',
      resolution: { _tag: resolution },
      by: 'steven',
      note: 'the review cannot run',
    }),
    ...(resolution === 'Close' ? [e(ITEM, 'TicketClosed', { by: 'steven', reason: 'the review cannot run' })] : []),
  ]
  return task(own, [])
}

describe('the page class', () => {
  it('a queued page is framed as queued, and an approved one has neither queued nor running', () => {
    const base = running()
    const mainTag = (html: string) => html.match(/<main class="[^"]*"/)?.[0]

    expect(mainTag(page({ ...base, standing: { ...base.standing, state: 'queued' } }))).toBe(
      '<main class="detail detail--framed detail--queued"',
    )

    const html = page({ ...base, standing: { ...base.standing, state: 'approved' } })
    expect(html).not.toContain('detail--queued')
    expect(html).not.toContain('detail--running')
    expect(mainTag(html)).toBe('<main class="detail detail--framed"')
  })
})

describe('after the move', () => {
  it('names the move by its title, and prints a tag the table does not hold as it is', () => {
    const t = moved('Close')
    expect(page(t)).toContain('Decided: Close the ticket · by steven')
    const old = { ...t, standing: { ...t.standing, afterMove: { ...t.standing.afterMove!, resolution: 'Withdraw' } } }
    expect(page(old)).toContain('Decided: Withdraw · by steven')
  })
  it('states a recorded close and retires the old resolution', () => {
    const html = page(moved('Close'))
    expect(html).toContain('detail--resolved')
    expect(html).toContain('After the move')
    expect(html).toContain('The ticket was closed.')
    expect(html).toContain('Note: the review cannot run')
    expect(html).toContain('Result: the review cannot run')
    expect(html).not.toContain('waiting for a conductor to take it')
    expect(html).not.toContain('data-resolution=')
    expect(html.indexOf('data-rank="subject"')).toBeLessThan(html.indexOf('data-rank="after-move"'))
    expect(html.indexOf('data-rank="after-move"')).toBeLessThan(html.indexOf('data-column="right"'))
    expect(html.indexOf('data-column="right"')).toBeLessThan(html.indexOf('data-rank="where"'))
    // No attempt, so no record (#1653).
    expect(html).not.toContain('data-rank="record"')
  })

  it('states a recorded requeue without claiming a body write', () => {
    const html = page(moved('StartNewAttempt'))
    expect(html).toContain('detail--resolved')
    expect(html).toContain('After the move')
    expect(html).toContain('The ticket returned to the queue for a new attempt from base.')
    expect(html).toContain('Note: the review cannot run')
    expect(html).toContain('Result: A new attempt starts from base.')
    expect(html).not.toContain('body write completed')
    expect(html).not.toContain('data-resolution=')
  })

  it('shows the completed answer to an OwnQuestion in the resolved reading frame', () => {
    const own = [
      e(ITEM, 'WaitStarted', {
        waitId: 'wait-question',
        reason: { _tag: 'OwnQuestion', question: 'Which approach should we take?', by: 'steven' },
      }),
      e(ITEM, 'WaitResolved', {
        waitId: 'wait-question',
        resolution: { _tag: 'AnswerQuestion', choice: 'Use the smaller change' },
        by: 'steven',
        note: 'Use the smaller change',
      }),
    ]
    const html = page(task(own, []))
    expect(html).toContain('detail--resolved')
    expect(html).toContain('After the move')
    expect(html).toContain('Decided: Answer the question · by steven')
    expect(html).toContain('Note: Use the smaller change')
    expect(html).toContain('The ticket returned to the queue for a new attempt from base.')
    expect(html.indexOf('data-rank="after-move"')).toBeLessThan(html.indexOf('data-column="right"'))
  })

  it('draws no body update record once the ticket has moved on', () => {
    const html = page(
      moved('EditBodyAndStartNewAttempt', [
        e(ITEM, 'IssueUpdated', { project: 'lingtai', issue: '147', change: 'body', detail: '42 bytes' }),
      ]),
    )
    expect(html).toContain('Decided: Add to the ticket and start a new attempt')
    expect(html).not.toContain('Body update record')
    expect(html).not.toContain('A body update was recorded.')
    expect(html).not.toContain('does not identify a decision')
  })

  it('says a failed body write in a sentence while the ticket still waits, and a recorded one not at all', () => {
    const own = (type: string) => [
      e(ITEM, 'TicketClaimed', { runId: RUN }),
      e(ITEM, 'WaitStarted', { waitId: 'wait-147', reason: blocked().standing.reason }),
      e(ITEM, type, {
        project: 'lingtai',
        issue: '147',
        change: 'body',
        detail: '42 bytes',
        error: 'GitHub answered 502',
      }),
    ]
    const failed = page(task(own('IssueUpdateFailed'), []))
    expect(failed).toContain('The issue on GitHub was not updated: GitHub answered 502. It still waits on your answer.')
    expect(failed).not.toContain('Body update record')
    expect(failed).not.toContain('IssueUpdateFailed')
    expect(standingOf(own('IssueUpdateFailed'), []).bodyWriteFailed).not.toBeNull()
    const done = page(task(own('IssueUpdated'), []))
    expect(done).not.toContain('was not updated')
    expect(done).not.toContain('Body update record')
    expect(standingOf(own('IssueUpdated'), []).bodyWriteFailed).toBeNull()
  })

  it('does not say a failed body write once the ticket has moved on', () => {
    const own = [
      e(ITEM, 'TicketClaimed', { runId: RUN }),
      e(ITEM, 'WaitStarted', { waitId: 'wait-147', reason: blocked().standing.reason }),
      e(ITEM, 'IssueUpdateFailed', { project: 'lingtai', issue: '147', change: 'body', detail: 'x', error: 'boom' }),
      e(ITEM, 'TicketReleased', {
        runId: RUN,
        reason: 'other release',
        cause: { _tag: 'ByPerson', waitId: 'wait-147' },
      }),
    ]
    expect(standingOf(own, []).bodyWriteFailed).toBeNull()
    expect(page(task(own, []))).not.toContain('was not updated')
  })

  it('shows the recorded saved ref and head after a fix grant', () => {
    const own = [
      e(ITEM, 'TicketClaimed', { runId: RUN }),
      e(ITEM, 'WaitStarted', { waitId: 'wait-147', reason: blocked().standing.reason }),
      e(ITEM, 'WaitResolved', {
        waitId: 'wait-147',
        resolution: { _tag: 'FixRefusal', onSha: HEAD, ref: 'agent/147' },
        by: 'steven',
        note: '',
      }),
    ]
    const html = page(task(own, []))
    expect(html).toContain('Continued saved work')
    expect(html).toContain(`Continued agent/147 at ${HEAD}`)
    expect(html).toContain('Result: Continued saved work for one additional refusal fix; build and review run again.')
    expect(html).toContain('Schedule saved-work refusal fix')
  })

  it('does not present a past requeue as the move behind a later close', () => {
    const own = [
      e(ITEM, 'WaitResolved', {
        waitId: 'wait-old',
        resolution: { _tag: 'StartNewAttempt' },
        by: 'steven',
        note: 'old move',
      }),
      e(ITEM, 'TicketClosed', { by: 'steven', reason: 'later close' }),
    ]
    const html = page(task(own, []))
    expect(html).not.toContain('After the move')
    expect(html).not.toContain('waiting for a conductor to take it')
  })

  it('does not present a past requeue as the current move after another release', () => {
    const own = [
      e(ITEM, 'TicketClaimed', { runId: RUN }),
      e(ITEM, 'WaitStarted', { waitId: 'wait-147', reason: blocked().standing.reason }),
      e(ITEM, 'WaitResolved', {
        waitId: 'wait-147',
        resolution: { _tag: 'StartNewAttempt' },
        by: 'steven',
        note: 'the review cannot run',
      }),
      e(ITEM, 'TicketReleased', { runId: RUN, reason: 'another release', cause: null }),
    ]
    const html = page(task(own, []))
    expect(html).not.toContain('After the move')
  })
})

describe('unpushed work', () => {
  const ref = `refs/lingtai/unpushed/147/${RUN}`
  const arm = 'refs/heads/agent/147-arm-1'
  const unpushed = {
    branch: 'agent/147',
    said: 'remote rejected the push',
    keptAt: { _tag: 'Mirror' as const, ref, sha: HEAD, arm },
  }
  const mirror = { path: '/tmp/local mirror/lingtai.git', sha: HEAD }
  const banner = (
    work: typeof unpushed | { branch: string; said: string; keptAt?: { _tag: 'Arm'; ref: string; sha: string } },
    checked: TaskDetail['unpushedMirror'],
  ) => renderToStaticMarkup(<UnpushedBanner unpushed={work} mirror={checked} />)

  it('shows the local mirror rescue command and the credentials it uses', () => {
    const html = banner(unpushed, mirror)
    expect(html).toContain('remote rejected the push')
    expect(html).toContain(`git -C &#x27;/tmp/local mirror/lingtai.git&#x27; push origin &#x27;+${ref}:${arm}&#x27;`)
    expect(html).toContain('your own git credentials')
  })

  it('offers no command when the kept ref is absent or points elsewhere', () => {
    const absent = banner(unpushed, { ...mirror, sha: null })
    expect(absent).toContain('no longer in the mirror')
    expect(absent).not.toContain('git -C')
    const changed = banner(unpushed, { ...mirror, sha: BASE })
    expect(changed).toContain('no longer names the recorded commit')
    expect(changed).not.toContain('git -C')
  })

  it('names an arm already on origin and says when no commits were kept', () => {
    expect(banner({ ...unpushed, keptAt: { _tag: 'Arm', ref: arm, sha: HEAD } }, null)).toContain(
      `The commits are on origin at ${arm}`,
    )
    expect(banner({ branch: 'agent/147', said: 'push failed' }, null)).toContain('The commits were not kept')
  })

  it('puts the banner before the standing block', () => {
    const t = blocked()
    const html = page({ ...t, standing: { ...t.standing, unpushed }, unpushedMirror: mirror })
    const body = html.slice(html.indexOf('class="detail-body tpage"'))
    expect(body.indexOf('data-rank="unpushed"')).toBeLessThan(body.indexOf('class="standing'))
  })
})

/**
 * Each rank, in page order, with the words in it, cut at the two columns (0118 §2): the title's marks, then a
 * `left:` group and a `right:` group, each in document order. The record is its row names only: the record is
 * consulted, and what is in it is not the arrangement.
 */
function arrangement(html: string): string {
  const leftAt = html.indexOf('data-column="left"')
  const rightAt = html.indexOf('data-column="right"')
  const marks = [...html.matchAll(/data-rank="([a-z-]+)"/g)]
  const lines = marks.map((mark, i) => {
    const next = marks[i + 1]?.index
    // Up to the opening of the next rank's own element, not into it.
    const at = mark.index ?? 0
    // A column's own opening ends the chunk before it, so the title's line is the title's alone.
    const edge = [leftAt, rightAt].find((x) => x > at)
    const end = next === undefined ? html.length : html.lastIndexOf('<', next)
    const chunk = html.slice(at, edge === undefined ? end : Math.min(end, html.lastIndexOf('<', edge)))
    const group = leftAt < 0 || at < leftAt ? 'title' : at < rightAt ? 'left' : 'right'
    if (mark[1] === 'record') {
      return {
        group,
        line: `record: ${[...chunk.matchAll(/class="now">([^<]+)</g)].map((m) => m[1]).join(' · ')}`,
      }
    }
    const text = chunk
      .slice(chunk.indexOf('>') + 1)
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return { group, line: `${mark[1]}: ${text}` }
  })
  const of = (group: string) => lines.filter((l) => l.group === group).map((l) => l.line)
  return [
    ...of('title'),
    'left:',
    ...of('left').map((l) => `  ${l}`),
    'right:',
    ...of('right').map((l) => `  ${l}`),
  ].join('\n')
}

/** The ranks in one column, in order, without their words. */
function column(html: string, which: 'left' | 'right'): string[] {
  const parts = arrangement(html).split(/\nleft:\n|\nright:\n/)
  return (parts[which === 'left' ? 1 : 2] ?? '').split('\n').map((l) => l.trim().split(':')[0] ?? '')
}

function landedPage(): Page {
  const events = [
    e(RUN, 'RunStarted', { baseSha: BASE }),
    e(RUN, 'RunFinished', { turns: 12, durationMs: 600_000, exitCode: 0 }),
  ]
  const own = [
    e(ITEM, 'TicketClaimed', { runId: RUN }, '2026-09-14T04:00:00Z'),
    e(ITEM, 'TicketLanded', { mergeCommit: HEAD, base: 'main' }, '2026-09-14T04:30:00Z'),
  ]
  return task(own, [presentAttemptEvents(claim, 1, events, { over: 'landed' })])
}

function queuedPage(): Page {
  return task([], [], {
    queued: {
      position: 1,
      inLine: 1,
      notOffered: null,
      runnableAt: null,
      paused: false,
      project: 'lingtai',
      locks: [],
      dependenciesUnread: null,
      plan: null,
      kind: null,
      kinds: [],
      behind: null,
      problem: null,
    },
  })
}

/** Every class this palette paints brass. See `globals.css`'s `--signal`. */
const BRASS =
  /btn pri|standing onyou|class="rec"|pill sig|class="question"|class="note"|class="chat"[^>]*>[\s\S]*chatcannot/

describe('a blocked task', () => {
  it('is arranged as the four questions, then the record', () => {
    expect(arrangement(page(blocked()))).toMatchSnapshot()
  })

  it('leaves the outgoing prompt open on a blocked page', () => {
    const html = page(blocked())
    expect(html).toContain('class="outtext"')
    // Another disclosure on the page is not the prompt's; the prompt's would
    // be the `<summary>` that carries its size.
    expect(html).not.toMatch(/<summary[^>]*>prompt · /)
  })

  it('puts the reason, the moves and the record on the left and Discussion last on the right', () => {
    const html = page(blocked())
    const at = (rank: string) => html.indexOf(`data-rank="${rank}"`)
    const left = ['why', 'moves', 'pair', 'record'].map(at)
    expect(left.every((i) => i > -1)).toBe(true)
    expect([...left].sort((a, b) => a - b)).toEqual(left)
    expect(column(html, 'left')).toEqual(['why', 'resolutions', 'moves', 'pair', 'record'])
    expect(column(html, 'right')).toEqual(['ticket', 'so-far', 'where', 'discussion'])
  })

  it('reads an advised wait as triage, resolutions, record on the left and ticket, where on the right', () => {
    const t = blocked()
    const standing: TaskDetail['standing'] = {
      ...t.standing,
      triageStatus: {
        _tag: 'Done',
        result: {
          _tag: 'TriageAdvised',
          cause: { _tag: 'WrongApproach' },
          resolution: 'Requeue',
          summary: 'Start again from the current base',
          want: 'Get the reviewer running',
        },
      },
    }
    const html = page({ ...t, standing, want: 'Get the reviewer running' })
    const orderOf = (ranks: string[], from: number, to: number) => {
      const positions = ranks.map((rank) => html.indexOf(`data-rank="${rank}"`, from))
      expect(positions.every((position) => position >= 0 && position < to)).toBe(true)
      expect(positions).toEqual([...positions].sort((a, b) => a - b))
    }
    const rightAt = html.indexOf('data-column="right"')
    // The left column is the state's panel, then the record; the right is the ticket, then where it is.
    orderOf(['triage', 'resolutions', 'record'], html.indexOf('data-column="left"'), rightAt)
    // An advised wait says what stopped in the triage panel, so *Where it is* has nothing to add (#1513).
    orderOf(['ticket', 'so-far', 'discussion'], rightAt, html.length)
    expect(html).not.toContain('data-rank="where"')
    expect(html.indexOf('data-rank="subject"')).toBeLessThan(html.indexOf('data-column="left"'))
    expect(html.indexOf('Send Attempt 2')).toBeLessThan(html.indexOf('>Close</button>'))
    // The raw refusal is the deciding attempt's, in its tab, and not in the layout.
    expect(html).not.toContain('<pre class="sraw"')
  })

  it('puts a recommended body edit before the other resolutions in reading order', () => {
    const t = blocked()
    const standing: TaskDetail['standing'] = {
      ...t.standing,
      triageStatus: {
        _tag: 'Done',
        result: {
          _tag: 'TriageAdvised',
          cause: { _tag: 'WrongApproach' },
          resolution: 'EditBodyAndRequeue',
          summary: 'Add the missing context',
          want: 'Get the reviewer running',
        },
      },
    }
    const html = page({ ...t, standing })
    const resolutions = html.slice(html.indexOf('data-rank="resolutions"'), html.indexOf('data-rank="pair"'))
    expect(resolutions.indexOf('data-resolution="EditBodyAndStartNewAttempt"')).toBeLessThan(
      resolutions.indexOf('data-resolution="StartNewAttempt"'),
    )
    expect(resolutions.indexOf('Text to add to the ticket body')).toBeLessThan(resolutions.indexOf('Send Attempt 2'))
    expect(resolutions).toContain('Triage recommended')
  })

  it("keeps the raw refusal in the deciding attempt's tab, after the decision", () => {
    const t = blocked()
    const html = page(t)
    // No recommendation on this fixture, so there is no so-what element to end the slice on.
    expect(html).not.toContain('data-rank="so-what"')
    const why = html.slice(html.indexOf('data-rank="why"'), html.indexOf('data-rank="resolutions"'))
    expect(why).not.toContain('<pre class="sraw"')
    // The refusal is the attempt's: it is in that attempt's tab and not in the layout.
    expect(html).not.toContain('<pre class="sraw"')
    const tab = renderToStaticMarkup(
      <AttemptTab
        detail={{
          taskId: ITEM,
          project: 'lingtai',
          run: t.runs[0]!,
          standing: t.standing,
          events: [],
          promptShown: null,
          expanded: new Map(),
        }}
      />,
    )
    expect(tab).toContain('<details class="sreason" open=""')
    expect(tab).toContain(CRASH)
  })

  it('draws the place line ending in #<n>, with the pointer in the facts line (#1500)', () => {
    const html = page(blocked())
    const bar = html.slice(html.indexOf('<main'), html.indexOf('data-rank='))
    expect(bar).toContain('aria-current="page"')
    expect(bar).toContain('>#147<')
    expect(bar).not.toContain('from Attempt')
    expect(bar.split('>Recipe<').length - 1).toBe(1)
    expect(html).toContain('from Attempt')
  })

  it('says so in the project menu when the project list could not be read (#1500)', () => {
    const t = blocked()
    const html = renderToStaticMarkup(
      <TaskBody
        task={t}
        github={t.github}
        menu={{
          filters: [],
          registered: [],
          locks: new Map(),
          sandbox: new Map(),
          mode: new Map(),
          app: false,
          error: 'db down',
        }}
      />,
    )
    expect(html).toContain('The list of projects could not be read: db down')
    expect(html).toContain('role="alert"')
  })

  it("holds the PR view's width while it is read (#1500)", () => {
    const t = blocked()
    const html = renderToStaticMarkup(
      <TaskBody task={t} github={t.github} views={new Promise<PlaceView[]>(() => {})} />,
    )
    expect(html).toContain('class="sk-bar sk-view"')
  })

  it('prints each identifier once', () => {
    const read = page(blocked()).replace(/<[^>]*>/g, ' ')
    const count = (needle: string) => read.split(needle).length - 1
    // The internal id is not printed at all: the bar ends in `#<n>` and the facts line carries `#n ↗` (#1500).
    expect(count(ITEM)).toBe(0)
    expect(count('since 2026')).toBe(0)
    expect(count('04:27')).toBe(1)
    expect(count('UTC')).toBe(0)
    // The run id is not visible text anywhere on the page: the attempt's tab
    // is `Attempt N`, and the id is only in a `title` (#885).
    expect(count('pass-52feebd1')).toBe(0)
  })
})

describe('a running task', () => {
  it('is arranged with the live log where a refusal would be', () => {
    expect(arrangement(page(running()))).toMatchSnapshot()
  })

  it("follows the run's log inside the running panel, open, in the slot and the teal", () => {
    const html = page(running())
    const panel = html.slice(html.indexOf('data-rank="running"'), html.indexOf('data-rank="record"'))
    expect(panel).toContain('class="alog slog running-log"')
    expect(panel).not.toContain('<details')
    expect(panel).not.toContain('no limit')
    expect(panel).not.toContain('Nothing is needed from you.')
    expect(panel).not.toContain('Then')
    expect(html).not.toContain('class="swhere"')
    expect(html).not.toContain('Where it is')
    expect(html).toContain('class="standing live"')
    // One follower for one file: the attempt row points up instead.
    expect(html.split('class="alog slog').length - 1).toBe(1)
    // And the attempt's own tab says so rather than opening a second one.
    const t = running()
    const tab = renderToStaticMarkup(
      <AttemptTab
        detail={{
          taskId: ITEM,
          project: 'lingtai',
          run: t.runs[0]!,
          standing: t.standing,
          events: [],
          promptShown: null,
          expanded: new Map(),
        }}
      />,
    )
    // The page's own log is rank 2; the tab neither follows it twice nor says so.
    expect(tab).not.toContain('being followed at the top of this page')
    expect(tab).not.toContain('class="seq aseq"')
    expect(tab).not.toContain('<details class="alog')
  })

  it('wears no brass anywhere, because nobody is waiting on you', () => {
    // An answered turn with everything in it the box paints amber on a blocked
    // page: `cannot` lines, and a proposal whose primary button is brass.
    const talk: DiscussionView = {
      chatId: 'chat-2',
      attempt: 1,
      waiting: false,
      held: null,
      turns: [
        {
          question: 'what would you change?',
          by: 'human:steven',
          at: '2026-09-14T08:50:00.000Z',
          reading: [],
          answer: {
            text: 'The session id.',
            failure: null,
            cannot: ['run the reviewer'],
            read: [],
            proposal: { kind: 'prompt', text: 'use a fresh session id' },
          },
        },
      ],
    }
    const quiet = page({ ...running(), discussions: [talk] })
    // Not vacuous: the turn rendered, with its cannot line and its buttons.
    expect(quiet).toContain('class="chatcannot"')
    expect(quiet).toContain('Use for the next attempt')
    expect(quiet).toContain('class="chat quiet"')
    expect(quiet).not.toMatch(BRASS)
    // The cannot rule's amber is the stylesheet's, so the override is read there.
    const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.chat\.quiet \.chatcannot\s*\{[^}]*border-left-color:\s*var\(--rule-2\)/)

    // And the same turn on the blocked page is brass, which is what makes the
    // assertions above mean something.
    const loud = page({ ...blocked(), discussions: [talk] })
    expect(loud).toMatch(BRASS)
    expect(loud.replace(/btn pri/g, '')).toMatch(/class="chat"[^>]*>[\s\S]*chatcannot/)
  })
})

/**
 * The rail, on the page about the one run (#189).
 *
 * The card said which point a run was at, how long it had been there and what
 * bounded it; the page listed the five points off a reducer with no `running` and
 * no `never-ran`, inside a closed row, and lit nothing. These assert the reading
 * is here, from the same `Rail`, and that the record's segments can say the one
 * state the old list could not.
 */
describe('the rail on the task page', () => {
  const PLAN: StepPlan = new Map([
    [
      'proposed',
      [
        { name: 'build', budgetMs: 20 * 60_000 },
        { name: 'review', budgetMs: null },
      ],
    ],
  ]) as unknown as StepPlan

  const resolved = e(
    RUN,
    'StepsResolved',
    {
      steps: [
        { step: 'prepared', actions: ['install'] },
        { step: 'admit', actions: [] },
        { step: 'proposed', actions: ['build', 'review'] },
        { step: 'merge', actions: [] },
        { step: 'end', actions: [] },
      ],
    },
    '2026-09-14T08:40:00Z',
  )

  function building(plan?: StepPlan): Page {
    const run = presentAttemptEvents(
      claim,
      1,
      [
        e(RUN, 'RunStarted', { baseSha: BASE }, '2026-09-14T08:40:00Z'),
        resolved,
        e(RUN, 'StepStarted', { step: 'prepared', round: 0 }, '2026-09-14T08:40:30Z'),
        e(
          RUN,
          'StepEnded',
          { outcome: { step: 'prepared', round: 0, actions: [verdictAction('install', 'ok', 'accepted')] } },
          '2026-09-14T08:41:00Z',
        ),
        e(RUN, 'RunFinished', { turns: 9, durationMs: 600_000, exitCode: 0 }, '2026-09-14T08:50:00Z'),
        e(RUN, 'StepStarted', { step: 'proposed', round: 0 }, '2026-09-14T08:57:26Z'),
      ],
      { plan },
    )
    return task([e(ITEM, 'TicketClaimed', { runId: RUN }, '2026-09-14T08:40:00Z')], [run])
  }

  const why = (html: string) =>
    html.slice(html.indexOf('class="swhere swhere--state'), html.indexOf('data-rank="so-what"'))
  /** The title and the left column: where the rail is drawn (0118 §2). */
  const opening = (html: string) => html.slice(html.indexOf('data-rank="subject"'), html.indexOf('data-column="right"'))
  /** The right column: the ticket, its figures, where it is and Discussion. */
  const rightColumn = (html: string) => html.slice(html.indexOf('data-column="right"'))
  /** The attempt's tab: where the record draws its rail now (#885). */
  const record = (t: Page) =>
    renderToStaticMarkup(
      <AttemptTab
        detail={{
          taskId: ITEM,
          project: 'lingtai',
          run: t.runs[0]!,
          standing: t.standing,
          events: [],
          promptShown: null,
          expanded: new Map(),
        }}
      />,
    )

  /**
   * **Since `#502`, `StepStarted` carries `{step, round}` alone** — 0120's own
   * Consequences: the board loses which action of a step is running, and with
   * it the per-action budget this test used to read while a point was still
   * in flight. There is no `build` to name any more and no `/ 20m` to draw —
   * the point itself (`proposed`) and the elapsed time are all that survive.
   */
  it('says which point and the elapsed at rank 2, with no per-action name or bound', () => {
    const html = page(building(PLAN))
    // Since #778 the rail is drawn once, in the header, on a running page.
    expect(html.match(/class="seq"/g)).toHaveLength(1)
    expect(why(html)).not.toContain('class="sread"')
    const rank = opening(html)
    // The rail is the card's own: the same classes, drawn by the same `Rail`.
    expect(rank).toContain('class="seq"')
    // `proposed` is the router, not a segment of the line (0103 §1): no cell draws it.
    expect(rank).not.toMatch(/class="slab [^"]*">proposed</)
    expect(rank).toMatch(/class="snow"[^>]*>\s*2m34s</)
    expect(rank).not.toContain(' / ')
    // The rail itself is not inside a disclosure.
    const before = rank.slice(0, rank.indexOf('class="seq"'))
    expect(before).not.toMatch(/<details(?![^>]*open)(?:(?!<\/details>).)*$/s)
  })

  it('draws no denominator where nothing bounds the phase, and never a zero', () => {
    const rank = opening(page(building()))
    expect(rank).toMatch(/class="snow"[^>]*>\s*2m34s</)
    expect(rank).not.toContain(' / ')
  })

  /** The router is drawn under the step the attempt left, never as a cell of its own (0103 §1). */
  it('draws nine segments and no proposed cell while the router is running', () => {
    const rank = opening(page(building(PLAN)))
    expect(rank.match(/<li class="seg /g)).toHaveLength(9)
    expect(rank).not.toMatch(/<li class="seg s-running"/)
  })

  it("is the board's own Rail, imported by the board and the attempt tab and defined in neither", () => {
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
    for (const route of ['../src/app/page.tsx', '../src/app/attempt-tab.tsx', '../src/app/standing.tsx']) {
      expect(read(route)).not.toMatch(/function (Rail|Segs)\b/)
    }
    expect(read('../src/app/page.tsx')).toMatch(/from ["']\.\/rail\.tsx["']/)
    expect(read('../src/app/attempt-tab.tsx')).toMatch(/from ["']\.\/rail\.tsx["']/)
    expect(read('../src/app/rail.tsx')).toMatch(/export function Rail\b/)
  })

  /**
   * **A held item draws the rail too, since `#415`.** It used to be drawn
   * only while a run was in flight, so the one line a reader came here for —
   * what refused, what is left to spend — was missing on the state this page
   * exists to explain.
   */
  it('draws the blocked rail and refusal once in the ticket opening', () => {
    const html = page(blocked())
    const header = opening(html)
    expect(header).toContain('class="seq"')
    expect(header).toContain('proposed:review refused')
    expect(header.indexOf('data-rank="subject"')).toBeLessThan(header.indexOf('class="seq"'))
    expect(html.match(/class="seq"/g)).toHaveLength(1)
    expect(why(html)).not.toContain('class="seq"')
  })

  it('draws recognized context in the right column and keeps the generic link when context is absent', () => {
    const body = [
      '| | |',
      '|---|---|',
      '| **Problem** | The reason is hard to find. |',
      '| **Want** | Read the stop with the ticket. |',
      '| **Fix** | Put the rail below the context. |',
      '| **Watch out** | Keep the whole issue. |',
    ].join('\n')
    // The context is the right column's ticket panel, and the rail is the left column's (0118 §2).
    const withContext = rightColumn(page(blocked(), { body }))
    expect(withContext.indexOf('>Problem</h2>')).toBeLessThan(withContext.indexOf('>Want</h2>'))
    expect(withContext.indexOf('>Want</h2>')).toBeLessThan(withContext.indexOf('>Watch out</h2>'))
    expect(withContext).not.toContain('class="seq"')
    expect(opening(page(blocked(), { body }))).toContain('class="seq"')

    const generic = rightColumn(page(blocked()))
    expect(generic).not.toContain('The ticket’s context is in the complete issue.')
    expect(generic).toContain(`href="${ticketPanelPath(ITEM, 'whole')}"`)
    expect(generic).not.toContain('class="tcontext"')
  })

  /**
   * **`loadTask`'s own `held`, not just the board's.** Nothing else on this
   * page composes the budget line, so a test that never sets `task.held`
   * cannot tell the prop apart from a deleted one — every fixture above
   * leaves it at the `task()` helper's default of `null` (`#415`).
   */
  it("carries loadTask's held line down through Standing into the rail", () => {
    const header = opening(page({ ...blocked(), held: '1 of 3 rounds · 0 new attempts left' }))
    expect(header).toContain('proposed:review refused')
    expect(header).toContain('<span class="shold"> — 1 of 3 rounds · 0 new attempts left</span>')
  })

  /**
   * **And not for a landed item.** `over` stays `landed` there (0041 §4's
   * later points correctly recorded nothing), and `planFor` is never asked
   * for one — the same line `RailCandidate.over` draws on the board.
   */
  it('is not drawn at rank 2 for a landed item', () => {
    const events = [
      e(RUN, 'RunStarted', { baseSha: BASE }),
      resolved,
      e(RUN, 'StepStarted', { step: 'prepared', round: 0 }),
      e(RUN, 'StepEnded', {
        outcome: { step: 'prepared', round: 0, actions: [verdictAction('install', 'ok', 'accepted')] },
      }),
      e(RUN, 'RunFinished', { turns: 12, durationMs: 600_000, exitCode: 0 }),
    ]
    const own = [
      e(ITEM, 'TicketClaimed', { runId: RUN }, '2026-09-14T04:00:00Z'),
      e(ITEM, 'TicketLanded', { mergeCommit: HEAD, base: 'main' }, '2026-09-14T04:30:00Z'),
    ]
    const landed = task(own, [presentAttemptEvents(claim, 1, events, { over: 'landed' })])
    expect(landed.standing.state).toBe('landed')
    expect(why(page(landed))).not.toContain('class="seq"')
  })

  it('draws a configured point that never ran as never-ran on a landed item, apart from pending', () => {
    const events = [
      e(RUN, 'RunStarted', { baseSha: BASE }),
      resolved,
      e(RUN, 'StepStarted', { step: 'prepared', round: 0 }),
      e(RUN, 'StepEnded', {
        outcome: { step: 'prepared', round: 0, actions: [verdictAction('install', 'ok', 'accepted')] },
      }),
      e(RUN, 'RunFinished', { turns: 12, durationMs: 600_000, exitCode: 0 }),
    ]
    const own = [
      e(ITEM, 'TicketClaimed', { runId: RUN }, '2026-09-14T04:00:00Z'),
      e(ITEM, 'TicketLanded', { mergeCommit: HEAD, base: 'main' }, '2026-09-14T04:30:00Z'),
    ]
    // `over` is what `loadTask` passes for the attempt that landed.
    const landed = task(own, [presentAttemptEvents(claim, 1, events, { over: 'landed' })])
    expect(landed.standing.state).toBe('landed')
    const html = record(landed)
    expect(html).toContain('class="seg s-never-ran"')
    // `proposed` is not a segment, so what is configured there is not drawn as one.
    expect(html).not.toMatch(/<li class="seg [^"]*"[^>]*title="proposed:/)
    expect(html).not.toMatch(/\d+ pending/)

    // And the same stream on an item that did not land is only not reached yet:
    // `over` is the whole of the difference.
    // The attempt in flight draws no rail in its tab (the header has it), so
    // this reads the page's own rail.
    const midway = page(task(own.slice(0, 1), [presentAttemptEvents(claim, 1, events)]))
    expect(midway).not.toContain('s-never-ran')
    expect(midway).toContain('class="seg s-pending"')
  })
})

describe('the record', () => {
  const tabsOf = (html: string) => [...html.matchAll(/<a class="chip [a-z]+"[^>]*href="([^"]+)"/g)].map((r) => r[1])

  it('is one chip per attempt, oldest first, each its own link, and none for the ticket or the sandbox', () => {
    const second = { ...running().runs[0]!, runId: 'pass-2', attempt: 2 }
    const t = task([], [{ ...blocked().runs[0]!, attempt: 1 }, second])
    const html = renderToStaticMarkup(
      <TaskBody task={t} github={t.github}>
        child
      </TaskBody>,
    )
    expect(tabsOf(html)).toEqual([attemptTabPath(ITEM, 1), attemptTabPath(ITEM, 2)])
    // Labelled by the board's word, `Attempt N`, with no run id as text.
    expect(html).toContain('Attempt 2')
    expect(html).not.toContain('>pass-')
    // The children are the open tab; the layout holds no tab's content itself.
    expect(html).toContain('child')
  })

  it('names a lone attempt `Attempt 1`', () => {
    const html = renderToStaticMarkup(
      <TaskBody task={task([], [blocked().runs[0]!])} github={NOTHING}>
        x
      </TaskBody>,
    )
    expect(html).toContain('Attempt 1')
    expect(html).not.toContain('the run')
  })

  it('is empty and not drawn when nothing has been dispatched; the right column holds what there is', () => {
    const html = renderToStaticMarkup(
      <TaskBody task={task([], [])} github={NOTHING}>
        x
      </TaskBody>,
    )
    expect(tabsOf(html)).toEqual([])
    expect(html).not.toContain('class="record"')
    expect(html).toContain('class="tright"')
  })

  it('draws the open panels in the right column and a link to each, which closes it where it is open', () => {
    const t = { ...blocked(), events: 3 }
    const html = renderToStaticMarkup(
      <TaskBody task={t} github={t.github} whole={<p>WHOLE-PANEL</p>} events={<p>EVENTS-PANEL</p>} />,
    )
    const right = html.slice(html.indexOf('class="tright"'))
    expect(right).toContain('WHOLE-PANEL')
    expect(right).toContain('EVENTS-PANEL')
    expect(right).toContain(`href="${ticketPanelPath(ITEM, 'events')}"`)
    expect(right).toContain('3 events')
    // Closed: nothing but the links.
    const closed = renderToStaticMarkup(<TaskBody task={t} github={t.github} />)
    expect(closed).not.toContain('WHOLE-PANEL')
    expect(closed).toContain(`href="${ticketPanelPath(ITEM, 'events')}"`)
  })
})

describe('a ticket whose project keeps its tickets in the database', () => {
  /**
   * `found: null` on an untouched ticket used to always read as "GitHub could
   * not be asked, so whether it exists is not known" — true for a rate limit,
   * false for a `db` project, which was never going to ask GitHub at all. An
   * unclaimed `db` ticket is every one of them while #382 is unwired, so this
   * sentence appearing for all of them was the reachable case (#384).
   */
  it('never says existence is unknown for a project GitHub was never asked about', () => {
    const dbTicket = task([], [], {
      ticket: {
        ...TICKET,
        found: null,
        askedGitHub: false,
        body: null,
        problem: "demo's tickets are read from the database",
      },
    })

    const html = page(dbTicket)
    expect(html).not.toContain('could not be asked')
    expect(html).not.toContain('is not known here')
  })
})

describe('the waiting links in the header (#584)', () => {
  const nb = (issue: string) => ({ taskId: `ticket-lingtai-${issue}`, issue, title: `title ${issue}` })
  const withWaiting = (waiting: TaskDetail['waiting']) => page({ ...blocked(), waiting })

  it('draws both, one, or none', () => {
    const both = withWaiting({ previous: nb('1'), next: nb('3') })
    expect(both).toContain('previous waiting')
    expect(both).toContain('next waiting')
    expect(both).toContain('/p/lingtai/ticket/3')
    const onlyNext = withWaiting({ previous: null, next: nb('3') })
    expect(onlyNext).not.toContain('previous waiting')
    expect(onlyNext).toContain('next waiting')
    const none = withWaiting({ previous: null, next: null })
    expect(none).not.toContain('previous waiting')
    expect(none).not.toContain('next waiting')
  })
})

describe('the Changes section (#729)', () => {
  it('says the count, lines and branch, with paths relative to the repository', () => {
    const reduced = presentAttemptEvents(claim, 1, [
      e(RUN, 'RunStarted', { baseSha: BASE }),
      e(RUN, 'RunProducedDiff', { branch: 'agent/2', headSha: HEAD, files: 2, insertions: 4, deletions: 2 }),
    ])
    const html = renderToStaticMarkup(
      <AttemptTab
        detail={{
          taskId: ITEM,
          project: 'lingtai',
          run: reduced,
          standing: task([], []).standing,
          events: [],
          promptShown: null,
          expanded: new Map(),
        }}
        open="changes"
      />,
    )
    expect(html).toContain('2 files, +4 −2, on agent/2')
    expect(html).not.toContain('This attempt touched no files.')
  })
})

describe('a queued page reduces the plan into the rail (#781)', () => {
  const queuedOf = (plan: PlanView | null): Page =>
    task([], [], {
      queued: {
        position: 1,
        inLine: 1,
        notOffered: null,
        runnableAt: null,
        paused: false,
        project: 'lingtai',
        locks: [],
        dependenciesUnread: null,
        plan,
        kind: null,
        kinds: [],
        behind: null,
        problem: null,
      },
    })
  const view = planOf(new Map(), {
    limits: { turns: 150, wall: '1h', refusalFixes: 2, conflictResolutions: 2, newAttempts: 0 },
  })

  it('draws one rail and no plan box, with the plan open in the panel', () => {
    const html = page(queuedOf(view))
    expect(html.match(/class="seq"/g)).toHaveLength(1)
    expect(html).not.toContain('class="plan"')
    expect(html).not.toContain('srailplan')
    expect(html).toContain('<ol class="planlist">')
    expect(html).toContain('What Attempt 1 will do')
  })

  it('says the recipe could not be read when there is no plan', () => {
    expect(page(queuedOf(null))).toContain('The recipe could not be read')
  })
})

/**
 * 0118 §2: the page is sent before GitHub has answered. A promise that never
 * resolves is the moment before the answer; a resolved value is the moment after.
 */
describe('the places that wait for GitHub', () => {
  const never = () => new Promise<TaskAnswer>(() => {})
  const waiting = (t: Page) => renderToStaticMarkup(<TaskBody task={t} github={never()} />)
  const queuedPage = () =>
    task([], [], {
      queued: {
        position: 1,
        inLine: 1,
        notOffered: null,
        runnableAt: null,
        paused: false,
        project: 'lingtai',
        locks: [],
        dependenciesUnread: null,
        plan: null,
        kind: null,
        kinds: [],
        behind: null,
        problem: null,
      },
    })

  it('draws the log’s title and the opening as outlines', () => {
    const t = blocked()
    const html = waiting({ ...t, ticket: { ...t.ticket!, title: 'the log’s own title' } })
    expect(html).toContain('the log’s own title')
    expect(html).toContain('class="skeleton"')
    expect(html).not.toContain('asking GitHub')
    // Nothing GitHub knows is drawn as though GitHub had said nothing.
    expect(html).not.toContain('The reviewer crashed.')
    expect(html).not.toContain('could not be asked')
    expect(html).not.toContain('offered by GitHub')
  })

  it('names the ticket by its number when the log has no title', () => {
    const t = blocked()
    expect(waiting({ ...t, ticket: { ...t.ticket!, title: null } })).toContain('>#147<')
  })

  it('reads queued from the log at once, and asks about the reasons and the plan', () => {
    const html = waiting(queuedPage())
    expect(html).toMatch(/class="sstate">queued</)
    expect(html).toContain('class="skeleton"')
    expect(html).not.toContain('splan-pending')
    expect(html).not.toContain('asking GitHub')
    expect(html.match(/class="sk-bar sk-cell"/g)?.length).toBe(STEPS.length)
    // The cards' heads and Close are drawn at once; only Run it now's button waits.
    expect(html).toContain('Close the ticket')
    expect(html).toContain('Edit the prompt')
    expect(html).not.toContain('class="btn pri"')
    expect(html).not.toContain('offered by GitHub')
  })

  it('draws a queued ticket whole once the answer is in', () => {
    const t = queuedPage()
    const html = page(t)
    expect(html).toContain('class="btn pri"')
    expect(html).toContain('offered by GitHub')
    // the footer's spend skeleton is not GitHub's: look in the page's body
    expect(html.replace(/<footer[\s\S]*<\/footer>/, '')).not.toContain('class="skeleton"')
  })

  // A ticket the log has nothing on (#1620): the task page and a note, never the not-found page.
  const untouchedPage = () => {
    const t = queuedPage()
    // The log has nothing on the ticket, so it has no title for it either.
    return { ...t, events: 0, ticket: { ...t.ticket!, title: null } }
  }
  const answeredWith = (answer: Partial<TicketAnswer>) => {
    const t = untouchedPage()
    return renderToStaticMarkup(
      <TaskBody task={t} github={{ ...t.github, ticket: { ...t.github.ticket, ...answer } }} />,
    )
  }
  const MOVES = ['Run it now', 'Close the ticket', 'Edit the prompt']
  const noMoves = (html: string) => {
    for (const m of MOVES) expect(html).not.toContain(m)
    expect(html).not.toContain('data-rank="moves"')
  }
  // Discussion is always mounted: the box itself carries `hidden`, so it is a direct child of `.spair`.
  const discussionHidden = (html: string) => expect(html).toMatch(/<div hidden="" class="chat[ "]/)
  const discussionShown = (html: string) => {
    expect(html).toMatch(/<div class="chat[ "]/)
    expect(html).not.toMatch(/<div hidden="" class="chat[ "]/)
  }

  it('state 1: says what it is asking, with no state, no moves and no Discussion, before GitHub has answered', () => {
    const html = waiting(untouchedPage())
    expect(html).toContain('Not in Lingtai yet')
    expect(html).toContain('Lingtai has nothing on #147 yet.')
    expect(html).toContain('Lingtai reads new tickets from GitHub when the queue looks for work.')
    expect(html).toContain('Asking GitHub now…')
    expect(html).toContain('asking GitHub…')
    expect(html).toContain('Ticket #147')
    expect(html).toContain('All tickets')
    expect(html).toContain('Open #147 on GitHub ↗')
    expect(html).not.toContain('class="refusal"')
    expect(html).not.toContain('class="sstate"')
    noMoves(html)
    discussionHidden(html)
  })

  it('never waits on GitHub for the note: a answer that never comes still draws it', () => {
    const html = waiting(untouchedPage())
    expect(html).toContain('Lingtai has nothing on #147 yet.')
  })

  it('state 2: draws today’s queued page when GitHub has the issue, without the note', () => {
    const html = answeredWith({ found: true, askedGitHub: true, title: 'GitHub’s title', body: null, problem: null })
    expect(html).not.toContain('Not in Lingtai yet')
    expect(html).toContain('GitHub’s title')
    expect(html).toContain('not in Lingtai’s log yet')
    expect(html).toContain('Run it now')
    expect(html).toContain('Close the ticket')
    discussionShown(html)
  })

  it('state 3: says GitHub has no such issue as a plain note, with no refusal, no state, no moves, no Discussion', () => {
    const html = answeredWith({ found: false, askedGitHub: true, title: null, body: null, problem: '404 on /repos' })
    expect(html).toContain('Not in Lingtai yet')
    expect(html).toContain('Lingtai has nothing on #147, and GitHub has no issue #147 either.')
    expect(html).toContain('reload in a minute')
    expect(html).toContain('GitHub has no issue #147 either')
    expect(html).toContain('Ticket #147')
    expect(html).toContain('Issues on GitHub ↗')
    expect(html).toContain('href="https://github.com/example/lingtai/issues"')
    expect(html).not.toContain('Open #147 on GitHub')
    expect(html).not.toContain('did not answer')
    expect(html).not.toContain('class="refusal"')
    expect(html).not.toContain('class="sstate"')
    noMoves(html)
    discussionHidden(html)
  })

  it('state 4 with the whole-ticket panel open: the panel and its toggle are drawn, so its failure message is not discarded', () => {
    const t = untouchedPage()
    const html = renderToStaticMarkup(
      <TaskBody
        task={t}
        github={{
          ...t.github,
          ticket: {
            ...t.github.ticket,
            found: null,
            askedGitHub: true,
            title: null,
            body: null,
            problem: 'rate limit exceeded',
          },
        }}
        whole={<p>WHOLE-FAILURE</p>}
      />,
    )
    expect(html).toContain('Not in Lingtai yet')
    expect(html).toContain('WHOLE-FAILURE')
    expect(html).toContain('The whole ticket ↓')
    noMoves(html)
  })

  it('state 4: says GitHub could not be asked, as a note and not a refusal, with no moves and no Discussion', () => {
    const html = answeredWith({
      found: null,
      askedGitHub: true,
      title: null,
      body: null,
      problem: 'rate limit exceeded',
    })
    expect(html).toContain('Not in Lingtai yet')
    expect(html).toContain('GitHub could not be asked just now')
    expect(html).toContain('GitHub could not be asked')
    expect(html).toContain('Ticket #147')
    expect(html).toContain('Open #147 on GitHub ↗')
    expect(html).not.toContain('class="refusal"')
    expect(html).not.toContain('did not answer')
    noMoves(html)
    discussionHidden(html)
  })

  it('draws no note for a ticket the log has touched, whatever GitHub says', () => {
    for (const found of [true, false, null] as const) {
      const t = { ...queuedPage(), events: 5 }
      const html = renderToStaticMarkup(
        <TaskBody task={t} github={{ ...t.github, ticket: { ...t.github.ticket, found, askedGitHub: true } }} />,
      )
      expect(html).not.toContain('Not in Lingtai yet')
    }
    expect(waiting({ ...queuedPage(), events: 5 })).not.toContain('Not in Lingtai yet')
  })

  it('keeps the page for a ticket the log has touched when GitHub has no such issue', () => {
    const html = page(
      { ...blocked(), events: 5 },
      { found: false, askedGitHub: true, body: null, problem: '404 on /repos: Not Found' },
    )
    expect(html).not.toContain('GitHub has no issue')
    expect(html).toContain('class="sstate"')
  })
})

describe('the whole ticket waits for GitHub in the body only', () => {
  const answered: TicketAnswer = {
    found: true,
    askedGitHub: true,
    title: 'GitHub’s title',
    labels: ['bug'],
    url: 'https://github.com/example/lingtai/issues/147',
    body: 'The whole ticket, as written.',
    problem: null,
  }
  const base = blocked().ticket
  const nothing: TicketAnswer = {
    found: null,
    askedGitHub: false,
    title: null,
    labels: null,
    url: null,
    body: null,
    problem: null,
  }
  // What `WholePanel` draws: the log's part at once, the body where the answer is read.
  const tab = (answer: TicketAnswer | Promise<TicketAnswer>) =>
    renderToStaticMarkup(
      <Deferred value={answer} fallback={<Ticket pending ticket={withAnswer(base!, nothing)} />}>
        {(a) => <Ticket ticket={withAnswer(base!, a)} />}
      </Deferred>,
    )

  it('draws the log’s part and its shape until the answer arrives', () => {
    const html = tab(new Promise<TicketAnswer>(() => {}))
    expect(html).toContain('#147')
    expect(html).toContain(TICKET.title!)
    expect(html).toContain('class="skeleton"')
    expect(html).not.toContain('asking GitHub')
    expect(html).not.toContain('arrive')
    expect(html).not.toContain('The whole ticket, as written.')
  })

  it('draws the body once it has', () => {
    const html = tab(answered)
    expect(html).toContain('The whole ticket, as written.')
    expect(html).toContain('class="arrive"')
    expect(html).toContain('GitHub’s title')
    expect(html).not.toContain('class="skeleton"')
  })

  it('says what failed, never an empty body', () => {
    const html = tab({ ...answered, found: null, body: null, problem: 'rate limit exceeded' })
    expect(html).toContain('The issue could not be read from GitHub: rate limit exceeded')
    expect(html).not.toContain('This issue has no body.')
  })

  it('says GitHub has no such issue, as a problem, for a 404', () => {
    const html = tab({ ...answered, found: false, body: null, problem: '404 on /repos: Not Found' })
    expect(html).toContain('404 on /repos: Not Found')
    expect(html).not.toContain('This issue has no body.')
  })
})

describe('what a pending page cannot lose or hide', () => {
  const never = () => new Promise<TaskAnswer>(() => {})

  /** What is drawn outside every boundary: the fallbacks, whole, are cut out. */
  const outside = (html: string) => {
    let out = html
    for (let prev = ''; prev !== out;) {
      prev = out
      out = out.replace(/<x-fb>(?:(?!<x-fb>)[\s\S])*?<\/x-fb>/g, '')
    }
    return out
  }
  const touched = () => ({ ...blocked(), events: 5 })

  it('draws every log-owned control of a touched ticket outside any fallback, enabled', () => {
    const html = renderToStaticMarkup(<TaskBody task={touched()} github={never()} />)
    expect(html).toContain('<x-fb>')
    const out = outside(html)
    expect(out).not.toMatch(/\binert\b/)
    expect(out).not.toMatch(/<fieldset[^>]*disabled/)
    // Discussion, and the Close and Answer editors, are the log's.
    expect(out).toMatch(/data-rank="discussion"[\s\S]*<textarea(?![^>]*disabled)/)
    expect(out).toMatch(/data-rank="moves"/)
    expect(out).toContain('Close')
    expect(out).toContain('Close the ticket')
    // Only what GitHub knows waits.
    expect(html).toContain('class="skeleton"')
    expect(out.replace(/<footer[\s\S]*<\/footer>/, '')).not.toContain('class="skeleton"')
    // The ticket's events are the log's too: their link is drawn at once.
    expect(out).toContain('/p/lingtai/ticket/147?events=1')
  })

  it('sizes the opening placeholder from the body recorded at claim, never from GitHub', () => {
    const TABLE = '| | |\n|---|---|\n| **Problem** | p |\n| **Want** | w |\n| **Fix** | f |\n'
    const opening = (claimBody: string | null) => {
      const t = blocked()
      const html = renderToStaticMarkup(
        <TaskBody task={{ ...t, standing: { ...t.standing, claimBody } }} github={never()} />,
      )
      return /<div class="topening[^"]*">[\s\S]*?<\/div>(?=<\/div>)/.exec(html)?.[0] ?? ''
    }
    const lines = (h: string) => (h.match(/class="skeleton"/g) ?? []).length
    expect(opening(null)).toContain('class="skeleton"')
    expect(opening(TABLE)).toContain('class="skeleton"')
    for (const none of ['no table here', '']) {
      const h = opening(none)
      expect(lines(h)).toBe(0)
      expect(h).toContain('The whole ticket ↓')
    }
    expect(lines(opening(null))).toBe(lines(opening(TABLE)))
  })

  it('reads the claim-time body from the last claim or continuation that carried one', () => {
    const claim = (type: string, data: object) => e(ITEM, type, { runId: RUN, ...data })
    expect(standingOf([claim('TicketClaimed', {})], []).claimBody).toBeNull()
    expect(standingOf([claim('TicketClaimed', { body: '' })], []).claimBody).toBe('')
    expect(standingOf([claim('TicketClaimed', { body: 'one' }), claim('TicketContinued', {})], []).claimBody).toBe(
      'one',
    )
    expect(
      standingOf([claim('TicketClaimed', { body: 'one' }), claim('TicketContinued', { body: 'two' })], []).claimBody,
    ).toBe('two')
  })

  it('draws Discussion outside every boundary for an untouched ticket too, so a draft is not lost', () => {
    const out = outside(renderToStaticMarkup(<TaskBody task={{ ...blocked(), events: 0 }} github={never()} />))
    expect(out).toMatch(/data-rank="discussion"[\s\S]*<textarea/)
    // Not the moves: they wait for GitHub to say the issue exists.
    expect(out).not.toContain('data-rank="moves"')
  })

  /** The opening tags of every element still open where `marker` starts: the ancestry, attributes and all. */
  const ancestry = (html: string, marker: string) => {
    const at = html.indexOf(marker)
    expect(at).toBeGreaterThan(-1)
    const open: string[] = []
    const VOID = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'source', 'wbr'])
    for (const m of html.slice(0, at).matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g)) {
      const [tag, closing, name, selfClosed] = m
      if (VOID.has(name!.toLowerCase()) || selfClosed) continue
      if (closing) open.pop()
      else open.push(tag)
    }
    return open
  }

  it('has the same tree around Discussion for events=0 and events>0', () => {
    const treeOf = (events: number) =>
      ancestry(
        renderToStaticMarkup(<TaskBody task={{ ...blocked(), events }} github={never()} />),
        'data-rank="discussion"',
      )
    const untouched = treeOf(0)
    // Every ancestor, its attributes included, is the same: a wrapper that
    // appears for one of them remounts Discussion on the first event.
    expect(untouched).toEqual(treeOf(5))
    // And none of them is a boundary: Discussion is never inside a fallback.
    expect(untouched).not.toContain('<x-fb>')
  })

  it('keeps Discussion’s own wrapper, and only its hidden attribute differs, between events=0 and events>0', () => {
    const treeOf = (events: number) =>
      ancestry(renderToStaticMarkup(<TaskBody task={{ ...blocked(), events }} github={never()} />), 'class="chat"').map(
        (tag) => tag.replace(' hidden=""', ''),
      )
    expect(treeOf(0)).toEqual(treeOf(5))
  })

  it('sees an ancestor that only an untouched ticket has', () => {
    const html = (extra: boolean) => `<main>${extra ? '<div class="w">' : ''}<section data-rank="discussion">`
    expect(ancestry(html(true), 'data-rank="discussion"')).not.toEqual(ancestry(html(false), 'data-rank="discussion"'))
  })

  it('says why the opening is missing when GitHub failed for a touched ticket', () => {
    const html = page(
      { ...blocked(), events: 5 },
      { found: null, askedGitHub: true, body: null, problem: 'rate limit exceeded' },
    )
    expect(html).toContain('The issue could not be read from GitHub: rate limit exceeded')
  })

  it('draws a skeleton rail in the header of an untouched queued ticket', () => {
    const html = renderToStaticMarkup(<TaskBody task={task([], [])} github={never()} />)
    expect(html).toContain('sk-cells')
  })
})

describe('the task page is two columns (0118 §2)', () => {
  const STATES: [string, () => Page][] = [
    ['blocked', blocked],
    ['running', running],
    ['queued', queuedPage],
    ['landed', landedPage],
  ]

  it.each(STATES)('draws Discussion once, and last in the right column, on a %s page', (_name, make) => {
    const html = page(make())
    expect(html.split('data-rank="discussion"')).toHaveLength(2)
    const right = column(html, 'right')
    expect(right.at(-1)).toBe('discussion')
    expect(column(html, 'left')).not.toContain('discussion')
    // A queued ticket has no attempt, so its left column ends at its moves and has no record (#1653).
    expect(column(html, 'left').at(-1)).toBe(_name === 'queued' ? 'moves' : 'record')
  })

  it.each(STATES)('draws the ticket and its figures on the right of a %s page', (_name, make) => {
    const right = column(page(make()), 'right')
    expect(right).toContain('so-far')
    expect(right.indexOf('so-far')).toBeLessThan(right.indexOf('discussion'))
  })

  it('draws no Where it is on a running or queued page, and one before Discussion on the rest', () => {
    expect(column(page(running()), 'right')).not.toContain('where')
    expect(column(page(queuedPage()), 'right')).not.toContain('where')
    for (const make of [blocked, landedPage]) {
      const right = column(page(make()), 'right')
      expect(right.indexOf('where')).toBeGreaterThan(-1)
      expect(right.indexOf('where')).toBeLessThan(right.indexOf('discussion'))
    }
  })

  it('stacks the columns under 1000px, left above right', () => {
    const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.tcols \{[^}]*grid-template-columns: minmax\(0, 1fr\) 360px/)
    expect(css).toMatch(/@media \(max-width: 1000px\) \{\s*\.tcols \{ grid-template-columns: minmax\(0, 1fr\)/)
    const html = page(blocked())
    expect(html.indexOf('data-column="left"')).toBeLessThan(html.indexOf('data-column="right"'))
  })

  it('spans the window in every state, with no canvas grid and no centred column (#1852)', () => {
    const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    )
    const rules = (selector: RegExp) =>
      [...css.matchAll(/([^{}@]+)\{([^}]*)\}/g)].filter((m) => selector.test(m[1]!)).map((m) => m[2]!)
    // The grid belonged to the waiting page alone, and it does not move to another state.
    for (const body of rules(/\.detail--waiting\s*$/)) expect(body).not.toMatch(/background-image/)
    // The task page's own class lifts the cap the shared `.detail-body` sets for ten other pages.
    const own = rules(/^\s*\.tpage\s*$/)
    expect(own.length).toBe(1)
    expect(own[0]).toMatch(/max-width:\s*none/)
    expect(own[0]).not.toMatch(/margin-inline:\s*auto/)
    // No per-state rule narrows it again.
    for (const m of css.matchAll(/:is\(\.detail--waiting, \.detail--resolved\) \.detail-body/g)) {
      expect(m[0]).toBe('')
    }
    expect(page(blocked())).toContain('class="detail-body tpage"')
  })

  it("floors Discussion's height cap at the room its fixed parts need, so a short viewport scrolls instead of clipping Ask and Close", () => {
    const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')
    expect(css).toMatch(
      /\.tright \.sdiscussion > \.chat \{[^}]*max-height: max\(24rem, min\(36rem, calc\(100dvh - 10rem\)\)\)/,
    )
  })

  it('keeps the same tree around Discussion when a page moves from running to blocked', () => {
    const pathOf = (html: string) => {
      const at = html.indexOf('data-rank="discussion"')
      expect(at).toBeGreaterThan(-1)
      const open: string[] = []
      for (const m of html.slice(0, at).matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g)) {
        const [, closing, name, attrs, selfClosed] = m
        if (selfClosed || ['input', 'br', 'hr', 'img', 'meta', 'link'].includes(name!.toLowerCase())) continue
        if (closing) open.pop()
        else open.push(`${name}.${/class="([^"]*)"/.exec(attrs!)?.[1] ?? ''}`)
      }
      return open
    }
    const states = [running(), blocked(), queuedPage(), landedPage()].map((t) => pathOf(page(t)))
    // The page's own classes follow the state (the same elements, restyled); everything from the columns down
    // is the same tag and class, so a live refresh moves nothing and remounts nothing.
    const tags = (path: string[]) => path.map((x) => x.split('.')[0])
    const below = (path: string[]) => path.slice(path.findIndex((x) => x.startsWith('div.tcols')))
    for (const path of states) {
      expect(tags(path)).toEqual(tags(states[0]!))
      expect(below(path)).toEqual(below(states[0]!))
      expect(below(path)).toEqual(['div.tcols', 'aside.tright'])
    }
  })
})
