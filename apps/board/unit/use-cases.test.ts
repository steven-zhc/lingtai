import { hasAcceptanceResults } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import uc1 from '../../../e2e/seeds/attempt/fixture/seed-uc1-result.json'
import uc2 from '../../../e2e/seeds/attempt/fixture/seed-uc2-result.json'
import uc3 from '../../../e2e/seeds/attempt/fixture/seed-uc3-result.json'
import { resultsExist } from '../src/lib/acceptance-read.ts'
import {
  inCasesOrder,
  keyed,
  lightboxOf,
  parseResult,
  rowOf,
  useCaseOf,
  useCasesFacts,
  useCasesNotes,
  useCasesOf,
  type AcceptanceView,
  type StepRow,
} from '../src/lib/acceptance-view.ts'
import { defaultTabOf, resultsAttemptOf, sameTab, selectedOf, shownAttemptOf, stepperOf } from '../src/lib/tabs.ts'

const RUN = 'pass-0123abcd-0123-4abc-8def-0123456789ab'

/** The committed fixture, read the way the board reads a results directory: each file through `parseResult`. */
const fixture = (): AcceptanceView => {
  const files = { 'seed-uc1': uc1, 'seed-uc2': uc2, 'seed-uc3': uc3 }
  const parsed = Object.values(files).map((f) => {
    const r = parseResult(
      JSON.stringify(f),
      () => null,
      (source) => `/api/verify/${RUN}/0-1/${source}`,
    )
    if (!r.ok) throw new Error(r.why)
    return r.value
  })
  return {
    round: '0-1',
    executions: 1,
    cases: keyed(inCasesOrder(parsed)).map((c) => ({ ...c, sameAsBefore: false, earlier: null })),
    earlierRed: [],
    unreadable: [],
    running: false,
    durationMs: null,
    costUsd: null,
    keptUntil: null,
    zip: `/api/verify/${RUN}/0-1/allure-results.zip`,
    gone: false,
    onSha: ['1111111'],
    stale: null,
  }
}

const build = (...plugins: [string, string?][]) => ({
  type: 'StepEnded',
  data: {
    outcome: {
      step: 'build',
      round: 0,
      actions: plugins.map(([plugin, tag]) => ({ plugin, onSha: 'a', result: { _tag: tag ?? 'Completed' } })),
    },
  },
})

describe('what an attempt’s log proves of results it once wrote (#1961)', () => {
  const verify = (why: string) => ({
    type: 'StepEnded',
    data: {
      outcome: {
        step: 'build',
        round: 0,
        actions: [{ plugin: 'verify', result: { _tag: 'Completed', assessment: { acceptance: { why } } } }],
      },
    },
  })
  it('is so for a verify that refused with use cases, which write a directory', () => {
    expect(hasAcceptanceResults([verify('red')])).toBe(true)
    expect(hasAcceptanceResults([verify('blocked')])).toBe(true)
  })
  it('is not so where the verify action completed without writing: skipped, no cases, green, or not reached', () => {
    expect(hasAcceptanceResults([verify('verification-path')])).toBe(false)
    expect(hasAcceptanceResults([verify('no-cases')])).toBe(false)
    expect(hasAcceptanceResults([build(['run'], ['verify'])])).toBe(false)
    expect(hasAcceptanceResults([build(['run'], ['verify', 'NotReached'])])).toBe(false)
    expect(hasAcceptanceResults([build(['run'])])).toBe(false)
    expect(hasAcceptanceResults([{ type: 'StepStarted', data: {} }])).toBe(false)
    expect(hasAcceptanceResults([])).toBe(false)
  })
  it('is so for a spec ticket’s refusal, which has no `why` and only its text naming a use case', () => {
    const text = ['a.feature:3  a step  — it was red', '  use case: Opens the page (line 2)'].join('\n')
    const refused = (evidence: string) => ({
      type: 'StepEnded',
      data: {
        outcome: { step: 'build', round: 0, actions: [{ plugin: 'verify', evidence, result: { _tag: 'Completed' } }] },
      },
    })
    expect(hasAcceptanceResults([refused(text)])).toBe(true)
    expect(hasAcceptanceResults([refused('no acceptance cases: none were written')])).toBe(false)
  })
  it('is so from an acceptance call’s RunSpent, which says a directory once existed', () => {
    const spent = { type: 'RunSpent', data: { for: { _tag: 'Acceptance', round: 0 }, costUsd: 1 } }
    expect(hasAcceptanceResults([spent, { type: 'StepStarted', data: { step: 'build' } }])).toBe(true)
  })
})

