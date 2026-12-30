import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { STEP_TABLE } from '../src/cases.ts'
import type { Step, UseCase } from '../src/cases.ts'
import {
  type Browser,
  type Model,
  type ModelAnswer,
  type Page,
  type Stash,
  type StepEntry,
  type UseCaseOutcome,
  compare,
  currentEntries,
  entriesOf,
  entryStep,
  parseStep,
  sameEntry,
  normalSentence,
  parseSentences,
  readSteps,
  readTranslation,
  resolve,
  runCases,
  sentenceHash,
  settleWriteBack,
  stepsPathOf,
  translateMissing,
  untranslatedOf,
  writeSteps,
} from '../src/index.ts'
import { ACTION_WORDS, PAGE_ACTIONS, UPLOAD_REFUSAL } from '../src/ports.ts'
import { ACT_SCHEMA, stepName } from '../src/run.ts'
import { CASE_WRITING_RULES, RULES as FORM_RULES, unanchoredNegatives } from '../src/translation.ts'
import { RULES } from '../src/translation.ts'

const sentences = (text: string) => {
  const r = parseSentences(text)
  if (!r.ok) throw new Error(`bad cases: ${JSON.stringify(r.refusals)}`)
  return r.useCases
}

const entry = (sentence: string, step: string): StepEntry => ({ hash: sentenceHash(sentence), sentence, step })

describe('does not contain', () => {
  it('passes on text without the value and fails on text with it', () => {
    expect(compare('does not contain', 'Due next week', 'Overdue')).toBe(true)
    expect(compare('does not contain', 'Overdue by 3 days', 'Overdue')).toBe(false)
  })
})

describe('parseSentences', () => {
  it('takes every bullet of a use case as a step, keeps given: parsed, leaves prose alone', () => {
    const r = sentences(
      '# t\nsome prose\n## a\nmore prose\n- given: s —— a thing\n- open the board\n- check: the line does not say Overdue\nlook: it is muted',
    )
    expect(r[0]!.steps.map((s) => s.kind)).toEqual(['given', 'sentence', 'sentence', 'sentence'])
  })
  it('hashes the body with whitespace collapsed and the hint word kept', () => {
    expect(sentenceHash('- check:  the  line')).toBe(sentenceHash('check: the line'))
    expect(sentenceHash('check: the line')).not.toBe(sentenceHash('look: the line'))
    expect(sentenceHash('  - check: the line')).toBe(sentenceHash('check: the line'))
  })
  it('keeps whitespace inside quotes: an edited input is another sentence, with no translation yet', () => {
    const one = 'Type "a b" into the search field.'
    const two = 'Type "a  b" into the search field.'
    expect(sentenceHash(one)).not.toBe(sentenceHash(two))
    expect(normalSentence('- Type  "a  b"   into the field.')).toBe('Type "a  b" into the field.')
    const done = sentences(`## a\n- ${one}`)
    const entries = [entry(one, 'do: type "a b" into the search field')]
    expect(untranslatedOf(done, entries)).toEqual([])
    const edited = sentences(`## a\n- ${two}`)
    expect(untranslatedOf(edited, entries).map((m) => m.sentence)).toEqual([two])
    expect((resolve(edited, entries)[0]!.steps[0] as { kind: string }).kind).toBe('untranslated')
  })
  it('keeps whitespace inside single, curly and curly-single quotes too, and leaves an apostrophe alone', () => {
    for (const [a, b] of [
      ["Type 'a b' into the field.", "Type 'a  b' into the field."],
      ['Type \u201ca b\u201d into the field.', 'Type \u201ca  b\u201d into the field.'],
      ['Type \u2018a b\u2019 into the field.', 'Type \u2018a  b\u2019 into the field.'],
      ['Type "it\'s  here" into the field.', 'Type "it\'s here" into the field.'],
    ] as const)
      expect(sentenceHash(a)).not.toBe(sentenceHash(b))
    // An apostrophe opens nothing: the spaces around it are still collapsed.
    expect(sentenceHash("The user's   list")).toBe(sentenceHash("The user's list"))
    expect(sentenceHash("The users'   list shows 'a  b'")).toBe(sentenceHash("The users' list  shows 'a  b'"))
    expect(normalSentence("Type  'a  b'   then   'c'")).toBe("Type 'a  b' then 'c'")
    // A curly apostrophe inside a curly-single span does not close it: what follows is still quoted text.
    expect(sentenceHash('Type \u2018don\u2019t panic\u2019 into the field.')).not.toBe(
      sentenceHash('Type \u2018don\u2019t  panic\u2019 into the field.'),
    )
    expect(normalSentence('Type  \u2018don\u2019t  panic\u2019   now')).toBe('Type \u2018don\u2019t  panic\u2019 now')
    // A curly opener after a word is an apostrophe too.
    expect(normalSentence('it said x\u2018y   z')).toBe('it said x\u2018y z')
    // A curly opener after a word is an apostrophe: it opens no span.
    expect(normalSentence('it said x\u2018y   z')).toBe('it said x\u2018y z')
    // Markdown backticks quote a literal, and an escaped quote does not close a span.
    expect(sentenceHash('Type `a b` into the search field.')).not.toBe(
      sentenceHash('Type `a  b` into the search field.'),
    )
    expect(sentenceHash('Type "say \\"a b\\"" now.')).not.toBe(sentenceHash('Type "say \\"a  b\\"" now.'))
    // A double-backtick span is one span, and escaped quotes mark quoted text too.
    expect(sentenceHash('Type ``a b`` into the search field.')).not.toBe(
      sentenceHash('Type ``a  b`` into the search field.'),
    )
    expect(sentenceHash('Type \\"a b\\" into the field.')).not.toBe(sentenceHash('Type \\"a  b\\" into the field.'))
    // Nested escaped quotes: the inner triple-backslash quote does not close the outer one.
    const nested = (inner: string) => String.raw`Type \"say \\\"${inner}\\\"\" into the search field.`
    expect(sentenceHash(nested('a b'))).not.toBe(sentenceHash(nested('a  b')))
    expect(normalSentence(nested('a  b'))).toBe(nested('a  b'))
    const one = sentences(`## a\n- ${nested('a b')}`)
    const entries = [entry(nested('a b'), 'do: type "say a b" into the search field')]
    expect(untranslatedOf(one, entries)).toEqual([])
    const edited = sentences(`## a\n- ${nested('a  b')}`)
    expect(untranslatedOf(edited, entries).map((m) => m.sentence)).toEqual([nested('a  b')])
    expect((resolve(edited, entries)[0]!.steps[0] as { kind: string }).kind).toBe('untranslated')
    // A backticked literal edited from one space to two is another sentence too.
    const tick = (s: string) => `Type \`${s}\` into the search field.`
    const ticked = [entry(tick('a b'), 'do: type "a b" into the search field')]
    const tickEdited = sentences(`## a\n- ${tick('a  b')}`)
    expect(untranslatedOf(tickEdited, ticked).map((m) => m.sentence)).toEqual([tick('a  b')])
    expect((resolve(tickEdited, ticked)[0]!.steps[0] as { kind: string }).kind).toBe('untranslated')
    // An open quote keeps the rest as written.
    expect(normalSentence('Type  "a  b   c')).toBe('Type "a  b   c')
  })
})

