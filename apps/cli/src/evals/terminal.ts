/**
 * What a paid run says before its first call (#2024): what is measured, on which commit, how many cases, the cap, and
 * which run is in use. A pure function of counts and names, so it cannot print a case or a path: a held-out case's
 * name, and a changed file's path, never reach it. No line starts with `# `: that is the report's heading alone.
 */
import type { Was } from '@lingtai/evals/adopt'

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
