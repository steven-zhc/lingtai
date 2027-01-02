/**
 * The report (ADR 0133 §9): the one file a person reads, in Chinese, made from a saved result and nothing else. Pure,
 * so its tests read a literal result and start no browser. Comparing is #2015's; until then the title says so.
 */
import { type Comparison, type Listed, type Overall, type Was, compare, decide } from '@lingtai/evals/adopt'

import type { CaseRecord, Earlier, RunResult } from './store.ts'

export const ADVICE_WORD = { adopt: '建议采用', keep: '不建议采用', unknown: '没法判断' } as const
const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0)
const flat = (t: string) => t.replace(/\s+/gu, ' ').trim()
const unique = (xs: readonly string[]) => [...new Set(xs)]
export const usd = (n: number) => `$${n.toFixed(4)}`
export const secs = (n: number) => `${n.toFixed(1)} 秒`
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

/**
 * The text of the `花费` line, from `花费：` to the end of the line; the bullet is the report's. A full run's line has the
 * total, the exam and the summary where the summary was asked and priced. The summary is never added into
 * `cost.pricedUsd` (two runs are compared without it, ADR 0133 §7), so the total is made here. It reads the run's own
 * `advice`, which `--against` hides from the heading but which was paid for all the same.
 */
export function costText(r: RunResult): string {
  const exam = r.cost.pricedUsd
  const partial = r.cost.unpricedCalls > 0
  const tail = `；没有价格的调用 ${r.cost.unpricedCalls} 个（各按 $0.10 算进上限，不在这个数里）`
  const advice = r.advice ?? null
  const feedback = r.feedback ?? null
  // What was asked after the exam, in the order it was asked: the summary, then the feedback.
  const asked: { word: string; usd: number | null }[] = [
    ...(advice !== null && advice.model !== null ? [{ word: '总结', usd: advice.costUsd }] : []),
    ...(feedback !== null && feedback.model !== null ? [{ word: '反馈', usd: feedback.costUsd }] : []),
  ]
  if (asked.length === 0) return `花费：${usd(exam)}${tail}`
  const examWord = partial ? '考试已知的' : '考试'
  if (asked.some((a) => a.usd === null)) {
    const parts = asked.map((a) => (a.usd === null ? `${a.word}的价格不知道` : `${a.word} ${usd(a.usd)}`))
    return `花费：${examWord} ${usd(exam)}，${parts.join('，')}${tail}`
  }
  const total = exam + sum(asked.map((a) => a.usd!))
  return `花费：${partial ? '已知的' : ''}一共 ${usd(total)}（${examWord} ${usd(exam)}，${asked.map((a) => `${a.word} ${usd(a.usd!)}`).join('，')}）${tail}`
}

/** `layout/align` where every case is of one scenario, else the eval. */
function targetOf(r: RunResult): string {
  const names = [...r.cases.map((c) => c.name), ...r.notRun.map((c) => c.name)]
  const scenarios = unique(names.map((n) => n.split('/')[0]!))
  if (names.length === 1) return `${r.eval}/${names[0]}`
  return scenarios.length === 1 ? `${r.eval}/${scenarios[0]}` : r.eval
}

