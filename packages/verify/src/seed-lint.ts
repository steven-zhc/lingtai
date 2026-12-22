/**
 * What a param is, and how it reaches a command (#1878). Lingtai never rewrites a seed's commands: a param reaches
 * `run:` and `taken-if:` as an environment variable of its own name, set before the command runs, so a seed reads it
 * the way any program does (`"$name"`, `os.environ['name']`) and no quoting rule of Lingtai's is in play.
 *
 * It imports nothing, so the reader and the loop state the same rule.
 */

/** What a param's name may be: an environment variable a shell can expand, in lower case so it is never `PATH`. */
export const PARAM_NAME = /^[a-z_][a-z0-9_]*$/

/** The sentence a param name that is not one gets, said where the name is declared. */
export const paramNameRefusal = (name: string): string =>
  `params.${name} is not a param name: lower-case letters, digits and "_", starting with a letter or "_" — it becomes the environment variable $${name}`

/** A shell word for a value: single quotes, a `'` inside written as `'\''`. */
const shellWord = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`

/**
 * The line Lingtai puts before a command so each param is an environment variable of its own name. The names were
 * held to `PARAM_NAME` when the seed was read; a value is a single-quoted word whatever it holds. Empty when there are
 * none.
 */
export const paramExports = (params: Readonly<Record<string, string>>): string => {
  const pairs = Object.entries(params).filter(([name]) => PARAM_NAME.test(name))
  return pairs.length === 0 ? '' : `export ${pairs.map(([n, v]) => `${n}=${shellWord(v)}`).join(' ')}; `
}
