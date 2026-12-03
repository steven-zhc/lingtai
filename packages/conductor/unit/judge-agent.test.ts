import { readFileSync } from 'node:fs'

import type { ActionFinding } from '@lingtai/actions'
/**
 * **An agent, paid for a judgement** — the prompt it is given and the reading of
 * what it says (`#277`).
 *
 * The two functions are pure and the cases are about the one property each has.
 * `judgePrompt` must carry **the set and no count**, which is `JudgeBrief`'s
 * safety property kept at the place the money is actually spent: a judge that
 * could see `rounds` could argue about it, and nothing anywhere would report a
 * fault. `chosenIn` must read an answer the way `parseFindings` does — a model
 * asked for JSON usually gives JSON, and the run where it does not must not
 * become a crash with no verdict.
 *
 * **What is deliberately not asserted is that the answer is on offer.** Holding
 * one to the set is `judged`'s in `attempt-steps.ts`, where the offer and the
 * ceilings are, and it is asserted there; a second copy of that rule here would
 * be the divergence the single reader exists to prevent.
 *
 * Unit, under `--project unit`: nothing here spawns anything or reads a file.
 */
import { TRIAGE_TEXT_MAX } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import type { Judging } from '../src/attempt-steps.ts'
import {
  causeIn,
  chosenIn,
  judgePrompt,
  judgePromptParts,
  reaskSection,
  unreadSentence,
  type Unread,
} from '../src/judge-agent.ts'

const BLOCKER: ActionFinding = {
  file: 'packages/conductor/src/conduct.ts',
  line: 1761,
  claim: 'the judge is asked before the worktree exists',
  failureScenario: 'a refusal at `admit` reaches the router and `cutTree()` throws',
  severity: 'blocker',
}

const ARRIVED_RED: Judging = {
  when: 'red',
  offering: ['waiting', 'claim', 'implement'],
  findings: [BLOCKER],
  evidence: '1 blocker, 0 major, 2 minor',
  questions: [],
}

const ARRIVED: Judging = {
  when: 'findings',
  offering: ['waiting', 'claim', 'implement'],
  findings: [BLOCKER],
  evidence: '1 blocker, 0 major, 2 minor',
  questions: [],
}

describe('what a runtime judge is asked', () => {
  /**
   * **The set, and no count** — the negative half of `JudgeBrief` asserted where
   * it is serialized to a model rather than only where the object is built.
   *
   * `Judging` carries no ceiling, so there is nothing here for a prompt to leak;
   * this is the case that fails the day somebody adds one *for context*, which is
   * how it would be added. A judge cannot widen what it cannot see.
   */
  it('carries the offered steps and not one ceiling', () => {
    const prompt = judgePrompt(ARRIVED_RED)

    for (const to of ARRIVED_RED.offering) expect(prompt, to).toContain(`\`${to}\``)
    // The words that name a ceiling, none of which a judge may be told. *Another
    // round* is in it and is not one of them: it is what `implement` **means**,
    // where `rounds` is how many of them are left — and the second is the one a
    // judge could argue with.
    for (const ceiling of ['rounds', 'restarts', 'spent', 'limit', 'budget']) {
      expect(prompt, ceiling).not.toContain(ceiling)
    }
    // And nothing that is not on offer is named as a thing to ask for.
    expect(prompt).not.toContain('`build`')
  })

  /** The findings verbatim, and the direction, which is what it is judging. */
  it('shows the findings and what the step printed', () => {
    const prompt = judgePrompt(ARRIVED)

    expect(prompt).toContain(BLOCKER.claim)
    expect(prompt).toContain(BLOCKER.failureScenario)
    expect(prompt).toContain(`${BLOCKER.file}:${BLOCKER.line}`)
    expect(prompt).toContain(ARRIVED.evidence)
    expect(prompt).toContain('`findings`')
    // The question, and it is `#223`'s distinction rather than *is this good*.
    expect(prompt).toContain('whether the lines are wrong or the approach is')
  })

  /**
   * **A direction with no findings is the ordinary case for four of the five**,
   * and the prompt says so rather than rendering an empty list a model then
   * reasons about.
   */
  it('says so where there are no findings and nothing was printed', () => {
    const prompt = judgePrompt({ ...ARRIVED, when: 'red', findings: [], evidence: '  ' })

    expect(prompt).toContain('raised no findings')
    expect(prompt).toContain('printed nothing')
    // No empty block where the output would have been, and no heading over it.
    expect(prompt).not.toContain('What the step printed')
  })
})

