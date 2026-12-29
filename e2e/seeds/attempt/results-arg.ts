import { attemptArgs, type AttemptArgs, type Parsed } from '../lib/args.ts'

/** The `attempt` seed's own `--results yes` (#1961), read here so the shared flag parser is left as it was. */
export type AttemptWithResults = AttemptArgs & { results?: 'yes'; rounds?: 'yes' }

export function attemptWithResults(argv: readonly string[]): Parsed<AttemptWithResults> {
  const rest: string[] = []
  let results: string | undefined
  let rounds: string | undefined
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--results') {
      results = argv[i + 1] ?? ''
      i++
    } else if (argv[i] === '--rounds') {
      rounds = argv[i + 1] ?? ''
      i++
    } else rest.push(argv[i]!)
  }
  const parsed = attemptArgs(rest)
  if ('refused' in parsed) return parsed
  if (rounds !== undefined && rounds !== '' && rounds !== 'yes') return { refused: `--rounds wants yes, got "${rounds}"` }
  const withRounds = rounds === 'yes'
  if (results === undefined || results === '') {
    return withRounds ? { refused: '--rounds yes needs --results yes' } : parsed
  }
  if (results !== 'yes') return { refused: `--results wants yes, got "${results}"` }
  return withRounds ? { ...parsed, results: 'yes', rounds: 'yes' } : { ...parsed, results: 'yes' }
}
