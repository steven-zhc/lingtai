/**
 * When a case is right (ADR 0133 §7): the one place for the rule and its numbers, the same for every eval. Everything
 * here is pure. Comparing two saved runs (#2015) is at the bottom.
 */

export const RULES = {
  /** Each case runs three times. */
  runsPerCase: 3,
  /** Where exactly one of the three is wrong, three times more. */
  confirmRuns: 3,
  /** The shared cases are at least this many in 100 of each run's cases (row 1). */
  sharedAtLeast: 80,
  /** Fewer right runs than the version in use, at least this many (row 4)... */
  fewerRunsAtLeast: 3,
  /** ...and at least this many in 100 of the version in use's right runs. */
  fewerShareAtLeast: 5,
} as const

/** Where no case was asked on both sides. */
export const NO_SHARED_CASE = '没有一道题两边都考了'

const wrongIn = (runs: readonly boolean[]) => runs.filter((r) => !r).length

/** Whether a case's first three runs ask for three more: one of them is wrong, and no more than one. */
export const needsConfirming = (runs: readonly boolean[]): boolean =>
  runs.length === RULES.runsPerCase && wrongIn(runs) === 1

/** All three right; or one wrong and then three more, all right. Two or three wrong ends it: the case is wrong. */
export function caseRight(runs: readonly boolean[]): boolean {
  const first = wrongIn(runs.slice(0, RULES.runsPerCase))
  const more = runs.slice(RULES.runsPerCase)
  return first === 0 || (first === 1 && more.length === RULES.confirmRuns && wrongIn(more) === 0)
}

/*
 * Comparing two saved runs (ADR 0133 §7, #2015). The shapes below are what the comparison reads of a result; the
 * CLI's `RunResult` has them all, and is not imported here because `apps/cli` depends on this package.
 */

export interface CaseLike {
  name: string
  hash: string
  heldOut: boolean
  right: boolean
  /** The hash of the prompt that was sent; absent where the result did not record it. */
  promptHash?: string | null
  runs: readonly { right: boolean; costUsd: number | null; seconds: number; secondCall: unknown }[]
}

export interface RunLike {
  run: string
  ended: string
  model: string
  /** The model production uses; absent where the result did not record it. */
  productionModel?: string
  /** What HEAD's `live.json` held; a `{ unreadable }`, or null where HEAD has none. */
  live?: { model: string; run: string } | { unreadable: string | null } | null
  grader: { kind: string; version: number }
  prompt: { hash: string; texts?: readonly string[] }
  cases: readonly CaseLike[]
}

/** What the run is compared with. */
export type Was =
  /** There is no `live.json` in HEAD: nothing is compared. */
  | { tag: 'none' }
  | { tag: 'unreadable' }
  /** The run a `live.json` or `--against` names, which is not among the saved results or cannot be read. */
  | { tag: 'missing'; run: string }
  | { tag: 'run'; result: RunLike }

export type Listed = 'better' | 'worse' | 'newlyWrong' | 'newlyRight' | 'wavered' | 'bothWrong'

export interface SharedCase {
  name: string
  heldOut: boolean
  list: Listed | null
  /** Right runs among the first three, then and now. */
  wasFirst: number
  nowFirst: number
  wasRight: boolean
  nowRight: boolean
  /** The prompt's hash is the same and the prompt that was sent for this case is not. */
  formChanged: boolean
}

const firstRight = (c: CaseLike): number => c.runs.slice(0, RULES.runsPerCase).filter((r) => r.right).length

/**
 * The one list a shared case is in, the first that fits. `right` is looked at before a difference of one, because it
 * also catches a difference of none: 2 of 3, then 3 of 3 before and 2 of 3 and a second three that fails now.
 */
export function listOf(was: CaseLike, now: CaseLike): Listed | null {
  const d = firstRight(now) - firstRight(was)
  if (d >= 2) return 'better'
  if (d <= -2) return 'worse'
  if (was.right && !now.right) return 'newlyWrong'
  if (!was.right && now.right) return 'newlyRight'
  if (d !== 0) return 'wavered'
  if (!was.right && !now.right) return 'bothWrong'
  return null
}

