/**
 * `@clack/prompts`, wrapped for the wizards (#616, #620): `liveAsk` is the one
 * terminal reader `init` and `add` share through `question()`.
 *
 * Every question names the flag that would answer it, and refuses by that name
 * when there is nobody to ask: off a TTY, or under `--json` (0121 §9).
 */
import type { Readable, Writable } from 'node:stream'
import { stripVTControlCharacters, styleText } from 'node:util'

import { PasswordPrompt } from '@clack/core'
import * as clack from '@clack/prompts'
import { paint } from '@lingtai/env/colour'
import { RERUN_OFFERS_100 } from '@lingtai/setup'

import type { AskShape } from './question.ts'

export type Interactivity = { stdinIsTTY: boolean; stdoutIsTTY: boolean; json: boolean }

export function interactivity(json: boolean): Interactivity {
  return { stdinIsTTY: process.stdin.isTTY === true, stdoutIsTTY: process.stdout.isTTY === true, json }
}

/** The refusal, or null when asking is possible. */
export function refusal(flag: string, how: Interactivity): string | null {
  if (how.json) return `cannot ask under --json — pass ${flag}`
  if (!how.stdinIsTTY || !how.stdoutIsTTY) return `not a terminal, so cannot ask — pass ${flag}`
  return null
}

export class PromptRefused extends Error {}

function assertAskable(flag: string, how: Interactivity): void {
  const why = refusal(flag, how)
  if (why !== null) throw new PromptRefused(why)
}

function answer<T>(value: T | symbol): T {
  if (clack.isCancel(value)) {
    clack.cancel('cancelled')
    throw new PromptRefused('cancelled')
  }
  return value as T
}

export async function askText(message: string, flag: string, how: Interactivity): Promise<string> {
  assertAskable(flag, how)
  return answer(await clack.text({ message }))
}

export async function askConfirm(
  message: string,
  flag: string,
  how: Interactivity,
  initialValue = true,
  signal?: AbortSignal,
): Promise<boolean> {
  assertAskable(flag, how)
  return answer(await clack.confirm({ message, initialValue, ...(signal === undefined ? {} : { signal }) }))
}

/** There is no resume (0125 §9): a rerun starts at the first question, and what was saved is its default. */
export function runAgainTail(command?: string, savedIsDefault = true): string {
  const again = `${command === undefined ? 'run it' : `run ${command}`} again to start over`
  return savedIsDefault ? `${again}; what was saved is the default` : again
}

/** What a stop says is already written: the saved values in the card's words, and that no project was. */
export function savedSentence(saved: readonly string[]): string {
  return saved.length === 0 ? 'nothing was written' : `saved ${saved.join(', ')}; nothing of the project was written`
}

/** What Ctrl+C at a question says: what is already written, that this answer was not, and how to start over. */
export function stoppedAtQuestion(shape: Pick<AskShape, 'kept' | 'startOver' | 'command'> = {}): string {
  const over = shape.startOver === undefined ? '' : ` ${shape.startOver}.`
  // Nothing saved in this run: no clause about what was saved, and the sentence reads lower case after the dash.
  const said = shape.kept ?? 'nothing was written'
  const nothing = /^nothing\b/i.test(said)
  const kept = nothing ? said.replace(/^./u, (c) => c.toLowerCase()).replace(/\.$/u, '') : said
  const savedIsDefault = !nothing && !kept.includes(RERUN_OFFERS_100)
  return `stopped at the question — ${kept}. ${runAgainTail(shape.command, savedIsDefault)}.${over}`
}

/** The width of `◆  `, the lead every drawn line carries. */
const LEAD = 3

