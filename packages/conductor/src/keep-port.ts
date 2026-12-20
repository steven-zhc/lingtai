import { randomUUID } from 'node:crypto'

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
 *
 * **A path that names what it was made `over` is compared at the write itself** (#1820): the dirty check cannot see a
 * commit made after the text was read, which leaves the path clean and different, so the text is read once more
 * after the check and just before the writes, and any difference is refused. A commit made after that read is found by
 * the history instead: HEAD is taken before the reads, and a HEAD that has moved by the add, or a commit whose parent
 * is not that HEAD, is undone (the ref moves back only while it is still ours) and refused, so the person's commit
 * is never the one overwritten. What is left is a save to the file itself, which git cannot see.
 * The history is checked on both sides of the writes: HEAD is taken before the reads, and a HEAD that has moved by the
 * add, or a commit whose parent is not that HEAD, is undone and refused — so a commit made after the last read is
 * never the one that is overwritten.
 */
import {
  CASES_CHANGE_TRAILER,
  CASES_COVERAGE_TRAILER,
  casesAnsweredSubject,
  casesRoundSubject,
  type WhoWrote,
} from '@lingtai/actions'
import { stepsPathBeside, type CaseEdit } from '@lingtai/domain'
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
  /** Reads a path of the worktree as it is now (`null`: no file). Needed by a keep that names what it was `over`. */
  read?: (path: string) => Effect.Effect<string | null>
}