describe('what it answered', () => {
  const OFFER = ['implement', 'claim', 'waiting'] as const
  /** The ordinary case: one fenced object, and the reason travels with it. */
  it('reads a fenced answer', () => {
    expect(chosenIn('Having read them:\n\n```json\n{"next": "claim", "why": "the seam is wrong"}\n```', OFFER)).toEqual(
      {
        next: 'claim',
        why: 'the seam is wrong',
      },
    )
  })

  /**
   * **Where the answer starts is not the first brace in it** (`#272`, and
   * `parseFindings`' own case). A judge that quotes the code it is judging writes
   * braces in its prose, and the more precisely it quotes the likelier that is —
   * so every brace is a candidate, tried last first, because the object is what
   * the answer *ends* in.
   */
  it('reads an answer after prose that quotes a brace', () => {
    const said =
      'The finding cites `StepPassed` = `{ending:"passed"}`, which is right.\n\n' +
      '{"next": "implement", "why": "two lines, and the shape is right"}'

    expect(chosenIn(said, OFFER)).toEqual({ next: 'implement', why: 'two lines, and the shape is right' })
  })

  /**
   * **A destination the offer did not contain comes back, and is not dropped.**
   *
   * This is the one place being permissive is the safe thing: the refusal a
   * person reads names what the judge asked for and which ceiling refused it
   * (`judged`, `becauseSpent`), and a null here would put *the judge said
   * nothing* on the card for a judge that said `implement` with the rounds spent
   * — sending somebody to look for a broken model instead of a number they can
   * raise.
   */
  it('returns a destination that was not on offer as refused, so the refusal can name it', () => {
    expect(chosenIn('{"next": "merge", "why": "just land it"}', OFFER)).toEqual({
      refused: 'merge',
      why: 'just land it',
    })
  })

  /** #1672: `structured` is read before, and instead of, the text. */
  it('reads structured in the offer though the text is broken', () => {
    expect(chosenIn('not json', OFFER, { next: 'claim', why: 'the seam' })).toEqual({ next: 'claim', why: 'the seam' })
  })

  it('refuses a structured next outside the offer', () => {
    expect(chosenIn(null, OFFER, { next: 'merge', why: 'land it' })).toEqual({ refused: 'merge', why: 'land it' })
  })

  it('does not fall back to the text when structured fails the parse', () => {
    expect(chosenIn('{"next": "claim", "why": "ok"}', OFFER, { nope: 1 })).toMatchObject({
      unreadable: { kind: 'shape' },
    })
  })

  /** `JudgeRoute` is strict: an extra key is not read. Do not "fix" this with `.passthrough()`. */
  it('does not read an answer with an extra key', () => {
    expect(chosenIn('{"next": "implement", "why": "x", "confidence": "high"}', OFFER)).toMatchObject({
      unreadable: { kind: 'shape' },
    })
  })

  it('fills a blank structured why', () => {
    expect(chosenIn(null, OFFER, { next: 'waiting', why: '' })).toEqual({ next: 'waiting', why: 'it gave no reason' })
  })

  /**
   * **Null is *it judged nothing*, and it is not `waiting`.** A reviewer whose
   * answer will not parse has not reviewed (`agent-action.ts`); a judge whose
   * answer will not parse has not judged, and the caller says so in the words on
   * the card rather than filing it as a choice somebody made.
   */
  it('answers nothing for an answer that names no destination', () => {
    expect(chosenIn(null, OFFER)).toMatchObject({ unreadable: { kind: 'not-json' } })
    expect(chosenIn('', OFFER)).toMatchObject({ unreadable: { kind: 'not-json' } })
    expect(chosenIn('I think they should probably start over, honestly.', OFFER)).toMatchObject({
      unreadable: { kind: 'not-json' },
    })
    // A readable object naming something that is not a step at all.
    expect(chosenIn('{"next": "start-over", "why": "the approach"}', OFFER)).toMatchObject({
      unreadable: { kind: 'shape' },
    })
    // And a truncated answer parses at no position, which stays a refusal.
    expect(chosenIn('{"next": "claim", "why": "the sea', OFFER)).toMatchObject({ unreadable: { kind: 'not-json' } })
  })

  /** A choice with no reason is still a choice, and the card still gets a sentence. */
  it('keeps a destination whose reason is missing', () => {
    expect(chosenIn('{"next": "waiting"}', OFFER)).toEqual({ next: 'waiting', why: 'it gave no reason' })
    expect(chosenIn('{"next": "waiting", "why": "   "}', OFFER)).toEqual({
      next: 'waiting',
      why: 'it gave no reason',
    })
  })
})

