/**
 * The flow of `pnpm evals` (ADR 0133 §7–§9) over a small eval of its own, with a model that answers from the test: full
 * runs, `--adopt`, parts and what each refuses. The files and git are real, in a scratch repository; there is no
 * browser and no call. `evals/layout/poc/flow.sh` does the same with `layout` and a real page.
 *
 * Run only this file: `pnpm exec vitest run --project integration apps/cli/integration/evals-flow.test.ts`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Model, ModelAnswer } from '@lingtai/verify'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type Eval, Fault, type RunResult, codeGrader } from '../../../evals/define.ts'
import { SUMMARY_MODEL } from '../../../evals/summary.ts'
import { type EvalsDeps, evalsMain } from '../src/evals/run.ts'
import { gitIn } from '../src/evals/store.ts'

const grader = codeGrader<{ say: string }, string, unknown>({
  version: 1,
  items: { said: { passed: '说对', short: '说的' } },
  check: ({ expected, actual }) =>
    actual === 'broken page'
      ? new Fault({ message: '页面坏了' })
      : [{ item: 'said', reason: `${String(actual)}`, result: actual === expected ? 'pass' : 'fail' }],
})

let root: string
let home: string
let minute: number
let prompt: string
let productionModel: string
/** What the model says: by case, each run in turn, the last repeating. A case that is not here is answered right. */
let script: Record<string, (string | ModelAnswer)[]>
let summary: unknown[]
let asked: string[]

const entry = (): Eval<{ say: string }, string, unknown> => ({
  name: 'echo',
  prompt: { file: 'f.ts', function: 'f', samples: [{ label: '一种', text: prompt }], answerForm: {} },
  runtime: { agent: 'claude-code', model: productionModel, modelAt: 'f.ts' },
  parse: (input, expected) => ({ input: input as { say: string }, expected: expected as string }),
  scenario: () => 'say',
  run: (input, c) =>
    c.model
      .ask({ prompt: `${prompt} ${input.say}`, schema: {}, model: 'm', signal: c.signal, callId: c.stamp })
      .pipe(Effect.map((a) => [a.answer])),
  dryAnswer: (expected) => expected,
})

const evals = (...args: string[]) => {
  const out: string[] = []
  const turns: Record<string, number> = {}
  const model: Model = {
    ask: (q) =>
      Effect.sync(() => {
        asked.push(q.model)
        if (q.model === SUMMARY_MODEL) return { answer: summary.shift() ?? null, costUsd: 0.01, failure: null }
        const say = q.prompt.split(' ').at(-1)!
        const turn = (turns[say] = (turns[say] ?? -1) + 1)
        const said = script[say]?.[Math.min(turn, script[say].length - 1)] ?? say
        return typeof said === 'string' ? { answer: said, costUsd: 0.001, failure: null } : said
      }),
  }
  const deps: EvalsDeps = {
    evalsDir: join(root, 'evals'),
    home,
    load: () => Effect.succeed({ entry: entry(), grader } as never),
    launch: () => Effect.succeed({} as never),
    serve: () => Effect.succeed('http://x'),
    installed: () => Effect.succeed(true),
    makeModel: () => Effect.succeed(model),
    git: gitIn(root),
    now: () => new Date(Date.UTC(2027, 0, 5, 9, minute)),
    out: (l) => void out.push(l),
    signal: new AbortController().signal,
  }
  return Effect.runPromise(evalsMain(args, deps)).then((code) => ({ code, out: out.join('\n') }))
}
const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()
const result = (run: string) =>
  JSON.parse(readFileSync(join(root, `evals/echo/results/${run}.json`), 'utf8')) as RunResult