describe('the steps file', () => {
  it('sits beside the cases, round-trips, and says why it is unreadable', () => {
    expect(stepsPathOf('tickets/7/cases.md')).toBe('tickets/7/cases.steps.json')
    const entries = [entry('open it', 'do: open /x')]
    expect(readSteps(writeSteps(entries))).toEqual({ ok: true, entries })
    expect(readSteps(null)).toEqual({ ok: true, entries: [] })
    expect(readSteps('{')).toMatchObject({ ok: false })
    expect(readSteps('[{"hash":1}]')).toMatchObject({ ok: false })
  })
})

describe('resolve', () => {
  const uc = sentences('## a\n- open the board\n- the Upcoming line does not say Overdue')
  it('turns an entry into its step, and a sentence with none into an untranslated step', () => {
    const steps = resolve(uc, [entry('open the board', 'do: open /board')])[0]!.steps
    expect(steps[0]).toMatchObject({ kind: 'open', path: '/board', sentence: 'open the board' })
    expect(steps[1]).toEqual({ kind: 'untranslated', line: 3, sentence: 'the Upcoming line does not say Overdue' })
  })
  it('an entry that does not parse is untranslated, with the parser’s reason', () => {
    const steps = resolve(uc, [entry('open the board', 'do: open /board at 50')])[0]!.steps
    expect(steps[0]).toMatchObject({ kind: 'untranslated' })
    expect((steps[0] as { why?: string }).why).toMatch(/open/)
  })
})

