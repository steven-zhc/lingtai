/**
 * **The review's text of a diff (#1727).** `git diff` output with two kinds of
 * waste taken out, and nothing that changed:
 *
 * - a rename whose content is unchanged (exactly `diff --git`, `similarity index
 *   100%`, `rename from`, `rename to`) leaves the diff and joins one short list at
 *   the very top;
 * - on a `-`/`+` line pair longer than `LONG_LINE`, the characters both lines share
 *   at the start and the end are replaced by a marker, keeping `CONTEXT` characters
 *   beside the change. A long context line keeps its two ends.
 *
 * No line is added to or removed from a hunk, and a hunk header is never touched, so
 * `hunksOf` reads the same lines from the shaped text as from the raw one. The text
 * is a pure function of git's output: the reviewer, the fixer and the prompt
 * resolver all apply it where git's output becomes text, so a reference re-expands
 * to what was handed.
 */

export const LONG_LINE = 1000
export const CONTEXT = 120
export const RENAME_LIST_CAP = 20

/** A row of the rename list's heading; `hunksOf` counts it as a file header. */
export const RENAMES_HEAD = /^\d+ files? renamed with no change to their content:$/

const DIFF_HEAD = 'diff --git '
const HUNK = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/

const marker = (n: number): string => `…[${n} unchanged characters]…`

/** Both ends of a context line, the middle named. */
function trimContext(line: string): string {
  if (line.length <= LONG_LINE) return line
  return `${line.slice(0, CONTEXT)}${marker(line.length - 2 * CONTEXT)}${line.slice(line.length - CONTEXT)}`
}

/** Drop what two lines share at the start and the end, beyond `CONTEXT` characters of it. */
function trimPair(a: string, b: string): [string, string] {
  if (a.length <= LONG_LINE && b.length <= LONG_LINE) return [a, b]
  const min = Math.min(a.length, b.length)
  let p = 0
  while (p < min && a[p] === b[p]) p++
  let s = 0
  while (s < min - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const dropStart = Math.max(0, p - CONTEXT)
  const dropEnd = Math.max(0, s - CONTEXT)
  const cut = (x: string): string =>
    `${dropStart > 0 ? marker(dropStart) : ''}${x.slice(dropStart, x.length - dropEnd)}${dropEnd > 0 ? marker(dropEnd) : ''}`
  return [cut(a), cut(b)]
}

/** One hunk's body lines, shaped: same count, same sigils. */
function shapeBody(body: string[]): string[] {
  const out = [...body]
  let i = 0
  while (i < out.length) {
    const line = out[i]!
    if (line.startsWith('-')) {
      const minus: number[] = []
      const plus: number[] = []
      let j = i
      // a `\ No newline` marker belongs to the line before it and does not end a run
      while (j < out.length && (out[j]!.startsWith('-') || out[j]!.startsWith('\\'))) {
        if (out[j]!.startsWith('-')) minus.push(j)
        j++
      }
      let k = j
      while (k < out.length && (out[k]!.startsWith('+') || out[k]!.startsWith('\\'))) {
        if (out[k]!.startsWith('+')) plus.push(k)
        k++
      }
      const pairs = Math.min(minus.length, plus.length)
      for (let n = 0; n < pairs; n++) {
        const [a, b] = trimPair(out[minus[n]!]!.slice(1), out[plus[n]!]!.slice(1))
        out[minus[n]!] = `-${a}`
        out[plus[n]!] = `+${b}`
      }
      i = k
    } else if (line.startsWith('+') || line.startsWith('\\')) {
      i++
    } else {
      out[i] = trimContext(line)
      i++
    }
  }
  return out
}

/** The block's `[from, to]` if it is exactly an unchanged rename. */
function unchangedRename(block: readonly string[]): [string, string] | null {
  if (block.length !== 4) return null
  if (block[1] !== 'similarity index 100%') return null
  const from = block[2]!
  const to = block[3]!
  if (!from.startsWith('rename from ') || !to.startsWith('rename to ')) return null
  return [from.slice('rename from '.length), to.slice('rename to '.length)]
}

/** Shape the lines of one kept block: only the hunk bodies change. */
function shapeBlock(block: readonly string[]): string[] {
  const out: string[] = []
  let i = 0
  while (i < block.length) {
    const row = block[i]!
    out.push(row)
    i++
    const m = HUNK.exec(row)
    if (m === null) continue
    let oldLeft = m[1] === undefined ? 1 : Number(m[1])
    let newLeft = m[2] === undefined ? 1 : Number(m[2])
    const body: string[] = []
    while (i < block.length && (oldLeft > 0 || newLeft > 0 || block[i]!.startsWith('\\'))) {
      const r = block[i]!
      if (r.startsWith('\\')) {
        // belongs to the line before it
      } else if (r.startsWith('+')) newLeft--
      else if (r.startsWith('-')) oldLeft--
      else {
        oldLeft--
        newLeft--
      }
      body.push(r)
      i++
    }
    for (const r of shapeBody(body)) out.push(r)
  }
  return out
}

export function reviewDiffOf(raw: string): string {
  const lines = raw.split('\n')
  // A diff ends in a newline, which split reads as an empty last element.
  const tail = lines[lines.length - 1] === '' ? [''] : []
  if (tail.length > 0) lines.pop()
  const starts: number[] = []
  lines.forEach((l, n) => {
    if (l.startsWith(DIFF_HEAD)) starts.push(n)
  })
  if (starts.length === 0) return raw
  const kept: string[] = lines.slice(0, starts[0])
  const renames: Array<[string, string]> = []
  starts.forEach((s, n) => {
    const block = lines.slice(s, starts[n + 1] ?? lines.length)
    const renamed = unchangedRename(block)
    if (renamed !== null) renames.push(renamed)
    else for (const r of shapeBlock(block)) kept.push(r)
  })
  const head: string[] = []
  if (renames.length > 0) {
    head.push(`${renames.length} file${renames.length === 1 ? '' : 's'} renamed with no change to their content:`)
    for (const [from, to] of renames.slice(0, RENAME_LIST_CAP)) head.push(`  ${from} → ${to}`)
    if (renames.length > RENAME_LIST_CAP) head.push(`  and ${renames.length - RENAME_LIST_CAP} more`)
  }
  return [...head, ...kept, ...tail].join('\n')
}
