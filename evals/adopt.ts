/**
 * When to adopt (ADR 0133 §7): the one place for the rules and their numbers, the same for every eval. Everything
 * here is pure and reads two saved runs.
 */
import type { CaseResult, Live, RunResult } from './define.ts'

export const RULES = {
  /** Each case runs three times. */
  runsPerCase: 3,
  /** Where one of the three is wrong, three times more. */
  confirmRuns: 3,
  /** A case got better or worse when its right runs differ by at least two. */
  changedBy: 2,
  /** Right runs fewer by 5% or more… */
  worseBy: 0.05,
  /** …and by at least three: do not adopt. */
  worseAtLeast: 3,
  /** Advice needs the shared cases to be 80% of each run. */
  sharedAtLeast: 0.8,
} as const

const wrongIn = (runs: readonly boolean[]) => runs.filter((r) => !r).length

/** Whether a case's first three runs ask for three more: one of them is wrong, and no more than one. */
export const needsConfirming = (runs: readonly boolean[]): boolean =>
  runs.length === RULES.runsPerCase && wrongIn(runs) === 1

/** All three right; or one wrong and then three more, all right. */
export function caseRight(runs: readonly boolean[]): boolean {
  const first = wrongIn(runs.slice(0, RULES.runsPerCase))
  const more = runs.slice(RULES.runsPerCase)
  return first === 0 || (first === 1 && more.length === RULES.confirmRuns && wrongIn(more) === 0)
}

/** The runs two results are compared on, since only these are as many in both. */
export const firstRuns = (c: CaseResult) => c.runs.slice(0, RULES.runsPerCase)
const rightRuns = (c: CaseResult) => firstRuns(c).filter((r) => r.right).length

export type Change = 'better' | 'worse' | 'wavered' | 'same'

export interface SharedCase {
  was: CaseResult
  now: CaseResult
  wasRuns: number
  nowRuns: number
  change: Change
}

export interface Comparison {
  /** The cases whose hash is in both runs. */
  shared: readonly SharedCase[]
  nowOnly: readonly CaseResult[]
  wasOnly: number
  overall: 'better' | 'worse' | 'mixed' | 'unchanged'
}

function changeOf(was: number, now: number): Change {
  if (now - was >= RULES.changedBy) return 'better'
  if (was - now >= RULES.changedBy) return 'worse'
  return was === now ? 'same' : 'wavered'
}

export function compare(now: RunResult, was: RunResult): Comparison {
  const before = new Map(was.cases.map((c) => [c.hash, c]))
  const shared = now.cases.flatMap((c): SharedCase[] => {
    const old = before.get(c.hash)
    if (old === undefined) return []
    const [wasRuns, nowRuns] = [rightRuns(old), rightRuns(c)]
    // Held out as it is now: a case that became one since is not named on the old run's side either.
    return [{ was: { ...old, heldOut: c.heldOut }, now: c, wasRuns, nowRuns, change: changeOf(wasRuns, nowRuns) }]
  })
  const better = shared.some((s) => s.change === 'better')
  const worse = shared.some((s) => s.change === 'worse')
  const hashes = new Set(shared.map((s) => s.now.hash))
  return {
    shared,
    nowOnly: now.cases.filter((c) => !hashes.has(c.hash)),
    wasOnly: was.cases.filter((c) => !hashes.has(c.hash)).length,
    overall: better && worse ? 'mixed' : better ? 'better' : worse ? 'worse' : 'unchanged',
  }
}

/** Why two runs cannot be compared at all, or null. */
export function incomparable(now: RunResult, was: RunResult): string | null {
  if (now.ended !== 'finished') return '这次没有考完'
  if (was.ended !== 'finished') return `${was.run} 那次没有考完`
  if (now.grader.kind !== was.grader.kind || now.grader.version !== was.grader.version) {
    return `打分方式不一样：${was.run} 是 ${was.grader.kind} 第 ${was.grader.version} 版，这次是 ${now.grader.kind} 第 ${now.grader.version} 版`
  }
  return compare(now, was).shared.length === 0 ? `和 ${was.run} 没有一道共同的题` : null
}

/** `row` is the row of the table in ADR 0133 §7. `recommend` is null where the agent decides. */
export interface Decision {
  row: 1 | 2 | 3 | 4 | 5 | 6
  recommend: 'keep' | 'unknown' | null
  why: string
}