describe('readTranslation', () => {
  const lines = new Set([2, 3])
  it('refuses a yes/no comparison written the model-compares way', () => {
    const r = readTranslation(
      {
        refused: [],
        steps: [{ line: 2, step: 'check: the line of "Upcoming Copy" contains the word "Overdue" = "no"' }],
      },
      lines,
      [2],
    )
    expect(r?.steps).toEqual([])
    expect(r?.refused[0]?.line).toBe(2)
  })
  it('keeps a yes/no expected value where the sentence quotes that word as the page text', () => {
    const step = 'check: the confirmation button = "Yes"'
    const at = new Map([[2, 'The confirmation button says "Yes".']])
    expect(readTranslation({ refused: [], steps: [{ line: 2, step }] }, lines, [2], at)?.steps).toEqual([
      { line: 2, step },
    ])
    // The model-compares form stays refused: the sentence never quotes "no".
    const bad = 'check: the line of "Upcoming Copy" contains the word "Overdue" = "no"'
    const said = new Map([[2, 'The line of "Upcoming Copy" does not say "Overdue".']])
    expect(readTranslation({ refused: [], steps: [{ line: 2, step: bad }] }, lines, [2], said)?.steps).toEqual([])
  })
  it('keeps a yes/no expected value where the sentence says that word as a label, and refuses prose', () => {
    const step = 'check: the confirmation button = "Yes"'
    const plain = new Map([[2, 'The confirmation button says Yes.']])
    expect(readTranslation({ refused: [], steps: [{ line: 2, step }] }, lines, [2], plain)?.steps).toEqual([
      { line: 2, step },
    ])
    const single = new Map([[2, "The confirmation button says 'Yes'."]])
    expect(readTranslation({ refused: [], steps: [{ line: 2, step }] }, lines, [2], single)?.steps).toHaveLength(1)
    // `no` in running prose and a sentence that never says the word stay refused.
    const no = 'check: the error banner = "no"'
    for (const said of ['There is no error banner.', 'No error banner is shown.', 'The error banner is not shown.'])
      expect(
        readTranslation({ refused: [], steps: [{ line: 2, step: no }] }, lines, [2], new Map([[2, said]]))?.steps,
      ).toEqual([])
    expect(
      readTranslation({ refused: [], steps: [{ line: 2, step }] }, lines, [2], new Map([[2, 'The button is on.']]))
        ?.steps,
    ).toEqual([])
  })
  it('keeps a does not contain translation', () => {
    const step = 'check: the line of "Upcoming Copy" does not contain "Overdue"'
    expect(readTranslation({ refused: [], steps: [{ line: 2, step }] }, lines, [2])?.steps).toEqual([{ line: 2, step }])
  })
  it('refuses a line it did not answer, and an unparsable one, and rejects a line that is not a step', () => {
    const r = readTranslation({ refused: [], steps: [{ line: 3, step: 'check: x' }] }, lines, [2, 3])
    expect(r?.refused.map((x) => x.line)).toEqual([2, 3])
    // A line nobody asked about is ignored; the requested one is refused for having no answer.
    expect(readTranslation({ refused: [], steps: [{ line: 9, step: 'do: x' }] }, lines, [2])).toEqual({
      refused: [{ line: 2, why: 'no translation was given' }],
      steps: [],
    })
    // A line given both a step and a refusal is refused, keeping the model's why.
    expect(
      readTranslation({ refused: [{ line: 2, why: 'w' }], steps: [{ line: 2, step: 'do: x' }] }, lines, [2]),
    ).toEqual({ refused: [{ line: 2, why: 'w' }], steps: [] })
  })
})

const okStash: Stash = () => Effect.succeed({ source: 's.png', path: '/r/s.png' })
const SNAP = '- line "Due next week" [ref=e1]'

function runResolved(cases: string, entries: StepEntry[], answers: ModelAnswer[]) {
  const prompts: string[] = []
  const written: UseCaseOutcome[] = []
  const model: Model = {
    ask: (q) => {
      prompts.push(q.prompt)
      return Effect.succeed(answers.shift() ?? { answer: null, costUsd: null, failure: 'none' })
    },
  }
  const page: Page = {
    goto: () => Effect.succeed({ note: null, status: null }),
    setViewport: () => Effect.void,
    snapshot: () => Effect.succeed(SNAP),
    url: () => 'http://x/b',
    text: () => Effect.succeed(''),
    shown: () => Effect.succeed({ text: 'Due next week', href: '', state: false, aria: {} }),
    seen: () => Effect.succeed({ left: 0, top: 0, right: 10, bottom: 10 }),
    window: () => Effect.succeed({ width: 1280, height: 720 }),
    act: () => Effect.succeed(null),
    screenshot: () => Effect.succeed(new Uint8Array([1])),
    picture: (targets) =>
      Effect.succeed({
        png: new Uint8Array([7]),
        width: 1280,
        height: 720,
        window: { left: 0, top: 0, right: 1280, bottom: 720 },
        boxes: targets.map(() => ({ left: 0, top: 0, right: 10, bottom: 10 })),
      }),
    unstyled: () => Effect.succeed(null),
    addCookies: () => Effect.void,
  }
  const browser: Browser = {
    useCase: (_n, body) =>
      body(page).pipe(Effect.map((value) => ({ value, trace: new Uint8Array([9]), traceError: null }))),
  }
  return Effect.runPromise(
    runCases(resolve(sentences(cases), entries), {
      browser,
      model,
      spent: () => Effect.void,
      stash: okStash,
      write: (r: UseCaseOutcome) => Effect.sync(() => void written.push(r)),
      base: 'http://x',
      signal: new AbortController().signal,
      runStamp: 't',
    }),
  ).then((summary) => ({ summary, prompts, written }))
}