const SGR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'u')
const TOKENS = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m|[^]`, 'gu')
const visible = (text: string): number => stripVTControlCharacters(text).length

/** A word cut into pieces of at most `room` visible characters; escapes travel with the characters around them. */
function cutWord(word: string, room: number): string[] {
  const pieces: string[] = []
  let cur = ''
  let len = 0
  for (const token of word.match(TOKENS) ?? []) {
    if (SGR.test(token)) {
      cur += token
      continue
    }
    if (len === room) {
      pieces.push(cur)
      cur = ''
      len = 0
    }
    cur += token
    len += 1
  }
  pieces.push(cur)
  return pieces
}

/**
 * Text broken into lines of at most `width` visible characters, at spaces where it can be; a word longer than the
 * width is broken too. Painted text is welcome: widths ignore escapes, and a style open at a break is closed at the
 * end of that line and opened again at the start of the next, so no line leaves a colour running into the gutter.
 */
export function wrapPlain(text: string, width: number): string[] {
  const room = Math.max(width, 10)
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    const indent = /^ */.exec(paragraph)?.[0] ?? ''
    const words = paragraph.slice(indent.length).split(' ')
    words[0] = indent + (words[0] ?? '')
    let line = ''
    for (const word of words) {
      let rest = word
      if (visible(rest) > room) {
        if (line !== '') {
          lines.push(line)
          line = ''
        }
        const pieces = cutWord(rest, room)
        rest = pieces.pop() ?? ''
        lines.push(...pieces)
      }
      if (line === '') line = rest
      else if (visible(line) + 1 + visible(rest) <= room) line = `${line} ${rest}`
      else {
        lines.push(line)
        line = rest
      }
    }
    lines.push(line)
  }
  let active = ''
  return lines.map((line) => {
    const drawn = active + line
    for (const open of line.match(new RegExp(SGR.source, 'gu')) ?? [])
      active = open === `${String.fromCharCode(27)}[0m` ? '' : active + open
    return active === '' ? drawn : `${drawn}${String.fromCharCode(27)}[0m`
  })
}

/**
 * The frame (#1558): the stretch of output between the first question clack draws and the card, or the refusal that
 * ends the wizard. While it is open every line a wizard says sits behind clack's `│`, so nothing falls out of the
 * gutter; closed, `log` is `console.log` exactly as before, which is what `--json`, `--defaults` and a pipe get.
 */
export interface WizardFrame {
  /** Opened the first time a question is actually drawn. */
  open: () => void
  isOpen: () => boolean
  log: (line: string) => void
  /** Draws `└  <line>` in the fail colour and closes the frame; false, and nothing drawn, when the frame is not open. */
  refuse: (line: string) => boolean
  /** Closes the frame and draws nothing: the Ctrl+C sentence is already below it. */
  end: () => void
  /** Closes an open frame with clack's `└` line, just before the card; draws nothing when the frame is not open. */
  close: () => void
}

export function wizardFrame(out: Writable & { columns?: number } = process.stdout): WizardFrame {
  let open = false
  const bar = (): string => styleText('gray', clack.S_BAR)
  const gutter = (piece: string): string => (piece === '' ? bar() : `${bar()}  ${piece}`)
  return {
    open: () => {
      open = true
    },
    isOpen: () => open,
    log: (line) => {
      if (!open) {
        console.log(line)
        return
      }
      const width = (out.columns ?? 80) - LEAD
      const pieces = line.split('\n').flatMap((p) => wrapPlain(p, width))
      for (const piece of pieces) out.write(`${gutter(piece)}\n`)
    },
    refuse: (line) => {
      if (!open) return false
      open = false
      const pieces = wrapPlain(line, (out.columns ?? 80) - LEAD)
      pieces.forEach((piece, at) =>
        out.write(`${at === 0 ? styleText('gray', clack.S_BAR_END) : ' '}  ${paint.fail(piece)}\n`),
      )
      return true
    },
    end: () => {
      open = false
    },
    close: () => {
      if (!open) return
      open = false
      out.write(`${styleText('gray', clack.S_BAR_END)}\n`)
    },
  }
}

/** The one frame the live worlds share. */
export const liveFrame: WizardFrame = wizardFrame()

/** A secret's answer line where its asker said nothing: that it was given, never what or how long. */
const secretLine = (typed: string): string => (typed.trim() === '' ? 'skipped' : 'set')

/**
 * Clack's password prompt, but its answer line is words (`SQLite`, `set`) rather than the mask of what was typed,
 * which for an empty answer is nothing at all. Not an `async` function: it hands back the prompt's own promise.
 */
function askSecret(
  message: string,
  answered: (typed: string) => string,
  io: { input?: Readable; output?: Writable },
): Promise<string | symbol> {
  const gray = (text: string): string => styleText('gray', text)
  return new PasswordPrompt({
    mask: clack.S_PASSWORD_MASK,
    ...(io.input === undefined ? {} : { input: io.input }),
    ...(io.output === undefined ? {} : { output: io.output }),
    render() {
      const head = `${gray(clack.S_BAR)}\n${clack.symbol(this.state)}  ${message}\n`
      switch (this.state) {
        case 'submit':
          return `${head}${gray(clack.S_BAR)}  ${styleText('dim', answered(this.userInput))}`
        case 'cancel':
          return `${head}${gray(clack.S_BAR)}  ${this.masked ? styleText(['strikethrough', 'dim'], this.masked) : ''}${
            this.masked ? `\n${gray(clack.S_BAR)}` : ''
          }`
        case 'error':
          return `${head.trim()}\n${styleText('yellow', clack.S_BAR)}  ${this.masked ?? ''}\n${styleText('yellow', clack.S_BAR_END)}  ${styleText('yellow', this.error)}\n`
        default:
          return `${head}${styleText('cyan', clack.S_BAR)}  ${this.userInputWithCursor}\n${styleText('cyan', clack.S_BAR_END)}\n`
      }
    },
  }).prompt() as Promise<string | symbol>
}

/**
 * `question()`'s live ask. Null with no terminal on both ends (0121 §9), which
 * `question()` turns into its by-name refusal; otherwise a select for a closed
 * list and a text prompt for anything else, each defaulting as the bracket says.
 */
export async function liveAsk(
  _prompt: string,
  shape?: AskShape,
  how: Interactivity = interactivity(false),
  io: { input?: Readable; output?: Writable; frame?: WizardFrame } = {},
): Promise<string | null> {
  if (refusal('', how) !== null) return null
  if (shape === undefined) return null
  const out = io.output ?? process.stdout
  const frame = io.frame ?? liveFrame
  frame.open()
  const bar = styleText('gray', clack.S_BAR)
  const columns = (out as { columns?: number }).columns ?? 80
  for (const line of shape.why ?? [])
    for (const piece of wrapPlain(line, columns - LEAD))
      out.write(piece === '' ? `${bar}\n` : `${bar}  ${paint.muted(piece)}\n`)
  // `text` and our secret prompt do not wrap, so the message is wrapped here, plain, and every line carries the
  // gutter (and clack's redraw counts the lines it drew). `select` wraps and prefixes its own message, so it gets
  // the painted message whole: wrapping it here too would double every `│`.
  const painted = paint.accent(shape.message)
  const message = wrapPlain(shape.message, columns - LEAD)
    .map((line) => paint.accent(line))
    .join(`\n${bar}  `)
  const streams = {
    ...(io.input === undefined ? {} : { input: io.input }),
    ...(io.output === undefined ? {} : { output: io.output }),
  }
  const typed =
    shape.secret === true
      ? await askSecret(message, shape.answered ?? secretLine, io)
      : shape.choices !== undefined
        ? await select(painted, shape.choices, shape.defaultValue, io, shape.labels)
        : await clack.text({
            message,
            placeholder: shape.defaultValue,
            defaultValue: shape.defaultValue,
            ...streams,
          })
  if (clack.isCancel(typed)) {
    console.log(`\n${stoppedAtQuestion(shape)}`)
    frame.end()
    process.exit(130)
  }
  return String(typed)
}

/** What clack's footer under a single select says here: Space confirms like Enter. */
export const SELECT_HINT = '↑/↓ or j/k · space or enter'

/**
 * A single select where Space confirms. Clack's select submits on `return`
 * only, so for as long as it is open a listener turns Space into that key —
 * registered after clack's own, so clack has already ignored the space — and
 * clack's footer is swapped for the hint. Both are put back on every exit.
 */
async function select(
  message: string,
  choices: readonly string[],
  initialValue: string,
  io: { input?: Readable; output?: Writable },
  labels: Readonly<Record<string, string>> = {},
): Promise<string | symbol> {
  const input = io.input ?? process.stdin
  const footer = [...clack.SELECT_INSTRUCTIONS]
  clack.SELECT_INSTRUCTIONS.splice(0, clack.SELECT_INSTRUCTIONS.length, paint.muted(SELECT_HINT))
  const onKey = (_s: unknown, key?: { name?: string }): void => {
    if (key?.name === 'space') input.emit('keypress', '\r', { name: 'return' })
  }
  try {
    const picked = clack.select({
      message,
      options: choices.map((value) => ({ value, label: labels[value] ?? value })),
      initialValue,
      ...(io.input === undefined ? {} : { input: io.input }),
      ...(io.output === undefined ? {} : { output: io.output }),
    })
    input.on('keypress', onKey)
    return await picked
  } finally {
    input.off('keypress', onKey)
    clack.SELECT_INSTRUCTIONS.splice(0, clack.SELECT_INSTRUCTIONS.length, ...footer)
  }
}

/** The live `spin`: a spinner only when both streams are terminals, so piped output is the same bytes either way. */
export async function liveSpin<T>(
  label: string,
  fn: () => Promise<T>,
  how: Interactivity = interactivity(false),
): Promise<T> {
  if (refusal('', how) !== null) return fn()
  const spinner = clack.spinner()
  spinner.start(label)
  try {
    return await fn()
  } finally {
    // Cleared before the caller logs the fact, so the fact is the last thing on screen.
    spinner.clear()
  }
}