describe('judgePromptParts (#928)', () => {
  const text = (parts: ReturnType<typeof judgePromptParts>) =>
    parts.map((part) => (typeof part === 'string' ? part : part.text)).join('')

  it('is judgePrompt byte for byte, with the printed output as the one step part', () => {
    const on = { ...ARRIVED, evidence: 'FAIL src/a.test.ts\n' }
    const parts = judgePromptParts(on)
    expect(text(parts)).toBe(judgePrompt(on))
    expect(parts.filter((part) => typeof part !== 'string')).toEqual([
      { text: 'FAIL src/a.test.ts\n', onStep: { field: 'evidence', trimmed: false } },
    ])
  })

  it('has no step part when the step printed nothing, and the cut text when it printed too much', () => {
    expect(judgePromptParts({ ...ARRIVED, evidence: '  ' }).every((part) => typeof part === 'string')).toBe(true)
    const long = judgePromptParts({ ...ARRIVED, evidence: 'x'.repeat(9_000) })
    expect(long.find((part) => typeof part !== 'string')).toMatchObject({ text: 'x'.repeat(8_000) })
  })
})

/**
 * A `findings` judge runs on every refusal; its prompt is fixed here as a literal so
 * that a per-reason prompt (#1198) cannot change it by a byte.
 */
describe('the findings prompt is fixed', () => {
  it('is byte-identical to what it was before the prompt had a row per reason', () => {
    expect(judgePrompt(ARRIVED_RED)).toBe(`# Which step is next

A pass over one ticket did not pass. You decide where it goes.

## What refused, and why

The reason the step gave is **\`red\`**.

The cold reviewer's findings, verbatim:

- **blocker** packages/conductor/src/conduct.ts:1761 — the judge is asked before the worktree exists
  _a refusal at \`admit\` reaches the router and \`cutTree()\` throws_

What the step printed:

\`\`\`
1 blocker, 0 major, 2 minor
\`\`\`

## The choices

These are the only destinations on offer. The list is the workflow's: it has
already counted what this pass may spend, so anything not on it is not a thing
you can ask for.

- \`waiting\` — stop the attempt and put this to a person, with your reasoning on the card
- \`claim\` — release the ticket and start over from the base, in a fresh worktree — for when the approach itself is wrong and patching these lines would be patching the wrong thing
- \`implement\` — another round in the worktree that is already cut, with what refused — for when the diff is the right approach and some of its lines are wrong

## What to weigh

The question is **whether the lines are wrong or the approach is**. Findings that
name specific lines, with failure scenarios an edit would answer, are the lines.
Findings that say the shape of the change is wrong — the wrong seam, the wrong
data structure, a rule in the wrong module — are the approach, and another round
patching those lines spends money to arrive back here.

Read only what is above. You have no worktree and nothing to run; this is a
judgement about what has already been said, not a fresh investigation.

## Answer

One JSON object, and nothing else that could be read as one:

\`\`\`json
{"next": "<one of the destinations above, spelled exactly>", "why": "<one or two sentences>"}
\`\`\`

\`next\` must be one of \`waiting\`, \`claim\`, \`implement\`. An answer
naming anything else is refused and the pass is held for a person; a refusal is final, so a destination you are unsure of is worth less than
\`waiting\` with your reason on it. An answer that cannot be read at all is asked for once more, with the reason.`)
  })
})