const live = () => JSON.parse(readFileSync(join(root, 'evals/echo/live.json'), 'utf8')) as { run: string }
const change = (to: string) => {
  prompt = to
  writeFileSync(join(root, 'prompt.txt'), to)
  git('add', 'prompt.txt')
  git('commit', '-qm', `prompt: ${to}`)
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'evals-flow-'))
  home = mkdtempSync(join(tmpdir(), 'evals-home-'))
  minute = 30
  productionModel = 'claude-haiku-5-5'
  script = {}
  summary = []
  asked = []
  for (const [i, say] of ['one', 'two', 'three', 'four', 'five'].entries()) {
    const at = join(root, 'evals/echo/cases/say', say)
    mkdirSync(at, { recursive: true })
    writeFileSync(
      join(at, 'case.json'),
      JSON.stringify({ input: { say }, expected: say, why: 'it is said', heldOut: i === 4 }),
    )
  }
  git('init', '-q')
  git('config', 'user.name', 'x')
  git('config', 'user.email', 'x@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('add', '-A')
  change('old')
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

describe('a full run', () => {
  it('is measured, adopted, beaten and the better one adopted, each adoption being a commit of its own two paths', async () => {
    script = { one: ['uno', 'uno', 'one'] }
    summary = [{ reason: '错了一道。' }]
    const first = await evals('echo', '--full')
    expect(first.out).toContain('echo：不建议采用')
    expect(result('2027-01-05-0930')).toMatchObject({ live: null, against: null, advice: { recommend: 'keep' } })
    expect(asked.filter((m) => m !== SUMMARY_MODEL)).toHaveLength(15)
    const kept = JSON.parse(readFileSync(join(home, 'evals/echo/2027-01-05-0930/summary-1.json'), 'utf8')) as object
    expect(kept).toMatchObject({ answer: { reason: '错了一道。' }, costUsd: 0.01 })
    expect(Object.keys(kept)).toContain('prompt')
    expect(git('status', '--porcelain')).toContain('evals/echo/results/')

    writeFileSync(join(root, 'mine.txt'), 'staged by a person')
    git('add', 'mine.txt')
    expect((await evals('echo', '--adopt')).code).toBe(0)
    expect(git('show', '--name-only', '--format=%s', 'HEAD').split('\n').filter(Boolean)).toEqual([
      'evals(echo): adopt 2027-01-05-0930',
      'evals/echo/live.json',
      'evals/echo/results/2027-01-05-0930.json',
      'evals/echo/results/2027-01-05-0930.md',
    ])
    expect(git('status', '--porcelain')).toBe('A  mine.txt')
    git('commit', '-qm', 'mine')

    change('new')
    minute = 40
    script = { two: ['dos', 'two'] }
    summary = [{ reason: '更好。', recommend: 'adopt' }]
    const second = await evals('echo', '--full')
    expect(second.out).toContain('echo：建议采用')
    const now = result('2027-01-05-0940')
    expect(now).toMatchObject({
      live: live(),
      against: '2027-01-05-0930',
      commit: git('rev-parse', '--short=9', 'HEAD^{}'),
    })
    expect(now.cases.find((c) => c.name === 'say/two')).toMatchObject({ right: true, runs: { length: 6 } })
    expect((await evals('echo', '--adopt')).code).toBe(0)
    expect(live().run).toBe('2027-01-05-0940')
    // Again: nothing to commit, and no refusal.
    expect((await evals('echo', '--adopt')).out).toContain('已经记下过了')

    // Back to the old prompt: its run was adopted before, so it can be again.
    change('old')
    expect((await evals('echo', '--adopt', '2027-01-05-0930')).code).toBe(0)
    expect(live().run).toBe('2027-01-05-0930')

    const beside = await evals('echo', '--against', '2027-01-05-0930')
    expect(beside.out).toContain('# echo：2027-01-05-0940 和 2027-01-05-0930 比，变好')
  })

  it('refuses code that is not committed, and a minute that is taken', async () => {
    writeFileSync(join(root, 'prompt.txt'), 'changed')
    const r = await evals('echo', '--full')
    expect([r.code, asked.length]).toEqual([1, 0])
    expect(r.out).toContain(' M prompt.txt')
    git('checkout', 'prompt.txt')
    summary = [{ reason: 'x', recommend: 'adopt' }]
    expect((await evals('echo', '--full')).code).toBe(0)
    asked = []
    expect((await evals('echo', '--full')).out).toContain('2027-01-05-0930 已经有了')
    expect(asked).toEqual([])
  })

  it('stops at a fault, saves what it has, asks no advice, and cannot be adopted', async () => {
    script = { one: ['one', 'broken page'] }
    const r = await evals('echo', '--full')
    expect(r.code).toBe(1)
    expect(result('2027-01-05-0930')).toMatchObject({
      ended: 'interrupted',
      advice: { recommend: 'unknown', model: null },
    })
    // What broke comes first, whatever was under way beside it.
    const { cases, notRun } = result('2027-01-05-0930')
    expect(notRun[0]).toEqual({ name: 'say/one', heldOut: false, why: '页面坏了' })
    expect(cases.length + notRun.length).toBe(5)
    expect(asked).not.toContain(SUMMARY_MODEL)
    expect((await evals('echo', '--adopt', '2027-01-05-0930')).out).toContain('没有考完')
  })

  it('tries a failed service once more: a second failure interrupts, and a second timeout is a wrong answer', async () => {
    const failed = (failure: string): ModelAnswer => ({ answer: null, costUsd: null, failure })
    summary = [{ reason: 'x', recommend: 'adopt' }]
    script = { one: [failed('crash: 529'), 'one'] }
    await evals('echo', '--full')
    expect(result('2027-01-05-0930')).toMatchObject({ ended: 'finished', cost: { unpricedCalls: 1 } })
    minute = 31
    script = { one: [failed('crash: 529')] }
    await evals('echo', '--full')
    expect(result('2027-01-05-0931').notRun[0]?.why).toContain('重来一次还是出错：crash: 529')
    minute = 32
    script = { one: [failed('timeout: 120000ms'), failed('timeout: 120000ms'), 'one'] }
    summary = [{ reason: 'x' }]
    await evals('echo', '--full')
    const c = result('2027-01-05-0932').cases.find((x) => x.name === 'say/one')!
    expect(c.runs.map((x) => x.right)).toEqual([false, true, true, true, true, true])
  })

  it('cannot tell where the agent gave no advice twice, and stands by what code decided', async () => {
    await evals('echo', '--full')
    expect(asked.filter((m) => m === SUMMARY_MODEL)).toHaveLength(2)
    expect(result('2027-01-05-0930').advice).toMatchObject({ recommend: 'unknown' })
    minute = 31
    script = { one: ['uno'] }
    await evals('echo', '--full')
    expect(result('2027-01-05-0931').advice).toMatchObject({ recommend: 'keep' })
  })
})

describe('a part', () => {
  it('runs the ordinary cases on code as it is, under the home, and changes nothing in the repository', async () => {
    writeFileSync(join(root, 'prompt.txt'), 'changed')
    const before = git('status', '--porcelain')
    const r = await evals('echo/say')
    expect(r.code).toBe(0)
    expect(asked).toHaveLength(12)
    expect(git('status', '--porcelain')).toBe(before)
    const at = join(home, 'evals/echo/2027-01-05-0930')
    expect(readdirSync(at).sort()).toEqual(['report.md', 'result.json', 'say'])
    expect(existsSync(join(at, 'say/one/3/call-1.json'))).toBe(true)
    expect(existsSync(join(at, 'say/one/3/grade.json'))).toBe(true)
    expect(JSON.parse(readFileSync(join(at, 'result.json'), 'utf8'))).toMatchObject({
      kind: 'part',
      uncommittedChanges: true,
      advice: null,
    })
    expect((await evals('echo', '--adopt', '2027-01-05-0930')).out).toContain('不在仓库里')
  })

  it('does not run a held-out case, and --dry asks no model', async () => {
    expect((await evals('echo/say/five')).out).toContain('只有 --full 才考')
    expect((await evals('--dry', 'echo')).out).toContain('5 / 5 道对')
    expect(asked).toEqual([])
  })
})
