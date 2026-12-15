/**
 * What a command prints (0121, #616): sections, aligned key/values, tables,
 * the ADR's symbols, and one `--json` document.
 *
 * Rendering returns strings and printing is separate, so the module is tested
 * with no process. It chooses no colour of its own — `paint` and `coloured()`
 * from `@lingtai/env/colour` do, and plain mode is decided there (0121 §3).
 */
import { badge, paint } from '@lingtai/env/colour'

const SGR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g')

/** The text with any colour removed. */
export function stripColour(text: string): string {
  return text.replace(SGR, '')
}

const graphemes = new Intl.Segmenter()

/** East Asian Wide and Fullwidth blocks, and the emoji planes. */
function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0x303e) ||
    (code >= 0x3041 && code <= 0x33ff) ||
    (code >= 0x3400 && code <= 0x4dbf) ||
    (code >= 0x4e00 && code <= 0xa4cf) ||
    (code >= 0xa960 && code <= 0xa97f) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f1e6 && code <= 0x1f1ff) ||
    (code >= 0x1f300 && code <= 0x1f64f) ||
    (code >= 0x1f680 && code <= 0x1f6ff) ||
    (code >= 0x1f900 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x3fffd)
  )
}

const MARK = /^[\p{Mn}\p{Me}\p{Cf}\p{Cc}]+$/u

/** Visible width in terminal columns: wide characters count two, combining marks and controls none. */
export function width(text: string): number {
  let columns = 0
  for (const { segment } of graphemes.segment(stripColour(text))) {
    if (MARK.test(segment)) continue
    const high = segment.charCodeAt(0)
    const first =
      high >= 0xd800 && high <= 0xdbff ? (high - 0xd800) * 0x400 + (segment.charCodeAt(1) - 0xdc00) + 0x10000 : high
    columns += isWide(first) || segment.includes('\u{FE0F}') ? 2 : 1
  }
  return columns
}

function pad(text: string, to: number): string {
  return text + ' '.repeat(Math.max(0, to - width(text)))
}

/** The ADR's symbols (0121 §2). ● is amber, and amber is for a person being waited on. */
/** The palette a rendering draws with: `paint` for stdout, `paintOn(process.stderr)` for a line written there. */
export type Ink = { readonly [K in keyof typeof paint]: (text: string) => string }

export const symbol = {
  pass: (ink: Ink = paint): string => ink.pass('✓'),
  fail: (ink: Ink = paint): string => ink.fail('✗'),
  signal: (ink: Ink = paint): string => ink.signal('●'),
}

export function heading(title: string, ink: Ink = paint): string {
  return ink.accent(title)
}

/** The lines of a section's body, two columns in (0121 §1); a blank line stays blank. */
export function under(lines: readonly string[]): string[] {
  return lines.map((line) => (line === '' ? '' : `  ${line}`))
}

/** A heading and its lines, indented under it. */
export function section(title: string, lines: readonly string[], ink: Ink = paint): string {
  return [heading(title, ink), ...under(lines)].join('\n')
}

/** `key  value` with the values in one column. */
export function keyValues(pairs: readonly (readonly [string, string])[], ink: Ink = paint): string[] {
  const keyWidth = Math.max(0, ...pairs.map(([key]) => width(key)))
  return pairs.map(([key, value]) => `${ink.muted(pad(key, keyWidth))}  ${value}`)
}

/** One item of a list of things (0121 §1): a name, a sentence, and facts. It carries no knowledge of what it names. */
export interface Thing {
  name: string
  sentence?: string | undefined
  facts: readonly (readonly [string, string])[]
  /** Drawn with `✗` before the name; the reason is then the first fact. */
  failed?: boolean | undefined
  /** Drawn with the amber `●` before the name: a person is being waited on (0121 §2). */
  waiting?: boolean | undefined
  /** A ticket's `#n`, drawn `muted` before the name. */
  id?: string | undefined
  /** An already-drawn status prefix, followed by one space, for statuses `failed` and `waiting` do not cover. */
  mark?: string | undefined
}

/**
 * One thing: the name at column 0 in `accent`, the sentence and an aligned block of facts two columns in. The caller
 * places it — a lone thing's name is the heading, and a list goes in a `section`, which adds the second level.
 */
export function thing(t: Thing, ink: Ink = paint): string[] {
  return [
    `${t.failed === true ? `${ink.fail('✗')} ` : ''}${t.waiting === true ? `${ink.signal('●')} ` : ''}${t.mark === undefined ? '' : `${t.mark} `}${
      t.id === undefined ? '' : `${ink.muted(t.id)}${t.name === '' ? '' : '  '}`
    }${t.name === '' ? '' : ink.accent(t.name)}`,
    ...(t.sentence === undefined ? [] : [`  ${t.sentence}`]),
    ...keyValues(t.facts, ink).map((line) => `  ${line}`),
  ]
}

