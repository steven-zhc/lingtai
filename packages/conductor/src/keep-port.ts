/**
 * **The git a `file:` or an `acceptance:` at `design` needs to keep one path** — `conduct.ts`'s `keep`,
 * lifted out for `kept-run-port.ts`'s reason (#303): a closure inside a two-thousand-line function is a place no
 * test can reach, and the one claim worth testing here — *the commit is this path and nothing else* — is a claim
 * about the argv, which a fake `GitHere` records.
 *
 * Writes the file, `git add -f` (so a project whose `.gitignore` covers the path is told by `git add` rather than by
 * a note that never landed), and commits with `--only -- <path>` unless nothing is staged. A commit that was refused
 * is `notKept`, because the evidence says *committed to the branch* and that has to be true where it says it.
 *
 * **An `acceptance:` keep also refuses a path with uncommitted changes** (`guardDirty`, #1646): a script a person is
 * editing in this worktree is theirs, and writing over it would lose the edit while reporting a commit. That is a
 * read of `git status --ignored` just before the write, so a script under a gitignored directory counts as changes too. **It narrows the window and does not close it** — no process can
 * exclude another's save between a check and a write without a lock, and the worktree has none; the ownership rule
 * is the history's (`whoWrote`), and this is the second look at the one place the history cannot see.
 */
import type { WhoWrote } from '@lingtai/actions'
import { Effect, Result } from 'effect'

import type { GitHere } from './kept-run-port.ts'

/** What a keep answers: where, and the head once it is on the branch — or why it was not kept. */
export type KeepAnswer = { readonly at: string; readonly head?: string } | { readonly notKept: string }

export interface KeepPortOptions {
  git: GitHere
  /** Writes the text at a path relative to the worktree, making its directory. */
  write: (path: string, text: string) => Effect.Effect<Result.Result<void, { readonly detail: string }>>
  /** The commit's subject. */
  message: string
  /** Refuse a path that has uncommitted changes (an `acceptance:`'s keep). */
  guardDirty?: boolean
}

export function makeKeep(options: KeepPortOptions) {
  const { git } = options
  return (spec: { readonly path: string; readonly document: string }): Effect.Effect<KeepAnswer> =>
    Effect.gen(function* () {
      if (options.guardDirty === true) {
        // `--untracked-files=all` is spelled out: `status.showUntrackedFiles=no` in the user's config would otherwise
        // hide an existing ignored script, and `makeWhoWrote` calls an untracked path `nobody` too.
        const status = yield* git(['status', '--porcelain', '--ignored', '--untracked-files=all', '--', spec.path])
        if (Result.isFailure(status)) return { notKept: `git status refused it: ${status.failure.detail}` }
        if (status.success.trim() !== '') {
          return { notKept: `\`${spec.path}\` has changes that are not committed, and they are somebody's` }
        }
      }
      const written = yield* options.write(
        spec.path,
        spec.document.endsWith('\n') ? spec.document : `${spec.document}\n`,
      )
      if (Result.isFailure(written)) return { notKept: written.failure.detail }

      const added = yield* git(['add', '-f', '--', spec.path])
      if (Result.isFailure(added)) return { notKept: `git add refused it: ${added.failure.detail}` }
      // `--quiet` implies `--exit-code`: a failure here is *a difference to commit*, the ordinary branch.
      const staged = yield* git(['diff', '--cached', '--quiet', '--', spec.path])
      if (Result.isFailure(staged)) {
        const committed = yield* git(['commit', '-m', options.message, '--only', '--', spec.path])
        if (Result.isFailure(committed)) return { notKept: `git commit refused it: ${committed.failure.detail}` }
      }
      const head = yield* git(['rev-parse', 'HEAD'])
      return Result.isFailure(head) ? { at: spec.path } : { at: spec.path, head: head.success.trim() }
    })
}

/** The subject an `acceptance:`'s own commit carries: how a later run tells its script from a person's. */
export const acceptanceSubject = (issue: string): string => `test(acceptance): the cases for #${issue}`

/** The subject before the rename, read only off commits already in a history (0132 §7): an attempt's own file. */
const retiredAcceptanceSubject = (issue: string): string => `test(acceptance): the script for #${issue}`

/**
 * Whose script is at `path`: the last commit that touched it, by its subject — **and only while the path is in
 * `HEAD`**. A history that ends in a deletion is evidence of a script that is gone, not of one that is there.
 */
export function makeWhoWrote(git: GitHere, issue: string) {
  return (path: string): Effect.Effect<WhoWrote> =>
    Effect.gen(function* () {
      const tracked = yield* git(['ls-tree', '--name-only', 'HEAD', '--', path])
      if (Result.isFailure(tracked)) return { _tag: 'unreadable', detail: tracked.failure.detail }
      if (tracked.success.trim() === '') return { _tag: 'nobody' }
      const log = yield* git(['log', '-1', '--format=%s', '--', path])
      if (Result.isFailure(log)) return { _tag: 'unreadable', detail: log.failure.detail }
      const subject = log.success.trim()
      if (subject === '') return { _tag: 'nobody' }
      return subject === acceptanceSubject(issue) || subject === retiredAcceptanceSubject(issue)
        ? { _tag: 'ours' }
        : { _tag: 'a-person' }
    })
}
