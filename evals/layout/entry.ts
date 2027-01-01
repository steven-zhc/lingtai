/**
 * What `layout` measures: the prompt that names the two elements an `align` or a `same space` check is about, run by
 * production's own `runCases` on a real page.
 */
import { ABILITIES, type Browser, WriteFailed, asPlace, parseCases, placePrompt, runCases } from '@lingtai/verify'
import { Effect } from 'effect'

import { Fault, type RunContext, defineEval } from '../define.ts'
import { type Actual, type Expected, type Input, refsIn } from './grader.ts'

const ask = ABILITIES.find((a) => a.id === 'layout')!.asks[0]!

/** What `placePrompt` puts last: the snapshot is the tail of the prompt. */
const SNAPSHOT_MARK = '\nSnapshot:\n'
export const snapshotOf = (prompt: string): string => {
  const at = prompt.lastIndexOf(SNAPSHOT_MARK)
  return at < 0 ? '' : prompt.slice(at + SNAPSHOT_MARK.length)
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const only = (o: Record<string, unknown>, keys: readonly string[]) => Object.keys(o).find((k) => !keys.includes(k))

const useCases = (step: string, page: string) => parseCases(`## layout\n- do: open ${page}\n- ${step}`)

function layoutStep(step: string) {
  const parsed = useCases(step, '/page.html')
  if (!parsed.ok) return { refused: `"step" 读不懂：${parsed.refusals.map((r) => r.reason).join('; ')}` }
  const s = parsed.useCases[0]?.steps[1]
  return s?.kind === 'align' || s?.kind === 'space' ? s : { refused: '"step" 只能是 align 或 same space' }
}

function parse(input: unknown, expected: unknown): { input: Input; expected: Expected } | { refused: string } {
  const refuse = (refused: string) => ({ refused })
  if (!isRecord(input) || typeof input['step'] !== 'string') return refuse('"input" 要有 "step"')
  if (!isRecord(expected)) return refuse('"expected" 要是一个对象')
  const extra = only(input, ['step']) ?? only(expected, ['result', 'a', 'b', 'absent'])
  if (extra !== undefined) return refuse(`没有 "${extra}" 这个字段`)
  const { result, a, b, absent } = expected
  const label = (v: unknown): v is string | null => v === null || typeof v === 'string'
  if (result !== 'pass' && result !== 'fail') return refuse('"result" 只能是 "pass" 或 "fail"')
  if (!label(a) || (b !== undefined && !label(b))) return refuse('"a" 和 "b" 写元素，页面上没有就写 null')
  if (absent !== undefined && typeof absent !== 'string') return refuse('"absent" 是一段文字')
  const step = layoutStep(input['step'])
  if ('refused' in step) return step
  const inWindow = step.kind === 'space' && step.b === 'window'
  if (inWindow !== (b === undefined)) return refuse('和窗口比的时候不写 "b"，其他时候一定要写')
  if ((a === null || b === null) !== (absent !== undefined))
    return refuse('有元素写 null 时才写 "absent"，而且一定要写')
  return {
    input: { step: input['step'] },
    expected: { result, a, ...(b === undefined ? {} : { b }), ...(absent === undefined ? {} : { absent }) },
  }
}

/** `browser`, noting every measurement that failed: production tries again after one, and the second try hides it. */
function watched(browser: Browser, failed: (why: string) => void): Browser {
  return {
    useCase: (name, body) =>
      browser.useCase(name, (page) =>
        body({
          ...page,
          seen: (ref, box) =>
            page.seen(ref, box).pipe(Effect.tapError((e) => Effect.sync(() => failed(`量 ${ref} 出错：${e.message}`)))),
          window: () =>
            page.window().pipe(Effect.tapError((e) => Effect.sync(() => failed(`量窗口出错：${e.message}`)))),
        }),
      ),
  }
}

/** One step through `runCases`. */
function runOne(input: Input, c: RunContext): Effect.Effect<readonly Actual[], Fault> {
  return Effect.gen(function* () {
    const fault = (message: string) => Effect.fail(new Fault({ message }))
    const parsed = useCases(input.step, c.page)
    if (!parsed.ok) return yield* fault('"step" 读不懂')
    const broken: string[] = []
    const summary = yield* runCases(parsed.useCases, {
      browser: watched(c.browser, (why) => void broken.push(why)),
      model: c.model,
      spent: () => Effect.void,
      stash: () => Effect.fail(new WriteFailed({ message: 'no case has a look:' })),
      write: () => Effect.void,
      base: c.base,
      signal: c.signal,
      runStamp: c.stamp,
    }).pipe(Effect.orDie)
    if (broken.length > 0) return yield* fault(broken.join('；'))
    if (summary.end !== 'finished') return yield* fault(`这一步没有跑完（${summary.end}）`)
    const uc = summary.results[0]
    const [open, layout] = uc?.steps ?? []
    if (open?.status !== 'passed') return yield* fault(`页面没有打开：${open?.message ?? '没有结果'}`)
    if (layout?.status !== 'passed' && layout?.status !== 'failed') {
      return yield* fault(`这一步没有结果：${layout?.message ?? layout?.status ?? '没有这一步'}`)
    }
    if (uc!.status === 'broken') return yield* fault(`这一步坏了：${uc!.message ?? ''}`)
    if (c.calls.length === 0) return yield* fault('没有问过模型')
    return c.calls.map(({ prompt, answer }, i): Actual => {
      const place = answer.failure === null ? asPlace(answer.answer) : null
      return {
        snapshot: snapshotOf(prompt),
        named: place ?? { unread: answer.failure ?? `格式不对：${JSON.stringify(answer.answer).slice(0, 200)}` },
        result: i === c.calls.length - 1 && layout.status === 'passed' ? 'pass' : 'fail',
      }
    })
  })
}

export default defineEval<Input, Expected, Actual>({
  name: 'layout',
  prompt: {
    file: 'packages/verify/src/run.ts',
    function: 'placePrompt',
    samples: [
      {
        label: '比较两个元素',
        text: placePrompt({
          a: 'the heading "Totals"',
          b: 'the button "Close"',
          snapshot: '- generic [active]:\n  - heading "Totals" [level=2] [ref=e1]\n  - button "Close" [ref=e2]',
        }),
      },
      {
        label: '一个元素和窗口比，没有描述 B',
        text: placePrompt({ a: 'the heading "Card"', b: null, snapshot: '- heading "Card" [level=2] [ref=e1]' }),
      },
    ],
    answerForm: ask.schema!,
  },
  runtime: { agent: 'claude-code', model: ask.model!, modelAt: '`packages/verify/src/ports.ts` 的 `STEP_MODEL`' },
  parse,
  scenario: ({ step }) => {
    const s = layoutStep(step)
    return 'refused' in s ? s.refused : s.kind
  },
  run: runOne,
  dryAnswer: (expected, { prompt }) => {
    const refs = refsIn(snapshotOf(prompt), expected)
    if (refs instanceof Fault) return refs
    return { a: refs.a, ...(refs.b === undefined ? {} : { b: refs.b }), reason: 'from the expected result' }
  },
})
