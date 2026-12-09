/**
 * **The git a `run:` at `implement` needs** — `kept-run-action.ts`'s `clean`
 * and `keep` — lifted out of `conduct.ts` for `file-port.ts`'s reason (`#303`):
 * a closure inside a two-thousand-line function is a place no test can reach,
 * and the two things `tickets/390/design.md` warns about by name are both here.
 *
 * - **`clean` resets to the agent's own `HEAD`, never to the base.** The base
 *   is what the worktree was cut at; resetting there would throw away the
 *   agent's commit.
 * - **The planted env file is spared by both calls, but not the same way.**
 *   Whether a repository's own `.gitignore` covers that path is the
 *   repository's choice, not something either call can assume (`#470`):
 *   `clean -fd` is told the path by name so it is never swept away with an
 *   untracked directory, and `keep` stages everything and then unstages the
 *   path afterward, which works whether or not the path was ignored to begin
 *   with.
 *
 * `clean` is two git calls, in order, and neither reads the tree before acting
 * on it: `reset --hard HEAD` drops every tracked change, and `clean -fd` removes
 * what was left untracked. Nothing is compared against a baseline taken
 * earlier. An earlier round of this ticket tried that, and a command's rewrite
 * of a file the agent had left dirty survived both calls. `implement`'s own
 * contract already settles it: an uncommitted change does not survive the pass
 * (`prompts/ticket.md`).
 *
 * **`-e /<plantAt>`, not a `:(exclude)` pathspec, on the clean.** A pathspec
 * still lets `git clean -fd` remove an untracked directory whole, with the
 * planted file inside it; `-e` with a leading `/` names exactly the one path.
 */
import { posix } from 'node:path'

import type { CleanAnswer, KeptRunAnswer, RestoreAnswer } from '@lingtai/actions'
import { portFailureOf, type PortFailure } from '@lingtai/domain'
import { Effect, Result } from 'effect'

/**
 * A git command in the worktree, the shape `conduct.ts`'s `gitAskedEffect` has.
 * A git that cannot be run at all is a defect, not a failure in the channel.
 */
export type GitHere = (args: string[]) => Effect.Effect<Result.Result<string, { readonly detail: string }>>

export interface KeptRunPortOptions {
  git: GitHere
  /** `recipe.env.plantAt` — the one path neither call may touch. */
  plantAt: string
  /** The ticket's ref, for the commit message. */
  issue: string
  /**
   * Records the new head the way the agent's own commit is recorded — the diff
   * and `RunProposedCompletion` — so the log agrees with the head (`#390`).
   */
  recordCompletion: (head: string) => Effect.Effect<void>
}

/**
 * **Stages everything, then unstages the planted env file** (`#470`) —
 * never a `:(exclude)` pathspec on the `add`. `git add -A -- . ':(exclude)
 * <path>'` exits 1 whenever `<path>` is itself covered by `.gitignore`, even
 * though it staged everything else, so a repository that ignores the planted
 * file could never be kept. `git reset -q -- <path>` unstages it
 * unconditionally afterward instead — ignored or not, staged by an earlier
 * `add` or not — which never fails on either ground.
 */
export function stageEverythingExceptPlanted(
  git: GitHere,
  plantAt: string,
): Effect.Effect<{ ok: true } | { failed: string }> {
  return Effect.gen(function* () {
    const added = yield* git(['add', '-A'])
    if (Result.isFailure(added)) return { failed: `git add refused it: ${added.failure.detail}` }
    const unstaged = yield* git(['reset', '-q', '--', plantAt])
    if (Result.isFailure(unstaged)) return { failed: `git reset refused it: ${unstaged.failure.detail}` }
    return { ok: true as const }
  })
}

