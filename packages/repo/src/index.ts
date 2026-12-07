/**
 * Everything Lingtai does to a git repository.
 *
 * Extracted from `conductor` by
 * [0022](../../../doc/decisions-archive/0022-the-seams.md), and the cost that made it
 * worth doing was not aesthetic: `apps/board/src/app/actions.ts` imported `git`
 * and `stateDir` from `@lingtai/conductor/worktree`, because that was the only
 * place a git helper lived. A page reached into the orchestrator to run a shell
 * command.
 *
 * A decision about *whether* to merge belongs to `conductor`. Running the merge
 * belongs here.
 */
export {
  InsideRetry,
  RepoFailed,
  SAFE_TO_REPEAT,
  git,
  gitEffect,
  retryGit,
  type GitRunOptions,
  type TokenSource,
} from './git.ts'
export { pushSettled, retryUnreachable, staleLeaseSettled } from './network.ts'
export { mergeExclude } from './exclude.ts'
export { mirrorWrite } from './mirror-lock.ts'
export {
  ensureMirrorEffect,
  provisionWorktreeEffect,
  removeWorktreeEffect,
  worktreePath,
  type ProvisionOptions,
  type Worktree,
} from './worktree.ts'
export {
  conflictedPathsAtEffect,
  diffStatAtEffect,
  listAtEffect,
  mirrorBranchSha,
  mirrorBranchShaEffect,
  mirrorPathFor,
  readAtEffect,
  refSha,
  refShaEffect,
  refShaStrictEffect,
  type ConflictedPath,
  type MirrorOptions,
} from './mirror.ts'
export {
  PR_WORKTREE_PREFIXES,
  mergeInWorktree,
  standMergeUp,
  standCommitUp,
  sweepPrWorktrees,
  type GitPort,
  type StandMergeResult,
  type MergeInWorktreeOptions,
  type MergeInWorktreeResult,
} from './pr-sync.ts'
export {
  baseMovedOn,
  checkedOutAt,
  integrateEffect,
  isLocalRemote,
  type BaseMoved,
  type IntegrateOptions,
  type IntegrateResult,
} from './integrate.ts'