describe('a judge at findings answers a cause (0108 §6)', () => {
  it('asks for a cause, offers no destination and carries no count', () => {
    const prompt = judgePrompt({ ...ARRIVED, offering: ['waiting', 'claim', 'implement'] })
    for (const tag of ['FixableLines', 'WrongApproach', 'UndecidedQuestion']) expect(prompt).toContain(tag)
    expect(prompt).not.toContain('"next"')
    expect(prompt).not.toContain('## The choices')
    expect(prompt).not.toMatch(/[0-9]+ of [0-9]+/)
    for (const ceiling of ['rounds', 'restarts', 'spent', 'budget']) expect(prompt, ceiling).not.toContain(ceiling)
  })

  it('reads each cause a judge may answer, fenced or trailing', () => {
    const wrong = causeIn(
      '```json\n{"cause": {"_tag": "WrongApproach", "why": "wrong seam"}, "summary": "the seam"}\n```',
    )
    expect(wrong).toMatchObject({ cause: { _tag: 'WrongApproach' }, summary: 'the seam' })
    const fixable = causeIn('so: {"cause": {"_tag": "FixableLines", "fixes": []}, "summary": "two lines"}')
    expect(fixable).toMatchObject({ cause: { _tag: 'FixableLines' } })
    expect(
      causeIn(
        '{"cause":{"_tag":"FixableLines","fixes":[{"path":null,"line":null,"what":"add a test"}]},"summary":"s"}',
      ),
    ).toMatchObject({ cause: { _tag: 'FixableLines', fixes: [{ path: null, line: null, what: 'add a test' }] } })
    const asked = causeIn(
      '{"cause": {"_tag": "UndecidedQuestion", "questions": [{"id": "q", "text": "which?", "answers": [{"id": "a", "text": "A"}, {"id": "b", "text": "B"}], "recommended": "a"}]}, "summary": "s"}',
    )
    expect(asked === null ? null : 'cause' in asked ? asked.cause._tag : asked).toBe('UndecidedQuestion')
  })

  it('cuts prose over the bound, and does not read an identifier over it', () => {
    const wrong = causeIn(
      JSON.stringify({ cause: { _tag: 'WrongApproach', why: 'w'.repeat(1300) }, summary: 's'.repeat(1300) }),
    )
    if (wrong === null || !('cause' in wrong) || wrong.cause._tag !== 'WrongApproach') throw new Error('unread')
    expect(wrong.cause.why).toHaveLength(TRIAGE_TEXT_MAX)
    expect(wrong.cause.why.endsWith('…')).toBe(true)
    expect(wrong.summary).toHaveLength(TRIAGE_TEXT_MAX)
    const question = (id: string) =>
      JSON.stringify({
        cause: {
          _tag: 'UndecidedQuestion',
          questions: [
            {
              id,
              text: 'which?',
              answers: [
                { id: 'a', text: 'A' },
                { id: 'b', text: 'B' },
              ],
              recommended: 'a',
            },
          ],
        },
        summary: 's',
      })
    expect(causeIn(question('q'))).toMatchObject({ cause: { _tag: 'UndecidedQuestion' } })
    expect(causeIn(question('q'.repeat(TRIAGE_TEXT_MAX + 1)))).toMatchObject({ unreadable: { kind: 'shape' } })
  })

  it('does not read two causes that differ only past the bound as one', () => {
    const fix = (what: string) => ({ _tag: 'FixableLines', fixes: [{ path: 'a.ts', line: 1, what }] })
    const shared = 'w'.repeat(TRIAGE_TEXT_MAX)
    const text = [
      JSON.stringify({ cause: fix(`${shared} keep the check`), summary: 's' }),
      JSON.stringify({ cause: fix(`${shared} remove the check`), summary: 's' }),
    ].join('\n')
    expect(causeIn(text)).toMatchObject({ unreadable: { kind: 'not-one-answer' } })
  })

  it('tells the judge the bound', () => {
    expect(judgePrompt(ARRIVED)).toContain(`at most ${TRIAGE_TEXT_MAX} characters`)
  })

  it('names a cause a judge may not answer, and reads no destination as one', () => {
    expect(causeIn('{"cause": {"_tag": "SetupBroken", "what": "x", "repair": "y"}, "summary": "s"}')).toEqual({
      refused: 'SetupBroken',
    })
    expect(
      causeIn(
        '{"cause": {"_tag": "UndecidedQuestion", "questions": [{"id": "q", "text": "which?", "answers": [{"id": "a", "text": "A"}], "recommended": "a"}]}, "summary": "s"}',
      ),
    ).toMatchObject({ refused: expect.any(String) })
    expect(causeIn('{"next": "implement", "why": "lines"}')).toMatchObject({ unreadable: { kind: 'shape' } })
    // two different causes are an ambiguous answer, not the first of them
    expect(
      causeIn(
        '```json\n{"cause": {"_tag": "FixableLines", "fixes": []}, "summary": "a"}\n```\n```json\n{"cause": {"_tag": "WrongApproach", "why": "w"}, "summary": "b"}\n```',
      ),
    ).toMatchObject({ unreadable: { kind: 'not-one-answer' } })
    // two unfenced answers are ambiguous too, not the last of them
    expect(
      causeIn(
        '{"cause": {"_tag": "WrongApproach", "why": "w"}, "summary": "a"} then {"cause": {"_tag": "FixableLines", "fixes": []}, "summary": "b"}',
      ),
    ).toMatchObject({ unreadable: { kind: 'not-one-answer' } })
    // prose with braces before the answer does not hide it
    expect(
      causeIn(
        'The shape is {cause, summary}. Mine: {"cause":{"_tag":"WrongApproach","why":"seam"},"summary":"restart"}',
      ),
    ).toMatchObject({ cause: { _tag: 'WrongApproach' } })
    expect(causeIn('nothing')).toMatchObject({ unreadable: { kind: 'not-json' } })
    expect(causeIn(null)).toMatchObject({ unreadable: { kind: 'not-json' } })
  })
})

