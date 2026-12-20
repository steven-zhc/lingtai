/**
 * **The tests a vitest run said failed** (0108 §17, #1207) — read from the tail of its output,
 * which is where vitest's default reporter prints its `FAIL` lines and its `Test Files` summary.
 *
 * Each entry is `<file> > <describe> > <test>` exactly as printed, after the optional project label (`|label|`, or a bare token);
 * a `FAIL` line naming only a file (a suite that failed to load) is the file alone.
 *
 * **Null means *cannot be named*, never *none failed*.** It is answered when there is no
 * `Test Files … N failed` summary, or when the `FAIL` lines name fewer distinct files than that `N`
 * (the tail was clipped), and for any other runner's output, `tsc`'s included.
 *
 * When vitest's summary is absent, `node --test`'s spec reporter is tried (`nodeFailuresOf`); `cwd` only matters there.
 */
export function failingTestsOf(output: string, cwd?: string): string[] | null {
  const summary = /^\s*Test Files\s+(\d+) failed/m.exec(output)
  if (summary === null) return nodeFailuresOf(output, cwd)?.map((f) => f.entry) ?? null
  const failedFiles = Number(summary[1])
  const entries: string[] = []
  for (const line of output.split('\n')) {
    const m = /^\s*FAIL\s+(.*)$/.exec(line)
    if (m === null) continue
    let rest = (m[1] as string).trim()
    // A suite that failed to load is printed `<label?> <file> [ <file> ]`: the bracketed file alone is the entry.
    // It is read before any label is stripped, so a bare label cannot eat the start of a path with spaces.
    const suite = /^(.*?)\s*\[ (.+) \]$/.exec(rest)
    if (suite !== null && isLabelOnlyBefore(suite[1] as string, suite[2] as string)) {
      rest = suite[2] as string
    } else {
      // With projects vitest prints a label between FAIL and the file: `|any label|` (any characters but `|`),
      // or, in the older form, one bare token with no `/` and no `.`.
      const label = /^(?:\|[^|]*\||[^\s/.|]+)\s+(\S.*)$/.exec(rest)
      if (label !== null) rest = (label[1] as string).trim()
    }
    if (rest !== '' && !entries.includes(rest)) entries.push(rest)
  }
  const files = new Set(entries.map((e) => e.split(' > ')[0]))
  if (entries.length === 0 || files.size < failedFiles) return null
  return entries
}

/** The text before `[ <file> ]` is the file itself, or the file after one project label and nothing else (a test title ending in the same words is not). */
function isLabelOnlyBefore(prefix: string, file: string): boolean {
  if (prefix === file) return true
  if (!prefix.endsWith(file)) return false
  const head = prefix.slice(0, prefix.length - file.length)
  return /^(?:\|[^|]*\||[^\s/.|]+)\s+$/.test(head)
}

/** One failure `node --test` named: `<file> > <name>` and the text of its own block (from its `test at` line). */
export interface NodeFailure {
  readonly entry: string
  readonly block: string
}

/**
 * **The failures `node --test`'s spec reporter named** (#1920): the blocks after the last `ℹ fail N` line and its
 * `✖ failing tests:` header, each a `test at <loc>` line followed by `✖ <name>`. A `✖` in the tree above the summary is
 * never an entry (a parent that failed only through a child is marked there too).
 *
 * Null means *cannot be named*: no `ℹ fail` line, no header after it, an elision line after it (evidence keeps a head and
 * a tail, so the section's end may be gone), fewer blocks than `N`, or a location that is not a file under `cwd`.
 *
 * **The count is "at least N", never "equal to N", on purpose.** node's `fail` does not match its blocks one to one: a
 * cancelled test gets a block but is counted under `cancelled`; a suite whose own `before` hook threw gets a block but is
 * counted under `suites`; a `test()` that failed only through a `t.test` subtest is counted in `fail` and has no block.
 * A test without a block always has a failing child whose block is present, so more blocks than `N` is safe and fewer
 * is not. "Equal" would turn a parent-and-child failure red.
 */
export function nodeFailuresOf(output: string, cwd?: string): NodeFailure[] | null {
  const lines = output.split('\n')
  let summaryAt = -1
  let count = 0
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*ℹ fail (\d+)\s*$/.exec(lines[i] as string)
    if (m !== null) {
      summaryAt = i
      count = Number(m[1])
    }
  }
  if (summaryAt < 0) return null
  const headerAt = lines.findIndex((l, i) => i > summaryAt && /^\s*✖ failing tests:\s*$/.test(l))
  if (headerAt < 0) return null
  if (lines.slice(summaryAt).some((l) => /^…\d+ characters elided here;/.test(l))) return null

  const starts: number[] = []
  for (let i = headerAt + 1; i < lines.length; i++) {
    if (/^\s*test at \S/.test(lines[i] as string)) starts.push(i)
  }
  const failures: NodeFailure[] = []
  for (let k = 0; k < starts.length; k++) {
    const at = starts[k] as number
    const loc = /^\s*test at (.+?)(?::\d+:\d+)?\s*$/.exec(lines[at] as string)
    const named = /^\s*✖ (.*?)(?: \(\d+(?:\.\d+)?ms\))?\s*$/.exec(lines[at + 1] ?? '')
    if (loc === null || named === null) return null
    const file = fileOfLocation(loc[1] as string, cwd)
    if (file === null) return null
    const block = lines
      .slice(at, (starts[k + 1] as number | undefined) ?? lines.length)
      .join('\n')
      .trimEnd()
    const entry = `${file} > ${named[1] as string}`
    if (!failures.some((f) => f.entry === entry)) failures.push({ entry, block })
  }
  if (starts.length < count || failures.length === 0) return null
  return failures
}

/** A `test at` location as a path relative to `cwd`; null when it is not a file under it (`[eval]`, `node:…`, outside, or no `cwd` to say). */
function fileOfLocation(loc: string, cwd: string | undefined): string | null {
  let path = loc
  if (loc.startsWith('file://')) {
    try {
      path = decodeURIComponent(new URL(loc).pathname)
    } catch {
      return null
    }
  }
  if (path.startsWith('[') || path.startsWith('node:')) return null
  if (!path.startsWith('/')) return path === '' ? null : path
  if (cwd === undefined) return null
  const root = cwd.endsWith('/') ? cwd : `${cwd}/`
  if (!path.startsWith(root) || path.length === root.length) return null
  return path.slice(root.length)
}