/**
 * The WIP commit `conduct.ts`'s `keepUncommittedWork` makes of a stopped
 * run's dirty tree (`#468`, `#470`) — lifted out so an integration test can
 * drive it against a real repository, which is the only way to see
 * `stageEverythingExceptPlanted`'s own trap. The identity is explicit because
 * nothing else configures one in this worktree, and signing is off for the
 * same reason `--no-verify` is: a failed hook or a missing key must not cost
 * this one commit. `conduct.ts` keeps the parent `rev-parse`, `wipParent`,
 * and the run-log notes around this call — only the staging and the commit
 * move here.
 */
export function commitWipExceptPlanted(
  git: GitHere,
  plantAt: string,
  message: string,
): Effect.Effect<{ ok: true } | { failed: string }> {
  return Effect.gen(function* () {
    const staged = yield* stageEverythingExceptPlanted(git, plantAt)
    if ('failed' in staged) return staged
    const committed = yield* git([
      '-c',
      'user.name=Lingtai',
      '-c',
      'user.email=lingtai@users.noreply.github.com',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--no-verify',
      '-m',
      message,
    ])
    if (Result.isFailure(committed)) return { failed: `git commit refused it: ${committed.failure.detail}` }
    return { ok: true as const }
  })
}

export function keptRunPort(options: KeptRunPortOptions): {
  clean: () => Effect.Effect<CleanAnswer>
  keep: (name: string) => Effect.Effect<KeptRunAnswer>
} {
  const { git, plantAt, issue, recordCompletion } = options

  const clean = (): Effect.Effect<CleanAnswer> =>
    Effect.gen(function* () {
      const reset = yield* git(['reset', '--hard', 'HEAD'])
      if (Result.isFailure(reset)) return { failed: `git reset refused it: ${reset.failure.detail}` }
      const cleaned = yield* git(['clean', '-fd', '-e', `/${plantAt}`])
      if (Result.isFailure(cleaned)) return { failed: `git clean refused it: ${cleaned.failure.detail}` }
      return { ok: true as const }
    })

  /**
   * Stages everything, unstages the planted env file, and commits what is
   * left, where there is a difference from `HEAD`. `-A` is safe because
   * `clean` ran first: nothing is in the tree but what `HEAD` held and what
   * the command just did to it.
   */
  const keep = (name: string): Effect.Effect<KeptRunAnswer> =>
    Effect.gen(function* () {
      const staged = yield* stageEverythingExceptPlanted(git, plantAt)
      if ('failed' in staged) return staged
      // `--quiet` implies `--exit-code`: a right is *nothing staged*.
      const diffed = yield* git(['diff', '--cached', '--quiet'])
      if (!Result.isFailure(diffed)) return { nothing: true }
      const committed = yield* git(['commit', '-m', `chore(implement): ${name} for #${issue}`])
      if (Result.isFailure(committed)) return { failed: `git commit refused it: ${committed.failure.detail}` }
      const head = yield* git(['rev-parse', 'HEAD'])
      if (Result.isFailure(head)) return { failed: `git rev-parse refused it: ${head.failure.detail}` }
      yield* recordCompletion(head.success)
      return { committed: head.success }
    })

  return { clean, keep }
}

/**
 * **Whether a `git status --porcelain` answer is a clean tree once the planted
 * env file is set aside** (`#468`, `#587`). A repository that does not ignore
 * `plantAt` shows `?? <plantAt>` after every pass, and a check that counted it
 * would reset, and record a note, on every clean review. Porcelain's own
 * format is two status characters, a space, then the path. **Only the untracked
 * line is set aside**: `A  <plantAt>` is a reviewer having staged it, which
 * the next fixer's commit would carry.
 */
export function onlyThePlantedFileIsDirty(porcelain: string, plantAt: string): boolean {
  return statusLines(porcelain).every((line) => line === `?? ${plantAt}`)
}

/**
 * `-z` answers are NUL-separated and never quote a path; the plain answer is
 * newline-separated, and git quotes a path with a space or a non-ASCII
 * character in it (`?? "private env"`), which no literal comparison matches.
 */
function statusLines(porcelain: string): string[] {
  return porcelain.split(porcelain.includes('\0') ? '\0' : '\n').filter((line) => line.trim() !== '')
}

