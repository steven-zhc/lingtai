/**
 * The report (ADR 0133 §9): the one file a person reads, in Chinese, made from saved runs by code. Pure. A held-out
 * case is never named here, so that no prompt is tuned to it.
 */
import {
  type Comparison,
  type SharedCase,
  compare,
  decide,
  firstRuns,
  incomparable,
  sum,
} from '../../../../evals/adopt.ts'
import type { CaseResult, Eval, Grader, RunResult } from '../../../../evals/define.ts'

export interface ReportInput {
  now: RunResult
  /** The run it is compared with, or null: there is none, or `live.json` names one that is not to be found. */
  was: RunResult | null
  /** Other full runs of this prompt and model, oldest first. */
  earlier: readonly RunResult[]
  /** What the run was asked for, such as `layout/align`. */
  target: string
  entry: Pick<Eval<unknown, unknown, unknown>, 'prompt' | 'runtime'>
  items: Grader<unknown, unknown, unknown>['items']
  /** For `--against`: the other run goes by its name, since it need not be the one in use. */
  byName?: boolean
}

/** What the other run is called: the one in use, or its own name. */
const oldName = ({ now, was, byName }: ReportInput) =>
  was === null ? '' : byName !== true && was.run === now.live?.run ? '在用的' : was.run
/** `和在用的比`, `和 2027-01-01-0328 比`. */
const against = (r: ReportInput) => (oldName(r) === '在用的' ? '和在用的比' : `和 ${oldName(r)} 比`)

const OVERALL = { better: '变好', worse: '变差', mixed: '有好有坏', unchanged: '没变化' } as const
const ADVICE = { adopt: '建议采用', keep: '不建议采用', unknown: '没法判断' } as const

const table = (head: readonly string[], rows: readonly (readonly string[])[]): string[] => [
  `| ${head.join(' | ')} |`,
  `|${head.map(() => '---').join('|')}|`,
  ...rows.map((r) => `| ${r.map((c) => c.replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ')} |`),
]
const unique = (xs: readonly string[]) => [...new Set(xs)]
const scenarioOf = (c: CaseResult) => c.name.split('/')[0]!
const when = (run: string) => `${run.slice(0, 10)} ${run.slice(11, 13)}:${run.slice(13)}`
const usd = (n: number) => `$${n.toFixed(3)}`
const rightCases = (cs: readonly CaseResult[]) => cs.filter((c) => c.right).length
const rightRuns = (cs: readonly CaseResult[]) => sum(cs.map((c) => firstRuns(c).filter((r) => r.right).length))
const allRuns = (cs: readonly CaseResult[]) => sum(cs.map((c) => firstRuns(c).length))
const secondsOf = (cs: readonly CaseResult[]) => sum(cs.flatMap(firstRuns).map((r) => r.seconds))
function costOf(cs: readonly CaseResult[]): number | null {
  const costs = cs.flatMap(firstRuns).map((r) => r.costUsd)
  return costs.some((c) => c === null) ? null : sum(costs as number[])
}

const more = (was: number, now: number, unit: string) =>
  was === now ? '一样' : `${now > was ? '多' : '少'} ${Math.abs(now - was)} ${unit}`
function share(was: number, now: number): string {
  const percent = was === 0 ? 0 : Math.round(((now - was) / was) * 100)
  return percent === 0 ? '一样' : `${percent > 0 ? '多' : '少'} ${Math.abs(percent)}%`
}

/** `2 / 3，再考 3 / 3`. */
function runsOf(c: CaseResult): string {
  const first = firstRuns(c)
  const again = c.runs.slice(first.length)
  const of = (rs: CaseResult['runs']) => `${rs.filter((r) => r.right).length} / ${rs.length}`
  return again.length === 0 ? of(first) : `${of(first)}，再考 ${of(again)}`
}

/** Each thing that went wrong in a case, once, with its item. */
const wrongOf = (c: CaseResult, items: ReportInput['items']): string =>
  unique(
    c.runs.flatMap((r) =>
      r.items.filter((i) => i.result === 'fail').map((i) => `${items[i.item]?.short ?? i.item}：${i.reason}`),
    ),
  ).join('；') || '—'

/** `留到最后的题：2 道，错在元素`. Never a name. */
function heldOutLine(cs: readonly CaseResult[], items: ReportInput['items']): string[] {
  const held = cs.filter((c) => c.heldOut)
  if (held.length === 0) return []
  const failed = unique(
    held.flatMap((c) => c.runs.flatMap((r) => r.items.filter((i) => i.result === 'fail').map((i) => i.item))),
  )
  return [
    '',
    `另有留到最后的题 ${held.length} 道，错在：${failed.map((i) => items[i]?.short ?? i).join('、') || '没有错'}。`,
  ]
}