describe('the run-time prompt for a compared value', () => {
  it('holds the entry’s description and neither the sentence nor the expected value', async () => {
    const sentence = 'the line of Upcoming Copy does not say ZQX'
    const e = entry(sentence, 'check: the line of "Upcoming Copy" does not contain "QQV"')
    const r = await runResolved(
      `## a\n- ${sentence}`,
      [e],
      [{ answer: { found: true, value: 'Due next week', ref: 'e1', reason: '' }, costUsd: 0, failure: null }],
    )
    expect(r.prompts).toHaveLength(1)
    expect(r.prompts[0]).toContain('the line of "Upcoming Copy"')
    expect(r.prompts[0]).not.toContain('ZQX')
    expect(r.prompts[0]).not.toContain('QQV')
    expect(r.summary.results[0]!.status).toBe('passed')
    expect(r.summary.results[0]!.steps[0]!.name).toBe(sentence)
  })
  it('a does not contain check whose element is not found fails; it does not take the count = 0 exemption', async () => {
    const e = entry('no overdue', 'check: the line of "X" does not contain "Overdue"')
    const r = await runResolved(
      '## a\n- no overdue',
      [e],
      [
        { answer: { found: false, value: '', ref: null, reason: 'no such line' }, costUsd: 0, failure: null },
        { answer: { found: false, value: '', ref: null, reason: 'no such line' }, costUsd: 0, failure: null },
      ],
    )
    expect(r.summary.results[0]!.steps[0]!.status).toBe('failed')
    expect(r.summary.results[0]!.steps[0]!.message).toMatch(/not found/)
  })
})

describe('a sentence with no entry at run time', () => {
  it('fails its step naming the sentence, ends the use case, and asks no model', async () => {
    const r = await runResolved('## a\n- open the board\n- the line is muted', [], [])
    const steps = r.summary.results[0]!.steps
    expect(steps[0]!.status).toBe('failed')
    expect(steps[0]!.message).toContain('open the board')
    expect(steps[1]!.status).toBe('skipped')
    expect(r.prompts).toEqual([])
  })
})

describe('translateMissing', () => {
  it('translates once, and the next read of the file finds every entry', async () => {
    const text = '## a\n- open the board\n- the Upcoming line does not say Overdue\n'
    const uc = sentences(text)
    let calls = 0
    const model: Model = {
      ask: () => {
        calls++
        return Effect.succeed({
          answer: {
            refused: [],
            steps: [
              { line: 2, step: 'do: open /board' },
              { line: 3, step: 'check: the line of "Upcoming Copy" does not contain "Overdue"' },
            ],
          },
          costUsd: 0.01,
          failure: null,
        })
      },
    }
    const deps = { model, modelName: 'haiku', signal: new AbortController().signal }
    let file: string | null = null
    const once = async () => {
      const read = readSteps(file)
      if (!read.ok) throw new Error('unreadable')
      const done = await Effect.runPromise(translateMissing(deps, text, uc, read.entries))
      if (done.calls > 0) file = writeSteps(done.entries)
      return done
    }
    const first = await once()
    expect(first.calls).toBe(1)
    expect(first.entries).toHaveLength(2)
    const second = await once()
    expect(second.calls).toBe(0)
    expect(calls).toBe(1)
    const read = readSteps(file)
    expect(read.ok && untranslatedOf(uc, read.entries)).toEqual([])
  })
  it('a refusal leaves no entry, so that sentence stays untranslated', async () => {
    const text = '## a\n- email the owner\n'
    const uc = sentences(text)
    const model: Model = {
      ask: () =>
        Effect.succeed({
          answer: { refused: [{ line: 2, why: 'off the page' }], steps: [] },
          costUsd: 0,
          failure: null,
        }),
    }
    const done = await Effect.runPromise(
      translateMissing({ model, modelName: 'haiku', signal: new AbortController().signal }, text, uc, []),
    )
    expect(done.entries).toEqual([])
    expect(done.refused).toEqual([{ line: 2, sentence: 'email the owner', why: 'off the page' }])
  })
})

