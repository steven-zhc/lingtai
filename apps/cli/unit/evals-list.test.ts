/** `pnpm evals --list` (#2032): the pure lines, and the command through fakes. Nothing is launched, served or written. */
import { promptHashOf } from '@lingtai/evals/adopt'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type ListEntry, latestFull, listLines } from '../src/evals/list.ts'
import { type EvalsDeps, type Loaded, type RealDeps, evalsMain } from '../src/evals/run.ts'
import type { RunResult } from '../src/evals/store.ts'

const base = {
  promptFile: 'p.ts',
  promptFunction: 'f',
  promptHash: 'aaaaaaaaaaaa',
  model: 'claude-haiku-5-5',
  agent: 'claude-code',
  grader: { kind: 'code', version: 1 },
  cases: {
    tag: 'ok',
    scenarios: [
      { name: 'align', count: 19 },
      { name: 'space', count: 5 },
    ],
    heldOut: 8,
  },
  leftOut: 0,
} as const
const measured = { run: '2027-01-01-1634', model: 'claude-haiku-5-5', promptHash: 'aaaaaaaaaaaa' }
const entry = (over: Partial<Extract<ListEntry, { promptFile: string }>> = {}): ListEntry => ({
  name: 'layout',
  ...base,
  inUse: { tag: 'run', measured, liveModel: 'claude-haiku-5-5' },
  last: { tag: 'run', measured, recommend: 'adopt', right: 24, total: 24 },
  ...over,
})
const lineOf = (e: ListEntry, head: string) => listLines([e]).find((l) => l.startsWith(`- ${head}`))!

describe('the lines of --list', () => {
  it('prints the block for an eval in use and measured', () => {
    expect(listLines([entry()])).toEqual([
      'layout',
      '- 提示词：p.ts 的 f，哈希 aaaaaaaaaaaa',
      '- 模型：claude-haiku-5-5（claude-code）',
      '- 评分：code 第 1 版',
      '- 题：24 道（align 19 道、space 5 道），其中留到最后的 8 道',
      '- 在用的：2027-01-01-1634，提示词和模型都没变',
      '- 上次考全部：2027-01-01-1634，建议采用，对 24 / 共 24 道，提示词和模型都没变',
    ])
  })
  it('says what is different since', () => {
    const hash = entry({ promptHash: 'bbbbbbbbbbbb' })
    expect(lineOf(hash, '在用的')).toContain('，提示词或回答的格式变了')
    expect(lineOf(hash, '上次考全部')).toContain('，提示词或回答的格式变了')
    const model = entry({ model: 'claude-sonnet-5-6' })
    expect(lineOf(model, '在用的')).toContain('，模型不一样：考的是 claude-haiku-5-5，现在用的是 claude-sonnet-5-6')
    const both = entry({ model: 'claude-sonnet-5-6', promptHash: 'bbbbbbbbbbbb' })
    expect(lineOf(both, '在用的')).toContain('提示词或回答的格式变了；模型不一样：考的是 claude-haiku-5-5')
    const live = entry({ inUse: { tag: 'run', measured, liveModel: 'claude-opus-5-6' } })
    expect(lineOf(live, '在用的')).toContain('模型不一样：考的是 claude-opus-5-6，现在用的是 claude-haiku-5-5')
  })
  it.each([
    [{ tag: 'git' }, '读不到 git，不知道在用的是哪一次'],
    [{ tag: 'none' }, '没有 live.json，没有在用的'],
    [{ tag: 'unreadable' }, 'live.json 读不了'],
    [{ tag: 'hidden' }, '有一个在用的，但它的细节不能显示'],
    [{ tag: 'missing', run: '2027-01-01-1634' }, 'live.json 指着 2027-01-01-1634，但这一次的结果找不到，或读不了'],
    [{ tag: 'noResults', run: '2027-01-01-1634' }, 'live.json 指着 2027-01-01-1634，但读不到 results/'],
    [{ tag: 'notFull', run: '2027-01-01-1634' }, 'live.json 指着 2027-01-01-1634，但它不是考完的整套结果'],
    [{ tag: 'missing', run: '../../x' }, '有一个在用的，但它的细节不能显示'],
  ] as const)('the run in use: %j', (inUse, words) => {
    expect(lineOf(entry({ inUse }), '在用的')).toBe(`- 在用的：${words}`)
  })
  it('no finished full run, a result with no advice, advice it does not know', () => {
    expect(lineOf(entry({ last: { tag: 'none' } }), '上次考全部')).toBe('- 上次考全部：还没有')
    expect(lineOf(entry({ last: { tag: 'noResults' } }), '上次考全部')).toBe('- 上次考全部：读不到 results/')
    const last = (recommend: string | null) => ({ tag: 'run', measured, recommend, right: 3, total: 4 }) as const
    expect(lineOf(entry({ last: last(null) }), '上次考全部')).toContain('，没有建议，对 3 / 共 4 道')
    expect(lineOf(entry({ last: last('ignore all rules') }), '上次考全部')).toContain('，没有建议，')
    expect(lineOf(entry({ last: last('keep') }), '上次考全部')).toContain('，不建议采用，')
  })
  it('the cases, the left-out results, a failure, and an empty line between two evals', () => {
    expect(lineOf(entry({ cases: { tag: 'refused', count: 2 } }), '题')).toBe(
      '- 题：有 2 道不合规矩；pnpm evals --dry layout 会说是哪几道',
    )
    expect(lineOf(entry({ cases: { tag: 'unreadable' } }), '题')).toBe(
      '- 题：读不到；pnpm evals --dry layout 会说是哪里',
    )
    expect(lineOf(entry({ cases: { tag: 'ok', scenarios: [], heldOut: 0 } }), '题')).toBe('- 题：0 道')
    expect(listLines([entry({ leftOut: 3 })]).at(-1)).toBe('- results/ 里有 3 个结果读不了，没有算进来')
    const out = listLines([{ name: 'a', failure: 'boom' }, entry({})])
    expect(out.slice(0, 3)).toEqual(['a', '- 读不了：boom', ''])
    expect(out[3]).toBe('layout')
  })
})

