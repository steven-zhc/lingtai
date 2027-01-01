/** The report is made from a saved result and nothing else: these read literal results and start nothing. */
import { describe, expect, it } from 'vitest'

import { reportOf } from '../src/evals/report.ts'
import type { CaseRecord, RunRecord, RunResult } from '../src/evals/store.ts'

const run = (over: Partial<RunRecord> = {}): RunRecord => ({
  output: { a: 'e1' },
  secondCall: null,
  items: [{ item: 'element', reason: 'ok', result: 'pass' }],
  right: true,
  costUsd: 0.01,
  seconds: 2,
  ...over,
})
const wrongRun = (): RunRecord =>
  run({
    right: false,
    items: [{ item: 'element', reason: '要的是 `img "Logo"`，给的是 `heading "Board"`', result: 'fail' }],
  })

const kase = (name: string, runs: RunRecord[], right: boolean): CaseRecord => ({
  name,
  heldOut: false,
  hash: 'aaaaaaaaaaaa',
  promptHash: 'bbbbbbbbbbbb',
  input: {},
  expected: {},
  right,
  runs,
})

const result = (over: Partial<RunResult> = {}): RunResult => ({
  format: 2,
  run: '2027-01-01-0900',
  eval: 'layout',
  kind: 'part',
  prompt: {
    file: 'evals/layout/entry.ts',
    function: 'promptOf',
    hash: 'bbbbbbbbbbbb',
    recipeHash: null,
    texts: ['FIRST ``` sample', 'SECOND sample'],
    answerForm: { type: 'object' },
  },
  agent: 'claude-code',
  model: 'claude-prod-1',
  productionModel: 'claude-prod-1',
  cases: [kase('align/a', [run(), run(), run()], true), kase('align/b', [run(), wrongRun(), wrongRun()], false)],
  notRun: [],
  ended: 'finished',
  stoppedBy: null,
  live: null,
  against: null,
  advice: null,
  rules: { runsPerCase: 3, confirmRuns: 3 },
  grader: { kind: 'code', version: 1 },
  commit: 'abc1234',
  uncommittedChanges: [],
  startedAt: '2027-01-01T09:00:00.000Z',
  seconds: 12.5,
  cost: { pricedUsd: 0.06, unpricedCalls: 0, waitedSeconds: 12 },
  recordsLost: [],
  ...over,
})

describe('the report of a saved result', () => {
  it('has the five headings, the first saying it cannot be compared yet', () => {
    const text = reportOf(result())
    expect(text.split('\n')[0]).toBe('# layout/align：没法比')
    for (const h of ['## 考的是什么', '## 这次的结果', '## 做错的题', '## 提示词']) expect(text).toContain(h)
  })

  it('says what was run: commit, prompt file and function, hash, model', () => {
    const text = reportOf(result({ uncommittedChanges: [' M evals/layout/entry.ts'] }))
    expect(text).toContain('abc1234')
    expect(text).toContain('1 处没提交')
    expect(text).toContain('`evals/layout/entry.ts` 的 `promptOf`')
    expect(text).toContain('bbbbbbbbbbbb')
    expect(text).toContain('claude-prod-1')
  })

  it('gives a wrong case’s row: runs right, the item that failed, the element wanted and the one given', () => {
    const text = reportOf(result())
    expect(text).toContain('| align/b | 1 / 3（前 3 遍） | element：要的是 `img "Logo"`，给的是 `heading "Board"` |')
    expect(text).not.toContain('| align/a |  ')
  })

  it('gives both times, each with its label, and how many cases and runs were right', () => {
    const text = reportOf(result())
    expect(text).toContain('这次一共用了：12.5 秒')
    expect(text).toContain('等模型的时间加起来：12.0 秒')
    expect(text).toContain('对 1 / 共 2 道')
    expect(text).toContain('对 4 / 共 6 遍')
  })

  it('adds up the waiting of a case that did not finish: two calls of two seconds, and no case in the result', () => {
    const text = reportOf(
      result({
        cases: [],
        ended: 'interrupted',
        stoppedBy: 'cap',
        notRun: [{ name: 'align/a', heldOut: false, why: 'out-of-usd', stopped: null }],
        cost: { pricedUsd: 1, unpricedCalls: 0, waitedSeconds: 4 },
      }),
    )
    expect(text).toContain('等模型的时间加起来：4.0 秒')
  })

  it('counts the cases run three times more, and how often production asked again', () => {
    const more = kase(
      'align/c',
      [run(), wrongRun(), run(), run({ secondCall: { recovered: true } }), run(), run()],
      true,
    )
    const text = reportOf(result({ cases: [more] }))
    expect(text).toContain('再考三遍的题：1 道')
    expect(text).toContain('又问了一次的：1 遍，其中第二次答对了 1 遍')
    expect(text).toContain('# layout/align/c：没法比')
    expect(text).toContain('5 / 6')
  })

  it('says a run did not finish, where, and why', () => {
    const text = reportOf(
      result({
        ended: 'interrupted',
        stoppedBy: 'case',
        notRun: [
          { name: 'align/x', heldOut: false, why: '页面没有 `link "Nope"`', stopped: 'case' },
          { name: 'align/y', heldOut: false, why: '页面没有 `link "Nope"`', stopped: null },
        ],
      }),
    )
    expect(text).toContain('**没有考完。**')
    expect(text).toContain('断在 `align/x`（题目本身有问题）')
    expect(text).toContain('没考的题：')
    expect(text).toContain('- `align/y`')
    expect(reportOf(result({ ended: 'interrupted', stoppedBy: 'cap', notRun: [] }))).toContain('花到了上限')
    expect(reportOf(result({ ended: 'interrupted', stoppedBy: 'ctrl-c', notRun: [] }))).toContain('Ctrl+C')
  })

  it('says a case has no price where a call had none, and counts the calls that had none', () => {
    const text = reportOf(
      result({
        cases: [kase('align/a', [run({ costUsd: null }), run(), run()], true)],
        cost: { pricedUsd: 0.02, unpricedCalls: 1, waitedSeconds: 3 },
      }),
    )
    expect(text).toContain('| align/a | 3 / 3 | —（有调用没有价格） |')
    expect(text).toContain('没有价格的调用 1 个')
  })

  it('says a record that was lost', () => {
    const text = reportOf(result({ recordsLost: ['align/a/1/call-1.json: EIO'] }))
    expect(text).toContain('1 份记录没写下来')
    expect(text).toContain('align/a/1/call-1.json: EIO')
  })

  it('says a run whose first ask failed, though every item passed', () => {
    const text = reportOf(result({ cases: [kase('align/a', [run({ right: false }), run(), run()], false)] }))
    expect(text).toContain('第一次提问没有得到回答')
  })

  it('has each sample whole, the first one open, with a fence longer than the backticks inside', () => {
    const text = reportOf(result())
    expect(text).toContain('<details open>\n<summary>样例 1</summary>')
    expect(text).toContain('<details>\n<summary>样例 2</summary>')
    expect(text).toContain('````\nFIRST ``` sample\n````')
    expect(text).toContain('SECOND sample')
  })

  it('says nothing is wrong where nothing is', () => {
    const text = reportOf(result({ cases: [kase('align/a', [run(), run(), run()], true)] }))
    expect(text).toContain('没有做错的题。')
  })

  it('names the eval where the cases are of more than one scenario', () => {
    const text = reportOf(result({ cases: [kase('align/a', [run()], true), kase('space/b', [run()], true)] }))
    expect(text.split('\n')[0]).toBe('# layout：没法比')
  })
})