export function makeKeep(options: KeepPortOptions) {
  const { git } = options
  return (spec: {
    readonly path: string
    readonly document: string
    /** A subject for this call alone (#1714: the round's own); the options' otherwise. */
    readonly message?: string
    /** Files kept in the same commit under the same subject: the translation beside the cases (0132 §2). */
    readonly also?: readonly { readonly path: string; readonly document: string; readonly over?: string | null }[]
    /**
     * The text the document was made over (`null`: no file), here and on each of `also`. A path that names it is written
     * only where it still holds exactly that, read after the dirty check and just before the writes: a save, or a
     * commit that leaves the path clean for `guardDirty`, made since is refused (#1820). Without it the keep writes.
     */
    readonly over?: string | null
  }): Effect.Effect<KeepAnswer> =>
    Effect.gen(function* () {
      const files = [{ path: spec.path, document: spec.document, over: spec.over }, ...(spec.also ?? [])]
      const paths = files.map((f) => f.path)
      if (options.guardDirty === true) {
        // `--untracked-files=all` is spelled out: `status.showUntrackedFiles=no` in the user's config would otherwise
        // hide an existing ignored cases, and `makeWhoWrote` calls an untracked path `nobody` too.
        const status = yield* git(['status', '--porcelain', '--ignored', '--untracked-files=all', '--', ...paths])
        if (Result.isFailure(status)) return { notKept: `git status refused it: ${status.failure.detail}` }
        if (status.success.trim() !== '') {
          return { notKept: `\`${spec.path}\` has changes that are not committed, and they are somebody's` }
        }
      }
      const compares = files.some((f) => f.over !== undefined)
      // The history is taken before the texts are read: a commit made after any read below moves it, and is found again
      // before the add and once more on the commit's own parent, so no commit between the read and the write goes unseen.
      const before = compares ? yield* git(['rev-parse', 'HEAD']) : null
      if (before !== null && Result.isFailure(before))
        return { notKept: `git rev-parse refused it: ${before.failure.detail}` }
      const moved = `the history moved while \`${spec.path}\` was being written, so nothing was committed`
      const was = before === null ? '' : before.success.trim()
      const wrote = (f: { document: string }) => (f.document.endsWith('\n') ? f.document : `${f.document}\n`)
      // Puts back to the head the paths this keep wrote, and only those still holding exactly what it wrote, checked
      // again just before each restore: a path a person has saved since is theirs and is left, unless the save lands in
      // the instant between that last check and the restore. The index and the worktree are taken from `HEAD` as it is when
      // git runs, never from a sha observed earlier, so a commit made meanwhile is not staged away.
      const putBack = Effect.gen(function* () {
        const mine: string[] = []
        for (const f of files)
          if (options.read !== undefined && (yield* options.read(f.path)) === wrote(f)) mine.push(f.path)
        if (mine.length === 0) return
        yield* git(['reset', '-q', 'HEAD', '--', ...mine])
        // Each path is read again after the reset, immediately before its restore, so a save made while git was
        // resetting is seen and kept. What remains is the instant between that read and the restore, which no process
        // can close without a lock the worktree does not have.
        for (const path of mine) {
          const f = files.find((x) => x.path === path)!
          if ((yield* options.read!(path)) === wrote(f)) {
            yield* git(['restore', '--source=HEAD', '--worktree', '--', path])
          }
        }
      })
      const nonce = before === null ? null : randomUUID()
      for (const f of files) {
        if (f.over === undefined) continue
        if (options.read === undefined) return { notKept: `\`${f.path}\` cannot be compared: this keep has no reader` }
        if ((yield* options.read(f.path)) !== f.over) {
          return { notKept: `\`${f.path}\` was changed since the entries were made over it, so nothing was written` }
        }
      }
      for (const f of files) {
        const written = yield* options.write(f.path, wrote(f))
        if (Result.isFailure(written)) return { notKept: written.failure.detail }
      }

      if (before !== null) {
        const now = yield* git(['rev-parse', 'HEAD'])
        if (Result.isFailure(now) || now.success.trim() !== was) {
          yield* putBack
          return { notKept: moved }
        }
      }
      const added = yield* git(['add', '-f', '--', ...paths])
      if (Result.isFailure(added)) return { notKept: `git add refused it: ${added.failure.detail}` }
      // `--quiet` implies `--exit-code`: a failure here is *a difference to commit*, the ordinary branch.
      const staged = yield* git(['diff', '--cached', '--quiet', '--', ...paths])
      if (Result.isFailure(staged)) {
        const committed = yield* git([
          'commit',
          '-m',
          spec.message ?? options.message,
          ...(nonce === null ? [] : ['-m', `lingtai-keep: ${nonce}`]),
          '--only',
          '--',
          ...paths,
        ])
        if (Result.isFailure(committed)) return { notKept: `git commit refused it: ${committed.failure.detail}` }
        if (before !== null) {
          // A commit that landed before ours sits under it, and ours then has the stale text on top. HEAD is read once,
          // and what it names is only undone where its own message carries this keep's nonce: a commit a person
          // made on top of ours is theirs, and is never removed. The undo is a compare-and-swap on the ref.
          const ours = yield* git(['rev-parse', 'HEAD'])
          if (Result.isFailure(ours)) return { notKept: moved }
          const sha = ours.success.trim()
          const parent = yield* git(['rev-parse', `${sha}^`])
          if (Result.isFailure(parent) || parent.success.trim() !== was) {
            const said = yield* git(['log', '-1', '--format=%B', sha])
            if (Result.isSuccess(said) && Result.isSuccess(parent) && said.success.includes(`lingtai-keep: ${nonce}`)) {
              const undone = yield* git(['update-ref', 'HEAD', parent.success.trim(), sha])
              if (Result.isSuccess(undone)) yield* putBack
            }
            return { notKept: moved }
          }
        }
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
export type RoundChange =
  | { readonly edits: readonly CaseEdit[]; readonly note?: string }
  | { readonly unreadable: string }
  | null

export function makeRoundChange(git: GitHere, issue: string) {
  return (path: string, round: number, answered?: string): Effect.Effect<RoundChange> =>
    Effect.gen(function* () {
      // The whole history of the path and of the translation beside it (a round may change that alone), not its last commit: a person may have committed cases after the round did,
      // and the round's change is still in the branch and owed to the PR.
      const history = yield* git(['log', '--format=%H%x09%s', '--', path, stepsPathBeside(path)])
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
      // What coverage said of the round's cases, if it said anything: a recovered commit must carry it on (#1885).
      const said = body.success.split('\n').find((l) => l.startsWith(CASES_COVERAGE_TRAILER))
      let note: string | undefined
      if (said !== undefined) {
        try {
          const n: unknown = JSON.parse(said.slice(CASES_COVERAGE_TRAILER.length))
          if (typeof n === 'string' && n !== '') note = n
        } catch {
          return { unreadable: "the round's commit does not carry its coverage note readably" }
        }
      }
      return note === undefined ? { edits } : { edits, note }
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
      // Lingtai's commit holds the cases and, beside them, the translation: any non-empty subset of the two.
      const ours = new Set([casesPath, stepsPathBeside(casesPath)])
      const names = Result.isFailure(changed) ? [] : changed.success.split('\n').filter((n) => n.trim() !== '')
      if (names.length === 0 || names.some((n) => !ours.has(n.trim()))) continue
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