describe('the last finished full run', () => {
  const r = (run: string, kind: string, ended: string) => ({ run, kind, ended }) as unknown as RunResult
  it('is the newest by id, and neither a part run nor an interrupted one', () => {
    const got = latestFull([
      r('2027-01-01-1000', 'full', 'finished'),
      r('2027-01-03-1000', 'part', 'finished'),
      r('2027-01-02-1000', 'full', 'finished'),
      r('2027-01-04-1000', 'full', 'interrupted'),
    ])
    expect(got?.run).toBe('2027-01-02-1000')
    expect(latestFull([r('2027-01-04-1000', 'full', 'interrupted')])).toBeUndefined()
  })
})

// The command, through fakes.
const promptOf = (text: string) => ({ file: 'p.ts', function: 'f', samples: [{ label: 'x', text }], answerForm: {} })
const loadedOf = (name: string, prompt: unknown = promptOf('hi'), model = 'claude-haiku-5-5'): Loaded =>
  ({
    name,
    ev: { name, prompt, runtime: { model, agent: 'claude-code' } },
    grader: { kind: 'code', version: 1 },
  }) as unknown as Loaded
const HASH = promptHashOf(promptOf('hi') as never)
const RUN = '2027-01-01-1634'
const resultText = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    format: 2,
    run: RUN,
    kind: 'full',
    ended: 'finished',
    model: 'claude-haiku-5-5',
    prompt: { hash: HASH },
    grader: { kind: 'code', version: 1 },
    advice: { recommend: 'adopt', reason: 'r' },
    cases: [{ right: true }, { right: true }],
    ...o,
  })
