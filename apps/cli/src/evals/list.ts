/**
 * What `pnpm evals --list` says (#2032): one block for each eval. A pure function over facts the runner gathered; it
 * says what is different since a run, never that a run is needed, and it prints only counts, the code's own words and
 * values that pass `RUN_NAME` or `MODEL_NAME`. It never prints a case's name or the text of a result.
 */
import { ADVICE_WORD } from './report.ts'
import { MODEL_NAME, RUN_NAME, type RunResult } from './store.ts'

/** The run `--adopt` takes where it is given none: the newest id among the finished full runs. */
export const latestFull = (results: Iterable<RunResult>): RunResult | undefined => {
  let best: RunResult | undefined
  for (const r of results) {
    if (r.kind !== 'full' || r.ended !== 'finished') continue
    if (best === undefined || r.run > best.run) best = r
  }
  return best
}

/** One run as it was measured, against which the present is compared. */
export interface Measured {
  run: string
  model: string
  promptHash: string
}

export type InUseFacts =
  | { tag: 'git' }
  | { tag: 'none' }
  | { tag: 'unreadable' }
  /** `live.json` is readable but its `run` or `model` is not of the form of a run or a model. */
  | { tag: 'hidden' }
  | { tag: 'noResults'; run: string }
  | { tag: 'missing'; run: string }
  | { tag: 'notFull'; run: string }
  /** `liveModel` is `live.json`'s own `model`. */
  | { tag: 'run'; measured: Measured; liveModel: string }

export type LastFacts =
  | { tag: 'none' }
  | { tag: 'noResults' }
  | {
      tag: 'run'
      measured: Measured
      /** The advice as saved, or null; a value that is not one of the three is not known. */
      recommend: string | null
      right: number
      total: number
    }

export type CasesFacts =
  | { tag: 'ok'; scenarios: readonly { name: string; count: number }[]; heldOut: number }
  | { tag: 'refused'; count: number }
  | { tag: 'unreadable' }

export type ListEntry =
  | { name: string; failure: string }
  | {
      name: string
      promptFile: string
      promptFunction: string
      promptHash: string
      model: string
      agent: string
      grader: { kind: string; version: number }
      cases: CasesFacts
      inUse: InUseFacts
      last: LastFacts
      /** How many files of `results/` did not read; they are left out of the choice of the last full run. */
      leftOut: number
    }

/** Whether a block says that something went wrong, which makes the command exit 1. */
export const hasProblem = (e: ListEntry): boolean => {
  if ('failure' in e) return true
  if (e.cases.tag !== 'ok') return true
  if (e.leftOut > 0) return true
  if (e.last.tag === 'noResults') return true
  return !['none', 'run'].includes(e.inUse.tag)
}

const HIDDEN = '有一个在用的，但它的细节不能显示'

const shown = (run: string): string => (RUN_NAME.test(run) ? run : HIDDEN)

/** What is different since a run, in words; the model of `live.json` counts as well where it is given. */
const sinceOf = (m: Measured, now: { promptHash: string; model: string }, liveModel?: string): string => {
  const parts: string[] = []
  if (m.promptHash !== now.promptHash) parts.push('提示词或回答的格式变了')
  const one = m.model !== now.model ? m.model : liveModel !== undefined && liveModel !== now.model ? liveModel : null
  if (one !== null) parts.push(`模型不一样：考的是 ${one}，现在用的是 ${now.model}`)
  return parts.length === 0 ? '提示词和模型都没变' : parts.join('；')
}

const inUseLine = (e: Exclude<ListEntry, { failure: string }>): string => {
  const f = e.inUse
  switch (f.tag) {
    case 'git':
      return '读不到 git，不知道在用的是哪一次'
    case 'none':
      return '没有 live.json，没有在用的'
    case 'unreadable':
      return 'live.json 读不了'
    case 'hidden':
      return HIDDEN
    case 'noResults':
      return RUN_NAME.test(f.run) ? `live.json 指着 ${f.run}，但读不到 results/` : HIDDEN
    case 'missing':
      return RUN_NAME.test(f.run) ? `live.json 指着 ${f.run}，但这一次的结果找不到，或读不了` : HIDDEN
    case 'notFull':
      return RUN_NAME.test(f.run) ? `live.json 指着 ${f.run}，但它不是考完的整套结果` : HIDDEN
    case 'run':
      return RUN_NAME.test(f.measured.run) && MODEL_NAME.test(f.measured.model) && MODEL_NAME.test(f.liveModel)
        ? `${f.measured.run}，${sinceOf(f.measured, { promptHash: e.promptHash, model: e.model }, f.liveModel)}`
        : HIDDEN
  }
}

const lastLine = (e: Exclude<ListEntry, { failure: string }>): string => {
  const f = e.last
  if (f.tag === 'none') return '还没有'
  if (f.tag === 'noResults') return '读不到 results/'
  const advice =
    f.recommend === 'adopt' || f.recommend === 'keep' || f.recommend === 'unknown'
      ? ADVICE_WORD[f.recommend]
      : '没有建议'
  return `${shown(f.measured.run)}，${advice}，对 ${f.right} / 共 ${f.total} 道，${sinceOf(f.measured, { promptHash: e.promptHash, model: e.model })}`
}

const casesLine = (c: CasesFacts, name: string): string => {
  switch (c.tag) {
    case 'refused':
      return `有 ${c.count} 道不合规矩；pnpm evals --dry ${name} 会说是哪几道`
    case 'unreadable':
      return `读不到；pnpm evals --dry ${name} 会说是哪里`
    case 'ok': {
      const total = c.scenarios.reduce((n, s) => n + s.count, 0)
      if (total === 0) return '0 道'
      const by = c.scenarios.map((s) => `${s.name} ${s.count} 道`).join('、')
      return `${total} 道（${by}），其中留到最后的 ${c.heldOut} 道`
    }
  }
}

/** The lines of one block. */
const blockOf = (e: ListEntry): string[] => {
  if ('failure' in e) return [e.name, `- 读不了：${e.failure}`]
  const lines = [
    e.name,
    `- 提示词：${e.promptFile} 的 ${e.promptFunction}，哈希 ${e.promptHash}`,
    `- 模型：${e.model}（${e.agent}）`,
    `- 评分：${e.grader.kind} 第 ${e.grader.version} 版`,
    `- 题：${casesLine(e.cases, e.name)}`,
    `- 在用的：${inUseLine(e)}`,
    `- 上次考全部：${lastLine(e)}`,
  ]
  if (e.leftOut > 0) lines.push(`- results/ 里有 ${e.leftOut} 个结果读不了，没有算进来`)
  return lines
}

/** Every block in order, an empty line between two. */
export function listLines(entries: readonly ListEntry[]): string[] {
  return entries.flatMap((e, i) => (i === 0 ? blockOf(e) : ['', ...blockOf(e)]))
}
