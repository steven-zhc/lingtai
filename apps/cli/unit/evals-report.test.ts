import { describe, expect, it } from 'vitest'

import type { RunResult } from '../../../evals/define.ts'
import entry from '../../../evals/layout/entry.ts'
import grader from '../../../evals/layout/grader.ts'
import { LIVE, caseOf, casesOf, liveResult, resultOf, runOf } from '../../../evals/test/results.ts'
import { type ReportInput, comparisonOf, diffLines, reportOf } from '../src/evals/report.ts'

const input = (now: RunResult, was: RunResult | null, over: Partial<ReportInput> = {}): ReportInput => ({
  now,
  was,
  earlier: [],
  target: 'layout',
  entry: entry as unknown as ReportInput['entry'],
  items: grader.items,
  ...over,
})
const report = (now: RunResult, was: RunResult | null, over: Partial<ReportInput> = {}) =>
  reportOf(input(now, was, over))
const headings = (text: string) => text.split('\n').filter((l) => /^#{1,3} /.test(l))

const was = liveResult({ cases: casesOf(20, caseOf('align/near', 'vxx'), caseOf('align/bar', 'vvv')) })
const better = resultOf({ cases: casesOf(20, caseOf('align/near', 'vvv'), caseOf('align/bar', 'vxvvvv')) })

describe('the report of a full run', () => {
  it('has the parts of the design, in its order', () => {
    expect(headings(report(better, was))).toEqual([
      '# layout：建议采用',
      '## 考的是什么',
      '## 这次的结果',
      '## 和在用的比',
      '### 变好的：1 道',
      '### 变差的：没有',
      '### 有波动的：1 道',
      '### 两次都错的：没有',
      '## 提示词',
      '### 改了什么',
      '### 发给模型的完整例子：比较两个元素',
    ])
  })

  it('says the whole comparison, the reason and the command that adopts', () => {
    const text = report(better, was)
    expect(text).toContain('**和在用的比：变好。** 1 道题变好，没有题变差。')
    expect(text).toContain('**理由：** 都认对了。')
    expect(text).toContain('`pnpm evals layout --adopt 2027-01-09-1410`')
  })

  it('counts from the first three runs, and a case as right with the three more', () => {
    const text = report(better, was)
    expect(text).toContain('| 做对的题 | 19 / 20 | 20 / 20 | 多 1 道 |')
    expect(text).toContain('| 做对的遍数 | 58 / 60 | 59 / 60 | 多 1 遍 |')
    expect(text).toContain('| 元素对 | 59 / 60 |')
    expect(text).toContain('| 花费 | $0.060 | $0.060 | 一样 |')
    expect(text).toContain('| `align/bar` | 3 / 3 | 2 / 3，再考 3 / 3 |')
    expect(text).toContain('元素：要的是 `heading "Queued"`，给的是 `heading "Queue"`')
  })

  it('says how long the run took apart from the time spent waiting for the model', () => {
    const text = report(better, was)
    // 63 runs of 2 seconds: the three more count here, and not in the comparison.
    expect(text).toContain('从开始到结束用了 300 秒。等模型的时间，各遍相加是 126 秒，同时考的几道题各算各的')
    expect(text).toContain('| 等模型的时间，各遍相加 | 120 秒 | 120 秒 | 一样 |')
  })

  it('shows the lines of the prompt that changed, and each sample whole', () => {
    const text = report(better, was)
    expect(text).toContain(' Second line.\n+Added line.')
    expect(text).toContain('<summary>另一种：一个元素和窗口比，没有描述 B</summary>')
  })

  it('has no comparison where nothing is in use, and lists what is wrong', () => {
    const alone = resultOf({
      live: null,
      cases: casesOf(20, caseOf('align/near', 'vxx')),
      advice: { reason: '先修它。', recommend: 'keep', model: 'claude-sonnet-5-6', costUsd: 0.01 },
    })
    const text = report(alone, null)
    expect(headings(text).slice(0, 5)).toEqual([
      '# layout：不建议采用',
      '## 考的是什么',
      '## 这次的结果',
      '## 做错的题',
      '### 做错的：1 道',
    ])
    expect(text).toContain('**20 道题做对 19 道，没达到标准。** 标准是一道都不错')
    expect(text).toContain('**代码的判断：** 还没有在用的版本可比，所以一道都不能错；这次错了 1 道')
    expect(text).not.toContain('改了什么')
  })

  it('says cannot tell and where it broke, and gives no command, where the run was interrupted', () => {
    const text = report(
      resultOf({
        ended: 'interrupted',
        cases: casesOf(3),
        notRun: [
          { name: 'align/broken', heldOut: false, why: '量 e2 出错：gone' },
          { name: 'align/secret', heldOut: true, why: '前面断了，没有轮到' },
        ],
        advice: { reason: '中途断了。', recommend: 'unknown', model: null, costUsd: null },
      }),
      was,
    )
    expect(text).toContain('# layout：没法判断')
    expect(text).toContain('断在 `align/broken`：量 e2 出错：gone')
    expect(text).not.toContain('--adopt')
    expect(text).not.toContain('align/secret')
  })

  it('never names a held-out case, and says how many and in which items', () => {
    const held = { heldOut: true }
    const text = report(
      resultOf({ cases: casesOf(20, caseOf('align/secret', 'xxx', held), caseOf('align/wavers', 'vxvvvv', held)) }),
      liveResult({ cases: casesOf(20, caseOf('align/secret', 'vvv', held), caseOf('align/wavers', 'vvv')) }),
    )
    expect(text).not.toContain('align/secret')
    expect(text).not.toContain('align/wavers')
    expect(text).toContain('### 变差的：1 道\n\n另有留到最后的题 1 道，错在：元素。')
    expect(text).toContain('| 留到最后的题 | 2 / 2 | 1 / 2 | 少 1 道 |')
  })

  it('lists apart a wrong case the version in use was never given', () => {
    const text = report(
      resultOf({ cases: casesOf(20, caseOf('align/new', 'xxx')) }),
      liveResult({ cases: casesOf(20) }),
    )
    expect(text).toContain('### 在用的那版没考过的题里，做错的：1 道')
    expect(text).toContain('只在 19 道共同的题上比')
  })

  it('does not compare cost where a price is missing', () => {
    const unpriced = caseOf('align/near', 'vvv', { runs: [runOf(true, { costUsd: null }), runOf(true), runOf(true)] })
    const text = report(resultOf({ cases: casesOf(20, unpriced) }), was)
    // 19 shared cases.
    expect(text).toContain('| 花费 | $0.057 | 查不到 | 花费没法比 |')
  })

  it('counts the earlier runs of the same version', () => {
    const before = resultOf({ run: '2027-01-08-0100', cases: casesOf(20, caseOf('align/near', 'xxx')) })
    expect(report(better, was, { earlier: [before] })).toContain(
      '第 2 次考全部，前 1 次：2027-01-08-0100 做对 19 / 20 道',
    )
  })

  it('says that the text sent changed though the prompt did not', () => {
    const now = resultOf({
      prompt: was.prompt,
      cases: casesOf(20, caseOf('align/near', 'vvv', { promptHash: 'another' })),
    })
    expect(report(now, was)).toContain('提示词没变，但有 1 道题真正发给模型的内容变了')
  })
})

describe('the report of a part', () => {
  const part = (over: Partial<RunResult>) => resultOf({ kind: 'part', advice: null, uncommittedChanges: true, ...over })

  it('says better or worse on the shared cases, and advises nothing', () => {
    const text = report(part({ cases: [caseOf('align/near', 'vvv')] }), was, { target: 'layout/align' })
    expect(text).toContain('# layout/align：变好')
    expect(text).toContain('在 1 道共同的题上比；19 道这次没考')
    expect(text).toContain('另有没提交的改动')
    expect(text).not.toContain('--adopt')
  })

  it('cannot be compared where nothing is in use', () => {
    const text = report(part({ live: null, cases: [caseOf('align/near', 'vvv')] }), null, { target: 'layout/align' })
    expect(text).toContain('# layout/align：没法比')
  })
})

describe('--against', () => {
  it('names the other run, and never calls it the one in use, though it was when the run began', () => {
    const now = resultOf({ cases: [...better.cases, caseOf('align/new', 'xxx')] })
    expect(now.live?.run).toBe(was.run)
    const text = comparisonOf({ ...input(now, was), was })
    expect(text).toContain('## 和 2027-01-05-0930 比')
    expect(text).toContain('|  | 这次 | 2027-01-05-0930 |')
    expect(text).toContain('| 题目 | 2027-01-05-0930 | 这次 | 2027-01-05-0930 错在哪里 |')
    expect(text).toContain('### 2027-01-05-0930 没考过的题里，做错的：1 道')
    expect(text).not.toContain('在用')
  })

  it('compares two saved runs, and gives no advice', () => {
    const old = liveResult({ run: '2026-12-31-0000', cases: was.cases })
    const text = comparisonOf({ ...input(better, old), was: old })
    expect(text).toContain('# layout：2027-01-09-1410 和 2026-12-31-0000 比，变好')
    expect(text).toContain('| 做对的遍数 | 58 / 60 | 59 / 60 | 多 1 遍 |')
    expect(text).not.toContain('建议')
    expect(text).not.toContain('在用的')
  })

  it('says why two cannot be', () => {
    const old = liveResult({ grader: { kind: 'code', version: 2 } })
    expect(comparisonOf({ ...input(better, old), was: old })).toContain('没法比：打分方式不一样')
  })
})

it('the difference of two texts is the changed lines, each group with the line before it', () => {
  expect(diffLines('a\nb\nc', 'a\nb\nc')).toEqual([])
  expect(diffLines('a\nb\nc', 'a\nB\nc')).toEqual([' a', '-b', '+B'])
  expect(diffLines('a\nb', 'x\na\nb\ny')).toEqual(['+x', ' b', '+y'])
  expect(LIVE.run).toBe(was.run)
})