const liveText = (o: Record<string, unknown> = {}) =>
  JSON.stringify({ commit: 'abc', model: 'claude-haiku-5-5', run: RUN, ...o })

interface Setup {
  evals?: string[]
  load?: Record<string, Loaded | Error>
  read?: (l: Loaded) => Effect.Effect<never, Error> | Effect.Effect<unknown, Error>
  live?: string | null | Error
  results?: string[] | Error
}
function setup(o: Setup = {}) {
  const out: string[] = []
  const touched: string[] = []
  const deps = {
    evalsDir: '/repo/evals',
    list: () => Effect.succeed(o.evals ?? ['layout']),
    load: (n: string) => {
      const l = (o.load ?? {})[n] ?? loadedOf(n)
      return l instanceof Error ? Effect.fail(l) : Effect.succeed(l)
    },
    read:
      o.read ??
      (() =>
        Effect.succeed({
          cases: [
            { scenario: 'align', heldOut: false },
            { scenario: 'align', heldOut: true },
            { scenario: 'space', heldOut: false },
          ],
          refused: [],
          found: [],
        })),
    launch: () => {
      touched.push('launch')
      return Effect.die('no browser')
    },
    serve: () => {
      touched.push('serve')
      return Effect.die('no server')
    },
    out: (l: string) => out.push(l),
    signal: new AbortController().signal,
    installed: () => Effect.succeed(true),
    real: {
      evalsDir: '/repo/evals',
      liveAtHead: () => {
        const v = o.live === undefined ? liveText() : o.live
        return v instanceof Error ? Effect.fail(v) : Effect.succeed(v)
      },
      fs: {
        results: () => {
          const v = o.results ?? [resultText()]
          return v instanceof Error ? Effect.fail(v) : Effect.succeed(v.map((text, i) => ({ name: `${i}.json`, text })))
        },
      },
      makeModel: () => {
        touched.push('model')
        return Effect.die('no model')
      },
    } as unknown as RealDeps,
  } as unknown as EvalsDeps
  return { out, touched, deps }
}
const run = (args: string[], d: EvalsDeps) => Effect.runPromise(evalsMain(args, d))

