/**
 * **A judge at `acceptance-red` answers a cause for each failed line, and the route takes it** (#1825, 0108 §25): the
 * prompt holds what the judge reads and nothing it must not, `linesIn` holds the answer to the lines it was shown,
 * and `replyFor` takes the lines to a candidate against offers built by the real `offerFor`.
 *
 * The prompt is asserted on what it contains and leaves out, never on its prose, so a wording edit turns nothing red.
 */
import { type BlockedLine, evidenceHeaderOf, evidenceOfRed, offerFor, Proposal, type RouteOffer } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { AcceptanceLine, AcceptanceMaterial, Judged, Judging } from '../src/attempt-steps.ts'
import {
  judgePrompt,
  judgePromptParts,
  lineCausesOffered,
  linesIn,
  translationFor,
  translationsOf,
  unreadSentence,
} from '../src/judge-agent.ts'
import { causeBoundsFor, replyFor } from '../src/proposed-route.ts'

const material: AcceptanceMaterial = {
  observedOn: ['abcdef0123456789'],
  header: 'The cases were red on both runs; this is the second.',
  environment: 'web',
  lines: [
    {
      line: 12,
      useCase: 'A closed PR sits in the last column',
      caseKey: 'kpr',
      stepIndex: 0,
      step: 'check: the last column is Merged',
      translation: 'check: text "Merged" in [data-col=last]',
      message: 'the column said Open',
      screenshot: 'shots/12.png',
      seedLog: null,
      seedLogUnread: null,
    },
    {
      line: 15,
      useCase: 'A closed PR sits in the last column',
      caseKey: 'kpr',
      stepIndex: 0,
      step: 'look: the pill is muted',
      translation: null,
      message: 'timed out after 5000 ms',
      screenshot: null,
      seedLog: null,
      seedLogUnread: null,
    },
  ],
  body: 'THE-TICKET-BODY the closed card opens its page',
  diff: 'diff --git a/board.tsx b/board.tsx\n+THE-DIFF-LINE',
}

const judging = (offering: Judging['offering'], acceptance: AcceptanceMaterial | undefined = material): Judging => ({
  when: 'acceptance-red',
  offering,
  findings: [],
  evidence: 'PASSING-LINE-SENTENCE must never be shown',
  questions: [],
  ...(acceptance === undefined ? {} : { acceptance }),
})

describe('the prompt at acceptance-red (#1825)', () => {
  const prompt = judgePrompt(judging(['implement', 'build', 'waiting']))

  it('holds each failed line: its number, sentence, translation and evidence', () => {
    for (const l of material.lines) {
      expect(prompt).toContain(String(l.line))
      expect(prompt).toContain(l.step)
      expect(prompt).toContain(l.message)
      if (l.translation !== null) expect(prompt).toContain(l.translation)
      if (l.screenshot !== null) expect(prompt).toContain(l.screenshot)
    }
  })

  it('holds the ticket body and the diff, and nothing of the step output that is not a failed line', () => {
    expect(prompt).toContain('THE-TICKET-BODY')
    expect(prompt).toContain('THE-DIFF-LINE')
    expect(prompt).not.toContain('PASSING-LINE-SENTENCE')
  })

  it('offers `flaky` only where the build run again is on offer', () => {
    expect(prompt).toContain('flaky')
    expect(judgePrompt(judging(['implement', 'waiting']))).not.toContain('flaky')
    expect(lineCausesOffered(['implement', 'waiting'])).toEqual(['code', 'cases', 'tooling'])
    expect(lineCausesOffered(['implement', 'build', 'waiting'])).toEqual(['code', 'cases', 'tooling', 'flaky'])
  })

  it('says what a line the translation could not be read for is, and does not stop', () => {
    expect(judgePrompt(judging(['implement', 'waiting']))).toContain('could not be read')
  })

  it('says a given: line runs its seed and is not translated, even with a leftover translation', () => {
    const given = {
      ...material.lines[0]!,
      step: 'given: users users exist',
      translation: 'do: LEFTOVER-ENTRY',
    }
    const p = judgePrompt(judging(['implement', 'waiting'], { ...material, lines: [given] }))
    expect(p).toContain('not translated: a `given:` step runs its seed, `users`')
    expect(p).not.toContain('LEFTOVER-ENTRY')
  })

  it('is the generic prompt where nothing was gathered, since there is no line to name', () => {
    expect(judgePrompt({ ...judging(['implement', 'waiting']), acceptance: undefined })).not.toContain(
      'THE-TICKET-BODY',
    )
  })
})