describe('the report of a full run', () => {
  const full = (over: Partial<RunResult> = {}) => result({ kind: 'full', ...over })
  const held = (name: string, right: boolean): CaseRecord => ({
    ...kase(name, right ? [run(), run(), run()] : [wrongRun(), wrongRun(), wrongRun()], right),
    heldOut: true,
  })

  it('says the standard is met where no case is wrong, and not met where one is', () => {
    const met = reportOf(full({ cases: [kase('align/a', [run(), run(), run()], true)] }))
    expect(met.split('\n')[0]).toBe('# layout：达到标准')
    expect(reportOf(full()).split('\n')[0]).toBe('# layout：没达到标准')
  })

  it('counts a wrong held-out case and the items, and names neither it nor why', () => {
    const text = reportOf(full({ cases: [kase('align/a', [run(), run(), run()], true), held('align/zz-held', false)] }))
    expect(text).toContain('heldOut 的题：1 道考了，做错 1 道')
    expect(text).not.toContain('zz-held')
    expect(text.split('\n')[0]).toBe('# layout：没达到标准')
  })

  it('says a held-out case stopped the run and where the JSON is, without the name', () => {
    const r = full({
      ended: 'interrupted',
      stoppedBy: 'case',
      cases: [kase('align/a', [run(), run(), run()], true)],
      notRun: [{ name: 'align/zz-held', heldOut: true, why: 'PAGE-DETAIL', stopped: 'page' }],
    })
    const saved = reportOf(r, { json: 'evals/layout/results/x.json' })
    expect(saved.split('\n')[0]).toBe('# layout：没考完')
    expect(saved).toContain('名字在 `evals/layout/results/x.json` 里')
    expect(reportOf(r, { json: null })).toContain('结果没有保存')
    for (const text of [saved, reportOf(r, { json: null })]) {
      expect(text).not.toContain('zz-held')
      expect(text).not.toContain('PAGE-DETAIL')
    }
  })

  it('counts a wrong held-out case in the number of cases that were right', () => {
    const text = reportOf(full({ cases: [kase('align/a', [run(), run(), run()], true), held('align/zz-held', false)] }))
    expect(text).toContain('题：对 1 / 共 2 道')
  })

  it('lists the earlier runs of the same version', () => {
    const text = reportOf(full(), {
      earlier: { runs: [{ run: '2026-12-31-0900', right: 19, total: 20 }], unreadable: [] },
    })
    expect(text).toContain('第 2 次全部考这个提示词和这个模型')
    expect(text).toContain('2026-12-31-0900：对 19 / 共 20')
  })
})