describe('settleWriteBack', () => {
  const uc = sentences('## a\n- open the board\n- the line says Overdue\n')
  const open = entry('open the board', 'do: open /board')
  const line = entry('the line says Overdue', 'check: the line of "X" contains "Overdue"')

  it('keeps what a person corrected while the run waited, and adds what the run translated', () => {
    const corrected = { ...open, step: 'do: open /board at 800×600' }
    const out = settleWriteBack(uc, [open], [corrected], [open, line])
    expect(out).toEqual([corrected, line])
  })
  it('repairs an entry in place though the count does not change', () => {
    const bad = { ...line, step: 'do: open /board at 50' }
    const out = settleWriteBack(uc, [open, bad], [open, bad], [open, line])
    expect(out).toEqual([open, line])
  })
  it('lays an addition over the file as it is now, and writes nothing when there is none', () => {
    const theirs = entry('something they wrote', 'do: open /x')
    expect(settleWriteBack(uc, [open], [open, theirs], [open, line])).toEqual([open, line, theirs])
    expect(settleWriteBack(uc, [open], [open, theirs], [open])).toEqual([open, theirs])
  })
  it('lets a person’s entry for the same new sentence stand', () => {
    const theirs = { ...line, step: 'check: the line of "Y" contains "Overdue"' }
    expect(settleWriteBack(uc, [open], [open, theirs], [open, line])).toEqual([open, theirs])
  })
})

describe('currentEntries', () => {
  it('leaves out an entry whose sentence is no longer in the cases, and orders by the cases', () => {
    const a = entry('The line says A.', 'check: the line contains "A"')
    const b = entry('The line says B.', 'check: the line contains "B"')
    const text = JSON.stringify([a, b])
    expect(currentEntries('## u\n- The line says B.\n', text)).toEqual([b])
    expect(currentEntries('## u\n- The line says B.\n- The line says A.\n', text)).toEqual([b, a])
    expect(currentEntries('## u\n- The line says B.\n', 'not json')).toBeNull()
  })
})

describe('the actions the agents are told', () => {
  const doLine = (text: string) => text.split('\n').find((l) => l.includes('`do: <instruction>`')) ?? ''
  for (const [name, text] of [
    ['STEP_TABLE', STEP_TABLE],
    ['RULES', RULES],
  ] as const) {
    it(`${name}'s do: line lists exactly the schema's actions, and refuses an upload by name`, () => {
      const line = doLine(text)
      const actions = (ACT_SCHEMA['properties'] as { action: { enum: string[] } }).action.enum
      expect(actions).toEqual([...PAGE_ACTIONS])
      for (const a of PAGE_ACTIONS) expect(line).toContain(ACTION_WORDS[a])
      // Exact, not inclusion: the list sits between its lead-in and the one fixed tail, so an extra action fails here.
      const list = PAGE_ACTIONS.map((a) => ACTION_WORDS[a]).join(', ')
      const escaped = list.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      expect(line).toMatch(new RegExp(`(such as |\\()${escaped}(, or |, )choosing an option[.)]`))
      expect(line.split(list)).toHaveLength(2)
      expect(line).toContain(UPLOAD_REFUSAL)
      expect(line).not.toMatch(/not (a )?(key|hover|scroll|second tab)/i)
    })
  }
})

describe('the translation rules', () => {
  it('say a checkbox or radio button is read as checked or not checked', () => {
    expect(RULES).toContain('`checked` or `not checked`')
  })
  it('name the state words, and the form check accepts them quoted or not (#1984)', () => {
    for (const w of ['selected', 'not selected', 'pressed', 'not pressed', 'expanded', 'collapsed']) {
      expect(RULES).toContain(`\`${w}\``)
      expect(parseStep(1, 'check', `the chip = ${w}`)).toMatchObject({ step: { expected: w } })
    }
    expect(parseStep(1, 'check', 'the chip = "Selected"')).toMatchObject({
      step: { expected: 'Selected', quoted: true },
    })
    expect(parseStep(1, 'check', 'the chip = selected')).not.toHaveProperty('step.quoted')
  })
})