export const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0)
const percent = (n: number) => `${(n * 100).toFixed(1)}%`

/** What code can say about a full run. `was` is the run `now.live` names, null where it is not to be found. */
export function decide(now: RunResult, was: RunResult | null, productionModel: string): Decision {
  const unknown = (why: string): Decision => ({ row: 1, recommend: 'unknown', why })
  const keep = (row: 2 | 3 | 4, why: string): Decision => ({ row, recommend: 'keep', why })
  if (now.ended !== 'finished') return unknown('中途断了')
  const wrong = now.cases.filter((c) => !c.right).length
  if (now.live === null) {
    return wrong > 0
      ? keep(2, `还没有在用的版本可比，所以一道都不能错；这次错了 ${wrong} 道`)
      : { row: 5, recommend: null, why: '还没有在用的版本可比，这次一道都没错' }
  }
  if (productionModel !== now.live.model && productionModel !== now.model) {
    return unknown(
      `正式用的模型是 ${productionModel}，既不是 live.json 写的 ${now.live.model}，也不是这次考的 ${now.model}：换过模型没有记下来，先用 --adopt 改对`,
    )
  }
  if (was === null) return unknown(`找不到在用的那次结果 ${now.live.run}`)
  const not = incomparable(now, was)
  if (not !== null) return unknown(not)
  const c = compare(now, was)
  const share = Math.min(c.shared.length / now.cases.length, c.shared.length / was.cases.length)
  if (share < RULES.sharedAtLeast) {
    return unknown(
      `共同的题只有 ${c.shared.length} 道（这次 ${now.cases.length} 道，在用的 ${was.cases.length} 道），不到八成；把在用的那一版再考一次`,
    )
  }
  if (c.shared.every((s) => s.was.right) && c.shared.some((s) => !s.now.right)) {
    return keep(3, '在共同的题上，在用的那版一道没错，这次有错')
  }
  if (c.overall === 'worse') return keep(4, '在共同的题上，有题变差，没有题变好')
  const [wasRuns, nowRuns] = [sum(c.shared.map((s) => s.wasRuns)), sum(c.shared.map((s) => s.nowRuns))]
  const fewer = wasRuns - nowRuns
  if (fewer >= RULES.worseAtLeast && fewer / wasRuns >= RULES.worseBy) {
    return keep(4, `做对的遍数从 ${wasRuns} 少到 ${nowRuns}，少了 ${percent(fewer / wasRuns)}`)
  }
  return { row: 6, recommend: null, why: '代码没有发现一定不能采用的理由' }
}

/** What is in the code now. */
export interface Present {
  promptHash: string
  model: string
}

/** Why `--adopt` refuses a run, or null. `adoptedBefore` is whether `live.json` ever named it. */
export function adoptRefusal(r: RunResult, present: Present, live: Live | null, adoptedBefore: boolean): string | null {
  if (r.kind !== 'full') return `${r.run} 只考了一部分；先运行 --full`
  if (r.ended !== 'finished') return `${r.run} 没有考完；再考一次 --full`
  if (r.prompt.hash !== present.promptHash) {
    return `考完以后提示词又改了（考的是 ${r.prompt.hash}，现在是 ${present.promptHash}）；把提示词改回去，或者再考一次 --full`
  }
  if (r.model !== present.model) {
    return `考的是 ${r.model}，正式用的是 ${present.model}；先把正式用的模型改掉并提交，再采用`
  }
  const same = r.live?.run === live?.run && r.live?.commit === live?.commit && r.live?.model === live?.model
  if (!same && !adoptedBefore) {
    return `${r.run} 考的时候在用的是 ${r.live?.run ?? '（没有）'}，现在是 ${live?.run ?? '（没有）'}，那次的建议已经过时；再考一次 --full`
  }
  return null
}

/** Why `live.json` is not what the code has now, or null: the free unit test's question. It asks for no run. */
export function liveMismatch(live: Live, r: RunResult | null, present: Present, name: string): string | null {
  const remedy = `考过现在这版就运行 pnpm evals ${name} --adopt <某次>`
  if (r === null || r.ended !== 'finished') return `live.json 写的 ${live.run} 没有考完的结果；${remedy}`
  if (r.prompt.hash !== present.promptHash) return `提示词和 live.json 那次考的不一样；${remedy}`
  return live.model === present.model ? null : `模型和 live.json 写的不一样；${remedy}`
}