describe('linesIn holds an answer to the lines it was shown (#1825)', () => {
  const three = ['code', 'cases', 'tooling'] as const
  const four = ['code', 'cases', 'tooling', 'flaky'] as const
  const answer = (...lines: { line: number; cause: string; why: string; tooling?: unknown }[]) => ({ lines })
  const ok = { line: 12, cause: 'code', why: 'the column is never built' }
  const evidence = { part: 'seed', quote: 'no such table: users', read: 'the users table', expected: 'it to exist' }
  const ok2 = { line: 15, cause: 'tooling', why: 'the seed refused: no such table', tooling: evidence }
  const shown = (over: Partial<AcceptanceLine> = {}): AcceptanceLine[] => [
    {
      line: 15,
      useCase: 'uc',
      caseKey: 'kuc',
      stepIndex: 0,
      step: 'given: users exist',
      translation: 'do: seed users',
      message: 'seed refused',
      screenshot: null,
      seedLog: 'sqlite: no  such table: users',
      seedLogUnread: null,
      ...over,
    },
  ]

  it('reads one cause and one reason for each line, structured or in text', () => {
    expect(linesIn(null, answer(ok, ok2), [12, 15], three, shown())).toEqual({ lines: [ok, ok2] })
    expect(
      linesIn(
        `my reasoning\n\`\`\`json\n${JSON.stringify(answer(ok, ok2))}\n\`\`\``,
        undefined,
        [12, 15],
        three,
        shown(),
      ),
    ).toEqual({
      lines: [ok, ok2],
    })
  })

  it.each([
    ['a line the answer leaves out', answer(ok), 'not answered'],
    ['a line named twice', answer(ok, ok, ok2), 'more than once'],
    [
      'a line that was not shown',
      answer(ok, ok2, { line: 99, cause: 'code', why: 'x' }),
      'not one of the failed lines',
    ],
    ['a cause outside the offer', answer(ok, { line: 15, cause: 'environment', why: 'x' }), 'is not one of'],
    ['an empty reason', answer(ok, { line: 15, cause: 'cases', why: '  ' }), 'no reason'],
  ])('is unreadable, never defaulted or refused: %s', (_name, given, said) => {
    const read = linesIn(null, given, [12, 15], three, shown())
    expect(read).toMatchObject({ unreadable: { kind: 'lines' } })
    expect(unreadSentence((read as { unreadable: Parameters<typeof unreadSentence>[0] }).unreadable)).toContain(said)
  })

  it('refuses a tooling line whose evidence is missing, empty, not in the material, or a seed with no log (#1826)', () => {
    const tooling = (t: unknown) => answer(ok, { line: 15, cause: 'tooling', why: 'x', tooling: t } as never)
    const bad = (t: unknown, material = shown()) =>
      linesIn(null, tooling(t), [12, 15], three, material) as { unreadable?: { kind: string; fault?: string } }
    expect(bad(undefined).unreadable).toMatchObject({ kind: 'lines' })
    expect(bad({ ...evidence, read: ' ' }).unreadable).toMatchObject({ kind: 'lines' })
    expect(bad({ ...evidence, quote: 'a different refusal' }).unreadable).toMatchObject({ kind: 'lines' })
    expect(bad({ ...evidence, part: 'toaster' }).unreadable).toMatchObject({ kind: 'lines' })
    expect(bad(evidence, shown({ seedLog: null })).unreadable).toMatchObject({ kind: 'lines' })
    // a line the judge was not shown has nothing to be held to, and is not let through
    expect(bad(evidence, []).unreadable).toMatchObject({ kind: 'lines' })
  })

  it('holds a quote to the source of the part it blames, and to no other (#1826)', () => {
    const blame = (part: string, quote: string, over: Partial<AcceptanceLine> = {}) =>
      linesIn(
        null,
        answer(ok, { line: 15, cause: 'tooling', why: 'x', tooling: { ...evidence, part, quote } }),
        [12, 15],
        three,
        shown(over),
      )
    // the seed refused (its log is there), but the judge quotes only the translation: not the seed's words
    expect(blame('seed', 'do: seed users')).toMatchObject({ unreadable: { kind: 'lines' } })
    expect(blame('seed', 'seed refused')).toMatchObject({ unreadable: { kind: 'lines' } })
    expect(blame('seed', 'no such table: users')).toMatchObject({ lines: [ok, { tooling: { part: 'seed' } }] })
    // the translation is blamed with the seed's log, or the runner with the translation
    expect(blame('translation', 'no such table: users')).toMatchObject({ unreadable: { kind: 'lines' } })
    expect(blame('translation', 'do: seed users')).toMatchObject({ lines: [ok, { tooling: { part: 'translation' } }] })
    expect(blame('translation', 'do: seed users', { translation: null })).toMatchObject({
      unreadable: { kind: 'lines' },
    })
    expect(blame('runner', 'do: seed users')).toMatchObject({ unreadable: { kind: 'lines' } })
    expect(blame('runner', 'seed refused')).toMatchObject({ lines: [ok, { tooling: { part: 'runner' } }] })
  })

  it('reads a tooling line whose quote is in the part it blames, whitespace collapsed (#1826)', () => {
    expect(linesIn(null, answer(ok, ok2), [12, 15], three, shown())).toEqual({ lines: [ok, ok2] })
    const inMessage = { ...evidence, part: 'runner', quote: 'seed refused' }
    expect(
      linesIn(null, answer(ok, { ...ok2, tooling: inMessage }), [12, 15], three, shown({ seedLog: null })),
    ).toMatchObject({ lines: [ok, { tooling: inMessage }] })
  })

  it('is unreadable on `flaky` when it was not offered, and readable when it was', () => {
    const flaky = answer({ line: 12, cause: 'flaky', why: 'a timeout' })
    expect(linesIn(null, flaky, [12], three, [])).toMatchObject({ unreadable: { kind: 'lines' } })
    expect(linesIn(null, flaky, [12], four, [])).toEqual({ lines: [{ line: 12, cause: 'flaky', why: 'a timeout' }] })
  })

  it('is not one answer where the text holds two different ones', () => {
    const text = `${JSON.stringify(answer(ok))}\nthen, on reflection\n${JSON.stringify(answer({ ...ok, cause: 'cases' }))}`
    expect(linesIn(text, undefined, [12], three, [])).toEqual({ unreadable: { kind: 'not-one-answer' } })
  })

  it('is unreadable where there is no text and no structure', () => {
    expect(linesIn(null, undefined, [12], three, [])).toMatchObject({ unreadable: { kind: 'not-json' } })
    expect(linesIn('no braces', undefined, [12], three, [])).toMatchObject({ unreadable: { kind: 'not-json' } })
  })
})