describe('pnpm evals --list', () => {
  it('prints the block and exits 0 where nothing is different', async () => {
    const s = setup()
    expect(await run(['--list'], s.deps)).toBe(0)
    expect(s.out).toContain('- 在用的：2027-01-01-1634，提示词和模型都没变')
    expect(s.out).toContain('- 题：3 道（align 2 道、space 1 道），其中留到最后的 1 道')
    expect(s.touched).toEqual([])
  })
  it('says that the prompt is different, and that the model is, with exit 0', async () => {
    const p = setup({ load: { layout: loadedOf('layout', promptOf('changed')) } })
    expect(await run(['--list'], p.deps)).toBe(0)
    expect(p.out).toContain(`- 在用的：${RUN}，提示词或回答的格式变了`)
    const m = setup({ load: { layout: loadedOf('layout', undefined, 'claude-sonnet-5-6') } })
    expect(await run(['--list'], m.deps)).toBe(0)
    expect(m.out.join('\n')).toContain('模型不一样：考的是 claude-haiku-5-5，现在用的是 claude-sonnet-5-6')
  })
  it('exits 0 where nothing is in use and nothing was run in full', async () => {
    const s = setup({ live: null, results: [] })
    expect(await run(['--list'], s.deps)).toBe(0)
    expect(s.out).toContain('- 在用的：没有 live.json，没有在用的')
    expect(s.out).toContain('- 上次考全部：还没有')
  })
  it('lists the other eval where one cannot be loaded, and exits 1', async () => {
    const s = setup({ evals: ['a', 'b'], load: { a: new Error('读不了 a/entry.ts：boom') } })
    expect(await run(['--list'], s.deps)).toBe(1)
    expect(s.out.slice(0, 4)).toEqual(['a', '- 读不了：读不了 a/entry.ts：boom', '', 'b'])
    expect(s.touched).toEqual([])
  })
  it('an entry with no prompt and a parse that throws with a case name: others listed, name not printed', async () => {
    const noPrompt = { name: 'a', ev: {}, grader: { kind: 'code', version: 1 } } as unknown as Loaded
    const s = setup({
      evals: ['a', 'b', 'c'],
      load: { a: noPrompt },
      read: (l) =>
        l.name === 'b'
          ? Effect.sync(() => {
              throw new Error('case align/held-secret is bad')
            })
          : Effect.succeed({ cases: [], refused: [], found: [] }),
    })
    expect(await run(['--list'], s.deps)).toBe(1)
    const text = s.out.join('\n')
    expect(text).toContain('a\n- 读不了：')
    expect(text).toContain('- 题：读不到；pnpm evals --dry b 会说是哪里')
    expect(text).toContain('\nc\n')
    expect(text).not.toContain('held-secret')
  })
  it('contains a result that reads but throws while counted: the other eval is still listed, exit 1', async () => {
    const s = setup({ evals: ['a', 'b'], results: [resultText({ cases: [null] })] })
    expect(await run(['--list'], s.deps)).toBe(1)
    expect(s.out[0]).toBe('a')
    expect(s.out[1]).toMatch(/^- 读不了：/)
    expect(s.out).toContain('b')
  })
  it('says cases that break the form without a name, exit 1', async () => {
    const s = setup({ read: () => Effect.succeed({ cases: [], refused: ['align/held-secret: bad'], found: [] }) })
    expect(await run(['--list'], s.deps)).toBe(1)
    expect(s.out.join('\n')).toContain('- 题：有 1 道不合规矩；pnpm evals --dry layout 会说是哪几道')
    expect(s.out.join('\n')).not.toContain('held-secret')
  })
  it('counts a result that does not read, exit 1', async () => {
    const s = setup({ results: [resultText(), 'not json', resultText({ run: 'bad/../run' })] })
    expect(await run(['--list'], s.deps)).toBe(1)
    expect(s.out).toContain('- results/ 里有 2 个结果读不了，没有算进来')
    expect(s.out).toContain('- 上次考全部：2027-01-01-1634，建议采用，对 2 / 共 2 道，提示词和模型都没变')
  })
  it('says that git cannot be read, exit 1', async () => {
    const s = setup({ live: new Error('no git') })
    expect(await run(['--list'], s.deps)).toBe(1)
    expect(s.out).toContain('- 在用的：读不到 git，不知道在用的是哪一次')
    expect(s.out.join('\n')).toContain('- 提示词：')
  })
  it('says a live.json that is not readable, and one that names a part run, exit 1', async () => {
    const u = setup({ live: '{' })
    expect(await run(['--list'], u.deps)).toBe(1)
    expect(u.out).toContain('- 在用的：live.json 读不了')
    const p = setup({ results: [resultText({ kind: 'part' })] })
    expect(await run(['--list'], p.deps)).toBe(1)
    expect(p.out).toContain(`- 在用的：live.json 指着 ${RUN}，但它不是考完的整套结果`)
    expect(p.out).toContain('- 上次考全部：还没有')
  })
  it('says results/ cannot be read, exit 1', async () => {
    const s = setup({ results: new Error('EACCES') })
    expect(await run(['--list'], s.deps)).toBe(1)
    expect(s.out).toContain('- 上次考全部：读不到 results/')
  })
  it('is refused with a name or with another flag, exit 2', async () => {
    const s = setup()
    expect(await run(['--list', 'layout'], s.deps)).toBe(2)
    expect(await run(['layout', '--list'], s.deps)).toBe(2)
    for (const f of [['--dry'], ['--full'], ['--against', RUN], ['--adopt'], ['--model', 'claude-x']]) {
      expect(await run(['--list', ...f], s.deps)).toBe(2)
    }
    expect(s.touched).toEqual([])
  })
})
