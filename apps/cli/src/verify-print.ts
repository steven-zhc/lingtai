/**
 * How every `verify` subcommand sets its lines apart (#1726): Lingtai's verdicts in
 * `colour.ts`'s vocabulary, a child's output under a dim `│` gutter, and the
 * address / log / spend lines closing the output as one block.
 *
 * The format rides on the world a subcommand prints through, as an optional
 * `print`. **Absent means plain**: every helper is the identity, so a test's bare
 * world, and `seed-branch-live.ts`'s world that parses the lines it is given,
 * see exactly the words they always did. Only the live worlds set it.
 *
 * Each stream decides for itself, from its own `isTTY`:
 * - **layout** (the gutter, the blank line) only when the stream is a terminal
 *   — so `NO_COLOR` keeps the layout, and `FORCE_COLOR` does not put one on a pipe;
 * - **colour** only on such a terminal, and only when `coloured()` agrees for
 *   that same stream (`paintOn`), never because of stdout's capability.
 *
 * Off a terminal nothing changes: not an escape, not an indent.
 */
import { stripVTControlCharacters } from 'node:util'

import * as clack from '@clack/prompts'
import { paintOn, plain } from '@lingtai/env/colour'

type Ink = (text: string) => string

/** The helpers for the lines written to one stream. */
export interface Lines {
  /** Whether the layout (gutter, blank line) is drawn on this stream. */
  readonly layout: boolean
  readonly pass: Ink
  readonly fail: Ink
  readonly signal: Ink
  readonly accent: Ink
  readonly muted: Ink
  /**
   * A child's output, one string for one call: every line behind the dim `│`.
   * A line that carries its own escapes keeps its text undimmed, since a dim
   * opened around it would end at the child's first reset.
   * `undimmed` leaves the first line's text as it is (a command's `$` line).
   */
  readonly gutter: (text: string, options?: { undimmed?: boolean }) => string
  /**
   * A line of the closing block: its label (the text before the first `: `)
   * dimmed. `first` puts the blank line before it, inside the same string.
   */
  readonly closing: (line: string, first?: boolean) => string
}

export interface VerifyPrint {
  readonly out: Lines
  readonly err: Lines
}

const same: Ink = plain

export const plainLines: Lines = {
  layout: false,
  pass: same,
  fail: same,
  signal: same,
  accent: same,
  muted: same,
  gutter: (text) => text,
  closing: (line) => line,
}

export const plainPrint: VerifyPrint = { out: plainLines, err: plainLines }

type Stream = { isTTY?: boolean }

export function linesFor(stream: Stream): Lines {
  // A stream that is not a terminal gets neither layout nor escapes, whatever FORCE_COLOR says: a pipe reads
  // the same words it always did. `NO_COLOR` on a terminal keeps the layout and drops the colour.
  const layout = (): boolean => stream.isTTY === true
  const paint = paintOn(stream)
  const tone =
    (ink: Ink): Ink =>
    (text) =>
      layout() ? ink(text) : text
  const muted = tone(paint.muted)
  const gutter: Lines['gutter'] = (text, options) => {
    if (!layout()) return text
    const bar = muted(clack.S_BAR)
    return text
      .split('\n')
      .map((line, i) => {
        const own = stripVTControlCharacters(line) !== line
        return `${bar}  ${own || (i === 0 && options?.undimmed === true) ? line : muted(line)}`
      })
      .join('\n')
  }
  const closing: Lines['closing'] = (line, first = false) => {
    if (!layout()) return line
    const at = line.indexOf(': ')
    const body = at < 0 ? line : `${muted(line.slice(0, at))}${line.slice(at)}`
    return first ? `\n${body}` : body
  }
  return {
    get layout() {
      return layout()
    },
    pass: tone(paint.pass),
    fail: tone(paint.fail),
    signal: tone(paint.signal),
    accent: tone(paint.accent),
    muted,
    gutter,
    closing,
  }
}

/** The format for a terminal-facing world: stdout's lines by stdout, stderr's by stderr. */
export const livePrint = (): VerifyPrint => ({ out: linesFor(process.stdout), err: linesFor(process.stderr) })

/** A world's format, plain when it set none. */
export const printOf = (world: { readonly print?: VerifyPrint }): VerifyPrint => world.print ?? plainPrint