/** The lines that are only in one of two texts, each group with the line before it. */
export function diffLines(was: string, now: string): string[] {
  const [a, b] = [was.split('\n'), now.split('\n')]
  // The longest common run of lines from (i, j) on.
  const common = Array.from({ length: a.length + 1 }, () => Array.from({ length: b.length + 1 }, () => 0))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      common[i]![j] = a[i] === b[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
    }
  }
  const out: string[] = []
  let [i, j, last] = [0, 0, null as string | null]
  const push = (line: string) => {
    if (last !== null) out.push(` ${last}`)
    last = null
    out.push(line)
  }
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      last = a[i]!
      i++
      j++
    } else if (i < a.length && (j === b.length || common[i + 1]![j]! >= common[i]![j + 1]!)) push(`-${a[i++]}`)
    else push(`+${b[j++]}`)
  }
  return out
}

function head(r: ReportInput, c: Comparison | null, not: string | null): string[] {
  const { now, was } = r
  const title = (s: string) => `# ${r.target}：${s}`
  const broke = now.notRun[0]
  const interrupted = `断在 \`${broke?.name}\`：${broke?.why}`
  const changes = (k: SharedCase['change']) => c?.shared.filter((s) => s.change === k).length ?? 0
  const say = (n: number, word: string) => (n === 0 ? `没有题${word}` : `${n} 道题${word}`)
  const moved = `${say(changes('better'), '变好')}，${say(changes('worse'), '变差')}`
  const wrong = now.cases.length - rightCases(now.cases)
  const facts =
    now.ended === 'interrupted'
      ? `**没有考完。** ${interrupted}。`
      : c !== null
        ? `**${against(r)}：${OVERALL[c.overall]}。** ${moved}。`
        : not !== null
          ? `**没法比：** ${not}。`
          : `**还没有在用的版本可比。** ${now.cases.length} 道题，${wrong === 0 ? '全部做对' : `做错 ${wrong} 道`}。`
  if (now.advice === null) {
    const unshared = c === null || c.nowOnly.length === 0 ? '' : `；这次另有 ${c.nowOnly.length} 道没法比`
    const left = c === null || c.wasOnly === 0 ? '' : `；${c.wasOnly} 道这次没考`
    return [
      title(now.ended === 'interrupted' ? '没考完' : c === null ? '没法比' : OVERALL[c.overall]),
      '',
      facts,
      '',
      `只考了一部分，所以没有建议${c === null ? '' : `。在 ${c.shared.length} 道共同的题上比${unshared}${left}`}。要建议，提交代码后运行：\`pnpm evals ${now.eval} --full\``,
    ]
  }
  const command = `\`pnpm evals ${now.eval} --adopt ${now.run}\``
  const { recommend, reason } = now.advice
  const otherModel = now.model !== r.entry.runtime.model
  const code = decide(now, was, r.entry.runtime.model)
  return [
    title(ADVICE[recommend]),
    '',
    facts,
    '',
    ...(code.recommend === 'keep' ? [`**代码的判断：** ${code.why}，所以不建议采用。`, ''] : []),
    `**理由：** ${reason}`,
    ...(now.ended === 'interrupted'
      ? ['', '没考完的不能采用，要再考一次。']
      : [
          '',
          `**${recommend === 'adopt' ? '要采用' : '已经在用，或者仍然要采用'}，运行：** ${command}${otherModel ? `（先把正式用的模型改成 \`${now.model}\` 并提交）` : ''}`,
        ]),
  ]
}

function measured(r: ReportInput): string[] {
  const { now, was, entry, earlier } = r
  const changed = was !== null && was.prompt.hash !== now.prompt.hash
  const model =
    now.model === entry.runtime.model
      ? `\`${now.model}\`，写在 ${entry.runtime.modelAt}`
      : `\`${now.model}\`，用 --model 指定；正式用的是 \`${entry.runtime.model}\``
  const rows: [string, string, string][] = [
    [
      'git commit',
      `\`${now.commit}\`${now.uncommittedChanges ? '，**另有没提交的改动**' : ''}`,
      was === null ? '' : `\`${was.commit}\`${was.uncommittedChanges ? '，另有没提交的改动' : ''}`,
    ],
    ['提示词', `\`${now.prompt.hash}\`${changed ? '，**改过**' : ''}`, was === null ? '' : `\`${was.prompt.hash}\``],
    ['模型', model, was === null ? '' : was.model === now.model ? '一样' : `\`${was.model}\`，**不同**`],
    ['哪一次', when(now.run), was === null ? '' : when(was.run)],
  ]
  const grader = now.grader.kind === 'code' ? '用代码打分' : `用 ${now.grader.kind} 打分`
  const before =
    earlier.length === 0
      ? '没有更早的结果'
      : `前 ${earlier.length} 次：${earlier.map((e) => `${e.run} ${e.ended === 'finished' ? `做对 ${rightCases(e.cases)} / ${e.cases.length} 道` : '没考完'}`).join('，')}`
  const history =
    now.kind === 'full'
      ? `这一版提示词和模型是第 ${earlier.length + 1} 次考全部，${before}。`
      : `这一版提示词和模型考全部的次数：${earlier.length}${earlier.length === 0 ? '' : `（${before}）`}。`
  return [
    '## 考的是什么',
    '',
    ...(was === null
      ? table(
          ['', '这次'],
          rows.map(([a, b]) => [a, b]),
        )
      : table(['', '这次', oldName(r)], rows)),
    '',
    `提示词在 \`${now.prompt.file}\` 的 \`${now.prompt.function}\`。${grader}，第 ${now.grader.version} 版规则。${history}`,
  ]
}

function results(r: ReportInput): string[] {
  const { now, items } = r
  const right = rightCases(now.cases)
  const total = now.cases.length
  const again = now.cases.filter((c) => c.runs.length > firstRuns(c).length)
  const named = again.filter((c) => !c.heldOut).map((c) => `\`${c.name}\`，${runsOf(c)}`)
  const held = again.filter((c) => c.heldOut)
  const firsts = now.cases.flatMap(firstRuns)
  const verdict =
    now.ended === 'interrupted'
      ? `**没有考完：考完了 ${total} 道，其中做对 ${right} 道；${now.notRun.length} 道没考完。**`
      : right === total
        ? `**${total} 道题全部做对${now.kind === 'full' ? '，达到标准' : ''}。** 全部考完，没有中断。`
        : `**${total} 道题做对 ${right} 道${now.kind === 'full' ? '，没达到标准' : ''}。** 标准是一道都不错。全部考完，没有中断。`
  const advice = now.advice?.costUsd
  const waited = sum(now.cases.flatMap((c) => c.runs).map((x) => x.seconds))
  const unpriced = now.cost.unpricedCalls === 0 ? '' : `，另有 ${now.cost.unpricedCalls} 次查不到价格`
  return [
    '## 这次的结果',
    '',
    verdict,
    '',
    `- 先考的 ${allRuns(now.cases)} 遍，做对 ${rightRuns(now.cases)} 遍。`,
    again.length === 0
      ? '- 没有只错一遍、要再考三遍的题。'
      : `- 只错一遍、再考三遍的题：${again.length} 道。${[...named, ...(held.length === 0 ? [] : [`留到最后的题 ${held.length} 道，再考后做对 ${rightCases(held)} 道`])].join('；')}。`,
    '',
    ...table(
      ['打分项', '前三遍里过了几遍'],
      Object.entries(items).map(([id, { passed }]) => [
        passed,
        `${firsts.filter((f) => f.items.some((i) => i.item === id && i.result === 'pass')).length} / ${firsts.length}`,
      ]),
    ),
    '',
    `一共花了 ${usd(now.cost.pricedUsd)}${advice === null || advice === undefined ? '' : `，其中写总结 ${usd(advice)}`}${unpriced}。`,
    '',
    `从开始到结束用了 ${now.seconds} 秒。等模型的时间，各遍相加是 ${waited.toFixed(0)} 秒，同时考的几道题各算各的。`,
    ...(now.notRun.length === 0
      ? []
      : [
          '',
          '没考完的题：',
          '',
          // The case that broke is named even when it is held out: it is the case or the code that is to be repaired.
          ...now.notRun.filter((n, i) => i === 0 || !n.heldOut).map((n) => `- \`${n.name}\`：${n.why}`),
          ...(now.notRun.slice(1).some((n) => n.heldOut)
            ? [`- 留到最后的题 ${now.notRun.slice(1).filter((n) => n.heldOut).length} 道`]
            : []),
        ]),
  ]
}

function comparison(r: ReportInput & { was: RunResult }, c: Comparison): string[] {
  const { now, was } = r
  const olds = c.shared.map((s) => s.was)
  const news = c.shared.map((s) => s.now)
  const scope =
    c.nowOnly.length === 0 && c.wasOnly === 0
      ? `两次的 ${c.shared.length} 道题完全一样，都能比。`
      : `只在 ${c.shared.length} 道共同的题上比。另外，这次有 ${c.nowOnly.length} 道、那次有 ${c.wasOnly} 道没法比：题目或页面改过，或者只有一次考了。`
  const sent = c.shared.filter((s) => s.was.promptHash !== s.now.promptHash).length
  const row = (name: string, pick: (x: CaseResult) => boolean) => {
    const [a, b] = [olds.filter(pick), news.filter(pick)]
    return [
      name,
      `${rightCases(a)} / ${a.length}`,
      `${rightCases(b)} / ${b.length}`,
      more(rightCases(a), rightCases(b), '道'),
    ]
  }
  const again = (cs: readonly CaseResult[]) => cs.flatMap(firstRuns).filter((x) => x.secondCall !== null).length
  const cost = [costOf(olds), costOf(news)] as const
  const time = [secondsOf(olds), secondsOf(news)] as const
  return [
    `## ${against(r)}`,
    '',
    `${scope}${was.model === now.model ? '' : `**两次的模型不同：** 那次是 \`${was.model}\`，这次是 \`${now.model}\`。`}遍数、花费和等模型的时间只算每道题的前三遍；做对的题，算上再考的。`,
    ...(was.prompt.hash === now.prompt.hash && sent > 0
      ? ['', `提示词没变，但有 ${sent} 道题真正发给模型的内容变了，例如页面快照的格式。`]
      : []),
    '',
    ...table(
      ['', oldName(r), '这次', ''],
      [
        row('做对的题', () => true),
        [
          '做对的遍数',
          `${rightRuns(olds)} / ${allRuns(olds)}`,
          `${rightRuns(news)} / ${allRuns(news)}`,
          more(rightRuns(olds), rightRuns(news), '遍'),
        ],
        ...unique(news.map(scenarioOf)).map((s) => row(`\`${s}\` 场景`, (x) => scenarioOf(x) === s)),
        ...(news.some((x) => x.heldOut) ? [row('留到最后的题', (x) => x.heldOut)] : []),
        ['正式代码又问了一次的遍数', `${again(olds)}`, `${again(news)}`, more(again(olds), again(news), '遍')],
        cost[0] === null || cost[1] === null
          ? [
              '花费',
              cost[0] === null ? '查不到' : usd(cost[0]),
              cost[1] === null ? '查不到' : usd(cost[1]),
              '花费没法比',
            ]
          : ['花费', usd(cost[0]), usd(cost[1]), share(cost[0], cost[1])],
        ['等模型的时间，各遍相加', `${time[0].toFixed(0)} 秒`, `${time[1].toFixed(0)} 秒`, share(time[0], time[1])],
      ],
    ),
  ]
}

