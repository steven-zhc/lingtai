/**
 * When a case is right (ADR 0133 §7): the one place for the rule and its numbers, the same for every eval. Everything
 * here is pure. Comparing two saved runs (#2015) is at the bottom.
 */

export const RULES = {
  /** Each case runs three times. */
  runsPerCase: 3,
  /** Where exactly one of the three is wrong, three times more. */
  confirmRuns: 3,
} as const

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

const sideOf = (cases: readonly CaseLike[]): Side => {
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
  if (!now.cases.some((c) => hashes.has(c.hash))) return '没有一道题两边都考了'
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
