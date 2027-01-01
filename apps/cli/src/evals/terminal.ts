/**
 * What a paid run says before its first call (#2024): what is measured, on which commit, how many cases, the cap, and
 * which run is in use. A pure function of counts and names, so it cannot print a case or a path: a held-out case's
 * name, and a changed file's path, never reach it. No line starts with `# `: that is the report's heading alone.
 */
import { type Was, caseRight } from '@lingtai/evals/adopt'

import { runsOf, secs } from './report.ts'
import { MODEL_NAME, RUN_NAME } from './store.ts'

export interface Facts {
  /** The target as it was typed. */
  target: string
  full: boolean
  run: string
  model: string
  productionModel: string
  agent: string
  promptFile: string
  promptFunction: string
  promptHash: string
  grader: { kind: string; version: number }
  /** `null` where HEAD could not be read. */
  commit: string | null
  /** How many files are not committed; `null` where that could not be read. */
  changes: number | null
  cases: number
  heldOut: number
  atOnce: number
  runsPerCase: number
  capUsd: number
  asideUsd: number
  summaryModel: string
  was: Was
}

const HIDDEN = '有一个在用的，但它的细节不能显示'

/** A value from `live.json` or a saved result is shown only whole, and only in the form of a run id or a model. */
const inUse = (was: Was): string => {
  switch (was.tag) {
    case 'none':
      return '没有 live.json，没有在用的'
    case 'unreadable':
      return 'live.json 读不了'
    case 'missing':
      return RUN_NAME.test(was.run) ? `live.json 指着 ${was.run}，但这一次的结果找不到，或读不了` : HIDDEN
    case 'run':
      return RUN_NAME.test(was.result.run) && MODEL_NAME.test(was.result.model)
        ? `${was.result.run}（${was.result.model}）`
        : HIDDEN
  }
}

export function before(f: Facts): string[] {
  const changes =
    f.changes === null
      ? '没提交的改动有几处，不知道'
      : f.changes === 0
        ? '没有没提交的改动'
        : `另有 ${f.changes} 处没提交的改动`
  const cases = f.full ? `${f.cases} 道，其中留到最后的 ${f.heldOut} 道` : `${f.cases} 道`
  return [
    `${f.target}：${f.full ? '全部的题' : '一部分的题'}，${f.run}`,
    `- 模型：${f.model}（${f.agent}）${f.model === f.productionModel ? '，和生产用的一样' : `，生产用的是 ${f.productionModel}`}`,
    `- 提示词：${f.promptFile} 的 ${f.promptFunction}，哈希 ${f.promptHash}`,
    `- 评分：${f.grader.kind} 第 ${f.grader.version} 版`,
    `- 提交：${f.commit ?? '不知道'}，${changes}`,
    `- 题：${cases}；每道考 ${f.runsPerCase} 遍，只错一遍的再考 ${f.runsPerCase} 遍；同时考 ${f.atOnce} 道`,
    f.full
      ? `- 上限：$${f.capUsd}，其中 $${f.asideUsd} 留给总结（${f.summaryModel}）`
      : `- 上限：$${f.capUsd}，不做总结`,
    `- 在用的：${inUse(f.was)}`,
  ]
}

/*
 * What a paid run says while it waits (#2025): one plain line when each wait begins, a moving one on a terminal, and a
 * line for each finished case. Pure, so a test reads them without `evalsMain`.
 */

export const freeCheckPlain = (cases: number): string => `先免费检查 ${cases} 道题，不调用模型`
export const freeCheckMoving = (done: number, cases: number): string => `免费检查：${done} / ${cases}`
export const examPlain = (cases: number): string => `正在考：共 ${cases} 道题`
export const examMoving = (done: number, cases: number): string => `正在考：考完 ${done} / ${cases} 道`
export const summaryPlain = (model: string): string => `正在写总结（${model}）`

/**
 * The line of a case that finished: `[3/24] 对  align/a  3 / 3  6.3 秒`. A held-out case is decided on `heldOut`
 * alone, before anything else of it is read, so its line is the same whatever it was asked and answered (ADR 0133 §8).
 */
export function finishedLine(
  number: number,
  total: number,
  c: { heldOut: boolean; name: string; runs: readonly { right: boolean; seconds: number }[] },
): string {
  const at = `[${number}/${total}]`
  if (c.heldOut) return `${at} 考完 留到最后的一道题`
  const wait = c.runs.reduce((a, r) => a + r.seconds, 0)
  return `${at} ${caseRight(c.runs.map((r) => r.right)) ? '对' : '错'}  ${c.name}  ${runsOf(c)}  ${secs(wait)}`
}
