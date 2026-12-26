import { parseArgs } from 'node:util'

import { RED_STEPS, UNTIL_STEPS, type Step } from './attempt.ts'

export type Parsed<T> = T | { refused: string }

const positive = (flag: string, values: readonly string[]): number[] | string => {
  const out: number[] = []
  for (const v of values) {
    if (!/^[1-9]\d*$/.test(v)) return `--${flag} wants a positive whole number, got "${v}"`
    out.push(Number(v))
  }
  return out
}

/** `--project <name>` and nothing else. */
export function projectArgs(argv: readonly string[]): Parsed<{ project: string }> {
  try {
    const { values } = parseArgs({ args: [...argv], strict: true, options: { project: { type: 'string' } } })
    if (!values.project) return { refused: '--project <name> is required' }
    return { project: values.project }
  } catch (e) {
    return { refused: (e as Error).message }
  }
}

/** `--project <name> [--merged <n>]... [--closed <n>]...`: the object the JSON carried. */
export function argsOf(argv: readonly string[]): Parsed<{ project: string; merged?: number[]; closed?: number[] }> {
  try {
    const { values } = parseArgs({
      args: [...argv],
      strict: true,
      options: {
        project: { type: 'string' },
        merged: { type: 'string', multiple: true },
        closed: { type: 'string', multiple: true },
      },
    })
    if (!values.project) return { refused: '--project <name> is required' }
    const out: { project: string; merged?: number[]; closed?: number[] } = { project: values.project }
    for (const flag of ['merged', 'closed'] as const) {
      const given = values[flag]
      if (given === undefined) continue
      const nums = positive(flag, given)
      if (typeof nums === 'string') return { refused: nums }
      out[flag] = nums
    }
    return out
  } catch (e) {
    return { refused: (e as Error).message }
  }
}

/** A flag the runner filled in empty (a param the sentence left out) is not given. */
const given = (v: string | undefined): string | undefined => (v === undefined || v === '' ? undefined : v)

const parse = <T>(
  argv: readonly string[],
  names: readonly string[],
  then: (v: Record<string, string | undefined>) => Parsed<T>,
): Parsed<T> => {
  try {
    const { values } = parseArgs({
      args: [...argv],
      strict: true,
      options: Object.fromEntries(names.map((n) => [n, { type: 'string' as const }])),
    })
    return then(Object.fromEntries(names.map((n) => [n, given(values[n] as string | undefined)])))
  } catch (e) {
    return { refused: (e as Error).message }
  }
}

const needNumber = (flag: string, v: string | undefined): string | { refused: string } => {
  if (v === undefined) return { refused: `--${flag} <n> is required` }
  return /^[1-9]\d*$/.test(v) ? v : { refused: `--${flag} wants a positive whole number, got "${v}"` }
}

/** `--project <name> --number <n> [--title <t>] [--kind <k>]`; an empty value is absent. */
export function ticketArgs(
  argv: readonly string[],
): Parsed<{ project: string; number: string; title?: string; kind?: string }> {
  return parse(argv, ['project', 'number', 'title', 'kind'], (v) => {
    if (v.project === undefined) return { refused: '--project <name> is required' }
    const number = needNumber('number', v.number)
    if (typeof number !== 'string') return number
    return {
      project: v.project,
      number,
      ...(v.title === undefined ? {} : { title: v.title }),
      ...(v.kind === undefined ? {} : { kind: v.kind }),
    }
  })
}

export type AttemptArgs = {
  project: string
  ticket: string
  until?: Step
  red?: Step
  evidence?: string
  worktree?: string
  /** `yes`: the attempt's acceptance results are written from the committed fixture, and its `build` logs a `verify` action. */
  results?: 'yes'
}

/** `--project <name> --ticket <n> (--until <step> | --red <build|review>) [--evidence <e>] [--worktree <path>]`: exactly one of `--until`/`--red`. */
export function attemptArgs(argv: readonly string[]): Parsed<AttemptArgs> {
  return parse(argv, ['project', 'ticket', 'until', 'red', 'evidence', 'worktree', 'results'], (v) => {
    if (v.project === undefined) return { refused: '--project <name> is required' }
    const ticket = needNumber('ticket', v.ticket)
    if (typeof ticket !== 'string') return ticket
    if ((v.until === undefined) === (v.red === undefined)) {
      return { refused: 'exactly one of --until <step> and --red <step> is required' }
    }
    if (v.until !== undefined && !(UNTIL_STEPS as readonly string[]).includes(v.until)) {
      return { refused: `--until wants one of ${UNTIL_STEPS.join(', ')}, got "${v.until}"` }
    }
    if (v.red !== undefined && !(RED_STEPS as readonly string[]).includes(v.red)) {
      return { refused: `--red wants one of ${RED_STEPS.join(', ')}, got "${v.red}"` }
    }
    if (v.results !== undefined && v.results !== 'yes') return { refused: `--results wants yes, got "${v.results}"` }
    return {
      project: v.project,
      ticket,
      ...(v.results === undefined ? {} : { results: 'yes' as const }),
      ...(v.until === undefined ? {} : { until: v.until as Step }),
      ...(v.red === undefined ? {} : { red: v.red as Step }),
      ...(v.evidence === undefined ? {} : { evidence: v.evidence }),
      ...(v.worktree === undefined ? {} : { worktree: v.worktree }),
    }
  })
}

/** `--project <name> [--merged "1 3"] [--closed "2"]`: one value per flag, split on spaces and commas; empty is absent. */
export function prTakenArgs(argv: readonly string[]): Parsed<{ project: string; merged: number[]; closed: number[] }> {
  return parse(argv, ['project', 'merged', 'closed'], (v) => {
    if (v.project === undefined) return { refused: '--project <name> is required' }
    const out = { project: v.project, merged: [] as number[], closed: [] as number[] }
    for (const flag of ['merged', 'closed'] as const) {
      const words = (v[flag] ?? '').split(/[\s,]+/).filter((w) => w !== '')
      const nums = positive(flag, words)
      if (typeof nums === 'string') return { refused: nums }
      out[flag] = nums
    }
    return out
  })
}

export type LandingArgs = { project: string; ticket: string }

/** `--project <name> --ticket <n>`. */
export function landingArgs(argv: readonly string[]): Parsed<LandingArgs> {
  return parse(argv, ['project', 'ticket'], (v) => {
    if (v.project === undefined) return { refused: '--project <name> is required' }
    const ticket = needNumber('ticket', v.ticket)
    if (typeof ticket !== 'string') return ticket
    return { project: v.project, ticket }
  })
}
