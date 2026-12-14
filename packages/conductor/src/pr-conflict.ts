import type { PrState } from '@lingtai/domain'
/**
 * Whether an open PR's head conflicts with `main` (#1768, 0131 §3): read with local git, because GitHub runs no checks on
 * a PR that conflicts, so the conflict looks exactly like CI that has not started. Shared by step 8 (`ciStep`) and the
 * sweep of an In review PR; each records `PrMainConflicted` and the next walk runs the sync. Nothing here pushes.
 *
 * The refs are this check's own (`probe-main`, `probe-head`), never the sync's `main` ref: a sweep and a walk of the
 * same PR may overlap, and each would otherwise delete the other's ref mid-read.
 */
import { Effect } from 'effect'

import { dropRef, fetchInto, fetchedRef, gitSaid } from './pr-git.ts'
import { isAncestor, resolve } from './pr-sync.ts'
import type { PrPorts } from './pr.ts'

export type MainConflict =
  | { readonly kind: 'clean' }
  | { readonly kind: 'conflict'; readonly mainCommit: string; readonly head: string; readonly paths: readonly string[] }

/** The paths `merge-tree --write-tree --name-only -z` lists after the tree line: up to the empty entry that ends them. */
export const conflictedPaths = (stdout: string): string[] => {
  const parts = stdout.split('\0')
  const paths: string[] = []
  for (const part of parts.slice(1)) {
    if (part === '') break
    if (!paths.includes(part)) paths.push(part)
  }
  return paths
}

/**
 * Fetches `main` and the PR branch as the host has it, and asks git whether the branch conflicts with `main`. Clean
 * covers *behind but not conflicting*. **Fails the Effect on any other answer** (a fetch, an old git that does not know
 * `merge-tree --write-tree`): that is neither a conflict nor the absence of one, and the caller records nothing.
 */
export const mainConflict = (
  ports: PrPorts,
  project: string,
  n: number,
  state: PrState,
): Effect.Effect<MainConflict, Error> => {
  const { main, prBranch } = state
  if (main === null || prBranch === null) return Effect.succeed({ kind: 'clean' })
  const mainRef = fetchedRef(n, 'probe-main')
  const headRef = fetchedRef(n, 'probe-head')
  return Effect.gen(function* () {
    yield* fetchInto(ports, project, [
      [`refs/heads/${main}`, mainRef],
      [`refs/heads/${prBranch}`, headRef],
    ])
    const mainSha = yield* resolve(ports, project, mainRef)
    const head = yield* resolve(ports, project, headRef)
    if (yield* isAncestor(ports, project, mainSha, head)) return { kind: 'clean' } as MainConflict
    const args = ['merge-tree', '--write-tree', '--name-only', '-z', mainSha, head] as const
    const answer = yield* ports.git(project, args)
    if (answer.code === 0) return { kind: 'clean' } as MainConflict
    if (answer.code === 1)
      return { kind: 'conflict', mainCommit: mainSha, head, paths: conflictedPaths(answer.stdout) } as MainConflict
    return yield* Effect.fail(new Error(gitSaid(args, answer)))
  }).pipe(Effect.ensuring(Effect.all([dropRef(ports, project, mainRef), dropRef(ports, project, headRef)])))
}
