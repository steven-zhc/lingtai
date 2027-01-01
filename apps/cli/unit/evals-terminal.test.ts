import type { Was } from '@lingtai/evals/adopt'
import { describe, expect, it } from 'vitest'

import { type Facts, before } from '../src/evals/terminal.ts'

const facts = (over: Partial<Facts> = {}): Facts => ({
  target: 'layout',
  full: true,
  run: '2027-01-05-0930',
  model: 'claude-haiku-5-5',
  productionModel: 'claude-haiku-5-5',
  agent: 'claude-code',
  promptFile: 'packages/verify/src/run.ts',
  promptFunction: 'placePrompt',
  promptHash: '896b2053ddf0',
  grader: { kind: 'code', version: 1 },
  commit: 'c0d11b190',
  changes: 0,
  cases: 24,
  heldOut: 8,
  atOnce: 4,
  runsPerCase: 3,
  capUsd: 5,
  asideUsd: 1,
  summaryModel: 'claude-sonnet-5-6',
  was: { tag: 'none' },
  ...over,
})

const runWas = (run: string, model: string): Was =>
  ({ tag: 'run', result: { run, model, ended: 'finished' } }) as unknown as Was

describe('the block before a paid run', () => {
  it('says a full run, with every number from the facts', () => {
    const lines = before(facts({ was: runWas('2027-01-01-1634', 'claude-haiku-5-5') }))
    expect(lines).toEqual([
      'layout：全部的题，2027-01-05-0930',
      '- 模型：claude-haiku-5-5（claude-code），和生产用的一样',
      '- 提示词：packages/verify/src/run.ts 的 placePrompt，哈希 896b2053ddf0',
      '- 评分：code 第 1 版',
      '- 提交：c0d11b190，没有没提交的改动',
      '- 题：24 道，其中留到最后的 8 道；每道考 3 遍，只错一遍的再考 3 遍；同时考 4 道',
      '- 上限：$5，其中 $1 留给总结（claude-sonnet-5-6）',
      '- 在用的：2027-01-01-1634（claude-haiku-5-5）',
    ])
    expect(lines.some((l) => l.startsWith('# '))).toBe(false)
  })

  it('says a part as typed, with no held-out count and no summary', () => {
    const lines = before(facts({ target: 'layout/align', full: false, cases: 3, heldOut: 0 }))
    expect(lines[0]).toBe('layout/align：一部分的题，2027-01-05-0930')
    expect(lines[5]).toBe('- 题：3 道；每道考 3 遍，只错一遍的再考 3 遍；同时考 4 道')
    expect(lines[6]).toBe('- 上限：$5，不做总结')
  })

  it('says --model beside the one production uses', () => {
    const lines = before(facts({ model: 'claude-opus-5-6' }))
    expect(lines[1]).toBe('- 模型：claude-opus-5-6（claude-code），生产用的是 claude-haiku-5-5')
  })

  it.each([
    [{ tag: 'none' } as Was, '没有 live.json，没有在用的'],
    [{ tag: 'unreadable' } as Was, 'live.json 读不了'],
    [
      { tag: 'missing', run: '2027-01-01-1634' } as Was,
      'live.json 指着 2027-01-01-1634，但这一次的结果找不到，或读不了',
    ],
    [runWas('2027-01-01-1634', 'claude-haiku-5-5'), '2027-01-01-1634（claude-haiku-5-5）'],
  ])('says what is in use: %#', (was, said) => {
    expect(before(facts({ was })).at(-1)).toBe(`- 在用的：${said}`)
  })

  it('knows the commit and not the changes', () => {
    expect(before(facts({ changes: null }))[4]).toBe('- 提交：c0d11b190，没提交的改动有几处，不知道')
  })

  it('knows the changes and not the commit, and never lists a path', () => {
    const line = before(facts({ commit: null, changes: 2 }))[4]
    expect(line).toBe('- 提交：不知道，另有 2 处没提交的改动')
  })

  const generic = '- 在用的：有一个在用的，但它的细节不能显示'
  it.each([
    'a\nb',
    '2027-01-01-1634\n',
    '\u001b[31mred',
    '/Users/x/secret',
    '3f2b8c1e-9d4a-4f6b-8a1c-0e5d7f9a2b3c',
    'an ordinary printable sentence',
  ])('shows nothing of a value that is not a run or a model: %j', (bad) => {
    for (const was of [
      { tag: 'missing', run: bad } as Was,
      runWas(bad, 'claude-haiku-5-5'),
      runWas('2027-01-01-1634', bad),
    ]) {
      const lines = before(facts({ was }))
      expect(lines.at(-1)).toBe(generic)
      expect(lines.join('\n')).not.toContain(bad)
    }
  })
})