/**
 * A refused git step, as the answer `failed` says: the sentence, and the port failure git's own error carries
 * when it carries one (#1690). The kind is read here because this is the one place that has the error object.
 */
function refusedBy(what: string, failure: { readonly detail: string }): { failed: string; failure?: PortFailure } {
  const classified = portFailureOf(failure)
  return { failed: `${what} refused it: ${failure.detail}`, ...(classified === null ? {} : { failure: classified }) }
}

const STATUS = ['status', '--porcelain', '-z', '--untracked-files=all']

/**
 * **Puts the worktree back at `onSha` after a review** (`#587`). Reads first
 * and acts only on a difference, so a review that changed nothing runs no
 * reset and records nothing; what it found is the sentence that goes to the
 * run log and the review's `evidence`. `-e /<plantAt>` spares the planted file
 * as `clean` does, and there is no `-x`: ignored files are not the reviewer's
 * to lose.
 */
export function restoreAfterReview(options: {
  git: GitHere
  plantAt: string
}): (onSha: string) => Effect.Effect<RestoreAnswer> {
  const { git } = options
  // Planting resolves the path, so `./.env.local` and `.env.local` are one file;
  // porcelain and `clean -e` only know the normalized spelling.
  const plantAt = posix.normalize(options.plantAt)
  return (onSha) =>
    Effect.gen(function* () {
      const head = yield* git(['rev-parse', 'HEAD'])
      if (Result.isFailure(head)) return refusedBy('git rev-parse', head.failure)
      // Per file, not per directory: plain porcelain collapses an untracked
      // directory to `?? private/`, which would never equal `?? private/.env.local`.
      const status = yield* git(STATUS)
      if (Result.isFailure(status)) return refusedBy('git status', status.failure)
      // The worktree is cut detached. A branch checked out in it is the
      // reviewer's doing, and `reset` would move that branch's tip.
      const symbolic = yield* git(['symbolic-ref', '-q', 'HEAD'])
      const branch = Result.isSuccess(symbolic) ? symbolic.success.trim() : ''
      const moved = head.success.trim() !== onSha || branch !== ''
      const dirty = !onlyThePlantedFileIsDirty(status.success, plantAt)
      if (!moved && !dirty) return { untouched: true }

      const paths = statusLines(status.success)
        .filter((line) => line !== `?? ${plantAt}`)
        .map((line) => line.slice(3))
      const shown = paths.slice(0, 10).join(', ') + (paths.length > 10 ? `, and ${paths.length - 10} more` : '')
      const found = [
        moved
          ? `HEAD was ${head.success.trim().slice(0, 7)}${branch === '' ? '' : ` on ${branch}`}, not ${onSha.slice(0, 7)}`
          : undefined,
        dirty ? `${paths.length} path${paths.length === 1 ? '' : 's'} changed (${shown})` : undefined,
      ].filter((part) => part !== undefined)

      // `--mixed`, then a checkout from the index, and not `--hard`: a reviewer
      // that committed the planted file leaves it tracked, and `--hard` would
      // delete it because `onSha` does not have it. Mixed moves `HEAD` and the
      // index and leaves the files, so the planted one survives; the checkout
      // puts every tracked file back, and the clean takes what `onSha` lacks.
      // Leave the branch where it is: detach first, so the reset moves only HEAD.
      // Detach where HEAD already is, with `update-ref --no-deref` and not a
      // checkout: `checkout --detach` refuses on unresolved merge conflicts, and
      // `--force` at `onSha` would rewrite the tree and delete a planted file the
      // reviewer committed on the branch, before anything could spare it. The
      // `reset` below clears the merge state.
      if (branch !== '') {
        const detached = yield* git(['update-ref', '--no-deref', 'HEAD', head.success.trim()])
        if (Result.isFailure(detached)) return refusedBy('git update-ref', detached.failure)
      }
      const reset = yield* git(['reset', '--mixed', onSha])
      if (Result.isFailure(reset)) return refusedBy('git reset', reset.failure)
      const checkout = yield* git(['checkout', '--', '.'])
      if (Result.isFailure(checkout)) return refusedBy('git checkout', checkout.failure)
      // `-ff`: a single `-f` skips a nested repository and exits 0.
      // `-e` takes a gitignore pattern, so a path with `[`, `*`, `?` or `\` in it
      // would name some other file, or none: escape it to the one literal path.
      const literal = plantAt.replace(/[\\*?[\] ]/g, '\\$&')
      const cleaned = yield* git(['clean', '-ffd', '-e', `/${literal}`])
      if (Result.isFailure(cleaned)) return refusedBy('git clean', cleaned.failure)
      // A command that exited 0 has not shown the tree is clean: ask again.
      const after = yield* git(STATUS)
      if (Result.isFailure(after)) return refusedBy('git status', after.failure)
      if (!onlyThePlantedFileIsDirty(after.success, plantAt)) {
        return {
          failed: `the worktree is still dirty after the restore: ${statusLines(after.success).slice(0, 10).join(', ')}`,
        }
      }
      return { restored: `the reviewer changed the worktree — ${found.join('; ')} — restored to ${onSha.slice(0, 7)}` }
    })
}