describe('whether results are on the disk (#1961)', () => {
  const dir = { isDirectory: () => true }
  const io = (fail: string | null) => ({
    home: '/h',
    readdir: async (path: string) => {
      if (path === '/h/runs') return [{ name: 'p', ...dir }]
      if (path.endsWith('/verify') && fail !== null) throw Object.assign(new Error(fail), { code: fail })
      if (path.endsWith('/verify')) return [{ name: '0-1', ...dir }]
      return []
    },
    lstat: async () => ({ isFile: () => false, isDirectory: () => true }),
    readFile: async () => new Uint8Array(),
  })
  it('is yes where a round’s allure-results is listed', async () => {
    expect(await resultsExist(io(null), RUN)).toBe(true)
  })
  it('is no only where the path is absent, and a listing that fails otherwise throws rather than reading as none', async () => {
    expect(await resultsExist(io('ENOENT'), RUN)).toBe(false)
    await expect(resultsExist(io('EACCES'), RUN)).rejects.toThrow(/EACCES/)
    await expect(resultsExist(io('EIO'), RUN)).rejects.toThrow(/EIO/)
  })
})

describe('the tab a ticket opens on', () => {
  const runs = [{ attempt: 1 }, { attempt: 2, hasResults: true }, { attempt: 3 }]
  it('is the newest attempt with results, and the chip names the same one', () => {
    expect(resultsAttemptOf(runs)).toBe(2)
    expect(defaultTabOf({ state: 'running', deciding: null }, runs)).toEqual({ useCases: 2 })
    expect(
      resultsAttemptOf([
        { attempt: 1, hasResults: true },
        { attempt: 2, hasResults: true },
      ]),
    ).toBe(2)
  })
  it('is the deciding attempt while blocked on a person, with Use cases one click away', () => {
    expect(defaultTabOf({ state: 'blocked', deciding: { attempt: 3 } }, runs)).toEqual({ attempt: 3 })
  })
  it('is the newest attempt, and there is no chip, where no attempt has results', () => {
    const none = [{ attempt: 1 }, { attempt: 2 }]
    expect(resultsAttemptOf(none)).toBeNull()
    expect(defaultTabOf({ state: 'landed', deciding: null }, none)).toEqual({ attempt: 2 })
    expect(defaultTabOf({ state: 'queued', deciding: null }, [])).toBeNull()
  })
  it('is Use cases again once the ticket stops being blocked, however old the refusal it searched back to', () => {
    expect(defaultTabOf({ state: 'landed', deciding: { attempt: 1 } }, runs)).toEqual({ useCases: 2 })
  })
})

describe('the tab the router selected', () => {
  it('reads the use-cases segment as Use cases of the attempt with results', () => {
    expect(selectedOf(['use-cases'], { attempt: 3 }, 2)).toEqual({ useCases: 2 })
    expect(selectedOf(['attempt', '3'], { useCases: 2 }, 2)).toEqual({ attempt: 3 })
    expect(selectedOf([], { useCases: 2 }, 2)).toEqual({ useCases: 2 })
  })
  it('selects nothing for a use-cases URL on a ticket with no results', () => {
    expect(selectedOf(['use-cases'], { attempt: 3 }, null)).toBeNull()
  })
  it('tells the two kinds of tab apart', () => {
    expect(sameTab({ attempt: 2 }, { useCases: 2 })).toBe(false)
    expect(sameTab({ useCases: 2 }, { useCases: 2 })).toBe(true)
  })
  it('names the attempt whose use cases are shown, for the discussion’s placeholder', () => {
    expect(shownAttemptOf(['use-cases'], [1, 2, 3], { attempt: 3 }, 2)).toBe(2)
    expect(shownAttemptOf([], [1, 2, 3], { useCases: 2 }, 2)).toBe(2)
    expect(shownAttemptOf(['attempt', '3'], [1, 2, 3], { useCases: 2 }, 2)).toBe(3)
    expect(shownAttemptOf(['use-cases'], [1, 2, 3], null, null)).toBeNull()
  })
})