describe('causeIn reads the structured answer first (#1671)', () => {
  const question = (answers: { id: string; text: string }[]) => ({
    cause: {
      _tag: 'UndecidedQuestion',
      questions: [{ id: 'q', text: 'which?', answers, recommended: 'a' }],
    },
    summary: 'a person has to choose',
  })
  const two = [
    { id: 'a', text: 'A' },
    { id: 'b', text: 'B' },
  ]

  it('reads a valid structured answer whose text is broken JSON', () => {
    const read = causeIn('{"cause": {"_tag": "UndecidedQuestion"', question(two))
    expect(read).toMatchObject({ cause: { _tag: 'UndecidedQuestion' }, summary: 'a person has to choose' })
  })

  it('refuses a structured question with one answer, as its text form is', () => {
    const one = question([{ id: 'a', text: 'A' }])
    const refused = { refused: 'a question with fewer than two answers' }
    expect(causeIn(null, one)).toEqual(refused)
    expect(causeIn(JSON.stringify(one))).toEqual(refused)
  })

  it('refuses a structured cause a judge may not answer', () => {
    expect(causeIn(null, { cause: { _tag: 'SetupBroken' }, summary: 's' })).toEqual({ refused: 'SetupBroken' })
  })

  it('does not fall back to the text when structured fails JudgeAnswer', () => {
    expect(causeIn(JSON.stringify(question(two)), { cause: { _tag: 'FixableLines' } })).toMatchObject({
      unreadable: { kind: 'shape' },
    })
  })

  it('does not read the text beside a valid structured answer', () => {
    const other = { cause: { _tag: 'WrongApproach', why: 'other' }, summary: 'other' }
    expect(causeIn(JSON.stringify(other), question(two))).toMatchObject({ cause: { _tag: 'UndecidedQuestion' } })
  })

  it("leaves #1608's recorded text unreadable, with and without structured undefined", () => {
    const text = readFileSync(new URL('../test/judge-answer-1608.txt', import.meta.url), 'utf8').trim()
    expect(causeIn(text)).toMatchObject({ unreadable: { kind: 'not-json' } })
    expect(causeIn(text, undefined)).toMatchObject({ unreadable: { kind: 'not-json' } })
  })
})

