/**
 * `lingtai --help` and `lingtai <command> --help` (0121 §6–8, #617).
 *
 * Answered from `commands.ts` alone, with no project, no log and no network:
 * the imports here are the definitions, the renderers and the colour module,
 * and nothing that reads a file. Rendering returns strings; `helpCommand` is
 * the one place that prints.
 */
import { paint } from '@lingtai/env/colour'

import { COMMANDS, GROUPS, definitionOf, isCommand } from './commands.ts'
import { retiredVerb } from './migrated.ts'
import { applyNoColor, heading, jsonErrorDocument, keyValues, section, width } from './output.ts'

/** The root listing: four groups, one line per command. */
export function rootHelp(): string {
  const groups = GROUPS.map((group) =>
    section(group, keyValues(COMMANDS.filter((c) => c.group === group).map((c) => [c.name, c.task] as const))),
  )
  return [
    heading('lingtai — event-sourced scheduler for autonomous code agents'),
    '',
    groups.join('\n\n'),
    '',
    'next: lingtai <command> --help',
  ].join('\n')
}

/** One invocation or one paragraph of a command's `usage`, laid out. */
export type UsageLine = { readonly text: string; readonly invocation: boolean }

/** A block: the invocation lines that share the paragraphs beneath them. */
type Block = { readonly invocations: string[]; readonly paragraphs: string[] }

/** The left-edge line that is not an invocation: a note for the whole command. */
const isNote = (line: string): boolean => !line.startsWith(' ') && !line.startsWith('lingtai ')

/** `usage` as blocks, and the notes that belong to the command as a whole. */
function blocksOf(usage: readonly string[]): { blocks: Block[]; notes: string[] } {
  const blocks: Block[] = []
  const notes: string[] = []
  for (const line of usage) {
    if (line.startsWith('lingtai ')) {
      const last = blocks[blocks.length - 1]
      if (last !== undefined && last.paragraphs.length === 0) last.invocations.push(line)
      else blocks.push({ invocations: [line], paragraphs: [] })
    } else if (isNote(line)) notes.push(line)
    else blocks[blocks.length - 1]?.paragraphs.push(line)
  }
  return { blocks, notes }
}

/**
 * The subcommand words one invocation names: `install|start|shutdown [why]|restart [why]|uninstall` gives all five.
 * An optional argument is dropped whole, so the alternatives on either side of it stay one token.
 */
function wordsOfLine(line: string): string[] {
  const third = line
    .replace(/\s*\[[^\]]*\]/g, '')
    .trim()
    .split(/\s+/)[2]
  return third === undefined ? [] : third.split('|').filter((w) => /^[a-z][a-z-]*$/.test(w))
}

/** The subcommand words one block's invocations name. */
function subcommandWords(block: Block): string[] {
  return block.invocations.flatMap(wordsOfLine)
}

/**
 * Greedy wrap by visible width. `lead` is what the first line starts with (an indent, or a flag and its gap) and
 * the rest hang at `hang`. A word longer than the room overflows rather than loops.
 */
function wrap(text: string, lead: string, hang: number, avail: number): string[] {
  const lines: string[] = []
  let line = lead
  let empty = true
  for (const word of text.split(' ').filter((w) => w !== '')) {
    if (!empty && width(line) + 1 + width(word) > avail) {
      lines.push(line)
      line = ' '.repeat(hang)
      empty = true
    }
    line += (empty && line.trim() === '' ? '' : empty ? '' : ' ') + word
    empty = false
  }
  lines.push(line)
  return lines
}

/** One paragraph: its own indent, hanging after the run of spaces that ends a flag, if it has one. */
function paragraph(text: string, avail: number): string[] {
  const indent = text.length - text.trimStart().length
  const body = text.slice(indent)
  // `pnpm …` is a command, not prose: it stays as written.
  if (body.startsWith('pnpm ')) return [text]
  const gap = body.startsWith('-') ? /^(\S.*?)( {2,})(\S.*)$/.exec(body) : null
  if (gap?.[1] === undefined || gap[2] === undefined || gap[3] === undefined) {
    return wrap(body, ' '.repeat(indent), indent, avail)
  }
  const lead = `${' '.repeat(indent)}${gap[1]}${gap[2]}`
  return wrap(gap[3], lead, width(lead), avail)
}

function layout(blocks: readonly Block[], notes: readonly string[], columns: number | undefined): UsageLine[] {
  // The section indents two columns, and they count against the width.
  const avail = (columns === undefined ? 80 : Math.min(columns, 100)) - 2
  const out: UsageLine[] = []
  blocks.forEach((block, i) => {
    if (i > 0) out.push({ text: '', invocation: false })
    for (const line of block.invocations) out.push({ text: line, invocation: true })
    for (const p of block.paragraphs) for (const text of paragraph(p, avail)) out.push({ text, invocation: false })
  })
  notes.forEach((note, i) => {
    if (i === 0 && blocks.length > 0) out.push({ text: '', invocation: false })
    for (const text of wrap(note, '', 0, avail)) out.push({ text, invocation: false })
  })
  return out
}

