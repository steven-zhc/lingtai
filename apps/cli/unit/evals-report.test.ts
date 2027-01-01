import { RULES } from '@lingtai/evals/adopt'
/** The report is made from a saved result and nothing else: these read literal results and start nothing. */
import { describe, expect, it } from 'vitest'

import { costText, reportOf, secs, usd } from '../src/evals/report.ts'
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
  rules: RULES,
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

describe('the comparison with the run in use (#2015)', () => {
  const right3 = () => [run(), run(), run()]
  const wrong2of3 = () => [run(), wrongRun(), wrongRun()]
  const kaseH = (name: string, runs: RunRecord[], right: boolean, hash: string, heldOut = false): CaseRecord => ({
    ...kase(name, runs, right),
    hash,
    heldOut,
  })
  const was = (over: Partial<RunResult> = {}): RunResult =>
    result({
      run: '2027-01-05-0930',
      kind: 'full',
      prompt: {
        file: 'f',
        function: 'g',
        hash: 'cccccccccccc',
        recipeHash: null,
        texts: ['line one\nline two', 'SECOND sample'],
        answerForm: {},
      },
      cases: [
        kaseH('align/a', [wrongRun(), wrongRun(), run()], false, 'h1'),
        kaseH('align/b', right3(), true, 'h2'),
        kaseH('space/c', wrong2of3(), false, 'h3'),
        kaseH('space/d', right3(), true, 'h4'),
        kaseH('space/h', right3(), true, 'h5', true),
      ],
      ...over,
    })
  const now = (over: Partial<RunResult> = {}): RunResult =>
    result({
      prompt: {
        file: 'f',
        function: 'g',
        hash: 'bbbbbbbbbbbb',
        recipeHash: null,
        texts: ['line one\nline 2', 'SECOND sample'],
        answerForm: {},
      },
      cases: [
        // better: 1 of 3 to 3 of 3
        kaseH('align/a', right3(), true, 'h1'),
        // newly wrong: 3 of 3 to 2 of 3 and a second three that fails
        kaseH('align/b', [run(), run(), wrongRun(), run(), wrongRun(), run()], false, 'h2'),
        kaseH('space/c', wrong2of3(), false, 'h3'),
        kaseH('space/d', right3(), true, 'h4'),
        kaseH('space/h', wrong2of3(), false, 'h5', true),
        kaseH('space/new', wrong2of3(), false, 'h9'),
      ],
      ...over,
    })
  const text = (r = now(), w = was()) => reportOf(r, { was: { tag: 'run', result: w } })

  it('puts the overall word in the part heading, and nothing compared in it where there is no live.json', () => {
    expect(reportOf(now()).split('\n')[0]).toBe('# layout：没法比')
    expect(reportOf(now(), { was: { tag: 'none' } })).toContain('没有 live.json')
    expect(text().split('\n')[0]).toMatch(/^# layout：(变好|变差|有好有坏|没变化)$/)
  })

  it('says 没法比 and the reason where the runs cannot be compared, and 没考完 where this one did not finish', () => {
    const w = was({ grader: { kind: 'code', version: 2 } })
    const t = reportOf(now(), { was: { tag: 'run', result: w } })
    expect(t.split('\n')[0]).toContain('没法比')
    expect(t.split('\n')[2]).toContain('评分不一样')
    const t2 = reportOf(now({ ended: 'interrupted', stoppedBy: 'ctrl-c' }), { was: { tag: 'run', result: was() } })
    expect(t2.split('\n')[0]).toContain('没考完')
    expect(reportOf(now(), { was: { tag: 'missing', run: '2027-01-01-0000' } }).split('\n')[2]).toContain(
      '2027-01-01-0000',
    )
  })

  it('has the table with a row for cases, runs, each scenario, held-out cases, asking again, cost and the waiting, so labelled', () => {
    const t = text()
    expect(t).toContain('## 和在用的比')
    for (const label of [
      '| 题 |',
      '| 遍数 |',
      '| 场景 align |',
      '| 场景 space |',
      '| heldOut 的题 |',
      '| 生产代码又问了一次的遍数 |',
      '| 花费 |',
      '| 等模型的时间 |',
    ]) {
      expect(t).toContain(label)
    }
  })

  it('says the cost cannot be compared where a call has no price, and never says cheaper', () => {
    const priceless = now({
      cases: [kaseH('align/a', [run({ costUsd: null }), run(), run()], true, 'h1')],
    })
    const t = text(priceless)
    expect(t).toContain('| 花费没法比 |')
    expect(t).not.toContain('便宜')
  })

  it('lists a newly wrong case in 新做错的 with its reason, and not among the wavered', () => {
    const t = text()
    const section = (title: string) => t.split(`### ${title}`)[1]?.split('\n###')[0]?.split('\n## ')[0] ?? ''
    expect(section('新做错的')).toContain('`align/b`')
    expect(section('新做错的')).toContain('要的是 `img "Logo"`')
    expect(t).not.toContain('### 有波动的')
    expect(section('变好的')).toContain('`align/a`')
  })

  it('counts a held-out case in its list and never names it', () => {
    const t = text(now({ kind: 'full' }))
    expect(t).toContain('另有 1 道 heldOut 的题')
    expect(t).not.toContain('space/h')
  })

  it('lists the wrong cases the other run has no case for, apart', () => {
    const t = text()
    expect(t).toContain('没有考的题里，这次做错的')
    expect(t).toContain('`space/new`')
  })

  it('shows the lines of the prompt that changed before the full example', () => {
    const t = text()
    const changed = t.indexOf('- line two')
    expect(changed).toBeGreaterThan(-1)
    expect(t).toContain('+ line 2')
    expect(changed).toBeLessThan(t.indexOf('<details open>'))
    expect(t).not.toContain('- line one')
  })

  it('says where the prompt is the same, and where only the form that was sent differs', () => {
    const same = now({ prompt: { ...now().prompt, hash: 'cccccccccccc' } })
    const a = was()
    const b = same
    b.cases[0]!.promptHash = 'changed-form'
    const t = reportOf(b, { was: { tag: 'run', result: a } })
    expect(t).toContain('提示词的形式变了')
    expect(t).toContain('提示词一样')
  })

  it('names the run compared with in the section where --against gave it, even where it is the one in use', () => {
    const t = reportOf(now(), { was: { tag: 'run', result: was() }, against: '2027-01-05-0930' })
    expect(t).toContain('## 和 2027-01-05-0930 比')
    expect(t).not.toContain('## 和在用的比')
  })

  it('says 没法比, the reason and the named run in a full run too, and where live.json is missing', () => {
    const full = now({ kind: 'full' })
    const t = reportOf(full, {
      was: { tag: 'run', result: was({ grader: { kind: 'code', version: 2 } }) },
      against: '2027-01-05-0930',
    })
    expect(t).toContain('没法比')
    expect(t).toContain('评分不一样')
    expect(t).toContain('2027-01-05-0930')
    expect(reportOf(full, { was: { tag: 'none' } })).toContain('没有 live.json')
    expect(reportOf(full, { was: { tag: 'missing', run: '2020-01-01-0000' } })).toContain('2020-01-01-0000')
  })

  it('names both models where they differ', () => {
    const t = text(now({ model: 'claude-other-1' }))
    expect(t).toContain('模型不一样')
    expect(t).toContain('claude-other-1')
  })

  it('has the same 花费 row with and without a summary’s cost', () => {
    const row = (t: string) => t.split('\n').find((l) => l.startsWith('| 花费 |'))
    const advised = (costUsd: number | null) =>
      now({
        kind: 'full',
        advice: { reason: 'r', recommend: 'keep', model: 'claude-prod-1', costUsd },
      })
    const bare = row(text(now({ kind: 'full' })))
    expect(bare).toBeDefined()
    expect(row(text(advised(0.0054)))).toBe(bare)
    expect(row(text(advised(null)))).toBe(bare)
  })
})

describe('the 花费 line of a full run (#2023)', () => {
  const tail = '；没有价格的调用 0 个（各按 $0.10 算进上限，不在这个数里）'
  const advice = (costUsd: number | null, model: string | null = 'claude-prod-1') => ({
    reason: 'r',
    recommend: 'keep' as const,
    model,
    costUsd,
  })
  const full = (over: Partial<RunResult> = {}) =>
    result({ kind: 'full', cost: { pricedUsd: 0.04912745, unpricedCalls: 0, waitedSeconds: 3 }, ...over })
  const partial = { pricedUsd: 0.04912745, unpricedCalls: 2, waitedSeconds: 3 }
  const tail2 = '；没有价格的调用 2 个（各按 $0.10 算进上限，不在这个数里）'

  it('gives the total, the exam and the summary where all is priced', () => {
    expect(costText(full({ advice: advice(0.00539) }))).toBe(`花费：一共 $0.0545（考试 $0.0491，总结 $0.0054）${tail}`)
  })

  it('says the figures are the known part where an exam call had no price', () => {
    expect(costText(full({ cost: partial, advice: advice(0.00539) }))).toBe(
      `花费：已知的一共 $0.0545（考试已知的 $0.0491，总结 $0.0054）${tail2}`,
    )
  })

  it('gives no total where the summary has no price', () => {
    expect(costText(full({ advice: advice(null) }))).toBe(`花费：考试 $0.0491，总结的价格不知道${tail}`)
    expect(costText(full({ cost: partial, advice: advice(null) }))).toBe(
      `花费：考试已知的 $0.0491，总结的价格不知道${tail2}`,
    )
  })

  it('is the old line where no agent was asked, advice is null, or the field is absent', () => {
    const old = `花费：$0.0491${tail}`
    expect(costText(full({ advice: advice(null, null) }))).toBe(old)
    expect(costText(full({ advice: null }))).toBe(old)
    const absent = full()
    delete (absent as Partial<RunResult>).advice
    expect(costText(absent)).toBe(old)
    expect(() => reportOf(absent)).not.toThrow()
    expect(reportOf(absent)).toContain(`- ${old}`)
  })

  it('adds first and formats after, so the figures may differ by $0.0001', () => {
    expect(costText(full({ cost: { ...full().cost, pricedUsd: 0.00004 }, advice: advice(0.00004) }))).toContain(
      '一共 $0.0001（考试 $0.0000，总结 $0.0000）',
    )
  })

  it('is in the report as a bullet, and under --against too, though the heading does not advise', () => {
    const r = full({ advice: advice(0.00539) })
    expect(reportOf(r)).toContain(`- 花费：一共 $0.0545（考试 $0.0491，总结 $0.0054）${tail}`)
    const against = reportOf(r, { against: '2027-01-05-0930', was: { tag: 'none' } })
    expect(against).toContain(`- 花费：一共 $0.0545（考试 $0.0491，总结 $0.0054）${tail}`)
    expect(against.split('\n')[0]).not.toContain('不建议采用')
  })

  it('exports the formats the screen will share', () => {
    expect(usd(0.5)).toBe('$0.5000')
    expect(secs(1.25)).toBe('1.3 秒')
  })
})
