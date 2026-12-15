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
 * One layout, with colour or without (0121 §3): the gutter and the blank line are drawn on every
 * stream, and **colour** is decided in `coloured()` alone (`paintOn`), for that same stream. Plain
 * output is the same text with no escape codes, never a different layout.
 *
 * A world with no `print` is a world that parses what it is given (`seed-branch-live.ts` finds
 * `seeds.log: ` at the start of a line), not a person's plain mode.
 */
import { stripVTControlCharacters } from 'node:util'

import * as clack from '@clack/prompts'
import { paintOn, plain } from '@lingtai/env/colour'

import type { Ink as Palette } from './output.ts'

type Ink = (text: string) => string

/** The helpers for the lines written to one stream. */
export interface Lines {
  /** Whether the layout (gutter, blank line) is drawn on this stream. */
  readonly layout: boolean
  /** The stream's whole palette, for what `output.ts` draws. */
  readonly ink: Palette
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
  ink: { pass: same, fail: same, signal: same, held: same, accent: same, muted: same },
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
  const paint = paintOn(stream)
  const muted = paint.muted
  const gutter: Lines['gutter'] = (text, options) => {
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
    const at = line.indexOf(': ')
    const body = at < 0 ? line : `${muted(line.slice(0, at))}${line.slice(at)}`
    return first ? `\n${body}` : body
  }
  return {
    layout: true,
    ink: paint,
    pass: paint.pass,
    fail: paint.fail,
    signal: paint.signal,
    accent: paint.accent,
    muted,
    gutter,
    closing,
  }
}

/** The format for a terminal-facing world: stdout's lines by stdout, stderr's by stderr. */
export const livePrint = (): VerifyPrint => ({ out: linesFor(process.stdout), err: linesFor(process.stderr) })

/** A world's format, plain when it set none. */
export const printOf = (world: { readonly print?: VerifyPrint }): VerifyPrint => world.print ?? plainPrint