describe('a sentence that says several things (#1834)', () => {
  const SPLIT = 'the line is not red and does not say Overdue'
  const cases = `## a\n- open the board\n- ${SPLIT}`
  const parts = ['look: is the line not red?', 'check: the line of "X" does not contain "Overdue"']
  const split = (): StepEntry => ({ hash: sentenceHash(SPLIT), sentence: SPLIT, steps: parts })

  it('readTranslation keeps several steps for one line, in order, and does not return null', () => {
    const answer = {
      refused: [],
      steps: [
        { line: 3, step: parts[0] },
        { line: 3, step: parts[1] },
      ],
    }
    expect(readTranslation(answer, new Set([3]), [3])).toEqual({
      refused: [],
      steps: [
        { line: 3, step: parts[0] },
        { line: 3, step: parts[1] },
      ],
    })
  })

  it('refuses the whole line when one part is bad, naming the part', () => {
    const r = readTranslation(
      {
        refused: [],
        steps: [
          { line: 3, step: parts[1] },
          { line: 3, step: 'say: hi' },
        ],
      },
      new Set([3]),
      [3],
    )
    expect(r?.steps).toEqual([])
    expect(r?.refused).toEqual([{ line: 3, why: expect.stringMatching(/^part 2 of 2: /) }])
  })

  it('refuses an empty step and a line with both a step and a refusal, naming the line', () => {
    expect(readTranslation({ refused: [], steps: [{ line: 3, step: ' ' }] }, new Set([3]), [3])?.refused).toEqual([
      { line: 3, why: 'an empty translation' },
    ])
  })

  it('still returns null for an answer that is not the schema’s shape', () => {
    expect(readTranslation('x', new Set([3]), [3])).toBeNull()
    expect(readTranslation({ refused: [], steps: [{ line: '3', step: 'do: x' }] }, new Set([3]), [3])).toBeNull()
    expect(readTranslation({ refused: [], steps: [{ line: 3, step: 'do: x', more: 1 }] }, new Set([3]), [3])).toBeNull()
  })

  it('round-trips through writeSteps and readSteps, and a one-step entry keeps its old shape byte for byte', () => {
    const one = entry('open the board', 'do: open /board')
    const text = writeSteps([one, split()])
    expect(text).toBe(
      `${JSON.stringify([one, { hash: sentenceHash(SPLIT), sentence: SPLIT, steps: parts }], null, 2)}\n`,
    )
    expect(readSteps(text)).toEqual({ ok: true, entries: [one, split()] })
    expect(writeSteps([one])).toBe(`${JSON.stringify([one], null, 2)}\n`)
    expect(text).not.toContain('\\n')
  })

  it('a split entry has no string step, so the old reader’s rule refuses it', () => {
    const [e] = JSON.parse(writeSteps([split()])) as Record<string, unknown>[]
    expect(typeof e!.step).not.toBe('string')
  })

  it('readSteps refuses an entry with both shapes, an empty list, or a non-string part; steps: [x] is one step', () => {
    const h = { hash: 'h', sentence: 's' }
    expect(readSteps(JSON.stringify([{ ...h, step: 'do: x', steps: ['do: x'] }]))).toMatchObject({ ok: false })
    expect(readSteps(JSON.stringify([{ ...h, steps: [] }]))).toMatchObject({ ok: false })
    expect(readSteps(JSON.stringify([{ ...h, steps: ['do: x', 1] }]))).toMatchObject({ ok: false })
    expect(readSteps(JSON.stringify([{ ...h, steps: ['do: open /x'] }]))).toEqual({
      ok: true,
      entries: [{ ...h, steps: ['do: open /x'] }],
    })
  })

  it('resolve expands it into one runnable step per part, each knowing its part', () => {
    const steps = resolve(sentences(cases), [entry('open the board', 'do: open /board'), split()])[0]!.steps
    expect(steps).toHaveLength(3)
    expect(steps[1]).toMatchObject({ kind: 'look', sentence: SPLIT, part: { index: 1, of: 2 } })
    expect(steps[2]).toMatchObject({ kind: 'check', op: 'does not contain', part: { index: 2, of: 2 } })
    expect(stepName(steps[1]!)).not.toBe(stepName(steps[2]!))
    expect(stepName(steps[2]!)).toBe(`${SPLIT} — part 2 of 2: ${parts[1]}`)
  })

  it('an unparsable part makes the whole sentence untranslated, naming the part', () => {
    const bad: StepEntry = { ...split(), steps: [parts[0]!, 'check: no operator here'] }
    const steps = resolve(sentences(cases), [bad])[0]!.steps
    expect(steps[1]).toMatchObject({ kind: 'untranslated', sentence: SPLIT })
    expect((steps[1] as { why?: string }).why).toMatch(/^part 2 of 2: /)
    expect(untranslatedOf(sentences(cases), [bad]).map((u) => u.sentence)).toContain(SPLIT)
  })

  it('sameEntry compares the list, and steps: [x] equals step: x', () => {
    const h = { hash: 'h', sentence: 's' }
    expect(sameEntry({ ...h, steps: ['do: x'] }, { ...h, step: 'do: x' })).toBe(true)
    expect(sameEntry(split(), { ...split(), steps: [parts[1]!, parts[0]!] })).toBe(false)
    expect(sameEntry(split(), { ...split(), steps: [parts[0]!] })).toBe(false)
  })

  it('entriesOf groups the parts of a line into one entry, and writes one part as the old shape', () => {
    const at = new Map([
      [3, SPLIT],
      [2, 'open the board'],
    ])
    const read = readTranslation(
      {
        refused: [],
        steps: [
          { line: 2, step: 'do: open /board' },
          { line: 3, step: parts[0] },
          { line: 3, step: parts[1] },
        ],
      },
      new Set([2, 3]),
      [2, 3],
      at,
    )!
    expect(entriesOf(read, at)).toEqual([entry('open the board', 'do: open /board'), split()])
  })

  it('translateMissing writes a split sentence as one entry with its parts', async () => {
    const model: Model = {
      ask: () =>
        Effect.succeed({
          answer: {
            refused: [],
            steps: [
              { line: 2, step: 'do: open /board' },
              { line: 3, step: parts[0] },
              { line: 3, step: parts[1] },
            ],
          },
          costUsd: 0.01,
          failure: null,
        }),
    }
    const out = await Effect.runPromise(
      translateMissing({ model, modelName: 'm', signal: new AbortController().signal }, cases, sentences(cases), []),
    )
    expect(out.entries).toEqual([entry('open the board', 'do: open /board'), split()])
    expect(out.refused).toEqual([])
  })

  it('RULES tells the model to split on "and", repeat the line, and write a negation as does not contain or !=', () => {
    expect(RULES).toContain('"and"')
    expect(RULES).toContain('same `line`')
    expect(RULES).toContain('!=')
    expect(RULES).toContain('does not contain')
    expect(RULES).toContain('Never split a `look:`')
  })
})