export type Overall = 'better' | 'worse' | 'mixed' | 'unchanged'

export interface Side {
  runs: number
  right: number
  askedAgain: number
  costUsd: number | null
  seconds: number
  /** Per scenario (the part of a name before the `/`): cases and cases right. */
  scenarios: Record<string, { cases: number; right: number }>
  heldOut: number
}

export interface Comparison {
  /** The run compared with. */
  against: string
  againstModel: string
  model: string
  overall: Overall
  shared: SharedCase[]
  /** Wrong cases of this run that the other has no case for (by case hash). */
  notShared: { name: string; heldOut: boolean }[]
  /** The first three runs of the shared cases, on each side. */
  was: Side
  now: Side
  /** Where either side has a call without a price, the cost is not compared. */
  costComparable: boolean
}

export const sideOf = (cases: readonly CaseLike[]): Side => {
  const runs = cases.flatMap((c) => c.runs.slice(0, RULES.runsPerCase))
  const costs = runs.map((r) => r.costUsd)
  const scenarios: Side['scenarios'] = {}
  for (const c of cases) {
    const s = (scenarios[c.name.split('/')[0]!] ??= { cases: 0, right: 0 })
    s.cases += 1
    if (c.right) s.right += 1
  }
  return {
    runs: runs.length,
    right: runs.filter((r) => r.right).length,
    askedAgain: runs.filter((r) => r.secondCall !== null && r.secondCall !== undefined).length,
    costUsd: costs.some((x) => x === null) ? null : (costs as number[]).reduce((a, b) => a + b, 0),
    seconds: runs.reduce((a, r) => a + r.seconds, 0),
    scenarios,
    heldOut: cases.filter((c) => c.heldOut).length,
  }
}

/** Why two runs cannot be compared, or null where they can. A different model is not a reason. */
export function incomparable(now: RunLike, was: Was): string | null {
  if (now.ended !== 'finished') return '这次没有考完'
  if (was.tag === 'unreadable') return 'live.json 读不了'
  if (was.tag === 'missing') return `${was.run} 这一次的结果找不到，或读不了`
  if (was.tag === 'none') return null
  const w = was.result
  if (w.ended !== 'finished') return `${w.run} 没有考完`
  if (w.grader.kind !== now.grader.kind || w.grader.version !== now.grader.version) {
    return `评分不一样：${w.run} 是 ${w.grader.kind} 第 ${w.grader.version} 版，这次是 ${now.grader.kind} 第 ${now.grader.version} 版`
  }
  const hashes = new Set(w.cases.map((c) => c.hash))
  if (!now.cases.some((c) => hashes.has(c.hash))) return NO_SHARED_CASE
  return null
}

export type Compared = { tag: 'none' } | { tag: 'cannot'; reason: string } | { tag: 'compared'; comparison: Comparison }

export function compare(now: RunLike, was: Was): Compared {
  if (was.tag === 'none') return { tag: 'none' }
  const reason = incomparable(now, was)
  if (reason !== null || was.tag !== 'run') return { tag: 'cannot', reason: reason ?? '没法比' }
  const w = was.result
  const byHash = new Map(w.cases.map((c) => [c.hash, c]))
  const pairs = now.cases.flatMap((c) => {
    const o = byHash.get(c.hash)
    return o === undefined ? [] : [{ was: o, now: c }]
  })
  const shared: SharedCase[] = pairs.map(({ was: o, now: c }) => ({
    name: c.name,
    // Held out since the other run counts as held out in both.
    heldOut: o.heldOut || c.heldOut,
    list: listOf(o, c),
    wasFirst: firstRight(o),
    nowFirst: firstRight(c),
    wasRight: o.right,
    nowRight: c.right,
    formChanged:
      w.prompt.hash === now.prompt.hash &&
      typeof o.promptHash === 'string' &&
      typeof c.promptHash === 'string' &&
      o.promptHash !== c.promptHash,
  }))
  const better = shared.some((s) => s.list === 'better')
  const worse = shared.some((s) => s.list === 'worse')
  // Held out since the other run is held out on both sides, in the summaries as in the list.
  const held = pairs.map((p) => p.was.heldOut || p.now.heldOut)
  const was2 = sideOf(pairs.map((p, i) => ({ ...p.was, heldOut: held[i]! })))
  const now2 = sideOf(pairs.map((p, i) => ({ ...p.now, heldOut: held[i]! })))
  return {
    tag: 'compared',
    comparison: {
      against: w.run,
      againstModel: w.model,
      model: now.model,
      overall: better && worse ? 'mixed' : better ? 'better' : worse ? 'worse' : 'unchanged',
      shared,
      notShared: now.cases
        .filter((c) => !byHash.has(c.hash) && !c.right)
        .map((c) => ({ name: c.name, heldOut: c.heldOut })),
      was: was2,
      now: now2,
      costComparable: was2.costUsd !== null && now2.costUsd !== null,
    },
  }
}