/** `usage` laid out for `columns` (undefined: 80), unpainted. `doc/cli.md` prints these. */
export function usageLines(usage: readonly string[], columns?: number): string[] {
  const { blocks, notes } = blocksOf(usage)
  return layout(blocks, notes, columns).map((l) => l.text)
}

export type HelpOptions = { readonly columns?: number | undefined; readonly subcommand?: string | undefined }

/** Whether `subcommand` names a block of the command, or the command has none to name. */
export function subcommandsOf(name: Parameters<typeof definitionOf>[0]): string[] {
  return [...new Set(blocksOf(definitionOf(name).usage).blocks.flatMap(subcommandWords))]
}

/**
 * One command: what it is for, its usage and flags, whether it changes anything, and examples. With `subcommand`
 * naming one of its blocks, only that block (and the examples that begin with it); otherwise the whole command.
 */
export function commandHelp(name: Parameters<typeof definitionOf>[0], options: HelpOptions = {}): string {
  const c = definitionOf(name)
  const { blocks, notes } = blocksOf(c.usage)
  const word = options.subcommand
  // A block is chosen when one of its invocations names the word, and only those invocations are shown: the
  // paragraphs beneath them are shared, the invocation lines that name another subcommand are not.
  const chosen =
    word === undefined
      ? []
      : blocks
          .filter((b) => subcommandWords(b).includes(word))
          .map((b) => ({ ...b, invocations: b.invocations.filter((l) => wordsOfLine(l).includes(word)) }))
  const one = chosen.length > 0
  const lines = layout(one ? chosen : blocks, notes, options.columns)
  const examples = one
    ? c.examples.filter((e) => e.startsWith(`lingtai ${c.name} ${word} `) || e === `lingtai ${c.name} ${word}`)
    : c.examples
  const usage = [
    heading('usage'),
    ...lines.map((l) => (l.text === '' ? '' : `  ${l.invocation ? paint.accent(l.text) : l.text}`)),
  ]
  return [
    one ? heading(`lingtai ${c.name} ${word}`) : heading(`lingtai ${c.name}`) + `  ${c.task}`,
    '',
    usage.join('\n'),
    '',
    c.effect === 'reads' ? 'reads only — it changes nothing' : 'changes state — it is not read-only',
    ...(examples.length > 0 ? ['', section('examples', examples)] : []),
  ].join('\n')
}

/** A word that is not a command: the sentence and the root help on stderr, exit 2. */
export function unknownCommand(asked: string): number {
  process.stderr.write(`unknown command "${asked}"\n\n${rootHelp()}\n`)
  return 2
}

/**
 * A verb that was renamed (#1269): exit 2 and the new verb's name, nothing appended — this runs without `cli.ts`,
 * so no store is opened. With `--json` the sentence is a JSON error document on stdout, as every command's is.
 */
export function retiredCommand(argv: readonly string[]): number {
  const asked = argv[0] ?? ''
  const sentence = `\`${asked}\` is now \`lingtai ${retiredVerb(asked) ?? ''}\``
  if (argv.includes('--json')) process.stdout.write(`${jsonErrorDocument(asked, 'removed-command', sentence)}\n`)
  else process.stderr.write(`${sentence}\n`)
  return 2
}

/** The command a question is about, and the argument right after it, which may be a subcommand. */
function commandAsked(argv: readonly string[]): { command: string; next: string | undefined } | undefined {
  const at = argv[0] === 'help' ? argv.findIndex((a, i) => i > 0 && !a.startsWith('-')) : 0
  const command = argv[at]
  if (at < 0 || command === undefined || command.startsWith('-')) return undefined
  const next = argv[at + 1]
  return { command, next: next === undefined || next.startsWith('-') ? undefined : next }
}

/** Whether one of the command's blocks is a bare invocation, whose next word is an argument. */
function blocksTakePositional(name: Parameters<typeof definitionOf>[0]): boolean {
  return blocksOf(definitionOf(name).usage).blocks.some((b) => subcommandWords(b).length === 0)
}

/** Prints the help `argv` asked for and returns the exit code (0121 §8). */
export function helpCommand(argv: readonly string[]): number {
  if (argv.includes('--no-color')) applyNoColor()
  const question = commandAsked(argv)
  const asked = question?.command
  if (asked === undefined) {
    // Running nothing is not a question, so a script that does it keeps failing.
    const none = argv.length === 0
    ;(none ? process.stderr : process.stdout).write(`${rootHelp()}\n`)
    return none ? 2 : 0
  }
  if (retiredVerb(asked) !== undefined) return retiredCommand([asked, ...argv.filter((a) => a === '--json')])
  if (!isCommand(asked)) return unknownCommand(asked)
  const subcommand = question?.next
  const names = subcommandsOf(asked)
  const unknown = subcommand !== undefined && names.length > 0 && !names.includes(subcommand)
  // A word that matches nothing is a positional (`pr lingtai --help`) when a bare block takes one.
  const positional = unknown && blocksTakePositional(asked)
  const note = unknown && !positional ? `lingtai ${asked} has no subcommand "${subcommand}"\n\n` : ''
  const columns = process.stdout.columns
  process.stdout.write(`${note}${commandHelp(asked, { columns, subcommand })}\n`)
  return 0
}
