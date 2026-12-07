import { parseArgs } from 'node:util'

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
