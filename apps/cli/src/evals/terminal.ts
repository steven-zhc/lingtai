/**
 * What a paid run says before its first call (#2024) and after its last (#2026). Both are pure functions. `before` takes
 * counts and names only. `after` takes the whole result, and what protects the output is what it prints: counts, the
 * code's own words, values that pass `RUN_NAME` or `MODEL_NAME`, and advice that passed `cleanReason`. It never prints
 * a case's name, a grader's reason, a page detail or the text of an error. No line starts with `# `: that is the
 * report's heading alone.
 */
import { type Compared, type Was, caseRight } from '@lingtai/evals/adopt'

import { OVERALL, STOPPED_BY, STOPPED_KIND, costText, runsOf, secs } from './report.ts'
import { MODEL_NAME, RUN_NAME, type RunResult } from './store.ts'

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
  /** What is kept for the feedback on the wrong cases (#2037), on a part run too. */
  feedbackUsd: number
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
      ? `- 上限：$${f.capUsd}，其中 $${f.asideUsd} 留给总结（${f.summaryModel}），$${f.feedbackUsd} 留给反馈`
      : `- 上限：$${f.capUsd}，其中 $${f.feedbackUsd} 留给反馈，不做总结`,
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
export const feedbackPlain = (model: string): string => `正在写反馈（${model}）`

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

/*
 * What a paid run says when it ends (#2026): the result between the heading and the path.
 */

const SUMMARY_GENERIC = '总结见报告。'

// The point of this pattern is the control characters.
// oxlint-disable-next-line no-control-regex
const escapes = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g
/** No escape sequence, no control or format character (whitespace becomes a space, the rest is removed), one space, trimmed. */
const flat = (text: string): string =>
  text
    .replace(escapes, '')
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (/\s/u.test(c) ? ' ' : ''))
    .replace(/\s+/gu, ' ')
    .trim()
const regexEscape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// A slash that starts a path: after the start or a character that cannot end a word (prose punctuation included).
const ABSOLUTE = /(?<![\p{L}\p{N}_.~)\]}/-])\/[^\s/]|[A-Za-z]:\\/u

/**
 * The agent's reason as one plain line, or `总结见报告。` where it is empty, names a held-out case (whole or by its
 * basename, in any case), repeats the reason of an item that failed, or still holds an absolute path. The scrubber runs
 * after the control characters are gone: a control character inside a home path hides it from a scrubber that ran first.
 */
export function cleanReason(reason: string, r: RunResult, scrub: (text: string) => string): string {
  const norm = (t: string): string => flat(scrub(flat(t)))
  const clean = norm(reason)
  if (clean === '') return SUMMARY_GENERIC
  const low = clean.toLowerCase()
  const held = [...r.cases, ...r.notRun].filter((c) => c.heldOut).map((c) => norm(c.name).toLowerCase())
  const names = held.flatMap((n) => [n, n.slice(n.lastIndexOf('/') + 1)]).filter((n) => n !== '')
  // Identifier characters: not the Chinese around a name, and not the full stop that ends a sentence.
  const word = '(?:(?!\\p{Script=Han})[\\p{L}\\p{N}_-])'
  for (const n of names) {
    const re = new RegExp(`(?<!${word}|/|${word}\\.)${regexEscape(n)}(?!${word}|/|\\.${word})`, 'u')
    if (re.test(low)) return SUMMARY_GENERIC
  }
  const failed = r.cases
    .flatMap((c) => c.runs)
    .flatMap((run) => run.items)
    .filter((i) => i.result === 'fail')
    .map((i) => norm(i.reason).toLowerCase())
    .filter((t) => t !== '')
  if (failed.some((t) => low.includes(t))) return SUMMARY_GENERIC
  if (ABSOLUTE.test(clean)) return SUMMARY_GENERIC
  return clean
}

export interface After {
  compared: Compared
  /** Where the result JSON was saved and how it is shown; null for a part. */
  json: { at: 'repo' | 'home'; shown: string } | null
  scrub: (text: string) => string
}

/** The one line on the feedback (#2037): counts only, never the model's words. Null where there is none. */
export function feedbackLine(r: RunResult): string | null {
  const f = r.feedback ?? null
  if (f === null) return null
  const n = r.cases.filter((c) => (c.feedback ?? null) !== null).length
  const m = f.missing.length
  if (n === 0) return m === 0 ? null : `- 反馈：${m} 道错题都没写成，见报告`
  const main =
    f.groups === null
      ? `- 反馈：${n} 道错题写了反馈，见报告`
      : `- 反馈：${n} 道错题归纳成 ${f.groups.length} 个问题，见报告`
  return m === 0 ? main : `${main}；另有 ${m} 道没写成`
}

/** The lines between the heading and the report's path. */
export function after(r: RunResult, i: After): string[] {
  const lines: string[] = []
  const full = r.kind === 'full'
  const finished = r.ended === 'finished'
  if (full && finished && r.advice !== null) lines.push(cleanReason(r.advice.reason, r, i.scrub))

  const unfinished = r.notRun.length > 0 ? `，${r.notRun.length} 道没考完` : ''
  const runs = r.cases.flatMap((c) => c.runs)
  lines.push(
    `- 题：对 ${r.cases.filter((c) => c.right).length} / 共 ${r.cases.length} 道${unfinished}；遍数：对 ${runs.filter((x) => x.right).length} / 共 ${runs.length} 遍`,
  )
  const held = r.cases.filter((c) => c.heldOut)
  if (held.length > 0)
    lines.push(`- 留到最后的题：考完 ${held.length} 道，做错 ${held.filter((c) => !c.right).length} 道`)

  if (i.compared.tag === 'compared') {
    const c = i.compared.comparison
    const against = RUN_NAME.test(c.against) ? `和在用的 ${c.against} 比` : '和在用的比'
    lines.push(`- ${against}：${OVERALL[c.overall]}，两边都考了的有 ${c.shared.length} 道题`)
  } else if (i.compared.tag === 'cannot') {
    lines.push('- 没法和在用的比')
  }

  const fb = feedbackLine(r)
  if (fb !== null) lines.push(fb)

  lines.push(`- ${costText(r)}`)
  lines.push(
    `- 考试用时：${secs(r.seconds)}；等考试模型的时间加起来：${secs(r.cost.waitedSeconds)}（都不算写总结和写反馈）`,
  )

  if (!finished) {
    const broke = r.notRun.find((n) => n.stopped !== null)
    const by = r.stoppedBy === null ? '没有考完' : STOPPED_BY[r.stoppedBy]
    const kind = broke?.stopped == null ? '' : `（${STOPPED_KIND[broke.stopped]}）`
    const where =
      broke?.heldOut === true
        ? `，是 heldOut 的一道题${i.json === null ? '，名字没有保存' : `，名字在 \`${i.json.shown}\` 里`}`
        : ''
    lines.push(`- 没有考完：${by}${kind}${where}`)
  }

  const gitFailed = r.live !== null && 'unreadable' in r.live && r.live.unreadable === null
  if (full && finished && i.json?.at === 'repo' && !gitFailed) {
    if (r.model === r.productionModel) {
      lines.push(`- 要采用：pnpm evals ${r.eval} --adopt ${r.run}`)
    } else {
      const m = (x: string) => (MODEL_NAME.test(x) ? x : null)
      const used = m(r.model) ?? '这一次用的模型'
      const prod = m(r.productionModel)
      lines.push(`- 要采用，生产得先改用${used}${prod === null ? '' : `（现在是 ${prod}）`}，并且提交这个改动`)
    }
  }
  return lines
}
