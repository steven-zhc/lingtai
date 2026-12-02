import { describe, expect, it } from 'vitest'

import { attemptTabPath, ticketPanelPath } from '../src/lib/paths.ts'
import { attemptOfSegment, defaultTabOf, chipClass, shownAttemptOf, stepperOf, tabOfFragment } from '../src/lib/tabs.ts'
import { relativeTo } from '../src/lib/task.ts'

const runs = (n: number) => Array.from({ length: n }, (_, i) => ({ attempt: i + 1 }))

describe('the default tab (#885)', () => {
  it('is the attempt the page is deciding on while the ticket is blocked', () => {
    expect(defaultTabOf({ state: 'blocked', deciding: { attempt: 1 } }, runs(3))).toEqual({ attempt: 1 })
  })

  it('is the newest attempt otherwise, even when `deciding` names an older failure', () => {
    // `decidingOf` walks back to an earlier refusal; on a landed ticket that is
    // history and not what the page is deciding on.
    expect(defaultTabOf({ state: 'landed', deciding: { attempt: 1 } }, runs(2))).toEqual({ attempt: 2 })
    expect(defaultTabOf({ state: 'running', deciding: { attempt: 1 } }, runs(2))).toEqual({ attempt: 2 })
  })

  it('is none when nothing has been dispatched: a ticket with no attempt has no record', () => {
    expect(defaultTabOf({ state: 'queued', deciding: null }, [])).toBeNull()
  })
})

describe('the attempt stepper (#1654)', () => {
  const n = (k: number) => Array.from({ length: k }, (_, i) => i + 1)

  it('draws every attempt up to nine, oldest first, and folds none', () => {
    const got = stepperOf({ attempts: n(9), selected: { attempt: 9 } })
    expect(got.shown).toEqual(n(9))
    expect(got.earlier).toEqual([])
    expect(got.extra).toBeNull()
  })

  it('folds the oldest of ten into earlier', () => {
    const got = stepperOf({ attempts: n(10), selected: { attempt: 10 } })
    expect(got.shown).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(got.earlier).toEqual([1])
    expect(got.extra).toBeNull()
  })

  it('does not keep the deciding attempt: only the nine newest, and the chosen one', () => {
    const got = stepperOf({ attempts: n(12), selected: { attempt: 12 } })
    expect(got.earlier).toEqual([1, 2, 3])
  })

  it('draws a folded chosen attempt as one more chip', () => {
    const got = stepperOf({ attempts: n(10), selected: { attempt: 1 } })
    expect(got.extra).toBe(1)
    expect(got.chosen).toBe(1)
    expect(got.shown).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10])
  })

  it('steps by one through the list: both ends are disabled, and the fold is crossed', () => {
    expect(stepperOf({ attempts: n(3), selected: { attempt: 1 } })).toMatchObject({ prev: null, next: 2 })
    expect(stepperOf({ attempts: n(3), selected: { attempt: 3 } })).toMatchObject({ prev: 2, next: null })
    expect(stepperOf({ attempts: n(10), selected: { attempt: 2 } })).toMatchObject({ prev: 1, next: 3 })
    expect(stepperOf({ attempts: n(10), selected: { attempt: 1 } })).toMatchObject({ prev: null, next: 2 })
  })

  it('steps by position, not by number, when attempts are not contiguous', () => {
    expect(stepperOf({ attempts: [1, 4, 7], selected: { attempt: 4 } })).toMatchObject({ prev: 1, next: 7 })
  })

  it('has no chosen attempt, and no arrows, for one that does not exist or none', () => {
    const missing = stepperOf({ attempts: n(3), selected: { attempt: 9 } })
    expect(missing).toMatchObject({ chosen: null, prev: null, next: null, extra: null, shown: [1, 2, 3] })
    expect(stepperOf({ attempts: n(3), selected: null }).chosen).toBeNull()
  })

  it('colours a chip by its outcome, a running attempt in the running colour', () => {
    expect(chipClass('failed')).toBe('fail')
    expect(chipClass('finished')).toBe('pass')
    expect(chipClass('running')).toBe('run')
    expect(chipClass('claimed')).toBe('run')
    expect(chipClass('awaiting')).toBe('hold')
  })
})

describe('the attempt Discussion asks about (#1656)', () => {
  const attempts = [1, 2, 3]
  const fallback = defaultTabOf({ state: 'blocked', deciding: { attempt: 2 } }, runs(3))

  it('is the one the URL names', () => {
    expect(shownAttemptOf(['attempt', '2'], attempts, { attempt: 3 })).toBe(2)
  })

  it('is the default attempt on the bare page', () => {
    expect(shownAttemptOf([], attempts, fallback)).toBe(2)
    expect(shownAttemptOf(null, attempts, fallback)).toBe(2)
  })

  it('is null for an attempt that does not exist, and when there are none', () => {
    expect(shownAttemptOf(['attempt', '9'], attempts, fallback)).toBeNull()
    expect(shownAttemptOf([], [], null)).toBeNull()
  })
})

describe('paths and old fragments', () => {
  it('builds absolute paths, so an attempt tab does not link to attempt/attempt/N', () => {
    expect(attemptTabPath('ticket-lingtai-885', 3)).toBe('/p/lingtai/ticket/885/attempt/3')
    expect(ticketPanelPath('ticket-lingtai-885', 'whole')).toBe('/p/lingtai/ticket/885?whole=1')
  })

  it('sends an old fragment to the tab it meant', () => {
    expect(tabOfFragment('#attempt-7')).toEqual({ attempt: 7 })
    expect(tabOfFragment('#record-ticket')).toBe('whole')
    expect(tabOfFragment('#record-diff')).toBe('default')
    expect(tabOfFragment('#resolution-Close')).toBeNull()
    expect(tabOfFragment('')).toBeNull()
  })

  it('reads an attempt segment only if it is a whole number from 1', () => {
    expect(attemptOfSegment('3')).toBe(3)
    for (const bad of ['0', '-1', '1.5', 'x', '01', '']) expect(attemptOfSegment(bad)).toBeNull()
  })
})

describe('a path as the repository names it', () => {
  it('drops the worktree and leaves anything outside it as recorded', () => {
    const tree = '/Users/x/.lingtai/worktrees/lingtai/pass-1'
    expect(relativeTo(tree, `${tree}/apps/board/a.ts`)).toBe('apps/board/a.ts')
    expect(relativeTo(tree, '/etc/hosts')).toBe('/etc/hosts')
    expect(relativeTo(null, '/a/b')).toBe('/a/b')
    expect(relativeTo(`${tree}/`, `${tree}/a.ts`)).toBe('a.ts')
  })
})
