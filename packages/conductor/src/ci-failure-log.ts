/**
 * Reads a failed job's log for why its step failed (#1609). Pure: the text in, the failed step's command and an excerpt out.
 *
 * The failed step's section runs from the last `##[group]Run ` line before the first `##[error]` through the step's own
 * `##[error]Process completed with exit code` line (a vitest `github-actions` reporter prints `##[error]` lines of its
 * own inside the step, before that one, and they belong to the section). With no `##[error]` the whole log is read.
 * The section is read as vitest, else tsc, else as its last 60 lines — always raw log text, never a summary.
 * At most 4 000 characters.
 */

/** The most characters an excerpt carries. */
export const MAX_EXCERPT_CHARS = 4000
const MAX_LINES = 40
const TAIL_LINES = 60
const MAX_LINE_CHARS = 400

const TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z /
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]/g
// pnpm prefixes a package's tsc output under `-r`, so this is not anchored: the whole line is kept.
const TSC_ERROR = /\S+\(\d+,\d+\): error TS\d+:/
const GROUP = '##[group]Run '

const cleanLine = (raw: string): string => {
  const line = raw.replace(/\r$/, '').replace(TIMESTAMP, '').replace(ANSI, '')
  return line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line
}

/** Keeps whole lines within the character cap: from the end for `from: 'start'`, from the start for `'end'`. */
const withinChars = (lines: readonly string[], keep: 'head' | 'tail', max: number): string[] => {
  const out = [...lines]
  const size = () => out.reduce((n, l) => n + l.length + 1, 0) - 1
  while (out.length > 1 && size() > max) {
    if (keep === 'head') out.pop()
    else out.shift()
  }
  // A single line left over the cap is cut: the cap holds for every input.
  const only = out[0]
  if (out.length === 1 && only !== undefined && only.length > max) {
    return [keep === 'head' ? only.slice(0, max) : only.slice(only.length - max)]
  }
  return out
}

/** The vitest reading: each `FAIL` line, its error, its first `❯ file:l:c` line, then the summary lines. */
const readVitest = (section: readonly string[]): string[] => {
  const groups: string[][] = []
  for (let i = 0; i < section.length; i++) {
    if (!/^\s*FAIL\s/.test(section[i]!)) continue
    const group = [section[i]!]
    let j = i + 1
    while (j < section.length && section[j]!.trim() === '') j++
    const error = section[j]
    if (error !== undefined && !/^\s*FAIL\s/.test(error) && !error.includes('⎯')) group.push(error)
    for (let k = j + 1; k < section.length; k++) {
      const next = section[k]!
      if (/^\s*FAIL\s/.test(next) || next.includes('⎯')) break
      if (/^\s*❯ .+:\d+:\d+/.test(next)) {
        group.push(next)
        break
      }
    }
    groups.push(group)
  }
  const summary = section.filter((l) => /^\s*(Test Files|Tests)\s/.test(l))
  const budget = MAX_LINES - summary.length
  const kept: string[][] = []
  let used = 0
  for (const g of groups) {
    if (used + g.length > budget) break
    kept.push(g)
    used += g.length
  }
  if (kept.length < groups.length) {
    // One line is reserved for the count, so whole groups are given up until it fits.
    while (kept.length > 0 && used + 1 > budget) used -= kept.pop()!.length
    return [...kept.flat(), ...summary, `… and ${groups.length - kept.length} more failing tests`]
  }
  return [...kept.flat(), ...summary]
}

const readTsc = (section: readonly string[]): string[] => {
  const errors = section.filter((l) => TSC_ERROR.test(l))
  if (errors.length <= MAX_LINES) return errors
  return [...errors.slice(0, MAX_LINES - 1), `… and ${errors.length - (MAX_LINES - 1)} more errors`]
}

export interface FailureLog {
  /** The failed step's command: the rest of its `##[group]Run ` line; null when the log has none. */
  readonly command: string | null
  /** Raw log text, at most 4 000 characters; empty only when the log held nothing. */
  readonly excerpt: string
}

/**
 * `failedStep` is the step the Jobs API named; it is not what finds the section, because a step's name is not in the log
 * (its `##[group]Run` line is its command) — the log's own `##[error]` markers are.
 */
export function failureOfLog(
  log: string,
  _failedStep?: string | null,
  maxChars: number = MAX_EXCERPT_CHARS,
): FailureLog {
  const text = log.startsWith('\uFEFF') ? log.slice(1) : log
  const lines = text.split('\n').map(cleanLine)
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()

  const firstError = lines.findIndex((l) => l.startsWith('##[error]'))
  let start = 0
  let end = lines.length - 1
  let command: string | null = null
  if (firstError >= 0) {
    for (let i = firstError; i >= 0; i--) {
      if (lines[i]!.startsWith(GROUP)) {
        start = i
        command = lines[i]!.slice(GROUP.length)
        break
      }
    }
    const completed = lines.findIndex((l, i) => i >= start && l.startsWith('##[error]Process completed with exit code'))
    end = completed >= 0 ? completed : firstError
  } else {
    // No `##[error]`: the whole log. Its command is the last step opened, when there is one.
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i]!.startsWith(GROUP)) {
        command = lines[i]!.slice(GROUP.length)
        break
      }
    }
  }
  const section = lines.slice(start, end + 1)

  let picked: string[]
  let keep: 'head' | 'tail' = 'head'
  if (section.some((l) => /^\s*FAIL\s/.test(l))) picked = readVitest(section)
  else if (section.some((l) => TSC_ERROR.test(l))) picked = readTsc(section)
  else {
    picked = section.slice(-TAIL_LINES)
    keep = 'tail'
  }
  const excerpt = withinChars(picked, keep, maxChars).join('\n')
  return { command, excerpt: excerpt.trim() === '' ? '' : excerpt }
}
