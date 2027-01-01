/** Saved runs made by hand, for the tests. Not itself a test. */
import { RULES, caseRight } from '../adopt.ts'
import type { CaseResult, CaseRun, RunResult } from '../define.ts'

export const runOf = (right: boolean, over: Partial<CaseRun> = {}): CaseRun => ({
  output: { a: 'e1', b: 'e2', reason: 'SECRET OUTPUT' },
  secondCall: null,
  items: right
    ? [
        { item: 'answer', reason: '回答读得懂', result: 'pass' },
        { item: 'element', reason: '都是要的元素', result: 'pass' },
      ]
    : [
        { item: 'answer', reason: '回答读得懂', result: 'pass' },
        { item: 'element', reason: '要的是 `heading "Queued"`，给的是 `heading "Queue"`', result: 'fail' },
      ],
  right,
  costUsd: 0.001,
  seconds: 2,
  ...over,
})

/** `marks` is one letter a run: `v` right, `x` wrong. */
export function caseOf(name: string, marks: string, over: Partial<CaseResult> = {}): CaseResult {
  const runs = [...marks].map((m) => runOf(m === 'v'))
  return {
    name,
    heldOut: false,
    hash: `hash of ${name}`,
    promptHash: 'sent',
    input: {},
    expected: {},
    runs,
    right: caseRight(runs.map((r) => r.right)),
    ...over,
  }
}

/** `n` cases, all right, and those given in place of the first ones. */
export const casesOf = (n: number, ...given: CaseResult[]): CaseResult[] => [
  ...given,
  ...Array.from({ length: n - given.length }, (_, i) => caseOf(`align/case-${i + given.length}`, 'vvv')),
]

export const LIVE = { commit: 'c3b2f0d2b', model: 'claude-haiku-5-5', run: '2027-01-05-0930' }

export const resultOf = (over: Partial<RunResult> = {}): RunResult => ({
  format: 1,
  run: '2027-01-09-1410',
  eval: 'layout',
  kind: 'full',
  prompt: {
    file: 'packages/verify/src/run.ts',
    function: 'placePrompt',
    hash: 'new',
    recipeHash: null,
    texts: ['First line.\nSecond line.\nAdded line.\n\nSnapshot:', 'The other.'],
    answerForm: { type: 'object' },
  },
  agent: 'claude-code',
  model: 'claude-haiku-5-5',
  cases: casesOf(20),
  notRun: [],
  ended: 'finished',
  live: LIVE,
  against: LIVE.run,
  rules: RULES,
  advice: { reason: '都认对了。', recommend: 'adopt', model: 'claude-sonnet-5-6', costUsd: 0.01 },
  grader: { kind: 'code', version: 1 },
  commit: 'a1b2c3d4e',
  uncommittedChanges: false,
  startedAt: '2027-01-09T14:10:00.000Z',
  seconds: 300,
  cost: { pricedUsd: 0.07, unpricedCalls: 0 },
  ...over,
})

/** The run `LIVE` names. */
export const liveResult = (over: Partial<RunResult> = {}): RunResult =>
  resultOf({
    run: LIVE.run,
    commit: LIVE.commit,
    live: null,
    against: null,
    prompt: { ...resultOf().prompt, hash: 'old', texts: ['First line.\nSecond line.\n\nSnapshot:', 'The other.'] },
    ...over,
  })
