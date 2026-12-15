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
 * **An `acceptance:` keep also refuses a path with uncommitted changes** (`guardDirty`, #1646): cases a person is
 * editing in this worktree is theirs, and writing over it would lose the edit while reporting a commit. That is a
 * read of `git status --ignored` just before the write, so cases under a gitignored directory counts as changes too. **It narrows the window and does not close it** — no process can
 * exclude another's save between a check and a write without a lock, and the worktree has none; the ownership rule
 * is the history's (`whoWrote`), and this is the second look at the one place the history cannot see.
 */
import { CASES_CHANGE_TRAILER, casesAnsweredSubject, casesRoundSubject, type WhoWrote } from '@lingtai/actions'
import type { CaseEdit } from '@lingtai/domain'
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
  return (spec: {
    readonly path: string
    readonly document: string
    /** A subject for this call alone (#1714: the round's own); the options' otherwise. */
    readonly message?: string
  }): Effect.Effect<KeepAnswer> =>
    Effect.gen(function* () {
      if (options.guardDirty === true) {
        // `--untracked-files=all` is spelled out: `status.showUntrackedFiles=no` in the user's config would otherwise
        // hide an existing ignored cases, and `makeWhoWrote` calls an untracked path `nobody` too.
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
        const committed = yield* git(['commit', '-m', spec.message ?? options.message, '--only', '--', spec.path])
        if (Result.isFailure(committed)) return { notKept: `git commit refused it: ${committed.failure.detail}` }
      }
      const head = yield* git(['rev-parse', 'HEAD'])
      return Result.isFailure(head) ? { at: spec.path } : { at: spec.path, head: head.success.trim() }
    })
}

/**
 * **The change round `round` already committed at `path`, read off the commit itself** (#1714). The commit is made
 * before the step's `StepEnded` is appended, so a process that stops between the two leaves the change on the branch
 * and nowhere in the log; a step redone whole finds it here and records it rather than reviewing the changed cases as
 * if they were the first. It is found anywhere in the path's history, so a person's later commit does not hide it.
 * `null`: no commit at `path` is that round's. **A read that fails is not that**:
 * `{ unreadable }` — and so is a round's own commit whose lines are missing or malformed — because answering `null`
 * would review the already-changed cases as the first and leave the change out of the PR.
 */
export type RoundChange = { readonly edits: readonly CaseEdit[] } | { readonly unreadable: string } | null

export function makeRoundChange(git: GitHere, issue: string) {
  return (path: string, round: number, answered?: string): Effect.Effect<RoundChange> =>
    Effect.gen(function* () {
      // The whole history of the path, not its last commit: a person may have committed cases after the round did,
      // and the round's change is still in the branch and owed to the PR.
      const history = yield* git(['log', '--format=%H%x09%s', '--', path])
      if (Result.isFailure(history)) return { unreadable: `git log refused it: ${history.failure.detail}` }
      const wanted = answered === undefined ? casesRoundSubject(issue, round) : casesAnsweredSubject(issue, answered)
      const sha = history.success
        .split('\n')
        .map((l) => l.split('\t'))
        .find(([, subject]) => subject?.trim() === wanted)?.[0]
        ?.trim()
      if (sha === undefined || sha === '') return null
      const body = yield* git(['show', '-s', '--format=%b', sha])
      if (Result.isFailure(body)) return { unreadable: `git log refused it: ${body.failure.detail}` }
      const line = body.success.split('\n').find((l) => l.startsWith(CASES_CHANGE_TRAILER))
      const lost = { unreadable: "the round's commit does not carry its changed lines" }
      if (line === undefined) return lost
      let parsed: unknown
      try {
        parsed = JSON.parse(line.slice(CASES_CHANGE_TRAILER.length))
      } catch {
        return lost
      }
      if (!Array.isArray(parsed) || parsed.length === 0) return lost
      const edits: CaseEdit[] = []
      for (const e of parsed) {
        const { line: at, now, quote } = (e ?? {}) as { line?: unknown; now?: unknown; quote?: unknown }
        if (typeof at !== 'number' || typeof now !== 'string' || typeof quote !== 'string') return lost
        edits.push({ line: at, now, quote })
      }
      // No head is answered: the commit is the round's, not the branch's tip, and a fixer resumed after it has
      // committed on top.
      return { edits }
    })
}

/** The subject an `acceptance:`'s own commit carries: how a later run tells its cases from a person's. */
export const acceptanceSubject = (issue: string): string => `test(acceptance): the cases for #${issue}`

/** The subject of the cases agent's review in fix round `round` (#1714). */
export const acceptanceRoundSubject = (issue: string, round: number): string => casesRoundSubject(issue, round)

/**
 * Whether `subject` is a cases commit of Lingtai's for `issue`: the plain subject, a fix round's (#1714) or the
 * retired one. One predicate, so `makeWhoWrote` and `changedFilesBesidesOurs` cannot disagree about it.
 */
export const isAcceptanceSubject = (subject: string, issue: string): boolean =>
  subject === acceptanceSubject(issue) ||
  subject === retiredAcceptanceSubject(issue) ||
  // A person's answer applied to the cases (#1812): its own subject, so a #1714 round never mistakes it for its own.
  subject.startsWith(`${acceptanceSubject(issue)}, answered `) ||
  (subject.startsWith(`${acceptanceSubject(issue)}, round `) &&
    /^\d+$/.test(subject.slice(acceptanceSubject(issue).length + ', round '.length)))