export const STOPPED_BY = {
  case: '一道题出了故障或服务调用失败',
  cap: '花到了上限',
  'ctrl-c': '被 Ctrl+C 打断',
} as const
export const STOPPED_KIND = {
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
export function runsOf(c: { runs: readonly { right: boolean }[] }): string {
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

export const CAUSE_WORD = { prompt: '提示词', model: '模型', case: '题目', unsure: '说不准' } as const
const WHY_WORD = { failed: '没答成', limit: '到了上限', stopped: '被打断' } as const
export const FEEDBACK_GUESS = '这是推测，改完要重考。'

/**
 * `### 反馈归纳` or `### 反馈` (#2037): the model's guesses, put together by problem where they could be. Only the
 * ordinary cases are named: a held-out case is never asked, and a name that is one is left out all the same.
 */
export function feedbackLines(r: RunResult): string[] {
  const f = r.feedback ?? null
  if (f === null) return []
  const byName = new Map(r.cases.filter((c) => !c.heldOut).map((c) => [c.name, c]))
  const wrongRuns = (n: string) => byName.get(n)?.runs.filter((x) => !x.right).length ?? 0
  const line = (k: number, g: { cause: keyof typeof CAUSE_WORD; feedback: string; cases: readonly string[] }) => {
    const names = g.cases.filter((n) => byName.has(n))
    return `${k}. ${CAUSE_WORD[g.cause]} · ${names.length} 道题，错 ${names.reduce((a, n) => a + wrongRuns(n), 0)} 遍：${flat(g.feedback)}。题：${names.map((n) => `\`${n}\``).join('、')}`
  }
  const single = r.cases.flatMap((c) =>
    !c.heldOut && (c.feedback ?? null) !== null ? [{ ...c.feedback!, cases: [c.name] }] : [],
  )
  const out: string[] = []
  if (f.groups !== null) {
    out.push('### 反馈归纳', '', FEEDBACK_GUESS, '', ...f.groups.map((g, k) => line(k + 1, g)))
  } else if (single.length > 0) {
    out.push('### 反馈', '', FEEDBACK_GUESS, '')
    if (single.length > 1) out.push('没归纳成，逐题列出：', '')
    out.push(...single.map((g, k) => line(k + 1, g)))
  } else if (f.missing.length > 0) out.push('### 反馈')
  if (f.missing.length > 0) {
    const by = (['failed', 'limit', 'stopped'] as const)
      .map((w) => [w, f.missing.filter((m) => m.why === w).length] as const)
      .filter(([, n]) => n > 0)
      .map(([w, n]) => `${WHY_WORD[w]} ${n} 道`)
    out.push('', `没写成的：${f.missing.length} 道，${by.join('，')}`)
  }
  return out
}

/** What a full report knows that the result does not carry: the runs before it, and where its JSON was saved. */
export interface ReportContext {
  earlier?: Earlier
  /** Where the JSON is, as a person reads it; null where it was not saved. */
  json?: string | null
  /** What the run is compared with; absent, nothing is (there is no `live.json` in HEAD). */
  was?: Was
  /** Set by `--against <run>`: the section is then called after that run, even where it is the one in use. */
  against?: string
}

export const OVERALL: Record<Overall, string> = {
  better: '变好',
  worse: '变差',
  mixed: '有好有坏',
  unchanged: '没变化',
}
const LISTS: readonly { key: Listed; title: string }[] = [
  { key: 'better', title: '变好的' },
  { key: 'worse', title: '变差的' },
  { key: 'newlyWrong', title: '新做错的' },
  { key: 'newlyRight', title: '新做对的' },
  { key: 'wavered', title: '有波动的' },
  { key: 'bothWrong', title: '两次都错的' },
]

/** The lines of `was` that are not in `now` (`-`), and of `now` that are not in `was` (`+`), by longest common run. */
export function changedLines(was: string, now: string): string[] {
  const a = was.split('\n')
  const b = now.split('\n')
  const n = a.length
  const m = b.length
  const lcs: number[][] = Array.from({ length: n + 1 }, () => Array.from({ length: m + 1 }, () => 0))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
    }
  }
  const out: string[] = []
  let i = 0
  let j = 0
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      i++
      j++
    } else if (j >= m || (i < n && lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) out.push(`- ${a[i++]!}`)
    else out.push(`+ ${b[j++]!}`)
  }
  return out
}

/** `## 和在用的比` (or after the named run): the table, the lists, and the wrong cases the other run has no case for. */
function comparisonLines(r: RunResult, c: Comparison, title: string): string[] {
  const byName = new Map(r.cases.map((x) => [x.name, x]))
  const lines: string[] = [`## ${title}`, '']
  lines.push(
    c.model === c.againstModel
      ? `- 模型：都是 ${c.model}`
      : `- 模型不一样：${c.against} 用 ${c.againstModel}，这次用 ${c.model}`,
    `- 比的是两边都考了的 ${c.shared.length} 道题的前 ${3} 遍`,
    '',
  )
  const scenarios = unique([...Object.keys(c.was.scenarios), ...Object.keys(c.now.scenarios)]).sort()
  const of = (s: { cases: number; right: number } | undefined) =>
    s === undefined ? '—' : `对 ${s.right} / 共 ${s.cases} 道`
  const money = (n: number | null) => (n === null ? '—（有调用没有价格）' : usd(n))
  lines.push(
    ...table(
      ['', c.against, '这次'],
      [
        ['题', `${c.shared.length} 道`, `${c.shared.length} 道`],
        ['遍数', `对 ${c.was.right} / 共 ${c.was.runs} 遍`, `对 ${c.now.right} / 共 ${c.now.runs} 遍`],
        ...scenarios.map((s) => [`场景 ${s}`, of(c.was.scenarios[s]), of(c.now.scenarios[s])]),
        ['heldOut 的题', `${c.was.heldOut} 道`, `${c.now.heldOut} 道`],
        ['生产代码又问了一次的遍数', `${c.was.askedAgain} 遍`, `${c.now.askedAgain} 遍`],
        [c.costComparable ? '花费' : '花费没法比', money(c.was.costUsd), money(c.now.costUsd)],
        ['等模型的时间', secs(c.was.seconds), secs(c.now.seconds)],
      ],
    ),
    '',
  )
  for (const { key, title: name } of LISTS) {
    const all = c.shared.filter((x) => x.list === key)
    if (all.length === 0) continue
    const held = all.filter((x) => x.heldOut).length
    lines.push(`### ${name}（${all.length} 道）`, '')
    for (const x of all.filter((y) => !y.heldOut)) {
      const changed = x.wasRight !== x.nowRight && (key === 'better' || key === 'worse')
      const now = byName.get(x.name)
      const why = now !== undefined && !x.nowRight ? wrongOf(now) : ''
      lines.push(
        `- \`${x.name}\`：前三遍 ${x.wasFirst} / 3 → ${x.nowFirst} / 3${changed ? `，题${x.wasRight ? '从对变成了错' : '从错变成了对'}` : ''}${why === '' ? '' : `；错在：${why}`}`,
      )
    }
    if (held > 0) lines.push(`- 另有 ${held} 道 heldOut 的题，哪一道不在这里说`)
    lines.push('')
  }
  const formChanged = c.shared.filter((x) => x.formChanged)
  if (formChanged.length > 0) {
    lines.push(
      `提示词的哈希一样，发出去的提示词不一样的题有 ${formChanged.length} 道：提示词的形式变了。${formChanged
        .filter((x) => !x.heldOut)
        .map((x) => ` \`${x.name}\``)
        .join('')}`,
      '',
    )
  }
  const lone = c.notShared.filter((x) => !x.heldOut)
  const loneHeld = c.notShared.length - lone.length
  if (c.notShared.length > 0) {
    lines.push(`### ${c.against} 没有考的题里，这次做错的（${c.notShared.length} 道）`, '')
    for (const x of lone) {
      const k = byName.get(x.name)
      lines.push(`- \`${x.name}\`${k === undefined ? '' : `：${wrongOf(k)}`}`)
    }
    if (loneHeld > 0) lines.push(`- 另有 ${loneHeld} 道 heldOut 的题，哪一道不在这里说`)
    lines.push('')
  }
  if (!LISTS.some((l) => c.shared.some((x) => x.list === l.key)) && c.notShared.length === 0) {
    lines.push('两边共有的题都没有变化。', '')
  }
  return lines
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
  const compared = ctx.was === undefined ? ({ tag: 'none' } as const) : compare(r, ctx.was)
  // Advice is a full run's own, and `--against` never advises (ADR 0133 §8).
  const advice = r.kind === 'full' && (r.advice ?? null) !== null && ctx.against === undefined ? r.advice : null
  const title =
    advice !== null
      ? ADVICE_WORD[advice.recommend]
      : full
        ? r.ended === 'interrupted'
          ? '没考完'
          : met
            ? '达到标准'
            : '没达到标准'
        : r.ended === 'interrupted'
          ? '没考完'
          : compared.tag === 'compared'
            ? OVERALL[compared.comparison.overall]
            : '没法比'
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
        ? `**${compared.tag === 'compared' ? `${OVERALL[compared.comparison.overall]}。** 和 ${compared.comparison.against} 比，两边都考了的有 ${compared.comparison.shared.length} 道题。` : `没法比：** ${compared.tag === 'cannot' ? compared.reason : '提交里没有 live.json，没有什么可比的'}。`}${r.cases.length} 道题，${wrong.length === 0 ? '全部做对' : `做错 ${wrong.length} 道`}。`
        : `**没有考完。** ${r.stoppedBy === null ? '' : `${STOPPED_BY[r.stoppedBy]}。`}${stoppedAt}${broke === undefined ? (r.notRun[0]?.why ?? '') : ''} 考了 ${r.cases.length} 道，${r.notRun.length} 道没考。`,
    '',
  )

  if (advice !== null && r.ended === 'finished') {
    // The rule is code's and is worked out again from the result; the agent's words follow it.
    const decision = decide(r, ctx.was ?? { tag: 'none' }, compared)
    if (decision.recommend === 'keep') lines.push(`**规则：** ${decision.rule}。`, '')
    lines.push(advice.reason, '', `\`pnpm evals ${r.eval} --adopt ${r.run}\``, '')
  }

  // A full run's heading is its own (until #2016), so what could not be compared is said here, with the baseline named.
  if (full && ctx.was !== undefined && compared.tag !== 'compared') {
    const baseline = ctx.against === undefined ? '' : `和 ${ctx.against} `
    lines.push(
      `**${baseline}没法比：** ${compared.tag === 'cannot' ? compared.reason : '提交里没有 live.json，没有什么可比的'}。`,
      '',
    )
  }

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
    `- ${costText(r)}`,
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

  if (compared.tag === 'compared') {
    lines.push(
      ...comparisonLines(r, compared.comparison, ctx.against === undefined ? '和在用的比' : `和 ${ctx.against} 比`),
    )
  }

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

  const fbLines = feedbackLines(r)
  if (fbLines.length > 0) lines.push(...fbLines, '')

  lines.push('## 提示词', '')
  if (ctx.was?.tag === 'run' && compared.tag === 'compared') {
    const before = ctx.was.result.prompt
    if (before.hash === r.prompt.hash) lines.push(`和 ${compared.comparison.against} 的提示词一样。`, '')
    else {
      lines.push(`和 ${compared.comparison.against} 的提示词不一样，改了的行（\`-\` 是删去的，\`+\` 是加上的）：`, '')
      const beforeTexts = before.texts ?? []
      const count = Math.max(beforeTexts.length, r.prompt.texts.length)
      for (let k = 0; k < count; k++) {
        const was = beforeTexts[k]
        const now = r.prompt.texts[k]
        const diff =
          was === undefined
            ? ['（这个样例是新加的）', ...now!.split('\n').map((l) => `+ ${l}`)]
            : now === undefined
              ? ['（这个样例没有了）', ...was.split('\n').map((l) => `- ${l}`)]
              : changedLines(was, now)
        lines.push(`样例 ${k + 1}：`, '', ...(diff.length === 0 ? ['没有改'] : fenced(diff.join('\n'))), '')
      }
    }
  }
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
