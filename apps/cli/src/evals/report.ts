/**
 * The report (ADR 0133 §9): the one file a person reads, in Chinese, made from a saved result and nothing else. Pure,
 * so its tests read a literal result and start no browser. Comparing is #2015's; until then the title says so.
 */
import type { CaseRecord, Earlier, RunResult } from './store.ts'

const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0)
const unique = (xs: readonly string[]) => [...new Set(xs)]
const usd = (n: number) => `$${n.toFixed(4)}`
const secs = (n: number) => `${n.toFixed(1)} 秒`
const cell = (s: string) => s.replaceAll('|', '\\|').replaceAll('\n', ' ')
const table = (head: readonly string[], rows: readonly (readonly string[])[]): string[] => [
  `| ${head.join(' | ')} |`,
  `|${head.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
]
/** A fence longer than any run of backticks inside the text. */
const fenced = (text: string): string[] => {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((m) => m.length))
  const fence = '`'.repeat(longest + 1)
  return [fence, text, fence]
}

/** `layout/align` where every case is of one scenario, else the eval. */
function targetOf(r: RunResult): string {
  const names = [...r.cases.map((c) => c.name), ...r.notRun.map((c) => c.name)]
  const scenarios = unique(names.map((n) => n.split('/')[0]!))
  if (names.length === 1) return `${r.eval}/${names[0]}`
  return scenarios.length === 1 ? `${r.eval}/${scenarios[0]}` : r.eval
}

const STOPPED_BY = {
  case: '一道题出了故障或服务调用失败',
  cap: '花到了上限',
  'ctrl-c': '被 Ctrl+C 打断',
} as const
const STOPPED_KIND = {
  page: '页面操作失败',
  measurement: '量页面失败',
  case: '题目本身有问题',
  service: '模型服务调用失败',
} as const

const costOf = (c: CaseRecord): number | null => {
  const costs = c.runs.map((run) => run.costUsd)
  return costs.some((x) => x === null) ? null : sum(costs as number[])
}
const rightRuns = (c: CaseRecord) => c.runs.filter((run) => run.right).length
const firstRuns = (c: CaseRecord) => Math.min(3, c.runs.length)
/** `2 / 3，再考 3 / 3`. */
function runsOf(c: CaseRecord): string {
  const [a, b] = [c.runs.slice(0, 3), c.runs.slice(3)]
  const of = (rs: readonly { right: boolean }[]) => `${rs.filter((x) => x.right).length} / ${rs.length}`
  return b.length === 0 ? of(a) : `${of(a)}，再考 ${of(b)}`
}

/** Each thing that went wrong in a case, once. A run wrong with every item passing is one whose first ask failed. */
const wrongOf = (c: CaseRecord): string =>
  unique(
    c.runs
      .filter((run) => !run.right)
      .flatMap((run) => {
        const failed = run.items.filter((i) => i.result === 'fail').map((i) => `${i.item}：${i.reason}`)
        return failed.length > 0 ? failed : ['第一次提问没有得到回答']
      }),
  ).join('；')

/** What a full report knows that the result does not carry: the runs before it, and where its JSON was saved. */
export interface ReportContext {
  earlier?: Earlier
  /** Where the JSON is, as a person reads it; null where it was not saved. */
  json?: string | null
}

/**
 * A held-out case is never named here (ADR 0133 §8): its cases are counted and the items it was wrong in are said,
 * without the reasons, which describe the page. Its name is in the JSON.
 */