describe('the translations file is read as written, and an unreadable one is none', () => {
  it('reads sentence and step pairs, and drops what is not one', () => {
    expect(translationsOf(JSON.stringify([{ hash: 'h', sentence: 's', step: 'do: x' }, { nope: 1 }]))).toEqual([
      { sentence: 's', step: 'do: x' },
    ])
    expect(translationsOf(null)).toEqual([])
    expect(translationsOf('not json')).toEqual([])
    expect(translationsOf('{"a":1}')).toEqual([])
  })
})

// The refusal text the real writer made, so the lines the route is given are the ones `readEvidenceOfRed` finds.
const output = evidenceOfRed(
  'cases/1.md',
  [
    {
      name: 'A closed PR',
      line: 10,
      message: null,
      steps: [
        { line: 12, name: 'check: a', status: 'failed', message: 'one', screenshot: null },
        { line: 15, name: 'check: b', status: 'failed', message: 'two', screenshot: null },
      ],
    },
  ],
  true,
)
const acceptanceRed = Proposal.parse({ _tag: 'AcceptanceRed', output })

describe('each cause goes to its owner (#1825)', () => {
  const policy = { refusalFixes: 3, newAttempts: 1, conflictResolutions: 2 }
  const spentWith = (extra: object = {}) => ({
    rounds: 0,
    newAttempts: 0,
    baseMerges: 0,
    conflictRounds: 0,
    stepRedos: 0,
    landingRetries: 0,
    ...extra,
  })

  function route(
    lines: { line: number; cause: 'code' | 'cases' | 'tooling' | 'flaky'; why: string; blocked?: BlockedLine }[],
    spent = spentWith(),
  ) {
    const offer: RouteOffer = offerFor(acceptanceRed, policy, spent)
    const judge = (_on: Judging): Effect.Effect<Judged> =>
      Effect.succeed({ lines, named: 'claude-code', why: 'it said so' })
    return Effect.runSync(replyFor(offer, { findings: [], evidence: output }, judge, causeBoundsFor(policy, spent, 0)))
  }
  const line = (n: number, cause: 'code' | 'cases' | 'tooling' | 'flaky') => ({ line: n, cause, why: `why ${n}` })

  it.each([
    ['code only', [line(12, 'code'), line(15, 'code')]],
    ['cases only', [line(12, 'cases'), line(15, 'cases')]],
    ['both, the cases first', [line(12, 'cases'), line(15, 'code')]],
    ['a flaky line beside a code line', [line(12, 'flaky'), line(15, 'code')]],
  ])('%s buys one fix round, with the lines on the reply', (_name, lines) => {
    expect(route(lines)).toMatchObject({ _tag: 'Selected', candidate: 'fix-lines', judged: true, lines })
  })

  it('a tooling line anywhere goes to a person with every line, whatever the others say', () => {
    const lines = [line(12, 'code'), line(15, 'tooling')]
    const reply = route(lines)
    expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'hand-to-person', lines })
    expect((reply as { why: string }).why).toContain('why 12')
    expect((reply as { why: string }).why).toContain('why 15')
  })

  const filed = (n: number): BlockedLine => ({
    line: n,
    sentence: `sentence ${n}`,
    useCase: 'uc',
    caseKey: 'kuc',
    stepIndex: 0,
    environment: 'web',
    part: 'seed',
    quote: 'refused',
    ticket: '1830',
    url: null,
    lingtaiIssue: false,
  })
  const blockedLine = (n: number) => ({ ...line(n, 'tooling'), blocked: filed(n) })

  it('a tooling line that was filed is blocked: the code line is fixed and the blocked one stays on the reply (#1826)', () => {
    const lines = [line(12, 'code'), blockedLine(15)]
    expect(route(lines)).toMatchObject({ _tag: 'Selected', candidate: 'fix-lines', lines })
  })

  it('every line blocked runs the build again with them passed, and never spends the flaky run (#1826)', () => {
    const lines = [blockedLine(12), blockedLine(15)]
    const reply = route(lines)
    expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'rerun-blocked', lines })
    expect((reply as { why: string }).why).toContain('blocked by tooling')
    // the one flaky run already went with an earlier fix round: blocked lines still land
    expect(route(lines, spentWith({ casesReruns: 1 }))).toMatchObject({ candidate: 'rerun-blocked' })
    // crashes and registry retries spent, and it still lands (#1826)
    expect(route(lines, spentWith({ stepRedos: 3 }))).toMatchObject({ candidate: 'rerun-blocked' })
    // a rerun is bought by a line newly filed, so lines that come back red again without one are a person's in the end
    expect(route(lines, spentWith({ blockedReruns: 2, blockedHeld: 1 }))).toMatchObject({
      candidate: 'hand-to-person',
    })
  })

  it('every one of many environments can be filed and rerun: no constant stops a ticket whose lines were all filed (#1826)', () => {
    // The one flaky run went with an earlier fix round; then nine `verify` environments fail on the tooling only, each filed
    // and each a rerun. The ninth rerun has eight filed lines behind it and is on offer.
    const lines = [blockedLine(12)]
    for (const n of [1, 8, 9, 30]) {
      const reply = route(lines, spentWith({ casesReruns: 1, stepRedos: 1, blockedReruns: n, blockedHeld: n }))
      expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'rerun-blocked', lines })
    }
  })

  it('blocked and flaky lines are the flaky run, once (#1826)', () => {
    const lines = [blockedLine(12), line(15, 'flaky')]
    expect(route(lines)).toMatchObject({ candidate: 'rerun-cases' })
    expect(route(lines, spentWith({ stepRedos: 1, casesReruns: 1 }))).toMatchObject({ candidate: 'hand-to-person' })
  })

  it('a tooling line that could not be filed is a person, with every line, even where the others are blocked (#1826)', () => {
    const lines = [blockedLine(12), line(15, 'tooling')]
    expect(route(lines)).toMatchObject({ _tag: 'Selected', candidate: 'hand-to-person', lines })
  })

  it('every line flaky runs the cases again', () => {
    expect(route([line(12, 'flaky'), line(15, 'flaky')])).toMatchObject({ _tag: 'Selected', candidate: 'rerun-cases' })
  })

  it('every line flaky goes to a person once the cases have been run again', () => {
    const reply = route([line(12, 'flaky'), line(15, 'flaky')], spentWith({ stepRedos: 1, casesReruns: 1 }))
    expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'hand-to-person' })
  })

  it('a code line goes to a person naming the spent bound where no fix is left', () => {
    const reply = route([line(12, 'code'), line(15, 'code')], spentWith({ rounds: 3 }))
    expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'hand-to-person' })
    expect((reply as { why: string }).why).toContain('3 of 3')
  })

  it('with no judge declared the route is the fix round and no rerun, as it was (#1824)', () => {
    const spent = spentWith()
    const offer = offerFor(acceptanceRed, policy, spent)
    const reply = Effect.runSync(
      replyFor(offer, { findings: [], evidence: output }, () => Effect.succeed({ built: 'same-worktree', named: 'x' })),
    )
    expect(reply).toMatchObject({ _tag: 'Selected', candidate: 'fix-lines' })
    const none = Effect.runSync(replyFor(offer, { findings: [], evidence: output }, undefined))
    expect(none).toMatchObject({ _tag: 'Selected', candidate: 'fix-lines' })
  })
})

