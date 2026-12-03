/**
 * The path and duration rules a recipe's schema shares — a file of their own so that `verify-block.ts` can use them
 * without importing `recipe.ts`, which imports it.
 */
import { parseDuration } from './duration.ts'

/**
 * **Why a path is not inside the worktree, or `null` when it is** — the whole of
 * what `file:` refuses about its own field
 * ([0066](../../../doc/decisions-archive/0066-a-large-answer-is-a-locator-on-the-log.md) §6).
 *
 * A string and not `node:path`, because the answer has to be the same wherever
 * the recipe is read: `lingtai add` resolves on the operator's machine and the
 * daemon resolves on its own, and `path.isAbsolute` answers differently on
 * Windows. What is legal is a relative path with no `..` in it, which is the
 * same rule `git` itself applies to a pathspec.
 *
 * **Refused where it is written, and asked again about what the ticket made of
 * it** (`#310`). 0066 §6's *before a worktree, before an agent, before any
 * money* is still the rule for the string a person wrote — that is this
 * function's caller in `filePlugin` below. Since `{{issue}}` expands when the
 * action runs, there is a second string nobody wrote, and
 * `thePathForThisTicket` asks the same question about it; a `..` caught at run
 * time is one claim, one clone and one paid agent, and then a person answering a
 * refusal a schema line could have printed (§6's correction, `#299`).
 */
export function whyThePathEscapes(written: string): string | null {
  if (written === '') return 'it is empty, and a document has to be written somewhere'
  if (/^[\\/]/.test(written) || /^[A-Za-z]:[\\/]/.test(written)) {
    return 'it is absolute, and an absolute path names somewhere outside the tree this attempt owns'
  }
  if (written.startsWith('~')) {
    return "it starts at a home directory, which is where Lingtai's own files live and is not the worktree"
  }
  const segments = written.split(/[\\/]/)
  if (segments.includes('..')) {
    return 'it contains a ".." segment, so where it lands depends on where the worktree is rather than on what is written here'
  }
  if (segments.some((segment) => segment === '')) {
    return 'it has an empty segment, so it names a directory rather than a file to write'
  }
  return null
}

/**
 * **The one placeholder a `file:` path takes**, and the whole of the vocabulary
 * this field borrows ([0036](../../../doc/decisions-archive/0036-the-core-takes-a-ticket.md),
 * `#310`).
 *
 * `{{title}}` is deliberately not here: a title in a filename is a slug problem —
 * spaces, slashes, length, two tickets under one title — and none of it is worth
 * deciding for a path. Widening this is a decision somebody makes on purpose,
 * which is the point of writing the list down rather than matching `{{…}}`.
 */
export const THE_PLACEHOLDER = '{{issue}}'

/**
 * `parseDuration`, as a predicate: for a schema, where throwing is the wrong
 * shape.
 */
export function positiveDuration(text: string): boolean {
  try {
    return parseDuration(text) > 0
  } catch {
    return false
  }
}
