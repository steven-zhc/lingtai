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
 * **The failures `node --test`'s spec reporter named** (#1920): the blocks after each `ℹ fail N` line (one per invocation) and its
 * `✖ failing tests:` header, each a `test at <loc>` line followed by `✖ <name>`. A `✖` in the tree above the summary is
 * never an entry (a parent that failed only through a child is marked there too).
 *
 * Null means *cannot be named*: no `ℹ fail` line, no header after it, an elision line after it (evidence keeps a head and
 * a tail, so the section's end may be gone), fewer blocks than `N`, or a location that is not a file under `cwd` (a relative path that climbs out with `..` included).
 * Every invocation's section is read, never only the last: an earlier run's failures are evidence too.
 *
 * **The count is "at least N", never "equal to N", on purpose.** node's `fail` does not match its blocks one to one: a
 * cancelled test gets a block but is counted under `cancelled`; a suite whose own `before` hook threw gets a block but is
 * counted under `suites`; a `test()` that failed only through a `t.test` subtest is counted in `fail` and has no block.
 * A test without a block always has a failing child whose block is present, so more blocks than `N` is safe and fewer
 * is not. "Equal" would turn a parent-and-child failure red.
 */
export function nodeFailuresOf(output: string, cwd?: string): NodeFailure[] | null {
  const lines = output.split('\n')
  // One summary per `node --test` invocation: a check may run several, and each one's failures count.
  const summaries: { at: number; count: number }[] = []
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*ℹ fail (\d+)\s*$/.exec(lines[i] as string)
    if (m !== null) summaries.push({ at: i, count: Number(m[1]) })
  }
  const first = summaries[0]
  if (first === undefined) return null
  if (lines.slice(first.at).some((l) => /^…\d+ characters elided here;/.test(l))) return null

  const failures: NodeFailure[] = []
  for (let s = 0; s < summaries.length; s++) {
    const { at: summaryAt, count } = summaries[s] as { at: number; count: number }
    const next = summaries[s + 1]?.at ?? lines.length
    // The segment ends where the next invocation's own summary begins (its `ℹ tests` line), so its tree is not ours.
    let end = next
    if (next < lines.length) {
      for (let i = next - 1; i > summaryAt; i--) {
        if (/^\s*ℹ tests \d+\s*$/.test(lines[i] as string)) {
          end = i
          break
        }
      }
    }
    // A coverage threshold fails the invocation whatever its tests did, and no block names it: with a header or without.
    // Node's own message is matched, not the word, so a test titled "below threshold" in the next invocation's tree is not it.
    const own = lines.slice(summaryAt, end)
    if (own.some((l) => /\d(?:\.\d+)?% (?:line|branch|function)s? coverage does not meet threshold/i.test(l)))
      return null
    const headerAt = lines.findIndex((l, i) => i > summaryAt && i < end && /^\s*✖ failing tests:\s*$/.test(l))
    if (headerAt < 0) {
      if (count > 0) return null
      // `fail 0` is not "the invocation passed": a cancelled test or a coverage threshold fails it with no block.
      // Only a section that says `cancelled 0` (and, above, carries no threshold complaint) adds nothing.
      if (!own.some((l) => /^\s*ℹ cancelled 0\s*$/.test(l))) return null
      continue
    }
    const starts: number[] = []
    for (let i = headerAt + 1; i < end; i++) {
      if (/^\s*test at \S/.test(lines[i] as string)) starts.push(i)
    }
    for (let k = 0; k < starts.length; k++) {
      const at = starts[k] as number
      const loc = /^\s*test at (.+?)(?::\d+:\d+)?\s*$/.exec(lines[at] as string)
      const named = /^\s*✖ (.*?)(?: \(\d+(?:\.\d+)?ms\))?\s*$/.exec(lines[at + 1] ?? '')
      if (loc === null || named === null) return null
      const file = fileOfLocation(loc[1] as string, cwd)
      if (file === null) return null
      // A block is its `test at` and `✖` lines and what is indented under them; a line at column 0 after that
      // (the next invocation's tree, a coverage message) is not this test's.
      let blockEnd = (starts[k + 1] as number | undefined) ?? end
      for (let i = at + 2; i < blockEnd; i++) {
        if (/^\S/.test(lines[i] as string)) {
          blockEnd = i
          break
        }
      }
      const block = lines.slice(at, blockEnd).join('\n').trimEnd()
      const entry = `${file} > ${named[1] as string}`
      if (!failures.some((f) => f.entry === entry)) failures.push({ entry, block })
    }
    if (starts.length < count) return null
  }
  if (failures.length === 0) return null
  return failures
}

/** `a/./b//c/../d` as `a/b/d`; `..` that climbs past the start is kept, so the caller can tell it left. */
function normalizeSegments(path: string): string[] {
  const out: string[] = []
  for (const seg of path.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..' && out.length > 0 && out[out.length - 1] !== '..') out.pop()
    else out.push(seg)
  }
  return out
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
  const parts = normalizeSegments(path)
  if (!path.startsWith('/')) {
    // Relative to node's own directory, which may be a subdirectory of `cwd`: a path that climbs out of it cannot be placed.
    if (parts.length === 0 || parts[0] === '..') return null
    return parts.join('/')
  }
  if (cwd === undefined) return null
  const root = normalizeSegments(cwd)
  if (root.includes('..') || parts.length <= root.length) return null
  if (root.some((seg, i) => parts[i] !== seg) || parts.includes('..')) return null
  return parts.slice(root.length).join('/')
}