/** The subject before the rename, read only off commits already in a history (0132 §7): an attempt's own file. */
const retiredAcceptanceSubject = (issue: string): string => `test(acceptance): the script for #${issue}`

/** The blob id `git ls-tree` names for a path (`<mode> blob <oid>\t<path>`); mode is left out: content only. */
const blobOf = (lsTree: string): string | undefined => lsTree.trim().split('\t')[0]?.split(/\s+/)[2]

/**
 * Whose cases are at `path` (#1811): **the blob at `HEAD` against the blob at Lingtai's last cases commit** — the
 * newest commit touching the path whose subject passes `isAcceptanceSubject`. The same blob is ours whatever commit
 * touched the path last (an implementer's drop and restore leaves the cases unchanged); another blob is a person's,
 * and so is a history with no such commit, where the subject rule gives `a-person` because no subject passed.
 * **Only while the path is in `HEAD`**: a history that ends in a deletion is evidence of cases that are gone.
 *
 * **`HEAD`'s blob is read last**, so a commit landing during the reads is seen by the read that matters: a person's
 * commit after the log was walked changes `HEAD`'s blob, and the answer is `a-person`, not a comparison of two blobs
 * both read before it. A commit after that last read is the caller's `guardDirty` and nothing here can bind it.
 */
export function makeWhoWrote(git: GitHere, issue: string) {
  return (path: string): Effect.Effect<WhoWrote> =>
    Effect.gen(function* () {
      const log = yield* git(['log', '--format=%H%x00%s', '--', path])
      if (Result.isFailure(log)) return { _tag: 'unreadable', detail: log.failure.detail }
      if (log.success.trim() === '') return { _tag: 'nobody' }
      let sha: string | undefined
      for (const line of log.success.split('\n')) {
        const nul = line.indexOf('\0')
        if (nul < 0) continue
        if (isAcceptanceSubject(line.slice(nul + 1).trim(), issue)) {
          sha = line.slice(0, nul).trim()
          break
        }
      }
      let was: string | undefined
      if (sha !== undefined) {
        const then = yield* git(['ls-tree', sha, '--', path])
        if (Result.isFailure(then)) return { _tag: 'unreadable', detail: then.failure.detail }
        was = blobOf(then.success)
      }
      const now = yield* git(['ls-tree', 'HEAD', '--', path])
      if (Result.isFailure(now)) return { _tag: 'unreadable', detail: now.failure.detail }
      if (now.success.trim() === '') return { _tag: 'nobody' }
      return was !== undefined && was === blobOf(now.success) ? { _tag: 'ours' } : { _tag: 'a-person' }
    })
}

/**
 * **The files changed since `since`, leaving out Lingtai's own cases commit and only that** (#1752). A step redone
 * whole measures the implementer from the step's first start, and the cases commit Lingtai made when the earlier run
 * ended sits inside that range: the implementer did not write it, so it must not read as the implementer changing
 * the cases.
 *
 * **Which commit is Lingtai's is the log's word, not the commit's.** `recorded` is the heads the attempt's own
 * stream says it proposed; one of them is Lingtai's cases commit only if it is an ancestor of `HEAD`, has a single
 * parent, carries the cases subject and changed `casesPath` and nothing else. A subject the implementer wrote or
 * kept by amending is not in the stream under that sha, so it is not exempt. Where there is such a commit `K`, the
 * answer is the union of two **net** diffs, `since...K^` and `K...HEAD`, so a merge commit's own changes are seen and
 * an edit that was made and reverted is not an edit. Where there is none, this is `whole`, the one diff over the
 * range, exactly as before.
 */
export function changedFilesBesidesOurs(
  git: GitHere,
  issue: string,
  since: string,
  whole: string[],
  casesPath: string,
  recorded: readonly string[],
): Effect.Effect<Result.Result<string, { readonly detail: string }>> {
  return Effect.gen(function* () {
    for (const sha of [...recorded].reverse()) {
      const ancestor = yield* git(['merge-base', '--is-ancestor', sha, 'HEAD'])
      if (Result.isFailure(ancestor)) continue
      const parents = yield* git(['rev-list', '--parents', '-n', '1', sha])
      if (Result.isFailure(parents)) continue
      const [, parent, ...more] = parents.success.trim().split(/\s+/)
      if (parent === undefined || more.length > 0) continue
      const subject = yield* git(['log', '-1', '--format=%s', sha])
      if (Result.isFailure(subject) || !isAcceptanceSubject(subject.success.trim(), issue)) continue
      const changed = yield* git(['diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', sha])
      if (Result.isFailure(changed) || changed.success.trim() !== casesPath) continue
      const before = yield* git(['diff', '--name-only', '--no-renames', `${since}...${parent}`])
      if (Result.isFailure(before)) return before
      const after = yield* git(['diff', '--name-only', '--no-renames', `${sha}...HEAD`])
      if (Result.isFailure(after)) return after
      return Result.succeed(
        [...new Set([...before.success.split('\n'), ...after.success.split('\n')].filter((n) => n !== ''))].join('\n'),
      )
    }
    return yield* git(whole)
  })
}
