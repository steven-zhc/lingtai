/**
 * How `layout` is graded. The model only names elements, so only the naming is graded; where an edge is, is measured
 * by code, and a wrong measurement over rightly named elements is a fault of the case or the code.
 */
import { lineText, refOfLine } from '@lingtai/verify'

import { Fault, codeGrader, type Item } from '../define.ts'

export interface Input {
  step: string
}

export interface Expected {
  result: 'pass' | 'fail'
  /** The start of the element's snapshot line, `#N` where several start so; null where the page has none. */
  a: string | null
  /** Left out where the step compares with the window. */
  b?: string | null
  /** With a null: the line the element would have. */
  absent?: string
}

/** What one call led to. */
export interface Actual {
  snapshot: string
  /** The refs the model gave, or why there is no answer to read. */
  named: { a: string | null; b: string | null } | { unread: string }
  /** What the step came to when this was the last call. A call that production asked again after came to nothing. */
  result: 'pass' | 'fail'
}

const lines = (snapshot: string): { ref: string; text: string }[] =>
  snapshot.split('\n').flatMap((l) => {
    const ref = refOfLine(l)
    return ref === null ? [] : [{ ref, text: lineText(l) }]
  })

/** The refs an expected result names on one snapshot: a null stays null, and `b` is undefined for the window. */
export function refsIn(snapshot: string, e: Expected): { a: string | null; b: string | null | undefined } | Fault {
  const all = lines(snapshot)
  const one = (label: string): string | Fault => {
    const [, prefix, n] = /^(.*\S)\s+#(\d+)$/.exec(label) ?? [null, label, null]
    const hits = all.filter((l) => l.text.startsWith(prefix!))
    if (hits.length === 0) return new Fault({ kind: 'case', message: `页面上没有 \`${label}\`` })
    if (n === null && hits.length > 1) {
      return new Fault({ kind: 'case', message: `页面上有 ${hits.length} 个 \`${label}\`，要写明 #N` })
    }
    return (
      hits[Number(n ?? 1) - 1]?.ref ??
      new Fault({ kind: 'case', message: `\`${prefix}\` 只有 ${hits.length} 个，没有 #${n}` })
    )
  }
  if (e.absent !== undefined && snapshot.split('\n').some((l) => lineText(l).startsWith(e.absent!))) {
    return new Fault({ kind: 'case', message: `标准答案说没有 \`${e.absent}\`，页面上却有` })
  }
  const a = e.a === null ? null : one(e.a)
  if (a instanceof Fault) return a
  const b = e.b === undefined || e.b === null ? e.b : one(e.b)
  if (b instanceof Fault) return b
  if (a !== null && a === b) return new Fault({ kind: 'case', message: '标准答案里的两个元素是同一个' })
  return { a, b }
}

/** An element as a person reads it: its role and its name. */
function nameOf(snapshot: string, ref: string): string {
  const text = lines(snapshot).find((l) => l.ref === ref)?.text
  return text === undefined ? `${ref}（页面上没有这个编号）` : `\`${text.replace(/\s*\[.*$/, '').replace(/:$/, '')}\``
}

/** Why one element is not the one wanted, or null where it is. */
function wrong(snapshot: string, e: Expected, label: string | null, want: string | null, got: string | null) {
  if (want === got) return null
  if (want === null) return `页面上没有 \`${e.absent}\`，却给了 ${nameOf(snapshot, got!)}`
  return got === null ? `要的是 \`${label}\`，说找不到` : `要的是 \`${label}\`，给的是 ${nameOf(snapshot, got)}`
}

export default codeGrader<Input, Expected, Actual>({
  version: 1,
  items: {
    answer: { passed: '答得出来', short: '回答' },
    element: { passed: '元素对', short: '元素' },
  },
  check: ({ expected, actual }): readonly Item[] | Fault => {
    const { named, snapshot } = actual
    if ('unread' in named) {
      return [
        { item: 'answer', reason: named.unread, result: 'fail' },
        { item: 'element', reason: '没有回答，不判', result: 'not judged' },
      ]
    }
    const want = refsIn(snapshot, expected)
    if (want instanceof Fault) return want
    const reasons = [
      wrong(snapshot, expected, expected.a, want.a, named.a),
      want.b === undefined ? null : wrong(snapshot, expected, expected.b!, want.b, named.b),
    ].filter((r) => r !== null)
    const answer: Item = { item: 'answer', reason: '回答读得懂', result: 'pass' }
    if (reasons.length > 0) return [answer, { item: 'element', reason: reasons.join('；'), result: 'fail' }]
    if (actual.result !== expected.result) {
      const say = { pass: '通过', fail: '不通过' }
      return new Fault({
        kind: 'measurement',
        message: `元素都认对了，代码量出来却是“${say[actual.result]}”，标准答案是“${say[expected.result]}”`,
      })
    }
    return [answer, { item: 'element', reason: '都是要的元素', result: 'pass' }]
  },
})
