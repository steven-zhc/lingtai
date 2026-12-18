/**
 * **The verification path** (#1858, 0132 §8): the files the daemon loads to write, check, translate or run
 * acceptance cases, or to run a seed.
 *
 * The cases run in the conducting daemon's process, from the copy of these files it loaded, while the ticket's change
 * sits in its worktree — so the old runner judges the new code, and a ticket that changes the runner cannot pass
 * however right it is. A diff that reaches this list is not verified by acceptance: the unit tests are the check.
 *
 * **This is a constant of the daemon, never read from the worktree**: a branch that could edit the list could skip
 * its own acceptance, and the copy a running daemon holds is the one it loaded at start.
 *
 * Kept narrow on purpose. A path missing from it runs acceptance as before; a path wrongly on it means a change is
 * never checked by acceptance. General CLI modules the machine happens to import (`discuss.ts`, `pr.ts`,
 * `output.ts`) are the application under test and stay off.
 *
 * `packages/actions/unit/verification-path.test.ts` holds every entry to a file that exists.
 */
import { compileWatch } from '@lingtai/recipe'

export const VERIFICATION_PATH: readonly string[] = [
  'packages/verify/**',
  'apps/cli/src/verify-machine.ts',
  'apps/cli/src/verify-lane.ts',
  'apps/cli/src/verify.ts',
  'apps/cli/src/verify-seed.ts',
  'apps/cli/src/verify-run.ts',
  'apps/cli/src/verify-print.ts',
  'apps/cli/src/seed-shell.ts',
  'apps/cli/src/seed-port.ts',
  'apps/cli/src/seed-claim.ts',
  'apps/cli/src/seed-run.ts',
  'packages/sandbox/src/seed-shell.ts',
  'packages/sandbox/src/seed-shell-child.ts',
  'packages/actions/src/verify-action.ts',
  'packages/actions/src/acceptance-action.ts',
  'packages/actions/src/case-review.ts',
  'packages/actions/src/verification-path.ts',
]

const watcher = compileWatch('verify', VERIFICATION_PATH)

/** The files of `files` that are on the verification path, in the order given. */
export function onVerificationPath(files: readonly string[]): string[] {
  return watcher.matches(files)
}