/**
 * **The worktree put back to the attempt's head for a step redone whole** (0108 §12, #1245): every
 * tracked change dropped, everything untracked removed, and then `HEAD` read back for the brief. Ignored
 * files stay — no `-x`, so a `node_modules` a `prepared` step installed into is still there — and the
 * planted env file is named to `clean` as `restoreAfterReview` names it. Each call is judged by its exit
 * code and nothing it prints is parsed, except the sha the last one answers.
 *
 * It runs after the step returned, and so after any WIP Lingtai committed for a cut-off `implement`
 * (§20): what is committed is the head this resets to.
 */
export function resetToHead(options: {
  git: GitHere
  plantAt: string
}): Effect.Effect<{ readonly head: string } | { readonly failed: string; readonly failure?: PortFailure }> {
  const { git } = options
  const plantAt = posix.normalize(options.plantAt)
  return Effect.gen(function* () {
    // `--mixed` and a checkout, not `--hard` (as `restoreAfterReview`): a design agent that ran `git add -A`
    // staged the planted env file, which `HEAD` lacks, and `--hard` deletes a staged file. Mixed unstages it
    // and leaves it on disk; the checkout puts every tracked file back, and the clean takes the rest.
    const reset = yield* git(['reset', '--mixed', 'HEAD'])
    if (Result.isFailure(reset)) return refusedBy('git reset', reset.failure)
    const checkout = yield* git(['checkout', '--', '.'])
    if (Result.isFailure(checkout)) return refusedBy('git checkout', checkout.failure)
    // `-ff` and the escape are `restoreAfterReview`'s, for the same two reasons.
    const literal = plantAt.replace(/[\\*?[\] ]/g, '\\$&')
    const cleaned = yield* git(['clean', '-ffd', '-e', `/${literal}`])
    if (Result.isFailure(cleaned)) return refusedBy('git clean', cleaned.failure)
    const head = yield* git(['rev-parse', 'HEAD'])
    if (Result.isFailure(head)) return refusedBy('git rev-parse', head.failure)
    // The worktree is cut detached. A branch a reviewer left checked out is not the attempt's to advance, and the
    // reset kept it attached. Whether HEAD is symbolic is not read: `symbolic-ref -q` answers a failure both for
    // a detached HEAD and for a command that did not answer, and a failed read is not an absence. Detach where
    // HEAD already is, always: with `--no-deref` it writes the same sha to a HEAD that is already detached (#1599).
    const detached = yield* git(['update-ref', '--no-deref', 'HEAD', head.success.trim()])
    if (Result.isFailure(detached)) return refusedBy('git update-ref', detached.failure)
    return { head: head.success.trim() }
  })
}
