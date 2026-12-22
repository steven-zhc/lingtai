/**
 * **Every answer schema Lingtai sends a runtime** (#1673): held to the strict shape at every level, and each one's
 * parser accepts a sample the schema allows. The record is typed over `ANSWER_SCHEMAS`'s keys, so a schema added to
 * the table with no sample and parser here fails `pnpm typecheck`.
 */
import { casesReviewOf, parseFindings, readCoverage, translationOf as readTranslation } from '@lingtai/actions'
import { ANSWER_SCHEMAS, ReviewAnswer } from '@lingtai/domain'
import { strictShapeViolations } from '@lingtai/domain/test/strict-shape'
import { unwrapTriageEnvelope } from '@lingtai/domain/wait'
import { describe, expect, it } from 'vitest'

import { causeIn, chosenIn, linesIn } from '../src/judge-agent.ts'
import { parseTicketFileAnswer } from '../src/ticket-file.ts'
import { parseTriage } from '../src/triage.ts'

const finding = {
  file: 'a.ts',
  line: 3,
  claim: 'drops the row',
  failureScenario: 'an empty list returns nothing',
  severity: 'major',
  class: null,
  reachableBecause: null,
}
const review = { findings: [finding], about: null, summary: 'one finding' }
const fixable = {
  cause: { _tag: 'FixableLines', fixes: [{ path: 'a.ts', line: 3, what: 'keep the row' }] },
  summary: 'two lines',
}
const triage = { read: null, answer: { ...fixable, want: null } }

const cases = {
  review: {
    schemas: () => [ANSWER_SCHEMAS.review()],
    check: () => {
      expect(ReviewAnswer.parse(review).findings).toHaveLength(1)
      // `normaliseAnswer` drops a finding without a claim or scenario silently, so count what survives.
      expect(parseFindings(JSON.stringify(review))).toMatchObject({ parsed: true, findings: [{ file: 'a.ts' }] })
      expect(parseFindings(JSON.stringify(review)).findings).toHaveLength(review.findings.length)
    },
  },
  triage: {
    schemas: () => [ANSWER_SCHEMAS.triage()],
    check: () => {
      const reply = parseTriage(JSON.stringify(unwrapTriageEnvelope(triage)), { kind: 'bug' })
      expect(reply.kind).not.toBe('refused')
    },
  },
  findingsJudge: {
    schemas: () => [ANSWER_SCHEMAS.findingsJudge()],
    check: () => {
      expect(causeIn(null, fixable)).toMatchObject({ cause: { _tag: 'FixableLines' } })
    },
  },
  routeJudge: {
    schemas: () => [ANSWER_SCHEMAS.routeJudge(['implement', 'claim']), ANSWER_SCHEMAS.routeJudge(['claim'])],
    check: () => {
      expect(chosenIn(null, ['implement', 'claim'], { next: 'claim', why: 'the seam' })).toEqual({
        next: 'claim',
        why: 'the seam',
      })
      expect(chosenIn(null, ['claim'], { next: 'claim', why: 'only one' })).toEqual({ next: 'claim', why: 'only one' })
    },
  },
  linesJudge: {
    schemas: () => [
      ANSWER_SCHEMAS.linesJudge(['code', 'cases', 'tooling', 'flaky']),
      ANSWER_SCHEMAS.linesJudge(['code', 'cases', 'tooling']),
    ],
    check: () => {
      const causes = ['code', 'cases', 'tooling'] as const
      expect(linesIn(null, { lines: [{ line: 4, cause: 'code', why: 'the route 500s' }] }, [4], causes, [])).toEqual({
        lines: [{ line: 4, cause: 'code', why: 'the route 500s' }],
      })
    },
  },
  casesCheck: {
    schemas: () => [ANSWER_SCHEMAS.casesCheck()],
    check: () => {
      const lines = new Set([4, 5])
      expect(
        readTranslation(
          { refused: [{ line: 4, why: 'a window size' }], steps: [{ line: 5, step: 'do: open /x' }] },
          lines,
          [4, 5],
        ),
      ).toEqual({ refused: [{ line: 4, why: 'a window size' }], steps: [{ line: 5, step: 'do: open /x' }] })
      expect(readTranslation({ refused: [], steps: [] }, lines, [])).toEqual({ refused: [], steps: [] })
      expect(readTranslation({ refused: [{ line: 2, why: 'x' }], steps: [] }, lines, [4])).toEqual({
        refused: [{ line: 4, why: 'no translation was given' }],
        steps: [],
      })
      expect(readTranslation({ refused: [{ line: 4, why: 'x', rewrite: 'y' }], steps: [] }, lines, [4])).toBeNull()
      expect(readTranslation({ refused: [], steps: [], note: 'z' }, lines, [])).toBeNull()
    },
  },
  casesReview: {
    schemas: () => [ANSWER_SCHEMAS.casesReview()],
    check: () => {
      expect(casesReviewOf({ answer: 'stand', why: 'the ticket says so', edits: [] })).toEqual({
        _tag: 'stand',
        why: 'the ticket says so',
      })
      expect(casesReviewOf({ answer: 'change', why: '', edits: [{ line: 3, now: 'x', quote: 'the ticket' }] })).toEqual(
        { _tag: 'change', edits: [{ line: 3, now: 'x', quote: 'the ticket' }] },
      )
      expect(casesReviewOf({ answer: 'change', why: '', edits: [] })).toBeNull()
      expect(casesReviewOf({ answer: 'maybe', why: '', edits: [] })).toBeNull()
    },
  },
  coverage: {
    schemas: () => [ANSWER_SCHEMAS.coverage()],
    check: () => {
      const useCases = [{ title: 'A copy', text: 'A copy that is Available is listed after the copies on loan.' }]
      const answer = {
        useCases: [
          {
            title: 'A copy',
            claims: [
              { claim: 'is listed after the copies on loan', lines: [] },
              { claim: 'is Available', lines: [3] },
              { claim: 'a phrase the use case never says', lines: [] },
            ],
          },
        ],
      }
      expect(readCoverage(answer, useCases, new Set([3]))).toEqual([
        { title: 'A copy', claim: 'is listed after the copies on loan' },
      ])
      expect(readCoverage({ useCases: 'x' }, useCases, new Set())).toBeNull()
    },
  },
  ticketFile: {
    schemas: () => [ANSWER_SCHEMAS.ticketFile()],
    check: () => {
      expect(parseTicketFileAnswer(null, { summary: 'one', domain: ['Ticket'] })).toEqual({
        written: true,
        summary: 'one',
        domain: ['Ticket'],
      })
    },
  },
} satisfies Record<keyof typeof ANSWER_SCHEMAS, { schemas: () => unknown[]; check: () => void }>

describe.each(Object.entries(cases))('%s answer schema', (_name, { schemas, check }) => {
  it('has no strict-shape violation at any level', () => {
    for (const schema of schemas()) expect(strictShapeViolations(schema)).toEqual([])
  })

  it('has a sample its parser accepts', check)
})