export function reportOf(r: RunResult, ctx: ReportContext = {}): string {
  const full = r.kind === 'full'
  const target = targetOf(r)
  const allWrong = r.cases.filter((c) => !c.right)
  const shownCases = full ? r.cases.filter((c) => !c.heldOut) : r.cases
  const held = r.cases.filter((c) => c.heldOut)
  const heldWrong = held.filter((c) => !c.right)
  const heldNotRun = r.notRun.filter((n) => n.heldOut)
  const wrong = full ? allWrong.filter((c) => !c.heldOut) : allWrong
  const heldItems = unique(
    heldWrong.flatMap((c) =>
      c.runs
        .filter((run) => !run.right)
        .flatMap((run) => {
          const failed = run.items.filter((i) => i.result === 'fail').map((i) => i.item)
          return failed.length > 0 ? failed : ['第一次提问没有得到回答']
        }),
    ),
  )
  const runs = r.cases.flatMap((c) => c.runs)
  const confirmed = r.cases.filter((c) => c.runs.length > 3)
  const asked = runs.filter((x) => x.secondCall !== null)
  const itemNames = unique(runs.flatMap((x) => x.items.map((i) => i.item)))
  const broke = r.notRun.find((n) => n.stopped !== null)
  const met = r.ended === 'finished' && allWrong.length === 0
  const title = full ? (r.ended === 'interrupted' ? '没考完' : met ? '达到标准' : '没达到标准') : '没法比'
  const lines: string[] = [`# ${full ? r.eval : target}：${title}`, '']

  const stoppedAt =
    broke === undefined
      ? ''
      : broke.heldOut
        ? `断在 heldOut 的一道题（${STOPPED_KIND[broke.stopped!]}）${ctx.json === undefined || ctx.json === null ? '，结果没有保存，所以哪里都没有它的名字' : `，名字在 \`${ctx.json}\` 里`}。`
        : `断在 \`${broke.name}\`（${STOPPED_KIND[broke.stopped!]}）：${broke.why}。`
  lines.push(
    full && r.ended === 'finished'
      ? `**${met ? '达到标准。' : '没达到标准。'}** 标准是没有一道题做错。${r.cases.length} 道题，${allWrong.length === 0 ? '全部做对' : `做错 ${allWrong.length} 道`}。`
      : r.ended === 'finished'
        ? `**没法比：** 这个版本还没有和别的结果比，要等比较做出来。${r.cases.length} 道题，${wrong.length === 0 ? '全部做对' : `做错 ${wrong.length} 道`}。`
        : `**没有考完。** ${r.stoppedBy === null ? '' : `${STOPPED_BY[r.stoppedBy]}。`}${stoppedAt}${broke === undefined ? (r.notRun[0]?.why ?? '') : ''} 考了 ${r.cases.length} 道，${r.notRun.length} 道没考。`,
    '',
  )

  lines.push('## 考的是什么', '')
  lines.push(
    `- 提交：\`${r.commit}\`${r.uncommittedChanges.length === 0 ? '' : `（另有 ${r.uncommittedChanges.length} 处没提交的改动：${r.uncommittedChanges.join('、')}）`}`,
    `- 提示词：\`${r.prompt.file}\` 的 \`${r.prompt.function}\`，哈希 \`${r.prompt.hash}\``,
    `- 模型：${r.model}（${r.agent}）${full && r.productionModel !== r.model ? `；生产用的是 ${r.productionModel}` : ''}`,
    `- 评分：${r.grader.kind} 第 ${r.grader.version} 版`,
    `- 这一次：${r.run}，${r.kind === 'full' ? '全部的题' : '一部分'}`,
  )
  if (full && ctx.earlier !== undefined) {
    const e = ctx.earlier
    lines.push(`- 第 ${e.runs.length + 1} 次全部考这个提示词和这个模型${e.runs.length === 0 ? '' : '，之前的：'}`)
    for (const x of e.runs) lines.push(`  - ${x.run}：对 ${x.right} / 共 ${x.total}`)
    if (e.unreadable.length > 0) lines.push(`  - 读不了所以没算进去的：${e.unreadable.join('、')}`)
  }
  if (full && ctx.json !== undefined) {
    lines.push(`- 结果的 JSON：${ctx.json === null ? '没有保存' : `\`${ctx.json}\``}`)
  }
  lines.push('')

  lines.push('## 这次的结果', '')
  lines.push(
    `- 题：对 ${r.cases.length - allWrong.length} / 共 ${r.cases.length} 道${r.notRun.length === 0 ? '' : `，${r.notRun.length} 道没考`}`,
    `- 遍数：对 ${runs.filter((x) => x.right).length} / 共 ${runs.length} 遍`,
    `- 再考三遍的题：${confirmed.length} 道（前三遍错了一遍的，再考三遍）`,
    `- 生产代码又问了一次的：${asked.length} 遍，其中第二次答对了 ${asked.filter((x) => x.secondCall?.recovered === true).length} 遍`,
    ...itemNames.map(
      (name) =>
        `- ${name}：${runs.filter((x) => x.items.some((i) => i.item === name && i.result === 'pass')).length} / ${runs.length} 遍通过`,
    ),
    `- 花费：${usd(r.cost.pricedUsd)}；没有价格的调用 ${r.cost.unpricedCalls} 个（各按 $0.10 算进上限，不在这个数里）`,
    `- 这次一共用了：${secs(r.seconds)}`,
    `- 等模型的时间加起来：${secs(r.cost.waitedSeconds)}`,
  )
  if (r.recordsLost.length > 0) {
    lines.push(`- **有 ${r.recordsLost.length} 份记录没写下来**（这次的结果还是算数的）：${r.recordsLost.join('、')}`)
  }
  if (shownCases.length > 0) {
    lines.push(
      '',
      ...table(
        ['题', '对', '花费', '用时'],
        shownCases.map((c) => {
          const cost = costOf(c)
          return [
            c.name,
            runsOf(c),
            cost === null ? '—（有调用没有价格）' : usd(cost),
            secs(sum(c.runs.map((x) => x.seconds))),
          ]
        }),
      ),
    )
  }
  const notRun = full ? r.notRun.filter((n) => !n.heldOut) : r.notRun
  if (notRun.length > 0) {
    lines.push('', '没考的题：', ...notRun.map((n) => `- \`${n.name}\`：${n.why}`))
  }
  if (full && (held.length > 0 || heldNotRun.length > 0)) {
    lines.push(
      '',
      `heldOut 的题：${held.length} 道考了，做错 ${heldWrong.length} 道${heldWrong.length === 0 ? '' : `（错在：${heldItems.join('、')}）`}，${heldNotRun.length} 道没考。哪一道不在这里说。`,
    )
  }
  lines.push('')

  lines.push('## 做错的题', '')
  if (wrong.length === 0) lines.push(full && heldWrong.length > 0 ? '没有做错的普通题。' : '没有做错的题。')
  else {
    lines.push(
      ...table(
        ['题', '对的遍数', '错在哪'],
        wrong.map((c) => [c.name, `${rightRuns(c)} / ${c.runs.length}（前 ${firstRuns(c)} 遍）`, wrongOf(c)]),
      ),
    )
  }
  lines.push('')

  lines.push('## 提示词', '')
  lines.push(
    ...r.prompt.texts.flatMap((text, k) => [
      `<details${k === 0 ? ' open' : ''}>`,
      `<summary>样例 ${k + 1}</summary>`,
      '',
      ...fenced(text),
      '',
      '</details>',
      '',
    ]),
  )
  lines.push('答案的形式：', '', ...fenced(JSON.stringify(r.prompt.answerForm, null, 2)), '')
  return lines.join('\n')
}