describe('the stepper with a Use cases chip', () => {
  it('draws the chip before the attempts, and chooses no attempt and no arrows with it chosen', () => {
    const got = stepperOf({ attempts: [1, 2, 3], selected: { useCases: 2 }, results: 2 })
    expect(got).toMatchObject({ useCases: 2, onUseCases: true, chosen: null, prev: null, next: null })
    expect(got.shown).toEqual([1, 2, 3])
  })
  it('does not step from attempt 1 to Use cases: it is a chip and not position 0', () => {
    const got = stepperOf({ attempts: [1, 2, 3], selected: { attempt: 1 }, results: 2 })
    expect(got).toMatchObject({ chosen: 1, prev: null, next: 2, useCases: 2, onUseCases: false })
  })
  it('has no chip without results, whatever the selection', () => {
    expect(stepperOf({ attempts: [1, 2], selected: { attempt: 2 } })).toMatchObject({
      useCases: null,
      onUseCases: false,
    })
    expect(stepperOf({ attempts: [1, 2], selected: { useCases: 1 } }).onUseCases).toBe(false)
  })
  it('counts attempts only toward the nine chips shown', () => {
    const n = Array.from({ length: 12 }, (_, i) => i + 1)
    const got = stepperOf({ attempts: n, selected: { useCases: 12 }, results: 12 })
    expect(got.shown).toHaveLength(9)
    expect(got.earlier).toHaveLength(3)
  })
})

describe('the committed fixture, through the view model', () => {
  const view = fixture()
  const models = useCasesOf(view)

  it('is three use cases in cases order: green, red at a check, red at a seed step', () => {
    expect(models.map((m) => [m.name, m.pill])).toEqual([
      ['The list opens on the seven books', 'green'],
      ['Adding a book raises the count', 'red'],
      ['A removed book leaves the list', 'red'],
    ])
  })

  it('folds the green one and opens the red ones', () => {
    expect(models.map((m) => m.folded)).toEqual([true, false, false])
  })

  it('draws one thumbnail per page step with an image, and a seed step is a label with no image', () => {
    const green = models[0]!
    const pages = green.rows.filter((r): r is Extract<StepRow, { kind: 'page' }> => r.kind === 'page')
    expect(pages.map((r) => r.step)).toEqual(['do', 'check'])
    expect(pages.every((r) => r.href !== null && r.frame === 'image')).toBe(true)
    expect(lightboxOf(green)).toHaveLength(2)
    // The `given:` carries a screenshot in the result, and it is never drawn.
    const seed = green.rows[0]!
    expect(seed).toMatchObject({ kind: 'seed', mark: 'ok', sentence: 'seven books exist' })
    expect(JSON.stringify(seed)).not.toContain('attachment')
    expect(lightboxOf(green).some((x) => x.href.includes('given-blank'))).toBe(false)
    expect(green.rows.map((r) => r.kind)).toEqual(['seed', 'page', 'page'])
  })

  it('says what the red check read, with a red border, and greys the steps after it as not reached with no image', () => {
    const red = models[1]!
    const pages = red.rows.filter((r): r is Extract<StepRow, { kind: 'page' }> => r.kind === 'page')
    expect(pages.map((r) => [r.red, r.frame, r.note])).toEqual([
      [false, 'image', null],
      [true, 'image', 'got "Book List (7)"'],
      [false, 'not-reached', 'not reached'],
      [false, 'not-reached', 'not reached'],
    ])
    expect(pages.filter((r) => r.frame === 'not-reached').every((r) => r.href === null)).toBe(true)
    expect(pages[1]!.caption).toBe('check 15 · the heading reads "Book List (8)" — got "Book List (7)"')
    // Not reached steps are not in the lightbox: the arrows walk the images only.
    expect(lightboxOf(red).map((x) => x.caption)).toEqual([
      'do 14 · click add a book',
      'check 15 · the heading reads "Book List (8)" — got "Book List (7)"',
    ])
  })

  it('says a failed seed step crossed with why it did not take, and draws no image for it', () => {
    const rows = models[2]!.rows
    expect(rows[0]).toMatchObject({
      kind: 'seed',
      mark: 'failed',
      note: 'the seed did not take: the books table has no row "Dune"',
    })
    expect(lightboxOf(models[2]!)).toEqual([])
    // The use case's own message is the seed step's, said once.
    expect(models[2]!.message).toBeNull()
  })

  it('names the attempt, the round and the commit on the facts line', () => {
    expect(useCasesFacts(view, 2)).toBe('attempt 2 · round 0 · on 1111111')
    expect(useCasesNotes(view)).toEqual([])
  })
})

