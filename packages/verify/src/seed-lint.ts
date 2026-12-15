/**
 * What a `SEED.md` is held to before anything of it runs. Its commands are written by an agent, and Lingtai never
 * rewrites them: a param reaches every command as an environment variable of its own name, set by Lingtai before the
 * command runs, so a seed writes `"$name"` the way any shell script does and no quoting rule of Lingtai's is in play.
 *
 * Only what runs is read: each fenced code block and the `taken-if:` line. The prose around them is for the model and
 * the person reading, and may mention anything — the agent that wrote `` `{param:…}` `` in a sentence explaining the
 * rule had its seed refused for it (LocalLibrary, 2026-12-15).
 *
 * It imports nothing, so the reader, the loop and the agent's brief state the same rule.
 */

/** What a param's name may be: an environment variable a shell can expand, in lower case so it is never `PATH`. */
export const PARAM_NAME = /^[a-z_][a-z0-9_]*$/

/** The sentence a param name that is not one gets, said where the name is declared. */
export const paramNameRefusal = (name: string): string =>
  `params.${name} is not a param name: lower-case letters, digits and "_", starting with a letter or "_" — it becomes the environment variable $${name}`

/** The runnable parts of a seed's body: every fenced block's lines, and the `taken-if:` command. */
export const runnableParts = (body: string, takenIf: string | null): string[] => {
  const parts: string[] = []
  let fence: string | null = null
  let lines: string[] = []
  for (const line of body.split(/\r?\n/)) {
    const m = /^[ \t]*(`{3,}|~{3,})/.exec(line)
    if (fence === null) {
      if (m !== null) {
        fence = m[1]!
        lines = []
      }
    } else if (m !== null && m[1]![0] === fence[0] && m[1]!.length >= fence.length && line.trim() === m[1]) {
      parts.push(lines.join('\n'))
      fence = null
    } else lines.push(line)
  }
  if (fence !== null) parts.push(lines.join('\n'))
  if (takenIf !== null) parts.push(takenIf)
  return parts
}

/**
 * Where `$name` or `${name}` of a declared param stands inside single quotes, as the shell reads the text: there it is
 * not expanded, and the command gets the four letters rather than the value. Backslash escapes count outside single
 * quotes, so `'\''` closes, escapes and reopens as the shell has it.
 */
export const singleQuotedParams = (text: string, declared: readonly string[]): string[] => {
  const found: string[] = []
  let single = false
  let double = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (single) {
      if (c === "'") single = false
      else if (c === '$') {
        const m = /^\$(?:\{([a-z_][a-z0-9_]*)\}|([a-z_][a-z0-9_]*))/.exec(text.slice(i))
        const name = m === null ? undefined : (m[1] ?? m[2])
        if (name !== undefined && declared.includes(name) && !found.includes(name)) found.push(name)
      }
      continue
    }
    if (c === '\\') {
      i++
      continue
    }
    if (c === '"') double = !double
    else if (c === "'" && !double) single = true
  }
  return found
}

/** Whether a command refers to any of the params, as `$name` or `${name}`. */
export const namesAParam = (command: string, declared: readonly string[]): boolean =>
  declared.some((name) => new RegExp(`\\$(?:\\{${name}\\}|${name}(?![A-Za-z0-9_]))`).test(command))

/**
 * One sentence for each thing in the runnable parts that cannot do what it was written to; empty when the seed is fine.
 * Each says what to write instead, because the agent that wrote it reads it next.
 */
export const seedLint = (body: string, takenIf: string | null, declared: readonly string[]): string[] => {
  const said: string[] = []
  const parts = runnableParts(body, takenIf)
  const placeholder = /\{param:([^{}]*)\}/
  for (const part of parts) {
    const m = placeholder.exec(part)
    if (m !== null) {
      said.push(
        `${m[0]} is in a command: params are not written into the text, they are set as environment variables — write "$${m[1]}"`,
      )
      break
    }
  }
  for (const part of parts) {
    for (const name of singleQuotedParams(part, declared)) {
      said.push(`$${name} is inside single quotes, where the shell does not expand it: write "$${name}"`)
    }
  }
  return said
}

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
