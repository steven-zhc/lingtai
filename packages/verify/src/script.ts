/**
 * The acceptance script format of ADR 0132 §1–§2, parsed. Pure: no IO, no Effect, no thrown
 * errors. A malformed line is a `Refusal` naming its line number; every one is collected.
 */

import { CSS_PROPERTIES } from './css-properties.ts'

export type CheckOp = '=' | 'contains' | 'matches' | 'count ='

export type Step =
  | { kind: 'given'; line: number; name: string; args: unknown }
  | { kind: 'open'; line: number; path: string }
  | { kind: 'do'; line: number; instruction: string }
  | { kind: 'check'; line: number; description: string; op: CheckOp; expected: string }
  | { kind: 'style'; line: number; property: string; description: string; expected: string }
  | { kind: 'look'; line: number; question: string }

export type UseCase = { name: string; line: number; steps: Step[] }

export type Refusal = { line: number | null; text: string; reason: string }

export type ParseResult = { ok: true; title: string | null; useCases: UseCase[] } | { ok: false; refusals: Refusal[] }

const STEP_WORDS = /^(given|do|check|look):/

type Parsed = { step: Step } | { reason: string }

/** The rightmost operator token (whitespace on both sides) outside a `"…"` span. */
function findOperator(text: string): { op: CheckOp; start: number; end: number } | null {
  const outside: boolean[] = []
  let inQuote = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') inQuote = !inQuote
    outside.push(!inQuote && text[i] !== '"')
  }
  let found: { op: CheckOp; start: number; end: number } | null = null
  const re = /(?<=\s)(=|contains|matches)(?=\s)/g
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (!outside[m.index]) continue
    let op = m[1] as CheckOp
    let start = m.index
    if (op === '=' && /(?:^|\s)count $/.test(text.slice(0, start))) {
      op = 'count ='
      start -= 'count '.length
    }
    found = { op, start, end: m.index + m[1]!.length }
  }
  return found
}

function expectedValue(raw: string): { value: string } | { reason: string } {
  const v = raw.trim()
  if (v === '') return { reason: 'the check has no expected value after its operator' }
  if (v.startsWith('"')) {
    if (v.length < 2 || !v.endsWith('"')) {
      return { reason: 'a quoted expected value must close with a " at the end of the line' }
    }
    return { value: v.slice(1, -1) }
  }
  return { value: v }
}

const OPERATORS_SENTENCE = 'check needs one of =, contains, matches, count ='

function parseCheck(line: number, rest: string): Parsed {
  const style = /^style ([a-z-]+) of (.*)$/.exec(rest)
  const found = findOperator(rest)
  if (!found) return { reason: OPERATORS_SENTENCE }
  const before = rest.slice(0, found.start).trim()
  const exp = expectedValue(rest.slice(found.end))
  if (style) {
    if (found.op !== '=') {
      return { reason: `a style check takes "=" only: style <property> of <description> = <value>` }
    }
    const description = rest
      .slice(0, found.start)
      .replace(/^style [a-z-]+ of /, '')
      .trim()
    if (description === '') return { reason: 'a style check needs a description after "of"' }
    if (!CSS_PROPERTIES.has(style[1]!)) return { reason: `"${style[1]}" is not a CSS property a style check can read` }
    if ('reason' in exp) return { reason: exp.reason }
    return {
      step: { kind: 'style', line, property: style[1]!, description, expected: exp.value },
    }
  }
  if (before === '') return { reason: 'the check has no description before its operator' }
  if ('reason' in exp) return { reason: exp.reason }
  if (found.op === 'matches') {
    try {
      new RegExp(exp.value)
    } catch (e) {
      return { reason: `matches needs a valid regular expression: ${(e as Error).message}` }
    }
  }
  if (found.op === 'count =' && !/^\d+$/.test(exp.value)) {
    return { reason: 'count = needs a non-negative integer' }
  }
  return {
    step: { kind: 'check', line, description: before, op: found.op, expected: exp.value },
  }
}

function parseStep(line: number, word: string, rest: string): Parsed {
  if (rest === '') return { reason: `${word}: has nothing after it` }
  switch (word) {
    case 'given': {
      const m = /^(\w+)\s*([\s\S]*)$/.exec(rest)
      if (!m) return { reason: 'given: needs a name: given: <name> [<json>]' }
      const json = m[2]!
      if (json === '') return { step: { kind: 'given', line, name: m[1]!, args: {} } }
      try {
        return { step: { kind: 'given', line, name: m[1]!, args: JSON.parse(json) as unknown } }
      } catch (e) {
        return { reason: `the given: arguments are not valid JSON: ${(e as Error).message}` }
      }
    }
    case 'do':
      if (/^open \/\S*$/.test(rest)) return { step: { kind: 'open', line, path: rest.slice(5) } }
      return { step: { kind: 'do', line, instruction: rest } }
    case 'check':
      return parseCheck(line, rest)
    default:
      return { step: { kind: 'look', line, question: rest } }
  }
}

export function parseScript(text: string): ParseResult {
  const refusals: Refusal[] = []
  const useCases: UseCase[] = []
  const sawStepLine = new Set<UseCase>()
  let title: string | null = null
  let current: UseCase | null = null

  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1
    const trimmed = raw.trim()
    if (/^##(\s|$)/.test(trimmed)) {
      const name = trimmed.slice(2).trim()
      current = { name, line, steps: [] }
      useCases.push(current)
      if (name === '') refusals.push({ line, text: trimmed, reason: 'a use case heading needs a name' })
      return
    }
    if (trimmed.startsWith('# ')) {
      if (title === null) title = trimmed.slice(2).trim()
      return
    }
    const body = trimmed.startsWith('- ') ? trimmed.slice(2).trim() : trimmed
    const w = STEP_WORDS.exec(body)
    if (!w) return
    const word = w[1]!
    if (!current) {
      refusals.push({ line, text: trimmed, reason: 'a step outside a use case: put it under a "## " heading' })
      return
    }
    sawStepLine.add(current)
    const parsed = parseStep(line, word, body.slice(w[0].length).trim())
    if ('step' in parsed) current.steps.push(parsed.step)
    else refusals.push({ line, text: trimmed, reason: parsed.reason })
  })

  if (useCases.length === 0) {
    refusals.push({ line: null, text: '', reason: 'the script has no use case: add a "## " heading' })
  }
  for (const uc of useCases) {
    if (!sawStepLine.has(uc)) {
      refusals.push({
        line: uc.line,
        text: `## ${uc.name}`,
        reason: `the use case "${uc.name}" has no step`,
      })
    }
  }
  refusals.sort((a, b) => (a.line ?? 0) - (b.line ?? 0))
  return refusals.length > 0 ? { ok: false, refusals } : { ok: true, title, useCases }
}