describe('what a step row is', () => {
  const step = (over: Record<string, unknown>) => ({
    name: 'check: x',
    status: 'passed',
    message: null,
    line: 4,
    readFrom: null,
    screenshot: '/s.png',
    look: null,
    ...over,
  })

  it('is a label for a given:, whatever screenshot it holds, ticked, crossed or neither', () => {
    const seed = (status: string, message: string | null) =>
      rowOf(step({ name: 'given: a book', status, message }) as never)
    expect(seed('passed', null)).toMatchObject({ kind: 'seed', mark: 'ok', note: null })
    expect(seed('failed', 'no row')).toMatchObject({ kind: 'seed', mark: 'failed', note: 'no row' })
    // A seed that could not be declared is the environment's: neither ticked nor crossed.
    expect(seed('broken', 'no seed declared')).toMatchObject({ kind: 'seed', mark: 'broken', note: 'no seed declared' })
  })

  it('is a grey frame saying why, never an empty image, for a step with no screenshot', () => {
    expect(rowOf(step({ screenshot: null, status: 'broken', message: 'screenshot failed' }) as never)).toMatchObject({
      frame: 'no-screenshot',
      href: null,
      note: 'screenshot failed',
    })
    expect(rowOf(step({ screenshot: null }) as never)).toMatchObject({ frame: 'no-screenshot', note: 'no screenshot' })
  })

  it('draws a look: like any step, its verdict in the caption, and never in the fail colour', () => {
    const row = rowOf(
      step({ name: 'look: the card', status: 'failed', look: { verdict: 'NO', reason: 'the card is blank' } }) as never,
    )
    expect(row).toMatchObject({ kind: 'page', step: 'look', red: false, frame: 'image' })
    expect((row as { caption: string }).caption).toBe('look 4 · the card — NO: the card is blank')
  })

  it('keeps every step of a long row, so a failure at the forty-first is still drawn and in the lightbox', () => {
    const steps = Array.from({ length: 45 }, (_, i) =>
      step({ name: `do: step ${i}`, line: i + 1, ...(i === 40 ? { status: 'failed', message: 'got "x"' } : {}) }),
    )
    const m = useCaseOf({ ...(view0 as object), status: 'failed', steps, message: null } as never, undefined)
    expect(m.rows).toHaveLength(45)
    expect(m.rows[40]).toMatchObject({ red: true })
    expect(lightboxOf(m).some((x) => x.caption.includes('step 40'))).toBe(true)
  })

  it('draws the failed step the refusal’s text kept when the results are gone', () => {
    const failed = step({ name: 'check: the heading says Merged', status: 'failed', message: 'got "Open"', line: 132 })
    const m = useCaseOf(
      { ...(view0 as object), status: 'failed', steps: [], message: null, failed } as never,
      undefined,
    )
    expect(m.rows).toHaveLength(1)
    expect(m.rows[0]).toMatchObject({ kind: 'page', line: 132, red: true })
    expect((m.rows[0] as { caption: string }).caption).toContain('got "Open"')
  })

  it('keeps a use case that was red on the first run and green on the rerun open, and says so', () => {
    const base = { ...(view0 as object), status: 'passed', steps: [], message: null }
    const m = useCaseOf(base as never, { ...base, status: 'failed' } as never)
    expect(m).toMatchObject({ pill: 'green', folded: false, earlierRed: 'red on the first run, not on the rerun' })
  })

  it('says a use case that could not run in the hold colour’s words, never red', () => {
    const m = useCaseOf(
      { ...(view0 as object), status: 'broken', steps: [], message: 'the browser died' } as never,
      undefined,
    )
    expect(m).toMatchObject({ pill: 'could not run', message: 'the browser died' })
  })
})

const view0 = { key: 'k', name: 'n', line: 1, start: 0, stop: 0, checks: 0, checksPassed: 0 }

describe('what the view says besides its use cases', () => {
  const base = fixture()
  it('says the results are gone, and that the use cases are read from the refusal', () => {
    expect(useCasesNotes({ ...base, gone: true }).map((n) => n.text)).toEqual([
      "The results were removed after thirty days; the use cases below are read from the refusal's text.",
    ])
    expect(useCasesNotes({ ...base, gone: true, cases: [] })[0]!.text).toBe(
      'The results were removed after thirty days.',
    )
  })
  it('says stale results are an earlier commit’s', () => {
    const [note] = useCasesNotes({ ...base, stale: { round: 1, onSha: 'abc1234', now: 'def5678' } })
    expect(note!.text).toBe('These results are of round 1, on abc1234 — an earlier commit than this one (def5678).')
  })
  it('says a running build is still writing, and an unreadable file by name', () => {
    expect(useCasesNotes({ ...base, running: true }).map((n) => n.text)).toEqual([
      'The run is still writing; this is what is there so far.',
    ])
    const [bad] = useCasesNotes({ ...base, unreadable: [{ file: 'torn-result.json', why: 'bad json' }] })
    expect(bad).toEqual({ tone: 'no', text: 'torn-result.json could not be read: bad json' })
  })
})
