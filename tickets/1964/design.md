The ticket already settles the shape, so this note only confirms the worktree matches what the ticket cites and records one decision.

**Checked in this worktree:**
- `apps/board/package.json:10` is `"typecheck": "tsc --noEmit"`.
- `apps/board/tsconfig.json:10` includes `"next-env.d.ts", ".next/types/**/*.ts"`.
- The root `package.json:11` is `"typecheck": "pnpm -r --if-present typecheck"`.
- `.github/workflows/check.yml:53-54` runs `pnpm typecheck`, so CI picks up the change with no workflow edit.
- `apps/board/next.config.ts` sets no `distDir` and no `typedRoutes`, so `next typegen` writes to the default `.next/types` that the `include` already names.
- There is no `apps/board/.next` in this worktree. That makes it the fresh-checkout case: a `pnpm typecheck` here, after the script change, is the "fresh clone" run the Watch out row asks for.

**Where it goes:** one line, `apps/board/package.json:10` becomes `next typegen && tsc --noEmit`. Use `&&`, not `;`, so a failing `next typegen` stays red with Next's own message (Edges). Do not change `tsconfig.json`, any other package, or `e2e/seeds`.

**The decision:** the reproduction and the wrong-`params` check from Done when are manual commands written in the PR body, not a new test. A unit test that runs `next typegen` would spawn a process and touch the filesystem, which makes it integration by 0060 §1. That half takes 803 seconds and nothing can run it inside a pass. The checks that stand in are `pnpm typecheck` and `HOME=/nonexistent pnpm test`, both green.