describe('what the judge is told of the runs is what the acceptance wrote (#1825)', () => {
  const red = [
    {
      name: 'A closed PR',
      line: 10,
      message: null,
      steps: [{ line: 12, name: 'check: x', status: 'failed', message: 'm', screenshot: null }],
    },
  ]
  const refusedAfterGreen = [
    'red then green; not let through because the cases changed in this diff (0108 §17).',
    'The first run:',
    evidenceOfRed('cases/1.md', red, false),
  ].join('\n')

  it('keeps the header of a red-then-green refusal and never says the cases were red both times', () => {
    const header = evidenceHeaderOf(refusedAfterGreen)
    expect(header).toContain('red then green')
    const prompt = judgePrompt(judging(['implement', 'build', 'waiting'], { ...material, header }))
    expect(prompt).toContain('red then green')
    expect(prompt).not.toMatch(/red both times|ran twice/)
  })

  it('reads a run asked for as asked for, and the second as the second', () => {
    expect(evidenceHeaderOf(evidenceOfRed('cases/1.md', red, true))).toContain('this is the second')
    expect(evidenceHeaderOf(evidenceOfRed('cases/1.md', red, true, true))).toContain(
      'asked for the cases to run once more',
    )
    expect(evidenceHeaderOf(evidenceOfRed('cases/1.md', red, true, true))).not.toMatch(/both runs|third/)
    expect(evidenceHeaderOf(evidenceOfRed('cases/1.md', red, false))).toBe('')
  })

  it('holds a seed that did not take as its log and not as the log path alone', () => {
    const seeded = {
      ...material,
      lines: [
        {
          ...material.lines[0]!,
          message: 'the seed did not take: gave up\nseeds.log: /tmp/r/seeds.log',
          seedLog: '=== given: login admin\n$ psql -c "select 1"\nERROR: no such table SEED-LOG-LINE',
        },
      ],
    }
    const prompt = judgePrompt(judging(['implement', 'waiting'], seeded))
    expect(prompt).toContain('SEED-LOG-LINE')
    expect(prompt).toContain('given: login admin')
  })

  it('says why a seed log could not be read rather than leaving the path to stand for it', () => {
    const lost = { ...material, lines: [{ ...material.lines[0]!, seedLogUnread: 'ENOENT' }] }
    expect(judgePrompt(judging(['implement', 'waiting'], lost))).toContain('ENOENT')
  })
})