describe('why an answer could not be read (#1674)', () => {
  const OFFER = ['waiting', 'claim', 'implement'] as const
  it("says not-json, with a position inside the judge's own text", () => {
    const text = 'Here is my answer: {"cause": {"_tag": "WrongApproach", "why": "w"}, "summary": "s"'
    const read = causeIn(text)
    expect(read).toMatchObject({ unreadable: { kind: 'not-json' } })
    const detail = (read as { unreadable: { detail: string } }).unreadable.detail
    const at = Number(/position (\d+)/.exec(detail)?.[1])
    expect(at).toBeGreaterThan(text.indexOf('{'))
    expect(at).toBeLessThanOrEqual(text.length)
    expect(unreadSentence((read as { unreadable: Unread }).unreadable)).toContain('not valid JSON')
  })

  it('says shape, not not-json, for a fenced object that parsed and failed validation', () => {
    expect(causeIn('```json\n{"summary":"s"}\n```')).toEqual({ unreadable: { kind: 'shape', path: 'cause' } })
    expect(chosenIn('```json\n{"next":"start-over","why":"x"}\n```', OFFER)).toEqual({
      unreadable: { kind: 'shape', path: 'next' },
    })
  })

  it('says not-one-answer for two different causes', () => {
    const text =
      '{"cause": {"_tag": "WrongApproach", "why": "w"}, "summary": "a"} then {"cause": {"_tag": "FixableLines", "fixes": []}, "summary": "b"}'
    expect(causeIn(text)).toEqual({ unreadable: { kind: 'not-one-answer' } })
  })

  it('says shape, with the first issue path', () => {
    expect(causeIn(null, { cause: { _tag: 'FixableLines' }, summary: 's' })).toMatchObject({
      unreadable: { kind: 'shape', path: expect.stringContaining('cause') },
    })
    expect(causeIn(null, { summary: 's' })).toEqual({ unreadable: { kind: 'shape', path: 'cause' } })
    expect(chosenIn(null, OFFER, { next: 'claim', why: 'x', extra: 1 })).toMatchObject({
      unreadable: { kind: 'shape' },
    })
  })

  it('does not call a refusal unreadable', () => {
    expect(causeIn('{"cause": {"_tag": "SetupBroken", "what": "x", "repair": "y"}, "summary": "s"}')).toEqual({
      refused: 'SetupBroken',
    })
    expect(chosenIn('{"next": "merge", "why": "x"}', OFFER)).toMatchObject({ refused: 'merge' })
  })

  it('puts the previous answer and the reason in the second ask, cut at 8,000', () => {
    const section = reaskSection('x'.repeat(9_000), 'it was not valid JSON')
    expect(section).toContain('it was not valid JSON')
    expect(section).toContain('x'.repeat(8_000))
    expect(section).not.toContain('x'.repeat(8_001))
    expect(reaskSection(null, 'the runtime gave up')).toContain('the runtime gave up')
  })
})