function caseLists(r: ReportInput, c: Comparison | null): string[] {
  const { now, items } = r
  const list = (title: string, cs: readonly SharedCase[], note: string | null, which: 'was' | 'now' | 'both') => {
    const open = cs.filter((s) => !s.now.heldOut)
    // Said only where the runs do not say it: one wrong, and then another of the three more.
    const mark = (x: CaseResult) =>
      `${runsOf(x)}${x.right || x.runs.length === firstRuns(x).length ? '' : '，**算错**'}`
    const wrong = { was: `${oldName(r)}${oldName(r) === '在用的' ? '' : ' '}错在哪里`, now: '这次错在哪里' }
    const columns = (['was', 'now'] as const).filter(
      (k) => k === which || (which === 'both' && open.some((s) => wrongOf(s[k], items) !== '—')),
    )
    return [
      `### ${title}：${cs.length === 0 ? '没有' : `${cs.length} 道`}`,
      '',
      ...(cs.length > 0 && note !== null ? [note, ''] : []),
      ...(open.length === 0
        ? []
        : [
            ...table(
              ['题目', oldName(r), '这次', ...columns.map((k) => wrong[k])],
              open.map((s) => [
                `\`${s.now.name}\``,
                mark(s.was),
                mark(s.now),
                ...columns.map((k) => wrongOf(s[k], items)),
              ]),
            ),
          ]),
      ...heldOutLine(
        cs.map((s) => (which === 'was' ? s.was : s.now)),
        items,
      ),
      '',
    ]
  }
  const alone = (title: string, cs: readonly CaseResult[]) => [
    `### ${title}：${cs.length === 0 ? '没有' : `${cs.length} 道`}`,
    '',
    ...(cs.some((x) => !x.heldOut)
      ? table(
          ['题目', '做对几遍', '错在哪里'],
          cs.filter((x) => !x.heldOut).map((x) => [`\`${x.name}\``, runsOf(x), wrongOf(x, items)]),
        )
      : []),
    ...heldOutLine(cs, items),
    '',
  ]
  const wrong = now.cases.filter((x) => !x.right)
  if (c === null) return ['## 做错的题', '', ...alone('做错的', wrong)]
  const of = (k: SharedCase['change']) => c.shared.filter((s) => s.change === k)
  return [
    ...list('变好的', of('better'), null, 'was'),
    ...list('变差的', of('worse'), null, 'now'),
    ...list('有波动的', of('wavered'), '只差一遍，不算变好或变差。', 'both'),
    ...list(
      '两次都错的',
      of('same').filter((s) => !s.was.right && !s.now.right),
      null,
      'now',
    ),
    // Equal in the first three and not in the three more.
    ...(of('same').some((s) => s.was.right !== s.now.right)
      ? list(
          '前三遍一样，再考的三遍不一样的',
          of('same').filter((s) => s.was.right !== s.now.right),
          null,
          'both',
        )
      : []),
    ...(c.nowOnly.some((x) => !x.right)
      ? alone(
          `${oldName(r)}${oldName(r) === '在用的' ? '那版' : ' '}没考过的题里，做错的`,
          c.nowOnly.filter((x) => !x.right),
        )
      : []),
  ]
}