describe('!= (#1834)', () => {
  it('compare passes on different text and fails on equal text', () => {
    expect(compare('!=', 'Due next week', 'Overdue')).toBe(true)
    expect(compare('!=', 'Overdue', 'Overdue')).toBe(false)
    expect(compare('!=', '  Over   due ', 'Over due')).toBe(false)
  })

  it('a check and a style check parse with !=, and an expected value holding = is the value', () => {
    expect(parseStep(1, 'check', 'the badge != "Overdue"')).toEqual({
      step: { kind: 'check', line: 1, description: 'the badge', op: '!=', expected: 'Overdue', quoted: true },
    })
    expect(parseStep(1, 'check', 'the field != "a = b"')).toMatchObject({
      step: { op: '!=', expected: 'a = b' },
    })
    expect(parseStep(1, 'check', 'style color of the badge != "red"')).toMatchObject({
      step: { kind: 'style', property: 'color', description: 'the badge', expected: 'red', op: '!=' },
    })
    expect(parseStep(1, 'check', 'style color of the badge = "red"')).toMatchObject({
      step: { kind: 'style', expected: 'red' },
    })
    expect(parseStep(1, 'check', 'style color of the badge contains "red"')).toHaveProperty('reason')
  })
})

describe('tickets/1821 UC4 entries', () => {
  const cases: [string, string][] = [
    ['Open /.', 'do: open /'],
    ['do: Type "report" into the search field.', 'do: type "report" into the search field'],
    ['do: Press ControlOrMeta+Enter in the search field.', 'do: press ControlOrMeta+Enter in the search field'],
    ['Check that the address of this tab contains "/report".', 'check: the address of this tab contains "/report"'],
  ]
  for (const [sentence, step] of cases) {
    it(`reads the step for ${sentence}`, () => {
      expect(entryStep({ hash: sentenceHash(sentence), sentence, step }, 1)).toHaveProperty('steps')
    })
  }
})

