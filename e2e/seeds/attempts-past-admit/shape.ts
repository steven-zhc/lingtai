// What the two attempts look like, shared by make.ts (which appends them) and taken.ts (which reads them back).
import { join } from 'node:path'

/** The two tickets' issue numbers: one passed through review, one whose build went red. */
export const PASSED_ISSUE = '201'
export const RED_ISSUE = '202'

/** The red build's evidence: 600 characters and not one space, so a page has nowhere to break it. */
export const RED_EVIDENCE = `build:${'x'.repeat(594)}`

/** A worktree path long enough to overflow any column that names it, built under the environment's own home. */
export const longWorktree = (home: string, project: string, issue: string): string =>
  join(home, 'worktrees', project, `agent-${issue}`, 'a-deeply-nested-checkout-directory', 'that-keeps-going', 'and-going', 'until-it-is-long')