/** Several things, one blank line between each. Alignment is per thing, so one long key moves no other thing's values. */
export function things(ts: readonly Thing[], ink: Ink = paint): string[] {
  return ts.flatMap((t, i) => [...(i > 0 ? [''] : []), ...thing(t, ink)])
}

/**
 * Columns padded to their widest cell. `columns` is the terminal's width, and
 * `undefined` is a redirected stream, which is never truncated. A table wider
 * than the terminal becomes one key/value block per row (0121 §4).
 */
export function table(
  header: readonly string[],
  rows: readonly (readonly string[])[],
  options: { columns?: number | undefined; ink?: Ink | undefined } = {},
): string[] {
  const ink = options.ink ?? paint
  const widths = header.map((h, i) => Math.max(width(h), ...rows.map((row) => width(row[i] ?? ''))))
  const total = widths.reduce((a, b) => a + b, 0) + 2 * Math.max(0, widths.length - 1)
  if (options.columns !== undefined && total > options.columns) {
    return rows.flatMap((row, r) => [
      ...(r > 0 ? [''] : []),
      ...keyValues(
        header.map((h, i) => [h, row[i] ?? ''] as const),
        ink,
      ),
    ])
  }
  const line = (cells: readonly string[]): string =>
    cells
      .map((cell, i) => (i === cells.length - 1 ? cell : pad(cell, widths[i] ?? 0)))
      .join('  ')
      .trimEnd()
  return [line(header.map((h) => ink.muted(h))), ...rows.map(line)]
}

/** The width of the label column in the short view: `[problem]` and ` PROBLEM `, `[warning]` and ` WARNING ` — the same width. */
export const LABEL_COLUMN = 9

/** A label right-aligned in the column. Padded from the plain word's width, since the rendered badge carries escapes. */
export function labelled(rendered: string, word: string): string {
  return `${' '.repeat(LABEL_COLUMN - (word.length + 2))}${rendered}`
}

/** A line in the short view's blank label column: the text starts where the text after a badge does. */
export function continuation(text: string): string {
  return `${' '.repeat(LABEL_COLUMN + 1)}${text}`
}

/** One step of a `NEXT` block: the command, and what it is for. */
export interface NextStep {
  command: string
  for: string
}

/** The single closing `NEXT` line: the badge in the label column, then the command. */
export function renderNextLine(command: string): string {
  return `${labelled(badge('next', 'next'), 'next')} ${paint.accent(command)}`
}

/** The closing `next:` of a command that is not `init`/`add`/`doctor`: flush left, the command in accent (0121 §5). */
export function renderNextColon(command: string, ink: Ink = paint): string {
  return `next: ${ink.accent(command)}`
}

/** A true line with nothing to do (0121 §2): the `NOTE` badge, `muted` and flush left, then the sentence. */
export function renderNote(text: string): string {
  return `${badge('muted', 'note')} ${text}`
}

/** 0121 §1's numbered block: the badge on the first line, the column blank on the others, `<command> — <for>`. */
export function renderNextBlock(steps: readonly NextStep[]): string[] {
  return steps.map((step, i) => {
    const lead = i === 0 ? labelled(badge('next', 'next'), 'next') : ' '.repeat(LABEL_COLUMN)
    return `${lead} ${i + 1} ${paint.accent(step.command)} — ${step.for}`
  })
}

/** The schema `version` every `--json` document carries; `doc/cli.json` reads it from here (#545). */
export const JSON_VERSION = 1

/** The one document `--json` prints: 0121 §5's schema `version`, the command, then the body. */
export function jsonDocument(command: string, body: Record<string, unknown>): string {
  return JSON.stringify({ version: JSON_VERSION, command, ...body })
}

export function jsonErrorDocument(command: string, code: string, message: string): string {
  return jsonDocument(command, { error: { code, message } })
}

type Out = { write(text: string): unknown }

export function printJson(command: string, body: Record<string, unknown>, out: Out = process.stdout): void {
  out.write(`${jsonDocument(command, body)}\n`)
}

/** Prints the error document and returns the code to exit with. */
export function printJsonError(command: string, code: string, message: string, out: Out = process.stdout): number {
  out.write(`${jsonErrorDocument(command, code, message)}\n`)
  return 1
}

/** `--no-color` is `NO_COLOR` for this process (0121 §3); `coloured()` does the rest. */
export function applyNoColor(): void {
  process.env['NO_COLOR'] = '1'
}