describe('a translation is the entry of the failed sentence itself (#1825)', () => {
  const entries = [
    { sentence: 'Click Save', step: 'do: click Save' },
    { sentence: 'Click Save as new', step: 'do: click Save as new' },
  ]

  it('is the entry of that sentence, not of one it is a part of', () => {
    expect(translationFor(entries, 'Click Save as new')).toBe('do: click Save as new')
    expect(translationFor(entries, 'Click Save')).toBe('do: click Save')
  })

  it('is none for a sentence with no entry of its own, even where one is inside it', () => {
    expect(translationFor(entries.slice(0, 1), 'Click Save as new')).toBeNull()
    expect(translationFor(entries, 'Then Click Save')).toBeNull()
  })

  it('reads a seed step by the sentence it carries', () => {
    expect(translationFor([{ sentence: 'a user exists', step: 'seed: user' }], 'given: user a user exists')).toBe(
      'seed: user',
    )
  })

  it('does not hand a sentence the translation of the one it differs from only inside its quotes', () => {
    const one = [{ sentence: 'Type "a b"', step: 'do: type "a b"' }]
    expect(translationFor(one, 'Type "a  b"')).toBeNull()
    expect(translationFor(one, 'given: user Type "a  b"')).toBeNull()
    expect(translationFor(one, 'Type "a b"')).toBe('do: type "a b"')
  })

  it('shows the entry of each of two sentences that differ only inside their quotes', () => {
    const both = [
      { sentence: 'type "a b"', step: 'do: type "a b"' },
      { sentence: 'type "a  b"', step: 'do: type "a  b"' },
    ]
    expect(translationFor(both, 'type "a b"')).toBe('do: type "a b"')
    expect(translationFor(both, 'type "a  b"')).toBe('do: type "a  b"')
  })
})