/*
 * What code says of a full run (ADR 0133 §7, #2016): the six rows of the table. Where a rule settles it, `recommend` is
 * set and the agent only explains; where none does, it is null and the agent weighs what is left.
 */

/** `row` is the row of the table in ADR 0133 §7. `rule` is code's sentence for it. */
export interface Decision {
  row: 1 | 2 | 3 | 4 | 5 | 6
  recommend: 'keep' | 'unknown' | null
  rule: string
}

const enough = (share: number, of: number) => share * 100 >= RULES.sharedAtLeast * of

/** What code can say about a full run that finished or did not, compared as `compared` says. */
export function decide(now: RunLike, was: Was, compared: Compared): Decision {
  const unknown = (rule: string): Decision => ({ row: 1, recommend: 'unknown', rule })
  if (now.ended !== 'finished') return unknown('这次没有考完')
  if (compared.tag === 'none') {
    const wrong = now.cases.filter((c) => !c.right).length
    return wrong > 0
      ? {
          row: 2,
          recommend: 'keep',
          rule: `还没有在用的版本可比，所以一道都不能错；这次错了 ${wrong} 道`,
        }
      : { row: 5, recommend: null, rule: '还没有在用的版本可比，这次一道都没错' }
  }
  const live = now.live
  if (
    live !== undefined &&
    live !== null &&
    'model' in live &&
    now.productionModel !== undefined &&
    now.productionModel !== live.model &&
    now.productionModel !== now.model
  ) {
    return unknown(
      `正式用的模型是 ${now.productionModel}，既不是 live.json 写的 ${live.model}，也不是这次考的 ${now.model}：换过模型没有记下来`,
    )
  }
  if (compared.tag === 'cannot' || was.tag !== 'run') {
    if (compared.tag === 'cannot' && compared.reason === NO_SHARED_CASE) {
      return unknown(`${NO_SHARED_CASE}，共同的题不到八成；把在用的那一版再考一次`)
    }
    return unknown(compared.tag === 'cannot' ? compared.reason : '没法比')
  }
  const c = compared.comparison
  const n = c.shared.length
  if (!enough(n, now.cases.length) || !enough(n, was.result.cases.length)) {
    return unknown(
      `共同的题只有 ${n} 道（这次 ${now.cases.length} 道，在用的 ${was.result.cases.length} 道），不到八成；把在用的那一版再考一次`,
    )
  }
  if (c.shared.every((s) => s.wasRight) && c.shared.some((s) => !s.nowRight)) {
    return { row: 3, recommend: 'keep', rule: '在共同的题上，在用的那版一道没错，这次有错' }
  }
  const fewer = c.was.right - c.now.right
  if (fewer >= RULES.fewerRunsAtLeast && fewer * 100 >= RULES.fewerShareAtLeast * c.was.right) {
    return {
      row: 4,
      recommend: 'keep',
      rule: `做对的遍数从 ${c.was.right} 少到 ${c.now.right}，少了 ${fewer} 遍，不少于在用那版的 ${RULES.fewerShareAtLeast}%`,
    }
  }
  if (c.overall === 'worse') {
    return { row: 4, recommend: 'keep', rule: '在共同的题上，有题变差，没有题变好' }
  }
  return { row: 6, recommend: null, rule: '代码没有发现一定不能采用的理由' }
}