function prompt(r: ReportInput): string[] {
  const { now, was, entry } = r
  const label = (i: number) => entry.prompt.samples[i]?.label ?? `第 ${i + 1} 种`
  const form = (x: RunResult) => JSON.stringify(x.prompt.answerForm, null, 2)
  const diffs =
    was === null
      ? []
      : [
          ...new Set([
            ...now.prompt.texts.map((t, i) => diffLines(was.prompt.texts[i] ?? '', t).join('\n')),
            diffLines(form(was), form(now)).join('\n'),
          ]),
        ].filter((d) => d !== '')
  const fence = (t: string, lang: string) => {
    const ticks = t.includes('```') ? '````' : '```'
    return [`${ticks}${lang}`, t, ticks]
  }
  return [
    '## 提示词',
    '',
    ...(diffs.length > 0
      ? ['### 改了什么', '', ...diffs.flatMap((d) => [...fence(d, 'diff'), ''])]
      : was === null
        ? []
        : ['和在用的一样，没有改。', '']),
    ...now.prompt.texts.flatMap((t, i) =>
      i === 0
        ? [
            `### 发给模型的完整例子：${label(i)}`,
            '',
            '前面的说明是模板，每道题都一样；后面的内容每道题不同，这里填的是 `entry.ts` 里固定的样例。',
            '',
            ...fence(t, 'text'),
            '',
          ]
        : ['<details>', `<summary>另一种：${label(i)}</summary>`, '', ...fence(t, 'text'), '', '</details>', ''],
    ),
  ]
}