describe('the judge is told which commit the red was observed on (#1840)', () => {
  it('names the short sha once, ahead of the runs, in a prompt that is a single string', () => {
    const on = judging(['implement', 'waiting'])
    const prompt = judgePrompt(on)
    expect(prompt).toContain('The red was observed on commit `abcdef0`.')
    expect(prompt.indexOf('abcdef0')).toBeLessThan(prompt.indexOf(material.header))
    expect(judgePromptParts(on)).toEqual([prompt])
  })

  it('says nothing where the log did not say', () => {
    const prompt = judgePrompt(judging(['implement', 'waiting'], { ...material, observedOn: [] }))
    expect(prompt).not.toContain('observed on')
  })
})

describe('a brief ticket lands where only a person was left for the lines (#1859)', () => {
  const base = { refusalFixes: 3, newAttempts: 1, conflictResolutions: 2 }
  const spentWith = (extra: object = {}) => ({
    rounds: 0,
    newAttempts: 0,
    baseMerges: 0,
    conflictRounds: 0,
    stepRedos: 0,
    landingRetries: 0,
    ...extra,
  })
  const filed = (n: number): BlockedLine => ({
    line: n,
    sentence: `sentence ${n}`,
    useCase: 'uc',
    caseKey: 'kuc',
    stepIndex: 0,
    environment: 'web',
    part: 'seed',
    quote: 'refused',
    ticket: '1830',
    url: null,
    lingtaiIssue: false,
  })
  const tooling = (n: number, withTicket = true) => ({
    line: n,
    cause: 'tooling' as const,
    why: `why ${n}`,
    ...(withTicket ? { blocked: filed(n) } : {}),
  })
  const code = (n: number) => ({ line: n, cause: 'code' as const, why: `why ${n}` })

  function route(
    brief: boolean | undefined,
    lines: { line: number; cause: 'code' | 'cases' | 'tooling' | 'flaky'; why: string; blocked?: BlockedLine }[],
    spent = spentWith(),
  ) {
    const policy = { ...base, ...(brief === undefined ? {} : { brief }) }
    const offer: RouteOffer = offerFor(acceptanceRed, policy, spent)
    const judge = (_on: Judging): Effect.Effect<Judged> =>
      Effect.succeed({ lines, named: 'claude-code', why: 'it said so' })
    return Effect.runSync(replyFor(offer, { findings: [], evidence: output }, judge, causeBoundsFor(policy, spent, 0)))
  }
  // `rerun-blocked` is spent once the lines held are fewer than the reruns taken: the route #1846 ended at.
  const blockedSpent = spentWith({ blockedReruns: 2, blockedHeld: 1 })

  it('every line blocked with `rerun-blocked` not on offer lands a brief ticket and stops a spec one', () => {
    const lines = [tooling(12), tooling(15)]
    expect(route(true, lines, blockedSpent)).toMatchObject({ candidate: 'land-not-passed', lines })
    expect(route(false, lines, blockedSpent)).toMatchObject({ candidate: 'hand-to-person' })
    expect(route(undefined, lines, blockedSpent)).toMatchObject({ candidate: 'hand-to-person' })
  })

  it('code lines with `fix-lines` spent land a brief ticket and stop a spec one', () => {
    const lines = [code(12), code(15)]
    expect(route(true, lines, spentWith({ rounds: 3 }))).toMatchObject({ candidate: 'land-not-passed', lines })
    expect(route(false, lines, spentWith({ rounds: 3 }))).toMatchObject({ candidate: 'hand-to-person' })
  })

  it('a tooling line that could not be filed still stops a brief ticket for a person', () => {
    const lines = [tooling(12), tooling(15, false)]
    expect(route(true, lines)).toMatchObject({ candidate: 'hand-to-person' })
  })

  it('a judge is never offered the landing, and a fix round on offer still goes first', () => {
    expect(route(true, [code(12)])).toMatchObject({ candidate: 'fix-lines' })
    const offer = offerFor(acceptanceRed, { ...base, brief: true }, spentWith())
    let offering: Judging['offering'] = []
    Effect.runSync(
      replyFor(
        offer,
        { findings: [], evidence: output },
        (on) => {
          offering = on.offering
          return Effect.succeed({ built: 'same-worktree', named: 'x' })
        },
        undefined,
      ),
    )
    expect(offering).toEqual(['implement', 'build', 'waiting'])
  })
})
