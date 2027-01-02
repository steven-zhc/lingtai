import type { Was } from '@lingtai/evals/adopt'
import { describe, expect, it } from 'vitest'

import type { CaseRecord, RunResult } from '../src/evals/store.ts'
import { type After, type Facts, after, before, cleanReason } from '../src/evals/terminal.ts'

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
  feedbackUsd: 0.5,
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
      '- 上限：$5，其中 $1 留给总结（claude-sonnet-5-6），$0.5 留给反馈',
      '- 在用的：2027-01-01-1634（claude-haiku-5-5）',
    ])
    expect(lines.some((l) => l.startsWith('# '))).toBe(false)
  })

  it('says a part as typed, with no held-out count and no summary', () => {
    const lines = before(facts({ target: 'layout/align', full: false, cases: 3, heldOut: 0 }))
    expect(lines[0]).toBe('layout/align：一部分的题，2027-01-05-0930')
    expect(lines[5]).toBe('- 题：3 道；每道考 3 遍，只错一遍的再考 3 遍；同时考 4 道')
    expect(lines[6]).toBe('- 上限：$5，其中 $0.5 留给反馈，不做总结')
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

describe('the result after a run (#2026)', () => {
  const item = (result: 'pass' | 'fail' | 'not judged', reason: string) => ({ item: 'i', result, reason })
  const kase = (name: string, over: Partial<CaseRecord> = {}, items = [item('pass', 'fine')]): CaseRecord =>
    ({
      name,
      heldOut: false,
      right: true,
      runs: [{ right: true, items, costUsd: 0.01, seconds: 1 }],
      ...over,
    }) as unknown as CaseRecord
  const result = (over: Partial<RunResult> = {}): RunResult =>
    ({
      run: '2027-01-05-0930',
      eval: 'layout',
      kind: 'full',
      model: 'claude-a-1',
      productionModel: 'claude-a-1',
      cases: [kase('align/a'), kase('align/Zz-Held', { heldOut: true, right: false })],
      notRun: [{ name: 'space/Hidden-Too', heldOut: true, why: 'x', stopped: null }],
      ended: 'finished',
      stoppedBy: null,
      live: null,
      advice: { reason: 'Looks fine.', recommend: 'adopt', model: 'claude-s-1', costUsd: 0.005 },
      seconds: 60.1,
      cost: { pricedUsd: 0.05, unpricedCalls: 0, waitedSeconds: 179.5 },
      ...over,
    }) as unknown as RunResult
  const scrub = (t: string) =>
    t
      .split('/home/me')
      .join('~')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
  const json: NonNullable<After['json']> = { at: 'repo', shown: 'evals/layout/results/x.json' }
  const none = { tag: 'none' } as const
  const run = (r: RunResult, j: After['json'] = json) => after(r, { compared: none, json: j, scrub }).join('\n')

  it('gives the counts, the held-out numbers only, both times, and the command', () => {
    const text = run(result())
    expect(text).toContain('Looks fine.')
    expect(text).toContain('- 题：对 1 / 共 2 道，1 道没考完；遍数：对 2 / 共 2 遍')
    expect(text).toContain('- 留到最后的题：考完 1 道，做错 1 道')
    expect(text).toContain('考试用时：60.1 秒；等考试模型的时间加起来：179.5 秒（都不算写总结和写反馈）')
    expect(text).toContain('- 要采用：pnpm evals layout --adopt 2027-01-05-0930')
    expect(text).not.toMatch(/zz-held|hidden-too/i)
  })
  it('compares from the status, and never prints a cannot-compare reason or a bad run id', () => {
    const r = result()
    const cmp = (against: string, overall = 'better') =>
      after(r, {
        compared: { tag: 'compared', comparison: { against, overall, shared: [1, 2] } } as never,
        json,
        scrub,
      }).join('\n')
    expect(cmp('2027-01-01-1634')).toContain('和在用的 2027-01-01-1634 比：变好，两边都考了的有 2 道题')
    const evil = cmp('\u001b[31m/home/me/x')
    expect(evil).toContain('和在用的比')
    expect(evil.includes('\u001b')).toBe(false)
    expect(evil).not.toContain('home')
    const cannot = after(r, { compared: { tag: 'cannot', reason: 'SECRET /home/me' }, json, scrub }).join('\n')
    expect(cannot).toContain('没法和在用的比')
    expect(cannot).not.toContain('SECRET')
  })
  it('offers nothing for a part or without a saved repository JSON, and nothing where Git failed', () => {
    expect(run(result({ kind: 'part', advice: null }), null)).not.toMatch(/要采用|Looks fine/)
    expect(run(result(), { at: 'home', shown: 'x' })).not.toContain('要采用')
    expect(run(result({ live: { unreadable: null } }))).not.toContain('要采用')
    expect(run(result({ live: { unreadable: 'abc123' } }))).toContain('要采用')
  })
  it('puts the other-model sentence in place of the command', () => {
    const text = run(result({ model: 'claude-b-2' }))
    expect(text).toContain('生产得先改用claude-b-2（现在是 claude-a-1）')
    expect(text).not.toContain('--adopt')
  })
  it('an unfinished run shows no reason and no command, and says where a held-out name is', () => {
    const r = result({
      ended: 'interrupted',
      stoppedBy: 'case',
      notRun: [{ name: 'space/H', heldOut: true, why: 'PAGE-DETAIL', stopped: 'page' }],
    })
    const text = run(r)
    expect(text).toContain(
      '一道题出了故障或服务调用失败（页面操作失败），是 heldOut 的一道题，名字在 `evals/layout/results/x.json` 里',
    )
    expect(text).not.toMatch(/Looks fine|要采用|PAGE-DETAIL|space\/H/)
  })

  describe('cleanReason', () => {
    const r = result({
      cases: [
        kase('align/a', {}, [
          item('fail', 'The Button Overlaps the Title'),
          item('pass', '对了'),
          item('not judged', '没法判断'),
        ]),
        kase('align/Zz-Held', { heldOut: true }),
      ],
    })
    const clean = (t: string) => cleanReason(t, r, scrub)
    const G = '总结见报告。'
    it.each([
      ['a mixed-case full id', 'saw align/ZZ-HELD wrong'],
      ['a mixed-case basename', 'saw zZ-hELD wrong'],
      ['an unfinished held-out basename', 'saw hidden-too fail'],
      ['a name split by a control sequence', 'saw align/zz\u001b[0m-held'],
      ['empty cleaned advice', '\u001b[31m \u0007 '],
      ['whitespace-variant failed text', 'the  button\noverlaps   the title here'],
      ['a short failed reason', 'x'],
      ['an absolute path', 'see /srv/app/file.ts'],
      ['a one-component path', 'see /secret'],
      ['a path after Chinese punctuation', '路径：/srv/app/file.ts'],
      ['a name inside Chinese prose', '这次align/Zz-Held做对了，可以采用。'],
      ['a name before a full stop', 'The remaining failure was align/Zz-Held.'],
      ['a name split by a non-space control', 'saw zz\u0000-held wrong'],
    ])('falls back for %s', (_w, text) => {
      const rr = text === 'x' ? { ...r, cases: [kase('align/a', {}, [item('fail', 'x')]), r.cases[1]!] } : r
      expect(cleanReason(text, rr, scrub)).toBe(G)
    })
    it('compares a failed reason and the advice after the same scrubbing', () => {
      const text = 'The button at /ho\u001b[0mme/me overlaps the title'
      const rr = result({ cases: [kase('align/a', {}, [item('fail', text)])] })
      expect(cleanReason(text, rr, scrub)).toBe(G)
    })
    it('keeps an ordinary reason, and what only looks like a name or a fixed text', () => {
      expect(clean('Both cases right; cost similar.')).toBe('Both cases right; cost similar.')
      expect(clean('seen in other/zz-held-2 and a-zz-held')).not.toBe(G)
      expect(clean('see https://example.com/x and a/b')).not.toBe(G)
      expect(clean('对了')).toBe('对了')
      expect(clean('没法判断')).toBe('没法判断')
      expect(cleanReason('fine', result({ cases: [kase('a/b', {}, [item('fail', '')])] }), scrub)).toBe('fine')
    })
    it('is one line with no control sequences, paths or uuids, also where a control splits them', () => {
      const out = clean('a\u001b[1mb\nc\u001b]0;t\u0007d session 12345678-1234-1234-12\u000034-123456789012 e')
      expect(out).toBe('ab cd session <id> e')
      expect(clean('~ ok /hom\u0000e/me')).not.toContain('/home')
      expect(clean('at /home\u0000/me/x/y')).toBe('at ~/x/y')
    })
  })
})

describe('the line on the feedback (#2037)', () => {
  const wrongCase = (name: string, fed: boolean): CaseRecord =>
    ({
      name,
      heldOut: false,
      right: false,
      runs: [{ right: false, items: [], costUsd: 0.01, seconds: 1 }],
      ...(fed ? { feedback: { reason: 'r', feedback: 'SECRET-TEXT', cause: 'prompt' } } : {}),
    }) as unknown as CaseRecord
  const withFeedback = (cases: CaseRecord[], feedback: RunResult['feedback']): RunResult =>
    ({
      run: '2027-01-05-0930',
      eval: 'layout',
      kind: 'part',
      model: 'claude-a-1',
      productionModel: 'claude-a-1',
      cases,
      notRun: [],
      ended: 'finished',
      stoppedBy: null,
      live: null,
      advice: null,
      seconds: 1,
      cost: { pricedUsd: 0.05, unpricedCalls: 0, waitedSeconds: 1 },
      feedback,
    }) as unknown as RunResult
  const lines = (r: RunResult) => after(r, { compared: { tag: 'none' }, json: null, scrub: (t) => t })
  const f = (over: Partial<NonNullable<RunResult['feedback']>>) => ({
    groups: null,
    missing: [],
    model: 'm',
    costUsd: 0.01,
    ...over,
  })
  const group = { reason: 'r', feedback: 'SECRET-TEXT', cause: 'prompt' as const, cases: ['a'] }

  it('says how many were put together into how many problems', () => {
    const r = withFeedback(
      [wrongCase('a', true), wrongCase('b', true), wrongCase('c', true)],
      f({ groups: [group, group] }),
    )
    expect(lines(r)).toContain('- 反馈：3 道错题归纳成 2 个问题，见报告')
  })

  it('says how many have feedback where one, or where they were not put together', () => {
    expect(lines(withFeedback([wrongCase('a', true)], f({})))).toContain('- 反馈：1 道错题写了反馈，见报告')
    expect(lines(withFeedback([wrongCase('a', true), wrongCase('b', true)], f({})))).toContain(
      '- 反馈：2 道错题写了反馈，见报告',
    )
  })

  it('adds how many are missing', () => {
    const r = withFeedback([wrongCase('a', true), wrongCase('b', false)], f({ missing: [{ case: 'b', why: 'limit' }] }))
    expect(lines(r)).toContain('- 反馈：1 道错题写了反馈，见报告；另有 1 道没写成')
    const g = withFeedback(
      [wrongCase('a', true), wrongCase('b', true), wrongCase('c', false)],
      f({ groups: [group], missing: [{ case: 'c', why: 'failed' }] }),
    )
    expect(lines(g)).toContain('- 反馈：2 道错题归纳成 1 个问题，见报告；另有 1 道没写成')
  })

  it('says all are missing, and has no line where there is no feedback', () => {
    const r = withFeedback(
      [wrongCase('a', false), wrongCase('b', false)],
      f({
        missing: [
          { case: 'a', why: 'failed' },
          { case: 'b', why: 'stopped' },
        ],
      }),
    )
    expect(lines(r)).toContain('- 反馈：2 道错题都没写成，见报告')
    expect(lines(withFeedback([wrongCase('a', false)], null)).filter((x) => x.startsWith('- 反馈'))).toEqual([])
    const older = withFeedback([wrongCase('a', false)], null)
    delete (older as Partial<RunResult>).feedback
    expect(lines(older).filter((x) => x.startsWith('- 反馈'))).toEqual([])
  })

  it('never prints what the model wrote', () => {
    const r = withFeedback([wrongCase('a', true)], f({ groups: [group] }))
    expect(lines(r).join('\n')).not.toContain('SECRET-TEXT')
  })

  it('is placed after the comparison and before the cost', () => {
    const l = lines(withFeedback([wrongCase('a', true)], f({})))
    const at = l.findIndex((x) => x.startsWith('- 反馈'))
    expect(l[at + 1]).toMatch(/^- 花费/)
  })
})