describe('the writing rules (#1880)', () => {
  it('the form check names the three refusals, each with what to write, and allows count = 0', () => {
    expect(FORM_RULES).toMatch(/names nothing a reader could find on the page/)
    expect(FORM_RULES).toMatch(/name the element by its label or heading, quoted/)
    expect(FORM_RULES).toMatch(/two subjects or two expected values/)
    expect(FORM_RULES).toMatch(/write each as its own\s+sentence, with its own quoted value/)
    expect(FORM_RULES).toMatch(/negative[^]*positive sentence/)
    expect(FORM_RULES).toMatch(/count = 0`, which is allowed/)
  })

  it('the case writing rules say the expected value is copied from the ticket', () => {
    expect(CASE_WRITING_RULES).toMatch(/word for word/)
    expect(CASE_WRITING_RULES).toMatch(/waiting on you/)
  })
})

describe('unanchoredNegatives (#1880)', () => {
  const open = (line: number): Step => ({ kind: 'open', line, path: '/p' })
  const check = (
    line: number,
    op: 'contains' | 'does not contain' | '=' | '!=' | 'count =',
    expected: string,
  ): Step => ({
    kind: 'check',
    line,
    description: 'the page',
    op,
    expected,
  })
  const kase = (...steps: Step[]): UseCase => ({ name: 'UC', line: 1, steps })

  it('refuses a negative first in a case', () => {
    expect(unanchoredNegatives([kase(check(2, 'does not contain', 'x'))]).map((r) => r.line)).toEqual([2])
  })
  it('passes a negative after a positive check', () => {
    expect(unanchoredNegatives([kase(open(2), check(3, 'contains', 'x'), check(4, 'does not contain', 'y'))])).toEqual(
      [],
    )
  })
  it('refuses a negative after a positive check and a later open, naming the open', () => {
    const r = unanchoredNegatives([kase(open(2), check(3, 'contains', 'x'), open(4), check(5, '!=', 'y'))])
    expect(r.map((x) => x.line)).toEqual([5])
    expect(r[0]!.why).toMatch(/line 4/)
  })
  it('does not take an anchor from the previous case', () => {
    const r = unanchoredNegatives([
      kase(open(2), check(3, 'contains', 'x')),
      kase(open(5), check(6, 'does not contain', 'y')),
    ])
    expect(r.map((x) => x.line)).toEqual([6])
  })
  it('passes count = 0 alone, which neither anchors nor needs one', () => {
    expect(unanchoredNegatives([kase(open(2), check(3, 'count =', '0'))])).toEqual([])
    expect(
      unanchoredNegatives([kase(open(2), check(3, 'count =', '0'), check(4, 'does not contain', 'y'))]).length,
    ).toBe(1)
  })
  it('counts a positive style check as an anchor, a look or a negative style not', () => {
    const style = (line: number, op?: '=' | '!='): Step => ({
      kind: 'style',
      line,
      property: 'opacity',
      description: 'the "Saved" badge',
      expected: '1',
      ...(op ? { op } : {}),
    })
    const neg = check(4, 'does not contain', 'Error')
    expect(unanchoredNegatives([kase(open(2), style(3), neg)])).toEqual([])
    expect(unanchoredNegatives([kase(open(2), style(3, '='), neg)])).toEqual([])
    expect(unanchoredNegatives([kase(open(2), style(3, '!='), neg)]).map((r) => r.line)).toEqual([4])
    expect(
      unanchoredNegatives([kase(open(2), { kind: 'look', line: 3, question: 'q' } as Step, neg)]).map((r) => r.line),
    ).toEqual([4])
  })
  it('counts an untranslated line before a negative as an anchor', () => {
    expect(
      unanchoredNegatives([
        kase(open(2), { kind: 'untranslated', line: 3, sentence: 's' }, check(4, 'does not contain', 'y')),
      ]),
    ).toEqual([])
  })
})

describe('a position is never read as text (#1985)', () => {
  const lines = new Set([2])
  const read = (step: string) => readTranslation({ refused: [], steps: [{ line: 2, step }] }, lines, [2])
  it.each([
    "check: the left edge of the ticket's title = the left edge of the logo in the bar",
    'check: the content sits 16 pixels from the left edge and 16 pixels from the right edge of the window = "yes"',
    'check: the horizontal rules under the ticket title and its facts (computed bottom borders) count = 1',
    'check: the title is 16px from the logo = "x"',
    'check: the margin of the title = "x"',
  ])('refuses %s', (step) => {
    const r = read(step)
    expect(r?.steps).toEqual([])
    expect(r?.refused[0]?.why).toMatch(/check: align/)
  })
  it('accepts a line of text and the two place forms', () => {
    for (const step of [
      'check: the line of "Upcoming Copy" does not contain "Overdue"',
      'check: the line of "Left edge" contains "x"',
      "check: align left of the ticket's title and the logo in the bar",
      'check: same space left and right of the content in the window',
    ]) {
      expect(read(step)?.steps).toEqual([{ line: 2, step }])
    }
  })
  it('refuses a look: that asks for a pixel amount', () => {
    expect(read('look: is the content 16 pixels from the edge?')?.steps).toEqual([])
    expect(read('look: does one line run under the title?')?.steps).toHaveLength(1)
  })
  it('says it in the prompts', () => {
    expect(CASE_WRITING_RULES).toMatch(/never a number of pixels/)
    expect(RULES).toMatch(/check: align left/)
    expect(RULES).not.toMatch(/colour, layout/)
  })
})