/** Two saved runs side by side, for `--against`: no advice. */
export function comparisonOf(r: ReportInput & { was: RunResult }): string {
  const not = incomparable(r.now, r.was)
  const named = { ...r, byName: true }
  if (not !== null) return `${r.now.run} 和 ${r.was.run} 没法比：${not}\n`
  const c = compare(r.now, r.was)
  const title = `# ${r.now.eval}：${r.now.run} 和 ${r.was.run} 比，${OVERALL[c.overall]}`
  return `${[title, '', ...measured(named), '', ...comparison(named, c), '', ...caseLists(named, c)]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`
}

export function reportOf(r: ReportInput): string {
  const { now, was } = r
  const not =
    now.ended === 'interrupted'
      ? null
      : was === null
        ? now.live === null
          ? null
          : `找不到在用的那次结果 ${now.live.run}`
        : incomparable(now, was)
  const c = was === null || not !== null || now.ended === 'interrupted' ? null : compare(now, was)
  return `${[
    ...head(r, c, not),
    '',
    ...measured(r),
    '',
    ...results(r),
    '',
    ...(c === null || was === null ? [] : [...comparison({ ...r, was }, c), '']),
    ...caseLists(r, c),
    ...prompt(r),
    '---',
    '',
    `每道题每一遍的回答和打分在 \`${now.kind === 'full' ? `${now.run}.json` : 'result.json'}\`。`,
  ]
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')}\n`
}
