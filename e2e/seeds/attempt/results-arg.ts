import { attemptArgs, type AttemptArgs, type Parsed } from '../lib/args.ts'

/** The `attempt` seed's own `--results yes` (#1961), read here so the shared flag parser is left as it was. */
export type AttemptWithResults = AttemptArgs & { results?: 'yes' }

export function attemptWithResults(argv: readonly string[]): Parsed<AttemptWithResults> {
  const rest: string[] = []
  let results: string | undefined
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--results') {
      results = argv[i + 1] ?? ''
      i++
    } else rest.push(argv[i]!)
  }
  const parsed = attemptArgs(rest)
  if ('refused' in parsed) return parsed
  if (results === undefined || results === '') return parsed
  if (results !== 'yes') return { refused: `--results wants yes, got "${results}"` }
  return { ...parsed, results: 'yes' }
}
